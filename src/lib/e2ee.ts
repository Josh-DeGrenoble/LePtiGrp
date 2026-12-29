/** Chiffrement de bout en bout : liaison avec Supabase (clés publiques, sauvegarde des clés, epochs, messages) */
import { MAX_TEXT, type PartRef } from './longText'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import {
  ready, b64, deriveIdentity, randomEntropy, passwordKeys, sealBackup, openBackup, makeEpoch, epochSigOk, openEpoch, sealKeyFor, openSharedKey,
  sealMessage, openMessage, sigOk, local, safetyCode, type Identity, type EpochRow, type Pins, type Backup, type PhotoRef, type FileRef, type ReplyRef, type DebtRef, type TodoRef,
} from './crypto/core'

export { parsePhrase } from './crypto/core'
export type { ReplyRef } from './crypto/core'

// ---------- État partagé ----------

/** password : il faut le mot de passe pour déverrouiller · reset : mot de passe réinitialisé, sauvegarde illisible
 *  restore : ancien compte à phrase de 12 mots, sans sauvegarde */
export type E2EEState = 'loading' | 'password' | 'create' | 'reset' | 'restore' | 'offline' | 'ready'
let me: Identity | null = null
let state: E2EEState = 'loading'
let pins: Pins = {}
let kekRoot: Uint8Array | null = null   // tiré du mot de passe à la connexion, gardé en mémoire seulement
let checked = false   // clé locale confirmée par le serveur (ou serveur injoignable) : on peut envoyer
// Au lancement, l'appli s'affiche avant le chargement de libsodium : `me` arrive juste après. Ce qui en a besoin l'attend ici.
let meWait: Promise<void> = Promise.resolve()
const meReady = async () => { await ready(); await meWait }
let version = 0
const listeners = new Set<() => void>()
const emit = () => { version++; listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

export const useE2EE = () => { useSyncExternalStore(subscribe, () => version); return { state, me, checked } }
/** Se met à jour quand les clés connues changent (alerte, vérification) */
export const usePins = () => { useSyncExternalStore(subscribe, () => version); return pins }
export const identity = () => me
/** Mes clés, en attendant au besoin la fin du lancement (libsodium chargé juste après le 1er affichage) */
export const identityReady = async () => { await meReady(); return me }

export type KeyRow = { user_id: string; sign_pk: string; box_pk: string; created_at: string }

// ---------- Connexion : le vrai mot de passe ne quitte jamais le téléphone ----------

const isBadLogin = (e: { message?: string } | null) => !!e && /invalid login credentials/i.test(e.message ?? '')

/** Laisse le navigateur afficher « Connexion sécurisée… » avant le calcul Argon2id (il bloque l'écran 1 à 5 s) */
const paint = () => new Promise((r) => setTimeout(r, 60))
async function keysOf(password: string) { await ready(); await paint(); return passwordKeys(password) }

/** Une seule opération sur les clés à la fois (double clic, écran relancé…) : sinon deux jeux de clés
 *  peuvent être créés en même temps et la sauvegarde ne correspond plus à la clé publiée */
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}
/** Connexion / inscription en cours : un 2e appel identique attend le 1er au lieu d'en relancer un */
let pending: { key: string; p: Promise<unknown> } | null = null
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (pending?.key === key) return pending.p as Promise<T>
  const p = fn().finally(() => { if (pending?.p === p) pending = null })
  pending = { key, p }
  return p
}

/** Connexion avec le mot de passe ; convertit au passage les comptes créés avant le chiffrement */
export function signIn(email: string, password: string) {
  return once(`in:${email}`, () => doSignIn(email, password))
}
async function doSignIn(email: string, password: string) {
  const k = await keysOf(password)
  kekRoot = k.kekRoot
  let { error } = await supabase.auth.signInWithPassword({ email, password: k.authPassword })
  if (isBadLogin(error)) {
    const legacy = await supabase.auth.signInWithPassword({ email, password })
    if (!legacy.error) { error = (await supabase.auth.updateUser({ password: k.authPassword })).error }
  }
  if (error) { kekRoot = null; throw isBadLogin(error) ? new Error('Email ou mot de passe incorrect') : error }
}

export function signUp(email: string, password: string, displayName: string) {
  return once(`up:${email}`, () => doSignUp(email, password, displayName))
}
async function doSignUp(email: string, password: string, displayName: string) {
  const k = await keysOf(password)
  kekRoot = k.kekRoot
  const { data, error } = await supabase.auth.signUp({ email, password: k.authPassword, options: { data: { display_name: displayName }, emailRedirectTo: `${window.location.origin}/confirmed` } })
  if (error) { kekRoot = null; throw error }
  return !!data.session
}

/** Changement de mot de passe : la sauvegarde des clés est rechiffrée avec le nouveau */
export async function changePassword(email: string, current: string, next: string) {
  const cur = await keysOf(current)
  const check = await supabase.auth.signInWithPassword({ email, password: cur.authPassword })
  if (check.error) throw new Error('Mot de passe actuel incorrect')
  const k = await keysOf(next)
  const { error } = await supabase.auth.updateUser({ password: k.authPassword })
  if (error) throw error
  kekRoot = k.kekRoot
  if (me) await saveBackup(me)
}

/** Mot de passe oublié : lien de réinitialisation envoyé par mail (ouvre /reset avec une session de récupération) */
export async function sendPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset` })
  if (error) throw error
}

/** Nouveau mot de passe après le lien reçu par mail. La sauvegarde des clés, faite avec l'ancien, ne s'ouvre plus :
 *  clé encore sur ce téléphone = on la resauvegarde (rien de perdu), sinon nouvelles clés (anciens messages illisibles) */
export async function resetPassword(uid: string, next: string) {
  const k = await keysOf(next)
  const { error } = await supabase.auth.updateUser({ password: k.authPassword })
  if (error) throw error
  kekRoot = k.kekRoot
  await initE2EE(uid)
  if (state === 'reset' || state === 'restore') await newKeys(uid)
}

/** Écran de déverrouillage : le mot de passe est bon s'il ouvre la sauvegarde des clés */
export async function unlock(uid: string, password: string) {
  const root = (await keysOf(password)).kekRoot
  const { data, error } = await supabase.from('key_backups').select('salt, nonce, box').eq('user_id', uid).maybeSingle()
  if (error) throw error
  if (!data || !openBackup(data as Backup, root)) throw new Error('Mot de passe incorrect')
  kekRoot = root
  await initE2EE(uid)
}

/** Premières clés d'un compte sans mot de passe en mémoire (connexion Google, ou session rouverte).
 *  `email` : compte à mot de passe, qu'on vérifie auprès de Supabase avant de s'en servir. */
export async function createKeys(uid: string, password: string, email?: string) {
  await ready()
  if (email) await signIn(email, password)
  else kekRoot = (await keysOf(password)).kekRoot
  await initE2EE(uid)
}

/** Mot de passe de chiffrement oublié : nouvelles clés protégées par un nouveau mot de passe (historique perdu) */
export async function forgotKeys(uid: string, newPassword: string) {
  kekRoot = (await keysOf(newPassword)).kekRoot
  await newKeys(uid)
}

/** Compte Google : changement du mot de passe de chiffrement (rien à changer côté Supabase) */
export async function changeSecret(uid: string, current: string, next: string) {
  const cur = (await keysOf(current)).kekRoot
  const { data } = await supabase.from('key_backups').select('salt, nonce, box').eq('user_id', uid).maybeSingle()
  if (!data || !openBackup(data as Backup, cur)) throw new Error('Mot de passe de chiffrement actuel incorrect')
  kekRoot = (await keysOf(next)).kekRoot
  if (me) await saveBackup(me)
}

// ---------- Clés du compte ----------

async function saveBackup(id: Identity) {
  if (!kekRoot) return
  const { error } = await supabase.from('key_backups').upsert({ user_id: id.uid, ...sealBackup(id.entropy, kekRoot), updated_at: new Date().toISOString() })
  if (error) throw error
}

/** Au lancement : clé locale valable ? sinon on la récupère depuis la sauvegarde avec le mot de passe */
export function initE2EE(uid: string) {
  return serial(async () => {
    try { await doInit(uid) }
    catch (e) {  // réseau coupé en plein milieu, etc. : écran « Réessayer » plutôt qu'un chargement infini
      console.warn('initE2EE', e)
      if (state === 'loading' || (state === 'ready' && !checked)) { state = me ? 'ready' : 'offline'; checked = !!me; emit() }
    }
  })
}
async function doInit(uid: string) {
  await ready()
  let id = await local.identity()
  if (id && id.uid !== uid) { await local.clear(); id = null }
  pins = await local.pins()
  // Clé déjà sur le téléphone : l'appli s'ouvre tout de suite, la vérification auprès du serveur se fait derrière
  // (si la clé n'est plus la bonne, on bascule ensuite sur l'écran mot de passe / réinitialisation)
  checked = false
  if (id && state === 'loading') { me = id; state = 'ready' } else state = 'loading'
  emit()
  const [keys, bak] = await Promise.all([
    supabase.from('user_keys').select('*').eq('user_id', uid).order('created_at'),
    supabase.from('key_backups').select('salt, nonce, box').eq('user_id', uid).maybeSingle(),
  ])
  if (keys.error || bak.error) { me = id; state = id ? 'ready' : 'offline'; checked = !!id; emit(); return }
  const rows = keys.data as KeyRow[]
  const latest = rows.at(-1)
  const backup = bak.data as Backup | null
  const current = (x: Identity) => !latest || latest.sign_pk === b64(x.signPk)

  if (id && current(id)) {
    if (!latest) await publish(id)
    // Sauvegarde absente ou faite avec un ancien mot de passe : on la refait
    if (kekRoot && (!backup || !openBackup(backup, kekRoot))) await saveBackup(id).catch(() => {})
    return done(id, rows)
  }
  if (backup) {
    if (!kekRoot) { state = 'password'; me = null; return emit() }
    const e = openBackup(backup, kekRoot)
    const fromBackup = e && deriveIdentity(uid, e)
    if (!fromBackup || !current(fromBackup)) { state = 'reset'; me = null; return emit() }
    await local.saveIdentity(fromBackup)
    return done(fromBackup, rows)
  }
  if (latest) { state = 'restore'; me = null; return emit() }  // ancien compte à phrase, jamais sauvegardé
  if (!kekRoot) { state = 'create'; me = null; return emit() }
  return makeKeys(uid)
}

function done(id: Identity, rows: KeyRow[]) {
  me = id; state = 'ready'; checked = true
  pinMine(rows.length ? rows : [{ user_id: id.uid, sign_pk: b64(id.signPk), box_pk: b64(id.boxPk), created_at: '' }])
  emit()
}

async function publish(id: Identity) {
  const { error } = await supabase.from('user_keys').upsert({ user_id: id.uid, sign_pk: b64(id.signPk), box_pk: b64(id.boxPk) }, { onConflict: 'user_id,sign_pk', ignoreDuplicates: true })
  if (error) throw error
}

function pinMine(rows: KeyRow[]) {
  if (!me) return
  pins[me.uid] = { signs: [...new Set([...(pins[me.uid]?.signs ?? []), ...rows.map((r) => r.sign_pk)])], verified: true }
  local.savePins(pins)
}

/** Nouvelles clés (premier lancement, ou après une réinitialisation du mot de passe) */
export function newKeys(uid: string) { return serial(() => makeKeys(uid)) }
async function makeKeys(uid: string) {
  await ready()
  const id = deriveIdentity(uid, randomEntropy())
  await publish(id)
  await saveBackup(id)
  await local.saveIdentity(id)
  done(id, [])
}

/** Ancien compte à phrase de 12 mots : la phrase doit correspondre à la clé actuelle, puis on sauvegarde */
export async function restore(uid: string, entropy: Uint8Array) {
  await ready()
  const id = deriveIdentity(uid, entropy)
  const { data, error } = await supabase.from('user_keys').select('*').eq('user_id', uid).order('created_at')
  if (error) throw error
  const latest = (data as KeyRow[]).at(-1)
  if (!latest || latest.sign_pk !== b64(id.signPk)) throw new Error('Ce n\'est pas la bonne phrase pour ce compte.')
  await local.saveIdentity(id)
  await saveBackup(id).catch(() => {})
  done(id, data as KeyRow[])
}

/** Déconnexion : on efface les clés de ce téléphone (elles reviennent au prochain login) */
export async function forgetDevice() {
  me = null; pins = {}; kekRoot = null; state = 'loading'; checked = false; epochs.clear(); localKeys.clear(); plainCache.clear(); keyCache.clear()
  await local.clear(); emit()
}

// ---------- Clés publiques des autres (confiance au premier contact) ----------

const keyCache = new Map<string, KeyRow[]>()

export async function fetchKeys(uids: string[], refresh = false) {
  const missing = refresh ? uids : uids.filter((u) => !keyCache.has(u))
  if (missing.length) {
    const { data, error } = await supabase.from('user_keys').select('*').in('user_id', [...new Set(missing)]).order('created_at')
    if (error) throw error
    for (const u of missing) keyCache.set(u, [])
    for (const r of data as KeyRow[]) keyCache.get(r.user_id)!.push(r)
    checkPins(missing)
  }
  return keyCache
}
export const latestKey = (uid: string) => keyCache.get(uid)?.at(-1)

/** Nouvelle clé jamais vue pour un compte déjà connu = alerte, à accepter à la main */
function checkPins(uids: string[]) {
  let dirty = false
  for (const u of uids) {
    const rows = keyCache.get(u) ?? []
    if (!rows.length) continue
    const p = pins[u]
    if (!p) { pins[u] = { signs: rows.map((r) => r.sign_pk) }; dirty = true; continue }
    // Nouvelle clé (nouveau téléphone, mot de passe réinitialisé… ou serveur malveillant) : acceptée sans rien bloquer,
    // mais signalée dans les convs (« la clé de X a changé ») et la vérification du code de sécurité est remise à zéro
    const fresh = rows.filter((r) => !p.signs.includes(r.sign_pk))
    if (fresh.length) {
      pins[u] = { signs: [...p.signs, ...fresh.map((r) => r.sign_pk)], ...(u !== me?.uid ? { changedAt: Date.now(), verified: false } : { verified: p.verified }) }
      dirty = true
    }
  }
  if (dirty) { local.savePins(pins); emit() }
}

export const keyChanged = (uid: string) => !!pins[uid]?.pending?.length
/** Clé changée récemment (moins de 30 jours) et pas encore vue */
export const keyChangedAt = (uid: string) => { const t = pins[uid]?.changedAt; return t && Date.now() - t < 30 * 86400e3 ? t : null }
export function dismissKeyChange(uid: string) {
  const p = pins[uid]
  if (!p?.changedAt) return
  pins[uid] = { ...p, changedAt: undefined }
  local.savePins(pins); emit()
}
/** Code de sécurité de la clé actuelle d'un compte (à comparer de vive voix avec celui affiché sur son téléphone) */
export async function safetyCodeOf(uid: string) {
  await meReady()
  if (uid === me?.uid && me) return safetyCode(b64(me.signPk), b64(me.boxPk))
  const k = (await fetchKeys([uid])).get(uid)?.at(-1)
  return k ? safetyCode(k.sign_pk, k.box_pk) : null
}
export const isVerified = (uid: string) => !!pins[uid]?.verified
const trusted = (uid: string, signPk: string) => !!pins[uid]?.signs.includes(signPk)
export const isTrustedKey = trusted

export function acceptKey(uid: string) {
  const p = pins[uid]
  if (!p?.pending) return
  pins[uid] = { signs: [...p.signs, ...p.pending.map((r) => r.sign_pk)] }
  local.savePins(pins); plainCache.clear(); emit()
}
export function setVerified(uid: string, verified: boolean) {
  pins[uid] = { ...(pins[uid] ?? { signs: [] }), verified }
  local.savePins(pins); emit()
}

// ---------- Clés de conversation ----------

type Epoch = { key: Uint8Array; row: EpochRow }
const epochs = new Map<string, Epoch>()  // `${conv}:${epoch}`
const ek = (conv: string, epoch: number) => `${conv}:${epoch}`

async function loadEpochs(convs: string[]) {
  await meReady()
  if (!me || !convs.length) return []
  const { data, error } = await supabase.from('conv_epochs').select('*').in('conversation_id', [...new Set(convs)]).order('epoch')
  if (error) throw error
  const rows = data as EpochRow[]
  // epochs d'avant mon arrivée : clés partagées par des membres (réglage « historique » du groupe).
  // Plusieurs copies possibles (une par membre) : on garde la première qui déchiffre vraiment un message de l'epoch.
  let shares: Map<string, { pk: string; k: string }[]> | null = null
  for (const r of rows) {
    if (epochs.has(ek(r.conversation_id, r.epoch)) || !epochSigOk(r)) continue
    let key = openEpoch(me, r)
    if (!key) {
      if (!shares) {
        const { data: sh } = await supabase.from('conv_key_shares').select('conversation_id, epoch, pk, k')
          .in('conversation_id', [...new Set(convs)]).eq('user_id', me.uid).order('created_at')
        shares = new Map()
        for (const x of (sh ?? []) as { conversation_id: string; epoch: number; pk: string; k: string }[]) {
          const k = ek(x.conversation_id, x.epoch)
          shares.set(k, [...(shares.get(k) ?? []), x])
        }
      }
      key = await pickShared(me, r, shares.get(ek(r.conversation_id, r.epoch)) ?? [])
    }
    if (!key) continue
    epochs.set(ek(r.conversation_id, r.epoch), { key, row: r })
    local.saveEpochKey(r.conversation_id, r.epoch, key)  // pour les notifications et le hors-ligne
  }
  return rows
}

/** Clé d'epoch reçue d'un autre membre : vérifiée sur un vrai message de l'epoch (une fausse clé ne déchiffre rien) */
async function pickShared(id: Identity, r: EpochRow, list: { pk: string; k: string }[]) {
  const keys = list.map((s) => openSharedKey(id, s)).filter((k): k is Uint8Array => !!k)
  if (keys.length <= 1) return keys[0] ?? null
  const { data } = await supabase.from('messages').select('client_id, ciphertext')
    .eq('conversation_id', r.conversation_id).eq('epoch', r.epoch).not('ciphertext', 'is', null).limit(1)
  const sample = (data ?? [])[0] as { client_id: string; ciphertext: string } | undefined
  if (!sample) return keys[0]  // aucun message dans cette epoch : rien à lire de toute façon
  return keys.find((k) => openMessage(k, r.conversation_id, r.epoch, sample.client_id, sample.ciphertext)) ?? null
}

/** Groupe avec « historique pour les nouveaux » : je scelle les clés que j'ai pour les membres qui ne les ont pas.
 *  Appelé à l'ouverture du chat et après un ajout ; une seule fois à la fois par conv. */
const sharing = new Set<string>()
export async function shareHistory(conv: string) {
  await meReady()
  if (!me || sharing.has(conv) || !navigator.onLine) return
  sharing.add(conv)
  try {
    const [{ data: mem }, rows, { data: done }] = await Promise.all([
      supabase.from('members').select('user_id').eq('conversation_id', conv),
      loadEpochs([conv]),
      supabase.from('conv_key_shares').select('epoch, user_id, created_by').eq('conversation_id', conv),
    ])
    const uids = ((mem ?? []) as { user_id: string }[]).map((m) => m.user_id).filter((u) => u !== me!.uid)
    // je partage si je ne l'ai pas déjà fait et s'il y a moins de 3 copies (une fausse copie ne bloque plus personne)
    const count = new Map<string, number>()
    const mine = new Set<string>()
    for (const s of (done ?? []) as { epoch: number; user_id: string; created_by: string }[]) {
      const k = `${s.epoch}:${s.user_id}`
      count.set(k, (count.get(k) ?? 0) + 1)
      if (s.created_by === me!.uid) mine.add(k)
    }
    const has = { has: (k: string) => mine.has(k) || (count.get(k) ?? 0) >= 3 }
    await fetchKeys(uids)
    const out: { conversation_id: string; epoch: number; user_id: string; pk: string; k: string }[] = []
    for (const r of rows) {
      const key = epochs.get(ek(conv, r.epoch))?.key
      if (!key) continue
      for (const u of uids) {
        const pk = latestKey(u)?.box_pk
        if (!pk || r.keys[u] || has.has(`${r.epoch}:${u}`)) continue
        out.push({ conversation_id: conv, epoch: r.epoch, user_id: u, pk, k: sealKeyFor(key, pk) })
      }
    }
    if (out.length) await supabase.from('conv_key_shares').upsert(out, { onConflict: 'conversation_id,epoch,user_id,created_by', ignoreDuplicates: true })
  } catch { /* on réessaiera à la prochaine ouverture */ } finally { sharing.delete(conv) }
}

export class KeyChangedError extends Error {
  uids: string[]
  constructor(uids: string[]) { super('La clé de sécurité d\'un membre a changé : vérifie-la dans les réglages de la conversation avant d\'écrire.'); this.uids = uids }
}

/** Clé d'envoi à jour pour la conv ; en crée une nouvelle si les membres (ou leurs clés) ont changé */
async function sendEpoch(conv: string): Promise<{ epoch: number; key: Uint8Array }> {
  await meReady()
  if (!me) throw new Error('Chiffrement pas encore activé sur cet appareil.')
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: mem, error } = await supabase.from('members').select('user_id').eq('conversation_id', conv)
    if (error) throw error
    const uids = (mem as { user_id: string }[]).map((m) => m.user_id)
    await fetchKeys(uids, true)
    const want: Record<string, string> = {}
    for (const u of uids) { const k = latestKey(u); if (k) want[u] = k.box_pk }
    if (!want[me.uid]) throw new Error('Ta clé n\'est pas publiée.')

    const rows = await loadEpochs([conv])
    const last = rows.at(-1)
    const cur = last && epochs.get(ek(conv, last.epoch))
    const same = (keys: EpochRow['keys']) => Object.keys(keys).length === Object.keys(want).length && Object.entries(want).every(([u, pk]) => keys[u]?.pk === pk)
    // On réutilise la dernière clé seulement si elle est signée par une clé de confiance et couvre exactement les membres actuels
    if (cur && trusted(cur.row.created_by, cur.row.signer_pk) && same(cur.row.keys)) return { epoch: cur.row.epoch, key: cur.key }

    const next = (last?.epoch ?? 0) + 1
    const { row, key } = makeEpoch(me, conv, next, want)
    const { error: insErr } = await supabase.from('conv_epochs').insert(row)
    if (!insErr) {
      epochs.set(ek(conv, next), { key, row }); local.saveEpochKey(conv, next, key)
      return { epoch: next, key }
    }
    if (insErr.code !== '23505') throw insErr  // 23505 : quelqu'un d'autre a créé cette epoch en même temps, on recommence
  }
  throw new Error('Impossible de préparer la clé de la conversation, réessaie.')
}

export async function encryptMessage(p: { conversation_id: string; client_id: string; content: string; mentions: string[]; mention_all: boolean; photo?: PhotoRef; file?: FileRef; reply?: ReplyRef; debts?: DebtRef; todo?: TodoRef; part?: PartRef }) {
  if (p.content.length > MAX_TEXT) throw new Error(`Message trop long (${MAX_TEXT} caractères max).`)
  await ready()
  const { epoch, key } = await sendEpoch(p.conversation_id)
  // Mon propre message : déjà connu en clair, pas besoin de le déchiffrer à son retour (pas de « Déchiffrement… » qui clignote)
  plainCache.set(cacheKey({ conversation_id: p.conversation_id, client_id: p.client_id, epoch, author_id: null, content: null }),
    { status: 'ok', text: p.content, mentions: p.mentions, mention_all: p.mention_all, photo: p.photo, file: p.file, reply: p.reply, debts: p.debts, todo: p.todo, part: p.part })
  return { epoch, ciphertext: sealMessage(me!, key, p.conversation_id, epoch, p.client_id, { t: p.content, m: p.mentions, a: p.mention_all, ...(p.photo ? { p: p.photo } : {}), ...(p.file ? { f: p.file } : {}), ...(p.reply ? { r: p.reply } : {}), ...(p.debts ? { d: p.debts } : {}), ...(p.todo ? { l: p.todo } : {}), ...(p.part ? { s: p.part } : {}) }) }
}

// ---------- Déchiffrement ----------

/** ok : chiffré et signé par une clé de confiance · unverified : signature valide mais clé non confirmée
 *  legacy : ancien message en clair · locked : clé indisponible · invalid : altéré ou signature fausse */
/** expired : photo / vidéo effacée par la durée de vie des médias de la conv (media-ttl.sql) */
export type Plain = { status: 'ok' | 'unverified' | 'legacy' | 'locked' | 'invalid'; text: string; mentions: string[]; mention_all: boolean; photo?: PhotoRef; file?: FileRef; reply?: ReplyRef; debts?: DebtRef; todo?: TodoRef; part?: PartRef; expired?: boolean }
export type CipherRow = {
  conversation_id: string; author_id: string | null; content: string | null
  ciphertext?: string | null; epoch?: number | null; client_id?: string | null; mentions?: string[]; mention_all?: boolean
  media_expired_at?: string | null
}

const plainCache = new Map<string, Plain>()
const cacheKey = (r: CipherRow) => `${r.conversation_id}:${r.client_id}:${r.epoch}`

export function cachedPlain(r: CipherRow): Plain | undefined {
  if (!r.ciphertext) return { status: 'legacy', text: r.content ?? '', mentions: r.mentions ?? [], mention_all: !!r.mention_all }
  return plainCache.get(cacheKey(r))
}

// Clés d'epoch lues sur le téléphone (IndexedDB) : gardées en mémoire, une seule lecture par clé et par session
const localKeys = new Map<string, Uint8Array>()
async function keyFor(conv: string, epoch: number) {
  const k = ek(conv, epoch)
  const hit = epochs.get(k)?.key ?? localKeys.get(k)
  if (hit) return hit
  const key = await local.epochKey(conv, epoch)
  if (key) localKeys.set(k, key)
  return key
}

export async function decryptRows(rows: CipherRow[]) {
  await meReady()
  const todo = rows.filter((r) => r.ciphertext && !plainCache.has(cacheKey(r)))
  if (!todo.length || !me) return
  // Clés manquantes : un seul aller-retour pour toutes les convs concernées
  const found = await Promise.all(todo.map((r) => keyFor(r.conversation_id, r.epoch!)))
  const missing = todo.filter((_, i) => !found[i]).map((r) => r.conversation_id)
  if (missing.length && navigator.onLine) await loadEpochs(missing).catch(() => {})
  // Signature déjà vérifiable avec les clés connues sur le téléphone : pas d'aller-retour réseau avant l'affichage.
  // Les auteurs sans clé connue sont chargés d'abord (un seul aller-retour), les autres rafraîchis en arrière-plan.
  const authors = [...new Set(todo.map((r) => r.author_id).filter(Boolean) as string[])]
  const unknown = authors.filter((a) => !keyCache.has(a) && !pins[a]?.signs.length)
  if (navigator.onLine) {
    if (unknown.length) await fetchKeys(unknown).catch(() => {})
    const later = authors.filter((a) => !keyCache.has(a))
    if (later.length) fetchKeys(later).catch(() => {})
  }
  const stale = await decryptNow(todo, true)
  // signature qui ne correspond à aucune clé du téléphone (nouvelle clé) : on charge ses clés et on réessaie
  if (stale.size) {
    await fetchKeys([...stale], true).catch(() => {})
    await decryptNow(todo.filter((r) => !plainCache.has(cacheKey(r))), false)
  }
}

/** Déchiffre et vérifie. 1er passage (`early`) : un auteur dont les clés du serveur ne sont pas encore chargées
 *  et dont la signature ne correspond à aucune clé du téléphone est mis de côté (renvoyé) au lieu d'être jugé. */
async function decryptNow(todo: CipherRow[], early: boolean) {
  const stale = new Set<string>()
  for (const r of todo) {
    const key = await keyFor(r.conversation_id, r.epoch!)
    const fail = (status: Plain['status']): Plain => ({ status, text: '', mentions: [], mention_all: false })
    if (!key) { if (navigator.onLine) plainCache.set(cacheKey(r), fail('locked')); continue }
    const opened = openMessage(key, r.conversation_id, r.epoch!, r.client_id!, r.ciphertext!)
    if (!opened || (r.author_id && opened.body.u !== r.author_id)) { plainCache.set(cacheKey(r), fail('invalid')); continue }
    const author = opened.body.u
    const known = keyCache.get(author) ?? []
    const signer = known.find((k) => sigOk(opened.sig, opened.signed, k.sign_pk))
      ?? pins[author]?.signs.map((s) => ({ sign_pk: s })).find((k) => sigOk(opened.sig, opened.signed, k.sign_pk))
    if (!signer && early && !keyCache.has(author) && navigator.onLine) { stale.add(author); continue }
    if (!signer && (known.length || !navigator.onLine)) {
      if (known.length) plainCache.set(cacheKey(r), fail('invalid'))
      continue
    }
    const status = signer && trusted(author, signer.sign_pk) ? 'ok' : 'unverified'
    plainCache.set(cacheKey(r), { status, text: opened.body.t, mentions: opened.body.m, mention_all: opened.body.a, photo: opened.body.p, file: opened.body.f, reply: opened.body.r, debts: opened.body.d, todo: opened.body.l, part: opened.body.s })
  }
  return stale
}

/** Version déchiffrée des messages ; se met à jour au fur et à mesure */
export function useDecrypted(rows: CipherRow[]) {
  const [, force] = useState(0)
  useSyncExternalStore(subscribe, () => version)
  useEffect(() => {
    let alive = true
    decryptRows(rows).then(() => { if (alive) force((n) => n + 1) }).catch(() => {})
    return () => { alive = false }
  }, [rows])
  return (r: CipherRow) => withExpiry(r, cachedPlain(r))
}

// Photo / vidéo expirée : le fichier n'existe plus, on retire la référence (même objet à chaque rendu)
const expiredPlain = new WeakMap<Plain, Plain>()
function withExpiry(r: CipherRow, p: Plain | undefined) {
  if (!p || !r.media_expired_at || !p.photo) return p
  let x = expiredPlain.get(p)
  if (!x) { x = { ...p, photo: undefined, expired: true }; expiredPlain.set(p, x) }
  return x
}
