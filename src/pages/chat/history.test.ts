import { expect, test } from 'vitest'
import { joinHistory, touches } from './history'

const at = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({ created_at: `2026-12-28T00:00:00.${String(from + i).padStart(6, '0')}` }))

test('recharger garde les anciens messages déjà affichés', () => {
  expect(joinHistory(at(1, 250), at(151, 252), 102)).toEqual(at(1, 252))
})
test('plus d’un paquet de messages manqués : pas de trou au milieu', () => {
  expect(joinHistory(at(1, 100), at(201, 300), 100)).toEqual(at(201, 300))
  expect(touches(at(1, 100), at(201, 300))).toBe(false)
})
test('conversation courte : la réponse du serveur fait foi (messages effacés compris)', () => {
  expect(joinHistory(at(1, 50), at(3, 40), 100)).toEqual(at(3, 40))
})
