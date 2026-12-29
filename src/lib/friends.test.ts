import { expect, test } from 'vitest'
import { circleMessage, matchesCircle, NO_CIRCLE, withCircles, type Circle } from './friends'
import type { Profile } from './supabase'

test('cercle rejoint : accord selon le nombre de nouveaux amis', () => {
  expect(circleMessage({ name: 'Ski', new_friends: 1 })).toBe('Tu as rejoint « Ski » : 1 nouvel ami !')
  expect(circleMessage({ name: 'Ski', new_friends: 3 })).toBe('Tu as rejoint « Ski » : 3 nouveaux amis !')
  expect(circleMessage({ name: 'Ski', new_friends: 0 })).toContain('Les prochains')
})

test('cercles posés sur les amis : seulement ceux dont je suis membre, puis filtre', () => {
  const circle = (id: string, mine: boolean, member_ids: string[]): Circle =>
    ({ id, token: id, name: id, active: true, created_at: '', members: member_ids.length, color: '#10b981', mine, member_ids })
  const people = ['lea', 'tom', 'zoe'].map((id) => ({ id, display_name: id }) as Profile)
  const { friends, tags } = withCircles(people, [circle('ski', true, ['moi', 'lea', 'tom']), circle('autre', false, ['zoe']), circle('famille', true, ['moi', 'tom'])])
  expect(tags.map((t) => t.id)).toEqual(['famille', 'ski'])
  expect(friends.map((f) => f.tags.map((t) => t.id))).toEqual([['ski'], ['famille', 'ski'], []])
  const names = (filter: string | null) => friends.filter((f) => matchesCircle(f, filter)).map((f) => f.id)
  expect(names(null)).toEqual(['lea', 'tom', 'zoe'])
  expect(names('ski')).toEqual(['lea', 'tom'])
  expect(names(NO_CIRCLE)).toEqual(['zoe'])
})
