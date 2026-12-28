import { beforeAll, describe, expect, it } from 'vitest'
import {
  ready, b64, deriveIdentity, randomEntropy, makeEpoch, epochSigOk, openEpoch, sealMessage, openMessage, sigOk,
  sealKeyFor, openSharedKey, safetyCode, passwordKeys, sealBackup, openBackup, sealFile, openFile, openPush, sealReply, type Identity,
} from './core'

let alice: Identity, bob: Identity, eve: Identity
beforeAll(async () => {
  await ready()
  alice = deriveIdentity('alice', randomEntropy())
  bob = deriveIdentity('bob', randomEntropy())
  eve = deriveIdentity('eve', randomEntropy())
})
const members = () => ({ alice: b64(alice.boxPk), bob: b64(bob.boxPk) })

describe('clés de conversation (epochs)', () => {
  it('chaque membre ouvre la même clé, pas les autres', () => {
    const { row, key } = makeEpoch(alice, 'conv', 1, members())
    expect(epochSigOk(row)).toBe(true)
    expect(openEpoch(bob, row)).toEqual(key)
    expect(openEpoch(eve, row)).toBeNull()
  })
  it('une epoch modifiée (membre ajouté en douce) n’est plus valide', () => {
    const { row } = makeEpoch(alice, 'conv', 1, members())
    const forged = { ...row, keys: { ...row.keys, eve: { pk: b64(eve.boxPk), k: row.keys.bob.k } } }
    expect(epochSigOk(forged)).toBe(false)
  })
})

describe('messages', () => {
  it('aller-retour chiffrer / déchiffrer, signature de l’auteur', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const ct = sealMessage(alice, key, 'conv', 1, 'cid-1', { t: 'Salut 👋', m: [], a: false })
    const out = openMessage(key, 'conv', 1, 'cid-1', ct)!
    expect(out.body.t).toBe('Salut 👋')
    expect(out.body.u).toBe('alice')
    expect(sigOk(out.sig, out.signed, b64(alice.signPk))).toBe(true)
    expect(sigOk(out.sig, out.signed, b64(eve.signPk))).toBe(false)
  })
  it('déplacé dans une autre conv, epoch ou id : illisible', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const ct = sealMessage(alice, key, 'conv', 1, 'cid-1', { t: 'x', m: [], a: false })
    expect(openMessage(key, 'autre', 1, 'cid-1', ct)).toBeNull()
    expect(openMessage(key, 'conv', 2, 'cid-1', ct)).toBeNull()
    expect(openMessage(key, 'conv', 1, 'cid-2', ct)).toBeNull()
  })
  it('état des comptes : gardé s’il est bien formé, ignoré sinon', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const d = { l: '00000000-0000-4000-8000-000000000001', n: 'Annecy', t: [{ f: 'bob', fn: 'Bob', to: 'alice', tn: 'Alice', c: 2450 }] }
    const open = (x: unknown) => openMessage(key, 'conv', 1, 'c', sealMessage(alice, key, 'conv', 1, 'c', { t: 'x', m: [], a: false, d: x as typeof d }))!.body.d
    expect(open(d)).toEqual(d)
    expect(open({ ...d, l: '../admin' })).toBeUndefined()
    expect(open({ ...d, t: [{ ...d.t[0], c: -5 }] })).toBeUndefined()
  })
  it('rappel d’un pense-bête : gardé s’il est bien formé, ignoré sinon', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const l = { l: '00000000-0000-4000-8000-000000000001', n: 'Raclette', i: [{ x: 'Fromage', q: '2 kg' }], r: 0 }
    const open = (x: unknown) => openMessage(key, 'conv', 1, 'c', sealMessage(alice, key, 'conv', 1, 'c', { t: 'x', m: [], a: false, l: x as typeof l }))!.body.l
    expect(open(l)).toEqual(l)
    expect(open({ ...l, l: '../admin' })).toBeUndefined()
    expect(open({ ...l, i: [{ x: 3 }] })).toBeUndefined()
  })
  it('photo mal formée : jamais de valeur qui ferait planter le chat', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const p = { path: 'conv/c', k: 'cle', w: 800, h: 600, th: 'data:image/webp;base64,AA', v: { m: 'video/mp4', d: 3, s: 100 }, po: 'data:image/webp;base64,BB' }
    const open = (x: unknown) => openMessage(key, 'conv', 1, 'c', sealMessage(alice, key, 'conv', 1, 'c', { t: '', m: [], a: false, p: x as typeof p }))!.body.p
    expect(open(p)).toEqual(p)
    expect(open({ ...p, th: { a: 1 }, po: 'https://ailleurs.fr/x.png', w: 'x', h: -1 })).toEqual({ path: 'conv/c', k: 'cle', w: 1, h: 1, th: '', v: p.v })
    expect(open({ path: 3, k: 'cle' })).toBeUndefined()
  })
  it('mauvaise clé : illisible', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const other = makeEpoch(alice, 'conv', 1, members()).key
    const ct = sealMessage(alice, key, 'conv', 1, 'c', { t: 'x', m: [], a: false })
    expect(openMessage(other, 'conv', 1, 'c', ct)).toBeNull()
  })
})

describe('historique partagé et sauvegarde', () => {
  it('clé partagée : seul le destinataire l’ouvre', () => {
    const { key } = makeEpoch(alice, 'conv', 1, members())
    const s = { pk: b64(eve.boxPk), k: sealKeyFor(key, b64(eve.boxPk)) }
    expect(openSharedKey(eve, s)).toEqual(key)
    expect(openSharedKey(bob, s)).toBeNull()
  })
  it('sauvegarde des clés : le bon mot de passe l’ouvre, pas un autre', () => {
    const ent = randomEntropy()
    const good = passwordKeys('un mot de passe solide')
    const b = sealBackup(ent, good.kekRoot)
    expect(openBackup(b, good.kekRoot)).toEqual(ent)
    expect(openBackup(b, passwordKeys('autre chose').kekRoot)).toBeNull()
  }, 30000)
  it('fichier chiffré : aller-retour et altération détectée', () => {
    const data = new Uint8Array([1, 2, 3, 4, 5])
    const { key, data: sealed } = sealFile(data)
    expect(openFile(sealed, key)).toEqual(data)
    const bad = sealed.slice(); bad[bad.length - 1] ^= 1
    expect(openFile(bad, key)).toBeNull()
  })
})

describe('code de sécurité', () => {
  it('stable pour une clé, différent pour une autre, 6 groupes de 5 chiffres', () => {
    const a = safetyCode(b64(alice.signPk), b64(alice.boxPk))
    expect(a).toBe(safetyCode(b64(alice.signPk), b64(alice.boxPk)))
    expect(a).not.toBe(safetyCode(b64(bob.signPk), b64(bob.boxPk)))
    expect(a).toMatch(/^\d{5}( \d{5}){5}$/)
  })
})

describe('notifications', () => {
  const push = () => {
    const { row, key } = makeEpoch(alice, 'conv', 2, members())
    const ct = sealMessage(alice, key, 'conv', 2, 'm1', { t: 'Coucou', m: [], a: false })
    return { key, x: { c: 'conv', e: 2, id: 'm1', ct, a: 'alice', prefix: '', k: row.keys.bob.k, s: [b64(alice.signPk)] } }
  }
  const text = (r: ReturnType<typeof openPush>) => ('body' in r ? r.body.t : r.why)

  it('clé de la conv absente du téléphone : ouverte avec celle jointe à la notif', () => {
    expect(text(openPush(push().x, undefined, bob, [b64(alice.signPk)]))).toBe('Coucou')
  })
  it('auteur jamais vu sur ce téléphone : clé de signature jointe', () => {
    expect(text(openPush(push().x, undefined, bob, []))).toBe('Coucou')
  })
  it('ancien serveur, sans clés jointes : clé du téléphone', () => {
    const { x, key } = push()
    const old = { ...x, k: undefined, s: undefined }
    expect(text(openPush(old, key, bob, [b64(alice.signPk)]))).toBe('Coucou')
    expect(text(openPush(old, undefined, bob, [b64(alice.signPk)]))).toBe('clé de la conv absente')
  })
  it('refuse la clé d’un autre et un auteur usurpé', () => {
    const { x } = push()
    expect('why' in openPush(x, undefined, eve, [])).toBe(true)
    expect(text(openPush({ ...x, a: 'eve' }, undefined, bob, []))).toBe('signature non reconnue')
    expect(text(openPush({ ...x, s: [b64(eve.signPk)] }, undefined, bob, []))).toBe('signature non reconnue')
  })
})

describe('réponse écrite dans une notif', () => {
  const setup = () => {
    const { row, key } = makeEpoch(alice, 'conv', 1, members())
    const ct = sealMessage(alice, key, 'conv', 1, 'm1', { t: 'coucou', m: [], a: false })
    return { row, key, x: { c: 'conv', e: 1, id: 'm1', ct, a: 'alice', prefix: '', k: row.keys.bob.k, s: [b64(alice.signPk)] } }
  }
  it('clé reçue avec la notif : Alice lit la réponse de Bob, signée par lui', () => {
    const { key, x } = setup()
    expect(openPush(x, undefined, bob, [b64(alice.signPk)])).toMatchObject({ pinned: true })
    const m = openMessage(key, 'conv', 1, 'r1', sealReply(bob, undefined, x.k, 'conv', 1, 'r1', 'salut')!)!
    expect(m.body).toMatchObject({ t: 'salut', u: 'bob' })
    expect(sigOk(m.sig, m.signed, b64(bob.signPk))).toBe(true)
  })
  it('auteur inconnu du téléphone (clé annoncée par le serveur) : lisible mais pas « pinned », donc pas de réponse', () => {
    expect(openPush(setup().x, undefined, bob, [])).toMatchObject({ pinned: false })
  })
  it('clé scellée pour quelqu\'un d\'autre : pas de réponse possible', () => {
    expect(sealReply(eve, undefined, setup().x.k, 'conv', 1, 'r1', 'salut')).toBeNull()
  })
})
