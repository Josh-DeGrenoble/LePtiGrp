import { expect, test } from 'vitest'
import { easter, holidayEvents, holidaysOf } from './holidays'
import { ymdOf } from './tools'

const at = (y: number, title: string) => holidaysOf(y).find((h) => h.title === title)?.day
test('Pâques et les jours qui en dépendent', () => {
  expect([2024, 2025, 2026, 2027, 2038].map((y) => ymdOf(easter(y)))).toEqual(['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28', '2038-04-25'])
  expect(at(2027, 'Lundi de Pâques')).toBe('2027-03-29')
  expect(at(2027, 'Ascension')).toBe('2027-05-06')
  expect(at(2027, 'Lundi de Pentecôte')).toBe('2027-05-17')
  expect(at(2027, 'Mardi gras')).toBe('2027-02-09')
})
test('fête des mères : repoussée en juin quand elle tombe à la Pentecôte', () => {
  expect(at(2026, 'Fête des mères')).toBe('2026-05-31')
  expect(at(2027, 'Fête des mères')).toBe('2027-05-30')
  expect(at(2023, 'Fête des mères')).toBe('2023-06-04')
  expect(at(2027, 'Fête des pères')).toBe('2027-06-20')
  expect(at(2026, 'Fête des grands-mères')).toBe('2026-03-01')
})
test('11 jours fériés, triés, une seule fois par année', () => {
  const l = holidaysOf(2027)
  expect(l.filter((h) => h.off)).toHaveLength(11)
  expect(l.map((h) => h.day)).toEqual(l.map((h) => h.day).sort())
  expect(holidayEvents(2027, 2027)).toHaveLength(l.length)
  expect(new Set(holidayEvents(2026, 2027).map((e) => e.id)).size).toBe(l.length * 2)
})
