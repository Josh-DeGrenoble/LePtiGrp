import { describe, expect, it } from 'vitest'
import { type Member, type Message } from '../../lib/supabase'
import { isBarePhoto, sameAlbum, seenAfterAlbums, segsOf, type Item } from './album'

const at = (min: number) => new Date(2026, 11, 24, 10, min).toISOString()
const photo = (id: number, min = id, author = 'a'): Item =>
  ({ key: `k${id}`, m: { id, author_id: author, created_at: at(min) } as Message, author, created_at: at(min) })
const texts = new Set<number>()
const bare = (x: Item) => !!x.p || !texts.has(x.m!.id)
const text = (id: number, min = id) => { texts.add(id); return photo(id, min) }
const kinds = (g: Item[]) => segsOf(g, bare).map((s) => `${s.kind}${s.its.length}`)

describe('albums', () => {
  it('regroupe dès 2 photos, un texte coupe', () => {
    expect(kinds([photo(1)])).toEqual(['one1'])
    expect(kinds([photo(1), photo(2)])).toEqual(['grid2'])
    expect(kinds([photo(1), photo(2), text(53), photo(4)])).toEqual(['grid2', 'one1', 'one1'])
  })
  it('jusqu\'à une heure d\'écart, même personne, même jour', () => {
    expect(sameAlbum(photo(1, 0), photo(2, 40), bare)).toBe(true)
    expect(sameAlbum(photo(1, 0), photo(2, 61), bare)).toBe(false)
    expect(sameAlbum(photo(1, 0), photo(2, 1, 'b'), bare)).toBe(false)
    expect(sameAlbum(photo(1, 13 * 60 + 40), photo(2, 14 * 60 + 5), bare)).toBe(false)
  })
  it('le vu passe sous l\'album sans jamais atteindre le texte suivant', () => {
    const who = [{ user_id: 'b' } as Member]
    const out = seenAfterAlbums([photo(1), photo(2), photo(3), text(54, 4)], new Map([[1, who]]), bare)
    expect([...out.keys()]).toEqual([3])
  })
  it('le vu reste sur la dernière photo reçue quand la suite est en cours d\'envoi', () => {
    const wait = { key: 'w', p: { photo: {} }, author: 'a', created_at: at(3) } as Item
    const out = seenAfterAlbums([photo(1), photo(2), wait], new Map([[1, [{ user_id: 'b' } as Member]]]), bare)
    expect([...out.keys()]).toEqual([2])
  })
  it('écarte les photos en échec, avec texte, ou épinglées', () => {
    const p = (x: object) => ({ key: 'w', p: { photo: {}, content: '', ...x }, author: 'a', created_at: at(0) }) as Item
    expect(isBarePhoto(p({}), undefined)).toBe(true)
    expect(isBarePhoto(p({ failed: 'x' }), undefined)).toBe(false)
    expect(isBarePhoto(p({ content: 'hop' }), undefined)).toBe(false)
  })
})
