// Supabase Edge Function "push" : envoie les notifications d'un nouveau message ou d'un épinglage.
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

type Sub = { endpoint: string; p256dh: string; auth: string }
// Envoie une notification à chaque appareil. urgency 'high' : sinon Android garde la notif tant que le téléphone
// est en veille (Doze) et la livre en retard, parfois après que le message a déjà été lu dans l'appli ; supprime les abonnements expirés (appli désinstallée, notifs coupées)
const sendAll = (subs: Sub[], payload: string) => Promise.allSettled(subs.map((s) =>
  webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high' })
    .catch(async (e: { statusCode?: number }) => {
      if (e.statusCode === 404 || e.statusCode === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
      throw e
    })))

// Rappels échus : on les marque envoyés d'abord (un appel en double ne les renvoie pas)
async function sendReminders() {
  const { data: due } = await db.from('reminders').update({ sent_at: new Date().toISOString() })
    .is('sent_at', null).lte('remind_at', new Date().toISOString()).select()
  for (const r of due ?? []) {
    const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', r.user_id)
    const payload = JSON.stringify({ title: '⏰ Rappel', body: short(r.message), url: r.conversation_id ? `/c/${r.conversation_id}` : '/', tag: `reminder-${r.client_id ?? r.id}` })
    await sendAll(subs ?? [], payload)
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

// Conversation supprimée : efface ses photos (dossier media/<conv>/), par paquets
async function purgeMedia(conv: string) {
  if (!/^[0-9a-f-]{36}$/.test(conv)) return new Response('bad conv', { status: 400 })
  let removed = 0
  for (;;) {
    const { data } = await db.storage.from('media').list(conv, { limit: 100 })
    if (!data?.length) break
    const { error } = await db.storage.from('media').remove(data.map((f) => `${conv}/${f.name}`))
    if (error) break
    removed += data.length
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

const TOOL_PATH: Record<string, string> = { list: 'notes', ledger: 'accounts', poll: 'polls', event: 'calendar', santa: 'santa' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (!req.headers.get('x-push-secret')) return sendTest(req)
  if (req.headers.get('x-push-secret') !== Deno.env.get('PUSH_SECRET')) return new Response('forbidden', { status: 403 })
  const body = await req.json() as { event: 'message' | 'pin' | 'reminders' | 'usage' | 'purge' | 'purge_file' | 'purge_event_file' | 'invite' | 'santa' | 'shared'; message_id: number; event_id?: string; santa_id?: string; actor?: string; kind?: string; tool_id?: string; to?: string[]; pct?: number; conv?: string; file?: string }
  const { event, message_id } = body
  if (event === 'reminders') return sendReminders()
  if (event === 'usage') return sendUsage(body.kind as 'db' | 'storage', body.pct!)
  if (event === 'purge') return purgeMedia(body.conv ?? '')
  if (event === 'purge_file') return purgeFile(body.conv ?? '', body.file ?? '')
  if (event === 'purge_event_file') return purgeEventFile(body.event_id ?? '', body.file ?? '')
  if (event === 'invite') return sendInvite(body.event_id ?? '')
  if (event === 'santa') return sendSanta(body.santa_id ?? '', body.actor)
  if (event === 'shared') return sendShared(body.kind ?? '', body.tool_id ?? '', body.actor ?? '', body.to ?? [])

  let { data: msg } = await db.from('messages').select('*').eq('id', message_id).single()
  if (!msg) return new Response('no message')
  // activité des outils : on laisse finir les clics rapides (cocher / décocher, vient / vient pas…) pour
  // notifier l'état final ; un aller-retour efface le message (activity-merge.sql) : pas de notif du tout
  if (event === 'message' && msg.kind === 'activity') {
    await new Promise((r) => setTimeout(r, 5000))
    msg = (await db.from('messages').select('*').eq('id', message_id).maybeSingle()).data
    if (!msg) return new Response('activity cancelled')
  }
  const actorId = event === 'pin' ? msg.pinned_by : msg.author_id

  const [{ data: conv }, membersRes, { data: actor }] = await Promise.all([
    db.from('conversations').select('id, name, is_group').eq('id', msg.conversation_id).single(),
    db.from('members').select('user_id, notify_all, notify_mentions, notify_pins, notify_tools, profiles(notify_tools_default)').eq('conversation_id', msg.conversation_id),
    db.from('profiles').select('display_name').eq('id', actorId).single(),
  ])
  // activity.sql pas encore lancé (colonnes absentes) : on relit sans les réglages d'activité plutôt que de ne rien envoyer
  const members: { user_id: string; notify_all: boolean; notify_mentions: boolean; notify_pins: boolean; notify_tools?: string[] | null; profiles?: unknown }[] =
    membersRes.error
      ? (await db.from('members').select('user_id, notify_all, notify_mentions, notify_pins').eq('conversation_id', msg.conversation_id)).data ?? []
      : membersRes.data ?? []
  const who = actor?.display_name ?? "Quelqu'un"

  // Qui reçoit la notification, selon ses réglages pour cette conversation
  const recipients = members.filter((m) => {
    if (m.user_id === actorId) return false
    if (event === 'pin') return m.notify_pins
    // activité des outils : « Notif » cochée pour cet outil (réglage de la conv, sinon celui par défaut du profil)
    // arrivée / départ : comme un message normal, sans les mentions
    if (msg.kind === 'member') return m.notify_all
    if (msg.kind === 'activity') return (m.notify_tools ?? (m.profiles as unknown as { notify_tools_default?: string[] } | null)?.notify_tools_default ?? ['list', 'poll', 'ledger', 'event', 'santa']).includes(msg.tool)
    const mentioned = msg.mention_all || (msg.mentions ?? []).includes(m.user_id)
    return m.notify_all || (m.notify_mentions && mentioned)
  }).map((m) => m.user_id)
  if (!recipients.length) return new Response('nobody')

  const { data: subs } = await db.from('push_subscriptions').select('*').in('user_id', recipients)

  // Chiffrement de bout en bout : le serveur ne connaît pas le texte. Il envoie un texte neutre,
  // plus le message chiffré s'il est assez court : le téléphone le déchiffre lui-même (service worker).
  const title = conv?.is_group ? conv.name : who
  const prefix = event === 'pin' ? `📌 ${who} a épinglé : ` : conv?.is_group ? `${who} : ` : ''
  const fallback = event === 'pin' ? `📌 ${who} a épinglé un message` : conv?.is_group ? `${who} : nouveau message` : 'Nouveau message'
  const text = msg.ciphertext ? fallback : prefix + short(msg.content ?? '')
  const e2ee = msg.ciphertext && msg.ciphertext.length <= 2800
    ? { c: msg.conversation_id, e: msg.epoch, id: msg.client_id, ct: msg.ciphertext, a: msg.author_id, prefix }
    : undefined
  // conv + date du message : le téléphone n'affiche pas une notif arrivée après que le message a été lu
  const seen = { conv: msg.conversation_id, at: msg.created_at }
  // Activité d'un outil : souvent masquée dans le chat (réglage par défaut) → la notif ouvre l'outil lui-même,
  // sinon on arrive dans un chat où rien n'est visible
  const toolPage = msg.tool_id && TOOL_PATH[msg.tool as string] ? `/${TOOL_PATH[msg.tool as string]}/${msg.tool_id}` : `/c/${msg.conversation_id}`
  const payload = msg.kind === 'member'
    ? JSON.stringify({ title, body: short(msg.content ?? ''), url: `/c/${msg.conversation_id}`, tag: `${msg.conversation_id}-member`, ...seen })
    : msg.kind === 'activity'
    ? JSON.stringify({ title, body: `${who} · ${short(msg.tool_name ?? '', 40)} : ${short(msg.content ?? '', 100)}`, url: toolPage, tag: `${msg.conversation_id}-activity` })
    : JSON.stringify({ title, body: text, url: `/c/${msg.conversation_id}`, tag: `${msg.conversation_id}-${event}`, e2ee, ...(event === 'message' ? seen : {}) })

  const results = await sendAll(subs ?? [], payload)
  return Response.json({ sent: results.filter((r) => r.status === 'fulfilled').length, total: results.length })
})
