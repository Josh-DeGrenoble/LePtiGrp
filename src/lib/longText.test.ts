import { beforeAll, describe, expect, it } from 'vitest'
import { MAX_TEXT, readCut, splitText } from './longText'
import { deriveIdentity, makeEpoch, b64, openMessage, randomEntropy, ready, sealMessage, type Identity } from './crypto/core'

describe('message trop long', () => {
  it('5000 caractères : un seul message ; au-delà : deux', () => {
    expect(splitText('a'.repeat(MAX_TEXT))).toHaveLength(1)
    const two = splitText('mot '.repeat(1300).trim())
    expect(two).toHaveLength(2)
    expect(two.join(' ')).toBe('mot '.repeat(1300).trim())
  })
  it('coupe entre deux paragraphes, sinon entre deux phrases', () => {
    const p = 'Une phrase assez courte. '.repeat(160).trim()
    expect(splitText(`${p}\n\n${p}`)).toEqual([p, p])
    const s = splitText('Une phrase assez courte. '.repeat(300).trim())
    expect(s[0].endsWith('.')).toBe(true)
    expect(s[1].startsWith('Une')).toBe(true)
  })
  it('texte sans espace ni emoji coupé en deux', () => {
    const s = splitText('x' + '😀'.repeat(3000))
    expect(s.join('')).toBe('x' + '😀'.repeat(3000))
    s.forEach((x) => expect(/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(x)).toBe(false))
  })
  it('plus de 10 000 caractères : autant de messages que nécessaire', () => {
    const s = splitText('mot '.repeat(3000).trim())
    expect(s.length).toBeGreaterThan(2)
    s.forEach((x) => expect(x.length).toBeLessThanOrEqual(MAX_TEXT))
  })
})

describe('taille une fois chiffré (24 000 caractères max en base)', () => {
  let me: Identity
  beforeAll(async () => { await ready(); me = deriveIdentity('00000000-0000-4000-8000-000000000001', randomEntropy()) })
  const mentions = Array.from({ length: 20 }, () => '00000000-0000-4000-8000-000000000002')
  it.each([['accents', 'é'], ['emojis', '😀'], ['guillemets', '"'], ['symboles', '€'], ['retours à la ligne', 'a\n']])('%s', (_n, c) => {
    const { key } = makeEpoch(me, 'conv', 1, { [me.uid]: b64(me.boxPk) })
    for (const t of splitText(c.repeat(MAX_TEXT * 2))) {
      const ct = sealMessage(me, key, 'conv', 1, 'cid', { t, m: mentions, a: false, r: { c: 'c', a: me.uid, x: c.repeat(70) }, s: { g: 'cid', i: 1, n: 2 } })
      expect(ct.length).toBeLessThanOrEqual(24000)
      expect(openMessage(key, 'conv', 1, 'cid', ct)!.body.s).toEqual({ g: 'cid', i: 1, n: 2 })
    }
  })
  it('repère de morceau mal formé : ignoré, le texte reste lisible', () => {
    const { key } = makeEpoch(me, 'conv', 1, { [me.uid]: b64(me.boxPk) })
    const ct = sealMessage(me, key, 'conv', 1, 'cid', { t: 'ok', m: [], a: false, s: { g: 'x', i: 5, n: 2 } })
    const o = openMessage(key, 'conv', 1, 'cid', ct)!
    expect(o.body.s).toBeUndefined()
    expect(o.body.t).toBe('ok')
  })
})

describe('reprise de la lecture', () => {
  it('recule au début du mot, du numéro ou de la mention', () => {
    expect(readCut('un deux trois', 6, [])).toBe(3)
    expect(readCut('appelle 06 12 34 56 78 vite', 17, [])).toBe(8)
    expect(readCut('salut @Jean Paul ça va', 12, ['Jean Paul'])).toBe(6)
    expect(readCut('court', 99, [])).toBe(5)
  })
})
