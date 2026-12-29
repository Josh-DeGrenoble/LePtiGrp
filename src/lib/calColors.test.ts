import { expect, test } from 'vitest'
import { ACCENTS, appColor } from './accent'
import { defaultCalColors, eventColor, getCalColors, HOLIDAY, parseCalColors, setCalColor } from './calColors'

const conv = (id: string) => ({ conversation_id: id, participants: ['me'] })
test('5 couleurs automatiques différentes, quelle que soit la couleur de l’appli', () => {
  for (const a of ACCENTS) {
    const c = Object.values(defaultCalColors(a))
    expect(new Set(c).size).toBe(5)
    for (const x of c) if (x !== HOLIDAY) expect(ACCENTS.map(appColor)).toContain(x)
  }
})
test('une conversation : sa couleur, sinon celle de tous les groupes, sinon automatique', () => {
  expect(eventColor({}, conv('a'))).toBe(defaultCalColors().conv)
  const c = { conv: '#7d8a3a', convs: { a: '#4a5563' } }
  expect(eventColor(c, conv('a'))).toBe('#4a5563')
  expect(eventColor(c, conv('b'))).toBe('#7d8a3a')
  expect(eventColor(c, { conversation_id: null, participants: ['me'] })).toBe(defaultCalColors().solo)
})
test('enregistrer, revenir à automatique, ignorer une valeur abîmée', () => {
  setCalColor('conv', '#4a5563', 'a'); setCalColor('solo', '#7d8a3a')
  expect(getCalColors()).toEqual({ solo: '#7d8a3a', convs: { a: '#4a5563' } })
  setCalColor('conv', null, 'a'); setCalColor('solo', null)
  expect(getCalColors()).toEqual({})
  expect(parseCalColors('{"solo":"url(x)","convs":{"a":3}}')).toEqual({})
  expect(parseCalColors('oups')).toEqual({})
  expect(parseCalColors('null')).toEqual({})
})
test('jours fériés et fêtes : gris, sauf couleur choisie', () => {
  const e = { conversation_id: null, participants: [], holiday: true }
  expect(eventColor({}, e)).toBe(HOLIDAY)
  expect(eventColor({ holiday: '#7d8a3a' }, e)).toBe('#7d8a3a')
  expect(parseCalColors('{"holiday":"#7d8a3a"}')).toEqual({ holiday: '#7d8a3a' })
})
test('événement marqué « Anniversaire » : sa couleur, même dans une conversation qui a la sienne', () => {
  const e = { ...conv('a'), is_birthday: true }
  expect(eventColor({ convs: { a: '#4a5563' } }, e)).toBe(defaultCalColors().birthday)
  expect(eventColor({ birthday: '#7d8a3a', convs: { a: '#4a5563' } }, e)).toBe('#7d8a3a')
})
