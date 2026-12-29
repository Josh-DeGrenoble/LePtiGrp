// Supabase Edge Function "push" : envoie les notifications d'un nouveau message (épingler ne notifie pas).
// Appelée par le déclencheur SQL public.notify_push() (voir supabase/push.sql).
// Secrets requis : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_SECRET (+ VAPID_SUBJECT facultatif).
import webpush from 'npm:web-push@3.6.7'
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'https://le-pti-grp.vercel.app',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

const short = (s: string, n = 120) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

type Sub = { endpoint: string; p256dh: string; auth: string; user_id?: string }
// Envoie une notification à chaque appareil. urgency 'high' : sinon Android garde la notif tant que le téléphone
// est en veille (Doze) et la livre en retard, parfois après que le message a déjà été lu dans l'appli ; supprime les abonnements expirés (appli désinstallée, notifs coupées)
// TTL 4 jours : téléphone éteint / hors réseau toute la nuit, la notif attend chez Google/Apple au lieu d'expirer.
// Erreur passagère du service push (429 trop de requêtes, 5xx, coupure réseau) : 2 nouveaux essais (1 s puis 4 s).
const sendOne = async (s: Sub, payload: string) => {
  for (let i = 0; ; i++) {
    try {
      return await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 4 * 86400, urgency: 'high' })
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) { await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint); throw e }
      const transient = !code || code === 429 || code >= 500
      if (!transient || i >= 2) throw e
      await new Promise((r) => setTimeout(r, i ? 4000 : 1000))
    }
  }
}
// Seulement les vrais services push (Google/Chrome/Opera, Firefox, Apple, Edge) : sinon un compte pouvait enregistrer
// une adresse quelconque (y compris interne) et faire envoyer des requêtes par le serveur (SSRF). Même liste que security2.sql.
const PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//
const pushable = (s: Sub) => PUSH_HOST.test(s.endpoint)
// payload : le même pour tous, ou calculé pour chaque appareil (clé de la conv scellée pour son compte)
const sendAll = (subs: Sub[], payload: string | ((s: Sub) => string)) =>
  Promise.allSettled(subs.map((s) => (pushable(s) ? sendOne(s, typeof payload === 'string' ? payload : payload(s)) : Promise.reject({ statusCode: 400, body: 'adresse hors des services push connus' }))))

// ---------- Journal (push-log.sql) : une ligne par destinataire et par appareil, gardée 7 jours ----------
type Log = { event: string; message_id?: number | null; conv?: string | null; user_id: string | null; device?: string | null; status?: number | null; note?: string | null }
/** « Chrome/Opera (Android, PC) », « iPhone / Mac » … + fin de l'adresse pour distinguer deux appareils */
const deviceOf = (endpoint: string) => {
  const host = (() => { try { return new URL(endpoint).hostname } catch { return '?' } })()
  const kind = host.includes('apple') ? 'Apple' : host.includes('google') ? 'Chrome/Opera' : host.includes('mozilla') ? 'Firefox' : host.includes('windows') ? 'Edge' : host
  return `${kind} …${endpoint.slice(-6)}`
}
async function writeLog(rows: Log[]) {
  if (!rows.length) return
  const { error } = await db.from('push_log').insert(rows)  // table absente (push-log.sql pas lancé) : on ignore
  if (!error && Math.random() < 0.05) await db.from('push_log').delete().lt('at', new Date(Date.now() - 7 * 86400e3).toISOString())
}
/** Lignes du journal pour un envoi : résultat de chaque appareil + destinataires sans appareil */
function logRows(base: Omit<Log, 'user_id' | 'device' | 'status' | 'note'>, users: string[], subs: Sub[], results: PromiseSettledResult<unknown>[]): Log[] {
  const rows: Log[] = subs.map((s, i) => {
    const r = results[i]
    if (r.status === 'fulfilled') return { ...base, user_id: s.user_id ?? null, device: deviceOf(s.endpoint), status: (r.value as { statusCode?: number })?.statusCode ?? 201, note: 'envoyée' }
    const e = r.reason as { statusCode?: number; body?: string }
    const code = e?.statusCode ?? null
    const why = code === 404 || code === 410 ? 'abonnement expiré (supprimé, se recrée à la prochaine ouverture de l\'appli)'
      : code === 403 || code === 401 ? 'refusée : clés VAPID' : code === 413 ? 'refusée : message trop long' : 'refusée'
    return { ...base, user_id: s.user_id ?? null, device: deviceOf(s.endpoint), status: code, note: `${why}${e?.body ? ' · ' + String(e.body).slice(0, 80) : ''}` }
  })
  const withDevice = new Set(subs.map((s) => s.user_id))
  for (const u of users) if (!withDevice.has(u)) rows.push({ ...base, user_id: u, note: 'aucun appareil abonné (notifications coupées sur tous ses appareils)' })
  return rows
}

// Rappels échus : on les marque envoyés d'abord (un appel en double ne les renvoie pas)
async function sendReminders() {
  const { data: due } = await db.from('reminders').update({ sent_at: new Date().toISOString() })
    .is('sent_at', null).lte('remind_at', new Date().toISOString()).select()
  for (const r of due ?? []) {
    const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', r.user_id)
    const payload = JSON.stringify({ title: '⏰ Rappel', body: short(r.message), url: r.event_id ? `/calendar/${r.event_id}` : r.conversation_id ? `/c/${r.conversation_id}` : '/', tag: `reminder-${r.client_id ?? r.id}` })
    const results = await sendAll(subs ?? [], payload)
    await writeLog(logRows({ event: 'reminder', conv: r.conversation_id ?? null }, [r.user_id], subs ?? [], results))
  }
  return Response.json({ reminders: due?.length ?? 0 })
}

// Remplissage de la base ou du stockage (palier de 10 % franchi) : notification aux admins de l'appli
async function sendUsage(kind: 'db' | 'storage', pct: number) {
  const { data: admins } = await db.from('app_admins').select('user_id')
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', (admins ?? []).map((a) => a.user_id))
  const what = kind === 'db' ? 'La base de données' : 'Le stockage des fichiers'
  const payload = JSON.stringify({ title: `${pct >= 80 ? '🚨' : '📊'} ${what} à ${pct} %`, body: 'Détail dans Paramètres > Serveur.', url: '/settings', tag: `usage-${kind}` })
  await sendAll(subs ?? [], payload)
  return Response.json({ usage: kind, pct })
}

// Nouveau compte (new-users.sql) : notification aux admins de l'appli, texte préparé par le SQL (nom, cercle)
async function sendNewUser(userId: string, title: string, text: string) {
  const { data: admins } = await db.from('app_admins').select('user_id')
  const users = (admins ?? []).map((a) => a.user_id as string)
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', users)
  const payload = JSON.stringify({ title: short(title, 80), body: short(text), url: '/admin', tag: `new-user-${userId}` })
  const results = await sendAll(subs ?? [], payload)
  await writeLog(logRows({ event: 'new_user' }, users, subs ?? [], results))
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length, total: results.length })
}

// Annonce d'un admin (announcements.sql) : notif à ses destinataires, ouvre la conv officielle
async function sendAnnouncement(id: string) {
  const { data: a } = await db.from('announcements').select('id, title, body').eq('id', id).maybeSingle()
  if (!a) return new Response('no announcement')
  const { data: to } = await db.from('announcement_recipients').select('user_id').eq('announcement_id', id)
  const users = (to ?? []).map((r) => r.user_id as string)
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', users)
  const text = String(a.body).replace(/\s+/g, ' ')
  const payload = JSON.stringify({ title: '📣 Annonce LePtiGrp', body: short(text ? `${a.title}\n${text}` : a.title, 200), url: '/annonces', tag: `announcement-${a.id}` })
  const results = await sendAll(subs ?? [], payload)
  await writeLog(logRows({ event: 'announcement' }, users, subs ?? [], results))
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length, total: results.length })
}

// Conversation supprimée : efface ses photos (dossier media/<conv>/), par paquets
async function purgeMedia(conv: string) {
  if (!/^[0-9a-f-]{36}$/.test(conv)) return new Response('bad conv', { status: 400 })
  let removed = 0
  for (;;) {
    const { data } = await db.storage.from('media').list(conv, { limit: 100 })
    if (!data?.length) break
    const { data: gone, error } = await db.storage.from('media').remove(data.map((f) => `${conv}/${f.name}`))
    if (error || !gone?.length) break  // rien d'effacé : la même liste reviendrait sans fin
    removed += gone.length
  }
  return Response.json({ purged: removed })
}

// Message supprimé : efface sa photo (media/<conv>/<client_id>)
async function purgeFile(conv: string, file: string) {
  const uuid = /^[0-9a-f-]{36}$/
  if (!uuid.test(conv) || !uuid.test(file)) return new Response('bad file', { status: 400 })
  const { error } = await db.storage.from('media').remove([`${conv}/${file}`])
  return Response.json({ purged: error ? 0 : 1 })
}

// Pièce jointe d'événement supprimée (ou son événement / sa conversation) : efface event-files/<event>/<fichier>
async function purgeEventFile(ev: string, file: string) {
  const uuid = /^[0-9a-f-]{36}$/
  if (!uuid.test(ev) || !uuid.test(file)) return new Response('bad file', { status: 400 })
  const { error } = await db.storage.from('event-files').remove([`${ev}/${file}`])
  return Response.json({ purged: error ? 0 : 1 })
}

// Ménage de la nuit (housekeeping.sql) : fichiers orphelins, 100 au plus par appel, chemins vérifiés par bucket
const PURGE_PATHS: Record<string, RegExp> = {
  'media': /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/,
  'event-files': /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/,
  'avatars': /^[0-9a-f-]{36}\/\d+\.jpg$/,
}
async function purgePaths(bucket: string, paths: unknown) {
  const re = PURGE_PATHS[bucket]
  if (!re || !Array.isArray(paths) || paths.length > 100) return new Response('bad paths', { status: 400 })
  const ok = paths.filter((p): p is string => typeof p === 'string' && re.test(p))
  if (!ok.length) return Response.json({ purged: 0 })
  const { data, error } = await db.storage.from(bucket).remove(ok)
  return Response.json({ purged: error ? 0 : data?.length ?? 0 })
}

// Bouton « Tester » des réglages : appelé par l'appli avec la session de l'utilisateur, envoie une notif à ses appareils
// et renvoie le détail (nombre d'abonnements, codes d'erreur du service push) pour diagnostiquer
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' }
async function sendTest(req: Request) {
  const { data: { user } } = await db.auth.getUser((req.headers.get('authorization') ?? '').replace('Bearer ', ''))
  if (!user) return Response.json({ error: 'not signed in' }, { status: 401, headers: cors })
  const { data: subs, error: subsError } = await db.from('push_subscriptions').select('*').eq('user_id', user.id)
  // la fonction n'arrive pas à lire la base (clé service_role refusée…) : on le dit au lieu de répondre « aucun appareil »
  if (subsError) return Response.json({ db_error: subsError.message, user: user.id }, { headers: cors })
  const payload = JSON.stringify({ title: '🔔 Test', body: 'Les notifications marchent !', url: '/settings', tag: 'test' })
  const results = await sendAll(subs ?? [], payload)
  return Response.json({
    subs: results.length,
    sent: results.filter((r) => r.status === 'fulfilled').length,
    errors: results.flatMap((r) => (r.status === 'rejected' ? [`${(r.reason as { statusCode?: number }).statusCode ?? '?'} ${String((r.reason as { body?: string }).body ?? r.reason).slice(0, 120)}`] : [])),
    // abonnements expirés (404/410), déjà supprimés de la base : l'appli se réabonne si le sien en fait partie
    dead: (subs ?? []).filter((_, i) => { const r = results[i]; return r.status === 'rejected' && [404, 410].includes((r.reason as { statusCode?: number }).statusCode ?? 0) }).map((x) => x.endpoint),
    trigger_secret: !!Deno.env.get('PUSH_SECRET'), vapid: !!Deno.env.get('VAPID_PRIVATE_KEY'), user: user.id,
  }, { headers: cors })
}

// Calendrier : événement proposé « avec des amis » (hors conv) → notif aux invités
async function sendInvite(id: string) {
  const { data: ev } = await db.from('events').select('*').eq('id', id).single()
  if (!ev) return new Response('no event')
  const { data: owner } = await db.from('profiles').select('display_name').eq('id', ev.owner_id).single()
  const invited = (ev.participants as string[]).filter((u) => u !== ev.owner_id)
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', invited)
  const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })
  // événement sur plusieurs jours : « sam. 6 déc. → lun. 8 déc. »
  const day = ev.end_day ? `${fmt(ev.day)} → ${fmt(ev.end_day)}` : fmt(ev.day)
  const at = ev.at_time ? ` à ${String(ev.at_time).slice(0, 5).replace(':', 'h').replace(/h00$/, 'h')}` : ''
  const payload = JSON.stringify({ title: `📅 ${owner?.display_name ?? "Quelqu'un"} te propose`, body: `${short(ev.title, 60)} · ${day}${at}`, url: `/calendar/${ev.id}`, tag: `event-${ev.id}` })
  const results = await sendAll(subs ?? [], payload)
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length })
}

// Outil (hors conv) partagé après coup avec de nouveaux amis → notif à eux seuls
const SHARED: Record<string, { table: string; field: string; label: string; icon: string }> = {
  notes: { table: 'lists', field: 'name', label: 'un pense-bête', icon: '📝' },
  accounts: { table: 'ledgers', field: 'name', label: 'des comptes', icon: '💶' },
  polls: { table: 'polls', field: 'question', label: 'un sondage', icon: '📊' },
  calendar: { table: 'events', field: 'title', label: 'un événement', icon: '📅' },
}
async function sendShared(kind: string, id: string, actor: string, to: string[]) {
  const t = SHARED[kind]
  if (!t || !to.length) return new Response('nothing')
  const { data: row } = await db.from(t.table).select(`id, participants, ${t.field}`).eq('id', id).single()
  if (!row) return new Response('no tool')
  const ids = to.filter((u) => (row.participants as string[]).includes(u) && u !== actor)
  const { data: who } = await db.from('profiles').select('display_name').eq('id', actor).single()
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', ids)
  const payload = JSON.stringify({ title: `${t.icon} ${who?.display_name ?? "Quelqu'un"} partage ${t.label} avec toi`, body: short(String((row as Record<string, unknown>)[t.field] ?? ''), 80), url: `/${kind}/${id}`, tag: `shared-${id}` })
  const results = await sendAll(subs ?? [], payload)
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length })
}

// Père Noël secret « avec des amis » (hors conv) : tirage fait → notif aux participants (sans dire la cible)
async function sendSanta(id: string, actor?: string) {
  const { data: s } = await db.from('santas').select('id, title').eq('id', id).single()
  if (!s) return new Response('no santa')
  const { data: players } = await db.from('santa_players').select('user_id').eq('santa_id', id)
  const ids = (players ?? []).map((p) => p.user_id as string).filter((u) => u !== actor)
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', ids)
  const payload = JSON.stringify({ title: '🎅 Tirage au sort fait !', body: `${short(s.title, 60)} : découvre à qui tu offres un cadeau`, url: `/santa/${s.id}`, tag: `santa-${s.id}` })
  const results = await sendAll(subs ?? [], payload)
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length })
}

// Père Noël secret : mail à chaque personne sans l'appli, avec la personne à qui elle offre un cadeau.
// Secrets : BREVO_API_KEY et MAIL_FROM (adresse d'expéditeur validée dans Brevo). Résultat noté dans santa_guest_mails.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const oneLine = (s: string) => s.replace(/\p{Cc}+/gu, ' ').trim()
type SantaMail = { title: string; budget: string | null; day: string | null; organizer: string; guest: string; target: string; wish: string | null; again: boolean }
function santaMail(m: SantaMail) {
  const day = m.day && new Date(`${m.day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  const lines = [m.budget && `💶 Budget : ${m.budget}`, day && `📅 Échange des cadeaux : ${day}`, m.wish && `💡 Ses idées : ${m.wish}`].filter((l): l is string => !!l)
  const again = m.again ? 'Ce mail remplace les précédents : seul celui-ci compte.' : ''
  const why = `Tu reçois ce mail parce que ${m.organizer} organise le Père Noël secret « ${m.title} » avec toi, sur LePtiGrp. Garde-le : personne d'autre ne connaît ce résultat.`
  return {
    subject: oneLine(`🎅 ${m.title} : découvre à qui tu offres un cadeau`),  // jamais le nom de la cible : l'objet s'affiche dans les notifications
    textContent: [`Bonjour ${m.guest},`, again, `Pour « ${m.title} », tu offres un cadeau à : ${m.target}`, lines.join('\n'), 'Chut, c\'est un secret !', why].filter(Boolean).join('\n\n'),
    htmlContent: `<!doctype html><html lang="fr"><body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#1e2a3a">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:16px;padding:28px 24px;text-align:center">
<div style="font-size:44px">🎁</div>
<p style="margin:12px 0 4px">Bonjour ${esc(m.guest)},</p>
${again ? `<p style="margin:4px 0;color:#b45309">${again}</p>` : ''}
<p style="margin:4px 0">pour <b>${esc(m.title)}</b>, tu offres un cadeau à</p>
<p style="margin:16px 0;font-size:26px;font-weight:bold">${esc(m.target)}</p>
${lines.map((l) => `<p style="margin:6px 0;white-space:pre-wrap">${esc(l)}</p>`).join('\n')}
<p style="margin:18px 0 0">Chut, c'est un secret 🤫</p>
</div>
<p style="max-width:440px;margin:16px auto 0;font-size:12px;color:#64748b;text-align:center">${esc(why)}</p>
</body></html>`,
  }
}
async function sendSantaMails(id: string) {
  const { data: s } = await db.from('santas').select('id, title, budget, exchange_day, owner_id').eq('id', id).single()
  if (!s) return new Response('no santa')
  const [{ data: mails }, { data: pairs }, { data: guests }, { data: players }, { data: owner }] = await Promise.all([
    db.from('santa_guest_mails').select('guest_id, email, sends').eq('santa_id', id).eq('status', 'pending'),
    db.from('santa_pairs').select('giver_guest, receiver, receiver_guest').eq('santa_id', id).not('giver_guest', 'is', null),
    db.from('santa_guests').select('id, name').eq('santa_id', id),
    db.from('santa_players').select('user_id, wish, profiles(display_name)').eq('santa_id', id),
    db.from('profiles').select('display_name').eq('id', s.owner_id).maybeSingle(),
  ])
  const guestName = new Map((guests ?? []).map((g) => [g.id as string, g.name as string]))
  const key = Deno.env.get('BREVO_API_KEY'), from = Deno.env.get('MAIL_FROM')
  const send = async (m: { guest_id: string; email: string; sends: number }): Promise<string | null> => {
    if (!key || !from) return "L'envoi de mails n'est pas encore configuré"
    const pair = (pairs ?? []).find((p) => p.giver_guest === m.guest_id)
    const player = pair?.receiver ? (players ?? []).find((p) => p.user_id === pair.receiver) : null
    const target = pair?.receiver_guest ? guestName.get(pair.receiver_guest) : (player?.profiles as unknown as { display_name: string } | null)?.display_name
    if (!target) return 'Cible introuvable : refais le tirage'
    const guest = guestName.get(m.guest_id) ?? ''
    const mail = santaMail({ title: s.title, budget: s.budget, day: s.exchange_day, organizer: owner?.display_name ?? "l'organisateur", guest, target, wish: player?.wish ?? null, again: m.sends > 1 })
    try {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { name: 'LePtiGrp', email: from }, to: [{ email: m.email, name: guest }], ...mail }),
        signal: AbortSignal.timeout(15000),
      })
      if (r.ok) return null
      const why = String(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? '')
      console.error('brevo', r.status, why)
      return short(`Refusé par le service de mail (${r.status}) ${why}`.trim(), 200)
    } catch { return 'Service de mail injoignable' }
  }
  const results = await Promise.all((mails ?? []).map(async (m) => {
    const error = await send(m)
    // `sends` : si un autre envoi a été demandé entre-temps, c'est lui qui notera le résultat
    await db.from('santa_guest_mails').update(error ? { status: 'error', error } : { status: 'sent', error: null, sent_at: new Date().toISOString() })
      .eq('guest_id', m.guest_id).eq('sends', m.sends).eq('status', 'pending')
    return !error
  }))
  return Response.json({ sent: results.filter(Boolean).length, total: results.length })
}

// Message supprimé : les téléphones qui en ont déjà la notif remplacent sa ligne par « Message supprimé » (sw.ts)
async function sendDeleted(message_id: number) {
  const { data: msg } = await db.from('messages').select('id, conversation_id, author_id, deleted_by, media_kind, created_at').eq('id', message_id).maybeSingle()
  if (!msg) return new Response('no message')
  const [{ data: conv }, { data: members }, { data: author }] = await Promise.all([
    db.from('conversations').select('is_group').eq('id', msg.conversation_id).single(),
    db.from('members').select('user_id, last_read_at').eq('conversation_id', msg.conversation_id),
    db.from('profiles').select('display_name').eq('id', msg.author_id).maybeSingle(),
  ])
  // seulement ceux qui ne l'ont pas encore lu (les autres n'ont plus sa notif) : Chrome n'aime pas les push sans notif
  const users = ((members ?? []) as { user_id: string; last_read_at: string | null }[])
    .filter((m) => m.user_id !== msg.deleted_by && (!m.last_read_at || Date.parse(m.last_read_at) < Date.parse(msg.created_at))).map((m) => m.user_id)
  if (!users.length) return new Response('nobody')
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', users)
  const label = msg.media_kind === 'photo' ? 'Photo supprimée' : msg.media_kind === 'video' ? 'Vidéo supprimée' : msg.media_kind === 'file' ? 'Fichier supprimé' : 'Message supprimé'
  const prefix = conv?.is_group ? `${author?.display_name ?? "Quelqu'un"} : ` : ''
  const payload = JSON.stringify({ deleted: true, title: '', body: `${prefix}🚫 ${label}`, url: `/c/${msg.conversation_id}`, tag: `${msg.conversation_id}-message`, mid: message_id })
  const results = await sendAll(subs ?? [], payload)
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length, total: results.length })
}

/** Message annulé pendant l'envoi (cancel.sql) : déjà effacé de la base, sa ligne disparaît de la notif des autres */
async function sendCancelled(message_id: number, conv: string, actor: string, at: string) {
  if (!message_id || !conv) return new Response('bad request', { status: 400 })
  const { data: members } = await db.from('members').select('user_id, last_read_at').eq('conversation_id', conv)
  const users = ((members ?? []) as { user_id: string; last_read_at: string | null }[])
    .filter((m) => m.user_id !== actor && (!m.last_read_at || Date.parse(m.last_read_at) < Date.parse(at))).map((m) => m.user_id)
  if (!users.length) return new Response('nobody')
  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', users)
  const payload = JSON.stringify({ deleted: true, erase: true, title: '', body: '', url: `/c/${conv}`, tag: `${conv}-message`, mid: message_id })
  const results = await sendAll(subs ?? [], payload)
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length, total: results.length })
}

// ---------- Boutons des notifs : répondre / marquer comme lu (notifs.sql) ----------
// Le service worker n'a pas la session de l'appli. Chaque notif de message porte donc un ticket signé par ce serveur :
// tel compte, telle conv, lue jusqu'à tel message, 7 jours. Il ne permet que ces deux actions, et la réponse arrive déjà
// chiffrée et signée par le téléphone : même volé, un ticket ne permet ni de lire ni de se faire passer pour quelqu'un.
type Ticket = { u: string; c: string; at: string; x: number }
const enc = new TextEncoder()
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const ticketKey = () => crypto.subtle.importKey('raw', enc.encode(`LPG-notif-ticket-v1|${Deno.env.get('PUSH_SECRET')}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
async function makeTicket(t: Ticket) {
  const p = b64u(enc.encode(JSON.stringify(t)))
  return `${p}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', await ticketKey(), enc.encode(p))))}`
}
async function readTicket(s: unknown): Promise<Ticket | null> {
  if (typeof s !== 'string' || s.length > 1000 || !Deno.env.get('PUSH_SECRET')) return null
  try {
    const [p, sig] = s.split('.')
    if (!await crypto.subtle.verify('HMAC', await ticketKey(), unb64u(sig), enc.encode(p))) return null
    const t = JSON.parse(new TextDecoder().decode(unb64u(p))) as Ticket
    return t.x > Date.now() ? t : null
  } catch { return null }
}
async function notifAction(b: { event: string; ticket?: unknown; client_id?: unknown; epoch?: unknown; ciphertext?: unknown }) {
  const say = (result: string, status = 200) => Response.json({ result }, { status, headers: cors })
  const t = await readTicket(b.ticket)
  if (!t) return say('denied', 403)
  if (b.event === 'notif_read') {
    const { error } = await db.rpc('notif_read', { uid: t.u, conv: t.c, upto: t.at })
    return error ? say('error', 500) : say('ok')
  }
  if (typeof b.client_id !== 'string' || !/^[0-9a-f-]{36}$/.test(b.client_id) || !Number.isInteger(b.epoch)
    || typeof b.ciphertext !== 'string' || !b.ciphertext || b.ciphertext.length > 24000) return say('denied', 400)
  const { data, error } = await db.rpc('notif_reply', { uid: t.u, conv: t.c, ep: b.epoch, cid: b.client_id, ct: b.ciphertext, upto: t.at })
  if (error) console.error('notif_reply', error.message)
  // refus de la base (limite de débit, base pleine…) : la réponse reste sur le téléphone, l'appli affichera l'erreur
  return say(error ? 'retry' : String(data))
}

/** Réaction à un message : notif à son auteur, avec le début de son message (déchiffré par son téléphone) */
async function sendReaction(message_id: number, actor: string, emoji: string) {
  await new Promise((r) => setTimeout(r, 3000))  // réaction retirée ou changée aussitôt : pas de notif pour celle-ci
  const [{ data: react }, { data: msg }] = await Promise.all([
    db.from('message_reactions').select('emoji').eq('message_id', message_id).eq('user_id', actor).maybeSingle(),
    db.from('messages').select('*').eq('id', message_id).maybeSingle(),
  ])
  if (!react || react.emoji !== emoji || !msg?.author_id || msg.author_id === actor || msg.deleted_at || msg.kind !== 'msg') return new Response('nothing')
  const user = msg.author_id as string, conv = msg.conversation_id as string
  const [{ data: c }, { data: who }, { data: member }, { data: subs }, ep, sk] = await Promise.all([
    db.from('conversations').select('is_group, name, avatar_url').eq('id', conv).single(),
    db.from('profiles').select('display_name, avatar_url').eq('id', actor).single(),
    db.from('members').select('notify_all').eq('conversation_id', conv).eq('user_id', user).maybeSingle(),
    db.from('push_subscriptions').select('*').eq('user_id', user),
    db.from('conv_epochs').select('keys').eq('conversation_id', conv).eq('epoch', msg.epoch ?? 0).maybeSingle(),
    db.from('user_keys').select('sign_pk').eq('user_id', user).order('created_at', { ascending: false }).limit(2),
  ])
  const base = { event: 'reaction', message_id, conv }
  if (!member) return new Response('not a member')
  if (!member.notify_all) { await writeLog([{ ...base, user_id: user, note: 'pas envoyée : « Tous les messages » décoché dans cette conv' }]); return new Response('muted') }
  const name = who?.display_name ?? "Quelqu'un"
  const lead = c?.is_group ? `${name} ${emoji}` : emoji
  const plain = { title: c?.is_group ? c.name : name, body: `${lead} à ton message`, url: `/c/${conv}`, tag: `${conv}-reaction`,
    av: (c?.is_group ? c.avatar_url : who?.avatar_url) ?? null, g: !!c?.is_group }
  const e2ee = msg.ciphertext ? { c: conv, e: msg.epoch, id: msg.client_id, ct: msg.ciphertext, a: user, prefix: `${lead} : `,
    k: (ep.data?.keys as Record<string, { k: string }> | undefined)?.[user]?.k, s: (sk.data ?? []).map((r) => r.sign_pk as string) } : undefined
  const results = await sendAll(subs ?? [], fits([{ ...plain, e2ee }, plain]))
  await writeLog(logRows(base, [user], subs ?? [], results))
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length })
}

const TOOL_PATH: Record<string, string> = { list: 'notes', ledger: 'accounts', poll: 'polls', event: 'calendar', santa: 'santa' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (!req.headers.get('x-push-secret')) {
    const b = await req.json().catch(() => ({}))
    return b?.event === 'notif_reply' || b?.event === 'notif_read' ? notifAction(b) : sendTest(req)
  }
  if (req.headers.get('x-push-secret') !== Deno.env.get('PUSH_SECRET')) return new Response('forbidden', { status: 403 })
  const body = await req.json() as { event: 'message' | 'pin' | 'reminders' | 'usage' | 'purge' | 'purge_file' | 'purge_event_file' | 'purge_paths' | 'invite' | 'santa' | 'santa_mails' | 'shared' | 'deleted' | 'cancelled' | 'new_user' | 'reaction' | 'announcement'; announcement_id?: string; emoji?: string; message_id: number; at?: string; user_id?: string; title?: string; body?: string; event_id?: string; santa_id?: string; actor?: string; kind?: string; tool_id?: string; to?: string[]; pct?: number; conv?: string; file?: string; bucket?: string; paths?: unknown }
  const { event, message_id } = body
  if (event === 'pin') return new Response('ignored')  // plus de notif d'épinglage (base dont push.sql n'a pas été relancé)
  if (event === 'reminders') return sendReminders()
  if (event === 'usage') return sendUsage(body.kind as 'db' | 'storage', body.pct!)
  if (event === 'purge') return purgeMedia(body.conv ?? '')
  if (event === 'purge_file') return purgeFile(body.conv ?? '', body.file ?? '')
  if (event === 'purge_paths') return purgePaths(body.bucket ?? '', body.paths)
  if (event === 'purge_event_file') return purgeEventFile(body.event_id ?? '', body.file ?? '')
  if (event === 'invite') return sendInvite(body.event_id ?? '')
  if (event === 'deleted') return sendDeleted(message_id)
  if (event === 'cancelled') return sendCancelled(message_id, body.conv ?? '', body.actor ?? '', body.at ?? '')
  if (event === 'new_user') return sendNewUser(body.user_id ?? '', body.title ?? '👤 Nouveau compte', body.body ?? '')
  if (event === 'reaction') return sendReaction(message_id, body.actor ?? '', body.emoji ?? '')
  if (event === 'announcement') return sendAnnouncement(body.announcement_id ?? '')
  if (event === 'santa') return sendSanta(body.santa_id ?? '', body.actor)
  if (event === 'santa_mails') return sendSantaMails(body.santa_id ?? '')
  if (event === 'shared') return sendShared(body.kind ?? '', body.tool_id ?? '', body.actor ?? '', body.to ?? [])

  try {
    return await sendMessage(event, message_id)
  } catch (e) {
    await writeLog([{ event, message_id, user_id: null, note: `erreur de la fonction : ${String((e as Error)?.message ?? e).slice(0, 150)}` }])
    return new Response('error', { status: 500 })
  }
})

/** Taille maximale du contenu d'un push, avec de la marge (4096 octets moins l'en-tête de chiffrement) */
const PUSH_MAX = 3900
/** La première version qui tient dans un push (de la plus complète à la plus courte) */
const fits = (versions: object[]) => {
  const all = versions.map((p) => JSON.stringify(p))
  return all.find((p) => new TextEncoder().encode(p).length <= PUSH_MAX) ?? all[all.length - 1]
}

async function sendMessage(event: string, message_id: number) {
  let { data: msg } = await db.from('messages').select('*').eq('id', message_id).single()
  if (!msg) return new Response('no message')
  // Suite d'un message trop long, enregistré en plusieurs morceaux (client_id « version 8 », voir src/lib/longText.ts) :
  // la notif du premier suffit
  if (event === 'message' && msg.client_id?.[14] === '8') return new Response('part')
  // activité des outils : on laisse finir les clics rapides (cocher / décocher, vient / vient pas…) pour
  // notifier l'état final ; un aller-retour efface le message (activity-merge.sql) : pas de notif du tout
  if (event === 'message' && msg.kind === 'activity') {
    await new Promise((r) => setTimeout(r, 5000))
    msg = (await db.from('messages').select('*').eq('id', message_id).maybeSingle()).data
    if (!msg) return new Response('activity cancelled')
  }
  const actorId = msg.author_id

  const [{ data: conv }, membersRes, { data: actor }] = await Promise.all([
    db.from('conversations').select('id, name, is_group, avatar_url').eq('id', msg.conversation_id).single(),
    db.from('members').select('user_id, notify_all, notify_mentions, notify_tools, profiles(notify_tools_default)').eq('conversation_id', msg.conversation_id),
    db.from('profiles').select('display_name, avatar_url').eq('id', actorId).single(),
  ])
  // activity.sql pas encore lancé (colonnes absentes) : on relit sans les réglages d'activité plutôt que de ne rien envoyer
  const members: { user_id: string; notify_all: boolean; notify_mentions: boolean; notify_tools?: string[] | null; profiles?: unknown }[] =
    membersRes.error
      ? (await db.from('members').select('user_id, notify_all, notify_mentions').eq('conversation_id', msg.conversation_id)).data ?? []
      : membersRes.data ?? []
  const who = actor?.display_name ?? "Quelqu'un"

  // Qui reçoit la notification, selon ses réglages pour cette conversation (sinon : pourquoi, pour le journal)
  const skipped: Log[] = []
  const base = { event: msg.kind === 'activity' ? 'activity' : msg.kind === 'member' ? 'member' : event, message_id, conv: msg.conversation_id as string }
  const recipients = members.filter((m) => {
    if (m.user_id === actorId) return false
    const no = (note: string) => { skipped.push({ ...base, user_id: m.user_id, note }); return false }
    // activité des outils : « Notif » cochée pour cet outil (réglage de la conv, sinon celui par défaut du profil)
    // arrivée / départ : comme un message normal, sans les mentions
    if (msg.kind === 'member') return m.notify_all || no('pas envoyée : « Tous les messages » décoché dans cette conv')
    if (msg.kind === 'activity') return (m.notify_tools ?? (m.profiles as unknown as { notify_tools_default?: string[] } | null)?.notify_tools_default ?? ['list', 'poll', 'ledger', 'event', 'santa']).includes(msg.tool)
      || no('pas envoyée : « Notif » décoché pour cet outil')
    const mentioned = msg.mention_all || (msg.mentions ?? []).includes(m.user_id)
    return m.notify_all || (m.notify_mentions && mentioned)
      || no(m.notify_mentions ? 'pas envoyée : cette conv ne notifie que les mentions' : 'pas envoyée : notifications coupées dans cette conv')
  }).map((m) => m.user_id)
  if (!recipients.length) { await writeLog(skipped); return new Response('nobody') }

  const { data: subs, error: subsError } = await db.from('push_subscriptions').select('*').in('user_id', recipients)
  if (subsError) throw new Error(`lecture des appareils : ${subsError.message}`)

  // Chiffrement de bout en bout : le serveur ne connaît pas le texte. Il envoie un texte neutre,
  // plus le message chiffré s'il est assez court : le téléphone le déchiffre lui-même (service worker).
  const title = conv?.is_group ? conv.name : who
  const prefix = conv?.is_group ? `${who} : ` : ''
  const what = msg.media_kind === 'photo' ? '📷 Photo' : msg.media_kind === 'video' ? '🎬 Vidéo' : msg.media_kind === 'file' ? '📎 Fichier' : null
  const fallback = what ? prefix + what : conv?.is_group ? `${who} : nouveau message` : 'Nouveau message'
  const text = msg.ciphertext ? fallback : prefix + (short(msg.content ?? '') || what || 'nouveau message')
  // Avec le message : la clé de la conv scellée pour chaque destinataire (k) et les clés de signature publiées par
  // l'auteur (s). Sans elles, après un changement de membres ou de clés, le téléphone ne pouvait rien déchiffrer tant
  // que l'appli n'avait pas été ouverte. Le serveur ne peut toujours rien lire : k ne s'ouvre qu'avec la clé privée du téléphone.
  let sealed: Record<string, { k: string }> = {}
  let signs: string[] = []
  if (msg.ciphertext) {
    const [ep, sk] = await Promise.all([
      db.from('conv_epochs').select('keys').eq('conversation_id', msg.conversation_id).eq('epoch', msg.epoch).maybeSingle(),
      db.from('user_keys').select('sign_pk').eq('user_id', actorId).order('created_at', { ascending: false }).limit(2),
    ])
    if (ep.error || sk.error) console.error('clés e2ee', ep.error?.message, sk.error?.message)  // la notif part quand même
    sealed = ep.data?.keys ?? {}
    signs = (sk.data ?? []).map((r) => r.sign_pk as string)
  }
  // conv + date du message : le téléphone n'affiche pas une notif arrivée après que le message a été lu
  const seen = { conv: msg.conversation_id, at: msg.created_at }
  const mid = { mid: message_id }  // numéro du message : le téléphone note les notifs reçues (historique dans Paramètres)
  // Activité d'un outil : souvent masquée dans le chat (réglage par défaut) → la notif ouvre l'outil lui-même,
  // sinon on arrive dans un chat où rien n'est visible
  const toolPage = msg.tool_id && TOOL_PATH[msg.tool as string] ? `/${TOOL_PATH[msg.tool as string]}/${msg.tool_id}` : `/c/${msg.conversation_id}`
  // Photo de l'ami ou du groupe, ticket des boutons, et nombre de non-lus (iPhone : pastille de l'icône)
  const look = { av: (conv?.is_group ? conv.avatar_url : actor?.avatar_url) ?? null, g: !!conv?.is_group }
  const users = [...new Set((subs ?? []).map((s) => s.user_id as string))]
  const tickets = msg.kind === 'msg' && event === 'message'
    ? new Map(await Promise.all(users.map(async (u) => [u, await makeTicket({ u, c: msg.conversation_id, at: msg.created_at, x: Date.now() + 7 * 86400e3 })] as const))) : new Map<string, string>()
  const phones = [...new Set((subs ?? []).filter((s) => s.endpoint.includes('.push.apple.com/')).map((s) => s.user_id as string))]
  const counts = phones.length ? (await db.rpc('unread_counts', { uids: phones })).data as { user_id: string; n: number }[] | null : null
  const unread = new Map((counts ?? []).map((r) => [r.user_id, r.n]))
  const payload = msg.kind === 'member'
    ? JSON.stringify({ title, body: short(msg.content ?? ''), url: `/c/${msg.conversation_id}`, tag: `${msg.conversation_id}-member`, ...seen, ...mid, ...look })
    : msg.kind === 'activity'
    ? JSON.stringify({ title, body: `${who} · ${short(msg.tool_name ?? '', 40)} : ${short(msg.content ?? '', 100)}`, url: toolPage, tag: `${msg.conversation_id}-activity`, ...mid, ...look })
    : (sub: Sub) => {
      const plain = { title, body: text, url: `/c/${msg.conversation_id}`, tag: `${msg.conversation_id}-${event}`, ...(event === 'message' ? seen : {}), ...mid, un: unread.get(sub.user_id ?? '') }
      const full = { ...plain, ...look, tk: tickets.get(sub.user_id ?? '') }
      if (!msg.ciphertext) return JSON.stringify(full)
      const e2ee = { c: msg.conversation_id, e: msg.epoch, id: msg.client_id, ct: msg.ciphertext, a: msg.author_id, prefix }
      // Un push est limité à 4096 octets une fois chiffré : on joint ce qui tient (tout, sinon sans photo ni boutons,
      // sinon sans les clés, sinon texte neutre)
      const keys = { ...e2ee, k: sealed[sub.user_id ?? '']?.k, s: signs }
      return fits([{ ...full, e2ee: keys }, { ...plain, e2ee: keys }, { ...plain, e2ee }, full])
    }

  const results = await sendAll(subs ?? [], payload)
  await writeLog([...skipped, ...logRows(base, recipients, subs ?? [], results)])
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length, total: results.length })
}
