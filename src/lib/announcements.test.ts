import { describe, expect, it } from 'vitest'
import { APK, countLabel, prepareAnnFile, realName, recipients, withTag, type AdminUser } from './announcements'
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
  it('le téléphone filtre aussi les tags et les personnes choisies', () => {
    const friends = [{ id: 'a', tags: [{ id: 't1' }] }, { id: 'b', tags: [{ id: 't1' }, { id: 't2' }] }] as FriendWithTags[]
    expect(ids(recipients(users, both, 'tag', withTag(friends, ['t1']), []))).toBe('a,b')
    expect(ids(recipients(users, android, 'tag', withTag(friends, ['t1']), []))).toBe('a')
    expect(ids(recipients(users, android, 'pick', new Set(), ['b', 'c']))).toBe('c')
  })
  it('aucun tag ou personne choisi : personne', () => {
    expect(recipients(users, both, 'tag', new Set(), ['a'])).toEqual([])
    expect(recipients(users, both, 'pick', new Set(['a']), [])).toEqual([])
  })
  it('résumé', () => {
    expect(countLabel(users)).toEqual({ n: '4 personnes', detail: '2 Android, 2 iPhone' })
    expect(countLabel([users[3]])).toEqual({ n: '1 personne', detail: '' })
  })
})

describe('.apk', () => {
  const apk = (name: string) => new File([new Uint8Array([0x50, 0x4b, 3, 4]), 'x'.repeat(5000), 'AndroidManifest.xml', 'fin'], name)
  const named = async (name: string) => { const r = await prepareAnnFile(apk(name)); return r && [r.file.name, r.m] }
  it('accepté dans une annonce, toujours refusé ailleurs', async () => {
    expect(await named('LePtiGrp.apk')).toEqual(['LePtiGrp.apk', APK])
    expect(await detectType(apk('LePtiGrp.apk'))).toBeNull()
  })
  it('renommé par Android : reconnu, et nom installable retrouvé', async () => {
    expect(await named('-1141454788_LePtiGrp-1.8.apk_temp')).toEqual(['LePtiGrp-1.8.apk', APK])
    expect(await named('document')).toEqual(['document.apk', APK])
    expect(await named('LePtiGrp.apk.zip')).toEqual(['LePtiGrp.apk.zip.apk', APK])
  })
  it('faux .apk refusé (texte, ou simple zip)', async () => {
    expect(await prepareAnnFile(new File(['bonjour'], 'x.apk'))).toBeNull()
    expect(await prepareAnnFile(new File([new Uint8Array([0x50, 0x4b, 3, 4, 0])], 'x.apk'))).toBeNull()
  })
  it('les autres fichiers renommés passent aussi, les noms normaux ne changent pas', async () => {
    const r = await prepareAnnFile(new File(['%PDF-1.7'], '1234567_billet.pdf_temp'))
    expect([r?.file.name, r?.m]).toEqual(['billet.pdf', 'application/pdf'])
    expect(realName('2026_photo.jpg')).toBe('2026_photo.jpg')
  })
})
