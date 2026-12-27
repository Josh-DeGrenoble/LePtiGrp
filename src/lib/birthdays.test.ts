import { expect, test, vi } from 'vitest'
vi.mock('./auth', () => ({ useMe: () => 'me' }))
import { ageOn, birthdayEvent, daysIn } from './birthdays'
import { nextOccurrence, occursOn } from './tools'
import { buildIcsAll } from './phoneCalendar'

const row = (o: object) => birthdayEvent({ user_id: 'u', day: 5, month: 3, year: null, visible: true, profiles: { display_name: 'Léa' }, ...o })
test('anniversaire = événement annuel, âge seulement si l’année est connue', () => {
  const e = row({ year: 1990 })
  expect(e.title).toBe('Anniv de Léa')
  expect(row({ profiles: { display_name: 'Alix' } }).title).toBe("Anniv d'Alix")
  expect(nextOccurrence(e, '2026-12-27')).toBe('2027-03-05')
  expect(ageOn(e, '2027-03-05')).toBe(37)
  expect(ageOn(row({}), '2027-03-05')).toBeNull()
})
test('29 février : le 28 les années non bissextiles', () => {
  const e = row({ day: 29, month: 2 })
  expect(occursOn(e, '2027-02-28')).toBe(true)
  expect(occursOn(e, '2028-02-28')).toBe(false)
  expect(occursOn(e, '2028-02-29')).toBe(true)
  expect(buildIcsAll([{ e }])).toContain('RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1')
  expect(daysIn(2)).toBe(29); expect(daysIn(2, 2027)).toBe(28)
})
test('export : un seul fichier, un VEVENT par événement', () => {
  const ics = buildIcsAll([{ e: row({}) }, { e: row({ user_id: 'v' }), link: 'https://x/y' }])
  expect(ics.match(/BEGIN:VCALENDAR/g)).toHaveLength(1)
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
  expect(ics).toContain('UID:birthday-v@leptigrp')
})
test('le mien : « Mon anniversaire »', () => {
  const r = { user_id: 'me', day: 5, month: 3, year: null, visible: false, profiles: { display_name: 'Jo' } }
  expect(birthdayEvent(r, 'me').title).toBe('Mon anniversaire')
  expect(birthdayEvent(r, 'autre').title).toBe('Anniv de Jo')
})
