import { expect, test } from 'vitest'
import { exclusionRows } from './santa'

test('une exclusion dans les deux sens ne fait qu’une ligne', () => {
  expect(exclusionRows([{ giver: 'b', receiver: 'a' }, { giver: 'a', receiver: 'b' }])).toEqual([{ giver: 'a', receiver: 'b', both: true }])
})
test('une exclusion dans un seul sens garde son sens', () => {
  expect(exclusionRows([{ giver: 'b', receiver: 'a' }, { giver: 'a', receiver: 'c' }])).toEqual([
    { giver: 'b', receiver: 'a', both: false }, { giver: 'a', receiver: 'c', both: false }])
})
