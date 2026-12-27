import { expect, test } from 'vitest'
import { circleMessage } from './friends'

test('cercle rejoint : accord selon le nombre de nouveaux amis', () => {
  expect(circleMessage({ name: 'Ski', new_friends: 1 })).toBe('Tu as rejoint « Ski » : 1 nouvel ami !')
  expect(circleMessage({ name: 'Ski', new_friends: 3 })).toBe('Tu as rejoint « Ski » : 3 nouveaux amis !')
  expect(circleMessage({ name: 'Ski', new_friends: 0 })).toContain('Les prochains')
})
