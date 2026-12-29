/**
 * Chiffrement de bout en bout : primitives libsodium (auditées), sans dépendance à Supabase
 * (ce fichier est aussi utilisé par le service worker pour déchiffrer les notifications).
 *
 * - Secret du compte : 128 bits d'aléa, sauvegardé sur le serveur chiffré par une clé tirée du mot de passe
 *   (Argon2id). Le serveur ne reçoit jamais le mot de passe : seulement une autre moitié du calcul (voir passwordKeys).
 * - (Ancien mode) phrase de récupération : 12 mots BIP39 (liste française) codant ce même secret.
 * - Clés du compte dérivées de la phrase : X25519 (réception des clés de conv) + Ed25519 (signature).
 * - Clé de conversation (« epoch ») : 32 octets aléatoires, scellée pour chaque membre (crypto_box_seal).
 * - Message : XChaCha20-Poly1305 avec la clé de l'epoch, signé Ed25519 par son auteur.
 */
import type { PartRef } from '../longText'
import type Sodium from 'libsodium-wrappers-sumo'
import { loadSodium } from './sodiumLoader'
import { generateMnemonic, entropyToMnemonic, mnemonicToEntropy } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/french.js'
import { createStore, get, set, del, clear } from 'idb-keyval'

// libsodium (≈ 530 Ko) est chargé à part, après le 1er affichage : l'accueil s'ouvre sans l'attendre.
// Toute fonction de ce fichier qui s'en sert doit être appelée après `await ready()`.
let sodium: typeof Sodium
let loading: Promise<void> | null = null
export const ready = () => loading ??= loadSodium()
  .then(async (s) => { await s.ready; sodium = s })
  .catch((e) => { loading = null; throw e })  // fichier pas encore téléchargé (réseau coupé) : on retentera
export const b64 = (u: Uint8Array) => sodium.to_base64(u)
export const unb64 = (s: string) => sodium.from_base64(s)
const utf8 = (s: string) => sodium.from_string(s)

// ---------- Phrase de récupération ----------

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const byStripped = new Map(wordlist.map((w) => [strip(w), w]))
const byPrefix = new Map(wordlist.map((w) => [strip(w).slice(0, 4), w]))

export const newEntropy = () => mnemonicToEntropy(generateMnemonic(wordlist, 128), wordlist)
export const phraseOf = (entropy: Uint8Array) => entropyToMnemonic(entropy, wordlist).split(' ')

/** Lit une phrase saisie à la main : accents, majuscules et ponctuation facultatifs, 4 premières lettres suffisent */
export function parsePhrase(input: string): { entropy?: Uint8Array; error?: string } {
  const raw = strip(input).split(/[^a-z]+/).filter(Boolean)
  if (raw.length !== 12) return { error: `Il faut 12 mots (${raw.length} saisis).` }
  const words: string[] = []
  for (const [i, r] of raw.entries()) {
    const w = byStripped.get(r) ?? (r.length >= 4 ? byPrefix.get(r.slice(0, 4)) : undefined)
    if (!w) return { error: `Mot n° ${i + 1} inconnu : « ${r} ».` }
    words.push(w)
  }
  try { return { entropy: mnemonicToEntropy(words.join(' '), wordlist) } }
  catch { return { error: 'Phrase invalide : vérifie l\'ordre et l\'orthographe des mots.' } }
}

// ---------- Mot de passe ----------

/**
 * Un seul calcul Argon2id (lent exprès) donne 64 octets :
 * - les 32 premiers deviennent le « mot de passe » envoyé à Supabase (le vrai n'en sort jamais) ;
 * - les 32 suivants servent de base à la clé qui déverrouille la sauvegarde des clés.
 * Le serveur ne connaît que la première moitié : pour lire la sauvegarde, il devrait retrouver le mot de passe.
 */
export function passwordKeys(password: string) {
  const out = sodium.crypto_pwhash(64, utf8(password), sodium.crypto_generichash(16, utf8('LePtiGrp-password-v1'), null),
    3, 64 * 1024 * 1024, sodium.crypto_pwhash_ALG_ARGON2ID13)
  return { authPassword: b64(out.slice(0, 32)), kekRoot: out.slice(32) }
}

export type Backup = { salt: string; nonce: string; box: string }
const kekOf = (kekRoot: Uint8Array, salt: Uint8Array) => sodium.crypto_generichash(32, salt, kekRoot)

/** Chiffre le secret du compte pour la sauvegarde serveur */
export function sealBackup(entropy: Uint8Array, kekRoot: Uint8Array): Backup {
  const salt = sodium.randombytes_buf(16)
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES)
  return { salt: b64(salt), nonce: b64(nonce), box: b64(sodium.crypto_secretbox_easy(entropy, nonce, kekOf(kekRoot, salt))) }
}
export function openBackup(b: Backup, kekRoot: Uint8Array): Uint8Array | null {
  try { return sodium.crypto_secretbox_open_easy(unb64(b.box), unb64(b.nonce), kekOf(kekRoot, unb64(b.salt))) } catch { return null }
}
export const randomEntropy = () => sodium.randombytes_buf(16)

// ---------- Clés du compte ----------

export type Identity = { uid: string; entropy: Uint8Array; signPk: Uint8Array; signSk: Uint8Array; boxPk: Uint8Array; boxSk: Uint8Array }

export function deriveIdentity(uid: string, entropy: Uint8Array): Identity {
  const master = sodium.crypto_generichash(32, entropy, utf8('LePtiGrp e2ee v1'))
  const sign = sodium.crypto_sign_seed_keypair(sodium.crypto_kdf_derive_from_key(32, 1, 'LPGsign1', master))
  const box = sodium.crypto_box_seed_keypair(sodium.crypto_kdf_derive_from_key(32, 2, 'LPGboxk1', master))
  return { uid, entropy, signPk: sign.publicKey, signSk: sign.privateKey, boxPk: box.publicKey, boxSk: box.privateKey }
}

/** Code de sécurité d'un compte (6 groupes de 5 chiffres), à comparer de vive voix ou en face à face */
export function safetyCode(signPk: string, boxPk: string) {
  const h = sodium.crypto_generichash(30, utf8(`LPG-code-v1|${signPk}|${boxPk}`), null)
  const groups: string[] = []
  for (let i = 0; i < 30; i += 5) {
    let n = 0
    for (let j = 0; j < 5; j++) n = n * 256 + h[i + j]
    groups.push(String(n % 100000).padStart(5, '0'))
  }
  return groups.join(' ')
}

// ---------- Clés de conversation ----------

export type EpochKeys = Record<string, { pk: string; k: string }>
export type EpochRow = { conversation_id: string; epoch: number; created_by: string; signer_pk: string; keys: EpochKeys; sig: string }

const epochText = (r: Omit<EpochRow, 'sig'>) =>
  `LPG-epoch-v1|${r.conversation_id}|${r.epoch}|${r.created_by}|${r.signer_pk}|` +
  Object.keys(r.keys).sort().map((u) => `${u}:${r.keys[u].pk}:${r.keys[u].k}`).join(',')

export function makeEpoch(me: Identity, conv: string, epoch: number, members: Record<string, string>): { row: EpochRow; key: Uint8Array } {
  const key = sodium.randombytes_buf(32)
  const keys: EpochKeys = {}
  for (const [uid, pk] of Object.entries(members)) keys[uid] = { pk, k: b64(sodium.crypto_box_seal(key, unb64(pk))) }
  const base = { conversation_id: conv, epoch, created_by: me.uid, signer_pk: b64(me.signPk), keys }
  return { row: { ...base, sig: b64(sodium.crypto_sign_detached(utf8(epochText(base)), me.signSk)) }, key }
}

/** Signature de l'epoch valide (par la clé annoncée) ? */
export function epochSigOk(r: EpochRow) {
  try { return sodium.crypto_sign_verify_detached(unb64(r.sig), utf8(epochText(r)), unb64(r.signer_pk)) } catch { return false }
}

/** Historique pour un nouveau membre : clé d'une epoch scellée pour sa clé publique (et ouverture par lui) */
export function sealKeyFor(key: Uint8Array, pk: string) { return b64(sodium.crypto_box_seal(key, unb64(pk))) }
export function openSharedKey(me: Identity, s: { pk: string; k: string }): Uint8Array | null {
  if (s.pk !== b64(me.boxPk)) return null
  try { return sodium.crypto_box_seal_open(unb64(s.k), me.boxPk, me.boxSk) } catch { return null }
}

/** Petit texte (IBAN) scellé pour une clé publique et signé par moi : le destinataire sait qui l'a mis */
export function sealNote(me: Identity, pk: string, context: string, text: string) {
  const s = b64(sodium.crypto_sign_detached(utf8(`${context}|${text}`), me.signSk))
  return b64(sodium.crypto_box_seal(utf8(JSON.stringify({ t: text, s })), unb64(pk)))
}
export function openNote(me: Identity, box: string): { t: string; s: string } | null {
  try {
    const o = JSON.parse(sodium.to_string(sodium.crypto_box_seal_open(unb64(box), me.boxPk, me.boxSk)))
    return typeof o?.t === 'string' && typeof o?.s === 'string' ? o : null
  } catch { return null }
}

export function openEpoch(me: Identity, r: EpochRow): Uint8Array | null {
  const mine = r.keys[me.uid]
  if (!mine || mine.pk !== b64(me.boxPk)) return null
  try { return sodium.crypto_box_seal_open(unb64(mine.k), me.boxPk, me.boxSk) } catch { return null }
}

// ---------- Messages ----------

/** Photo jointe : chemin du fichier chiffré dans Storage, sa clé (32 octets, base64), taille, miniature floue */
export type PhotoRef = { path: string; k: string; w: number; h: number; th: string
  /** vidéo : type (video/mp4…), durée en secondes, taille en octets ; po = petite image d'aperçu (≈ 8 Ko) */
  v?: { m: string; d: number; s: number }; po?: string
  /** photo en WebP (absent = JPEG) */
  t?: 'webp' }
/** Fichier joint (PDF, billet…) : chemin chiffré dans Storage, clé, nom, type vérifié, taille */
export type FileRef = { path: string; k: string; n: string; m: string; s: number
  /** message vocal : durée en secondes, forme du son (1 chiffre hexadécimal par barre) */
  a?: VoiceInfo }
export type VoiceInfo = { d: number; w: string }
/** r : réponse à un message (client_id, auteur, extrait) */
export type ReplyRef = { c: string; a: string | null; x: string }
/** d : état de Comptes (l = id, n = nom, t = remboursements : f doit c centimes à to ; fn / tn = noms à l'envoi) */
export type DebtRef = { l: string; n: string; t: { f: string; fn: string; to: string; tn: string; c: number }[] }
/** l : rappel d'un pense-bête (l = id, n = nom, i = éléments pas encore pris avec la quantité qui manque, r = nombre d'autres non listés) */
export type TodoRef = { l: string; n: string; i: { x: string; q: string }[]; r: number }
/** s : morceau d'un message trop long, séparé à l'envoi (ignoré par les anciennes versions, qui affichent le texte) */
export type Body = { u: string; t: string; m: string[]; a: boolean; p?: PhotoRef; f?: FileRef; r?: ReplyRef; d?: DebtRef; l?: TodoRef; s?: PartRef }

/** Contenu venu d'un autre téléphone : on ne garde que ce qui a la bonne forme */
export function readVoice(f: FileRef): VoiceInfo | undefined {
  const a = f.a
  if (!a || !/^audio\/(mp4|webm|ogg)$/.test(f.m) || !Number.isFinite(a.d) || a.d <= 0 || typeof a.w !== 'string') return undefined
  return { d: Math.min(a.d, 3600), w: /^[0-9a-f]{1,80}$/.test(a.w) ? a.w : '1' }
}
/** Photo / vidéo : aperçus = images incluses seulement, tailles et type vérifiés (une valeur tordue ferait planter le chat de tous) */
function readPhoto(p: PhotoRef | undefined): PhotoRef | undefined {
  if (!p || typeof p.path !== 'string' || typeof p.k !== 'string') return undefined
  const img = (s: unknown) => (typeof s === 'string' && s.startsWith('data:image/') ? s : undefined)
  const n = (x: unknown, or = 0) => { const v = Number(x); return Number.isFinite(v) && v > 0 ? v : or }
  const po = img(p.po)
  return { path: p.path, k: p.k, w: n(p.w, 1), h: n(p.h, 1), th: img(p.th) ?? '',
    ...(p.v && typeof p.v === 'object' ? { v: { m: String(p.v.m), d: n(p.v.d), s: n(p.v.s) } } : {}),
    ...(po ? { po } : {}), ...(p.t === 'webp' ? { t: 'webp' as const } : {}) }
}
function readPart(s: PartRef | undefined): PartRef | undefined {
  if (!s || typeof s.g !== 'string' || !Number.isInteger(s.i) || !Number.isInteger(s.n) || s.i < 1 || s.n < 2 || s.i > s.n || s.n > 999) return undefined
  return { g: s.g, i: s.i, n: s.n, ...(typeof s.x === 'string' ? { x: s.x.slice(0, 200) } : {}) }
}
function readDebts(d: DebtRef | undefined): DebtRef | undefined {
  if (!d || typeof d.l !== 'string' || !/^[0-9a-f-]{36}$/i.test(d.l) || typeof d.n !== 'string' || !Array.isArray(d.t)) return undefined
  const t = d.t.filter((x) => x && [x.f, x.fn, x.to, x.tn].every((v) => typeof v === 'string') && Number.isInteger(x.c) && x.c > 0)
    .slice(0, 100).map((x) => ({ f: x.f, fn: x.fn.slice(0, 60), to: x.to, tn: x.tn.slice(0, 60), c: x.c }))
  return t.length ? { l: d.l, n: d.n.slice(0, 120), t } : undefined
}
function readTodo(d: TodoRef | undefined): TodoRef | undefined {
  if (!d || typeof d.l !== 'string' || !/^[0-9a-f-]{36}$/i.test(d.l) || typeof d.n !== 'string' || !Array.isArray(d.i)) return undefined
  const i = d.i.filter((x) => x && typeof x.x === 'string' && typeof x.q === 'string').slice(0, 30).map((x) => ({ x: x.x.slice(0, 80), q: x.q.slice(0, 30) }))
  return i.length ? { l: d.l, n: d.n.slice(0, 120), i, r: Number.isInteger(d.r) && d.r > 0 ? d.r : 0 } : undefined
}

// ---------- Fichiers (photos) ----------

/** Chiffre un fichier avec une clé aléatoire qui lui est propre (elle voyage dans le message, lui-même chiffré) */
export function sealFile(data: Uint8Array) {
  const key = sodium.randombytes_buf(32)
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES)
  const ct = sodium.crypto_secretbox_easy(data, nonce, key)
  const out = new Uint8Array(nonce.length + ct.length)
  out.set(nonce); out.set(ct, nonce.length)
  return { key: b64(key), data: out }
}
export function openFile(data: Uint8Array, key: string): Uint8Array | null {
  const n = sodium.crypto_secretbox_NONCEBYTES
  try { return sodium.crypto_secretbox_open_easy(data.slice(n), data.slice(0, n), unb64(key)) } catch { return null }
}
type Sealed = { b: string; s: string }
const msgAd = (conv: string, epoch: number, clientId: string) => `LPG-msg-v1|${conv}|${epoch}|${clientId}`

export function sealMessage(me: Identity, key: Uint8Array, conv: string, epoch: number, clientId: string, body: Omit<Body, 'u'>) {
  const ad = msgAd(conv, epoch, clientId)
  const b = JSON.stringify({ ...body, u: me.uid } satisfies Body)
  const s = b64(sodium.crypto_sign_detached(utf8(`${ad}|${b}`), me.signSk))
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES)
  const ct = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(utf8(JSON.stringify({ b, s } satisfies Sealed)), utf8(ad), null, nonce, key)
  const out = new Uint8Array(nonce.length + ct.length)
  out.set(nonce); out.set(ct, nonce.length)
  return b64(out)
}

/** Déchiffre ; null si la clé ne correspond pas ou si le message a été modifié */
export function openMessage(key: Uint8Array, conv: string, epoch: number, clientId: string, ciphertext: string): { body: Body; sig: string; signed: string } | null {
  try {
    const raw = unb64(ciphertext)
    const n = sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES
    const ad = msgAd(conv, epoch, clientId)
    const pt = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, raw.slice(n), utf8(ad), raw.slice(0, n), key)
    const { b, s } = JSON.parse(sodium.to_string(pt)) as Sealed
    const body = JSON.parse(b) as Body
    if (typeof body.t !== 'string' || typeof body.u !== 'string') return null
    const p = readPhoto(body.p)
    const voice = body.f && typeof body.f.m === 'string' ? readVoice(body.f) : undefined
    const f = body.f && typeof body.f.path === 'string' && typeof body.f.k === 'string' && typeof body.f.n === 'string' && typeof body.f.m === 'string'
      ? { path: body.f.path, k: body.f.k, n: body.f.n.slice(0, 120), m: body.f.m, s: Number(body.f.s) || 0, ...(voice ? { a: voice } : {}) } : undefined
    const r = body.r && typeof body.r.c === 'string' && typeof body.r.x === 'string' ? { c: body.r.c, a: typeof body.r.a === 'string' ? body.r.a : null, x: body.r.x.slice(0, 200) } : undefined
    return { body: { ...body, m: Array.isArray(body.m) ? body.m : [], a: !!body.a, p, f, r, d: readDebts(body.d), l: readTodo(body.l), s: readPart(body.s) }, sig: s, signed: `${ad}|${b}` }
  } catch { return null }
}

export function sigOk(sig: string, signed: string, signPk: string) {
  try { return sodium.crypto_sign_verify_detached(unb64(sig), utf8(signed), unb64(signPk)) } catch { return false }
}

// ---------- Notifications (service worker) ----------

/** Message chiffré joint à une notif. k : clé de l'epoch scellée pour moi (absente du téléphone tant que l'appli n'a pas
 *  été ouverte depuis un changement de membres ou de clés) · s : clés de signature publiées par l'auteur */
export type PushCipher = { c: string; e: number; id: string; ct: string; a: string; prefix: string; k?: string; s?: string[] }

/** Déchiffre le message d'une notif, ou dit pourquoi c'est impossible. Même confiance que l'appli (fetchKeys / checkPins) :
 *  une clé de signature publiée par le serveur est acceptée. Rien n'est enregistré ici : l'appli, à son ouverture,
 *  fait ses propres vérifications et signale toujours un changement de clé. */
export function openPush(x: PushCipher, stored: Uint8Array | undefined, me: Identity | null, signs: string[]): { body: Body; pinned: boolean } | { why: string } {
  const read = (key: Uint8Array | null | undefined) => (key ? openMessage(key, x.c, x.e, x.id, x.ct) : null)
  let m = read(stored)
  if (!m && x.k && me) {
    try { m = read(sodium.crypto_box_seal_open(unb64(x.k), me.boxPk, me.boxSk)) } catch { /* scellée pour une autre clé que la mienne */ }
  }
  if (!m) return { why: stored || (x.k && me) ? 'message indéchiffrable' : me ? 'clé de la conv absente' : 'chiffrement pas activé sur ce téléphone' }
  const { body, sig, signed } = m
  const pinned = body.u === x.a && signs.some((k) => sigOk(sig, signed, k))
  if (body.u !== x.a || !(pinned || (x.s ?? []).some((k) => sigOk(sig, signed, k)))) return { why: 'signature non reconnue' }
  return { body, pinned }
}

/** Chiffre et signe une réponse écrite dans la notif. Clé : celle du téléphone, sinon celle reçue avec la notif (k), que
 *  l'appelant ne donne que si le message était signé par une clé déjà connue du téléphone (openPush : pinned) — le
 *  serveur ne peut donc pas glisser une clé à lui. null = impossible ici, l'appli enverra la réponse à son ouverture. */
export function sealReply(me: Identity, stored: Uint8Array | undefined, k: string | undefined, conv: string, epoch: number, clientId: string, text: string): string | null {
  let key = stored
  if (!key && k) try { key = sodium.crypto_box_seal_open(unb64(k), me.boxPk, me.boxSk) } catch { /* scellée pour une autre clé */ }
  return key ? sealMessage(me, key, conv, epoch, clientId, { t: text, m: [], a: false }) : null
}

// ---------- Stockage local (IndexedDB, partagé avec le service worker) ----------

/** Clés publiques déjà vues pour chaque compte (confiance au premier contact) */
/** changedAt : nouvelle clé arrivée pour un compte déjà connu (affiche « la clé de X a changé » jusqu'à ce qu'on l'ait vue) */
export type Pin = { signs: string[]; pending?: { sign_pk: string; box_pk: string }[]; verified?: boolean; changedAt?: number }
export type Pins = Record<string, Pin>

const store = createStore('lpg-e2ee', 'kv')
export const local = {
  identity: async () => {
    const v = await get<{ uid: string; entropy: Uint8Array }>('ident', store)
    return v ? deriveIdentity(v.uid, v.entropy) : null
  },
  /** Compte dont la clé est sur ce téléphone, sans calcul (lisible avant le chargement de libsodium) */
  identityUid: async () => (await get<{ uid: string }>('ident', store))?.uid ?? null,
  saveIdentity: (id: Identity) => set('ident', { uid: id.uid, entropy: id.entropy }, store),
  pins: async () => (await get<Pins>('pins', store)) ?? {},
  savePins: (p: Pins) => set('pins', p, store),
  epochKey: (conv: string, epoch: number) => get<Uint8Array>(`ek:${conv}:${epoch}`, store),
  saveEpochKey: (conv: string, epoch: number, key: Uint8Array) => set(`ek:${conv}:${epoch}`, key, store),
  forgetIdentity: () => del('ident', store),
  clear: () => clear(store),
}
