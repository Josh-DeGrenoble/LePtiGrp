import { expect, test } from 'vitest'
import { circleMessage, matchesTag, NO_TAG } from './friends'

test('cercle rejoint : accord selon le nombre de nouveaux amis', () => {
  expect(circleMessage({ name: 'Ski', new_friends: 1 })).toBe('Tu as rejoint « Ski » : 1 nouvel ami !')
  expect(circleMessage({ name: 'Ski', new_friends: 3 })).toBe('Tu as rejoint « Ski » : 3 nouveaux amis !')
  expect(circleMessage({ name: 'Ski', new_friends: 0 })).toContain('Les prochains')
})

test('filtre des amis : tag, cercle (tag automatique) et « Sans tag »', () => {
  const circles = [{ id: 'ski', name: 'Ski', memberIds: ['moi', 'lea'] }]
  const lea = { id: 'lea', tags: [] }, tom = { id: 'tom', tags: [{ id: 'famille' }] }, zoe = { id: 'zoe', tags: [] }
  const names = (filter: string | null) => [lea, tom, zoe].filter((f) => matchesTag(f, circles, filter)).map((f) => f.id)
  expect(names(null)).toEqual(['lea', 'tom', 'zoe'])
  expect(names('ski')).toEqual(['lea'])
  expect(names('famille')).toEqual(['tom'])
  expect(names(NO_TAG)).toEqual(['zoe'])
})
