import { describe, expect, it } from 'vitest'
import { APK, announcementType, countLabel, recipients, inCircles, type AdminUser } from './announcements'
import { detectType } from './eventFiles'
import type { FriendWithTags } from './friends'

const u = (id: string, android: boolean, iphone: boolean): AdminUser => ({ id, display_name: id, avatar_url: null, android, iphone })
const users = [u('a', true, false), u('b', false, true), u('c', true, true), u('pc', false, false)]
const ids = (l: AdminUser[]) => l.map((x) => x.id).join()
const both = { android: true, iphone: true }, android = { android: true, iphone: false }, iphone = { android: false, iphone: true }

describe('destinataires d\'une annonce', () => {
  it('les deux téléphones = tout le monde, même sans téléphone reconnu', () => {
    expect(ids(recipients(users, both, 'all', new Set(), []))).toBe('a,b,c,pc')
  })
  it('un seul téléphone : seulement ses utilisateurs', () => {
    expect(ids(recipients(users, android, 'all', new Set(), []))).toBe('a,c')
    expect(ids(recipients(users, iphone, 'all', new Set(), []))).toBe('b,c')
  })
  it('le téléphone filtre aussi les cercles et les personnes choisies', () => {
    const friends = [{ id: 'a', tags: [{ id: 't1' }] }, { id: 'b', tags: [{ id: 't1' }, { id: 't2' }] }] as FriendWithTags[]
    expect(ids(recipients(users, both, 'circle', inCircles(friends, ['t1']), []))).toBe('a,b')
    expect(ids(recipients(users, android, 'circle', inCircles(friends, ['t1']), []))).toBe('a')
    expect(ids(recipients(users, android, 'pick', new Set(), ['b', 'c']))).toBe('c')
  })
  it('aucun cercle ou personne choisi : personne', () => {
    expect(recipients(users, both, 'circle', new Set(), ['a'])).toEqual([])
    expect(recipients(users, both, 'pick', new Set(['a']), [])).toEqual([])
  })
  it('résumé', () => {
    expect(countLabel(users)).toEqual({ n: '4 personnes', detail: '2 Android, 2 iPhone' })
    expect(countLabel([users[3]])).toEqual({ n: '1 personne', detail: '' })
  })
})

describe('.apk', () => {
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])
  it('accepté dans une annonce, toujours refusé ailleurs', async () => {
    const f = new File([zip], 'LePtiGrp.apk')
    expect(await announcementType(f)).toBe(APK)
    expect(await detectType(f)).toBeNull()
  })
  it('faux .apk refusé', async () => {
    expect(await announcementType(new File(['bonjour'], 'x.apk'))).toBeNull()
  })
})
