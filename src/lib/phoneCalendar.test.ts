import { describe, expect, it } from 'vitest'
import { buildIcs, eventSpan, googleUrl, rrule } from './phoneCalendar'

const base = { id: 'abc', title: 'Apéro, chez Léa', day: '2026-12-20', end_day: null, at_time: null, place: null, repeat: null, repeat_until: null }

describe('phoneCalendar', () => {
  it('journée entière : fin exclusive', () => {
    expect(eventSpan(base)).toEqual({ allDay: true, start: '20261220', end: '20261221' })
    expect(eventSpan({ ...base, end_day: '2026-12-22' }).end).toBe('20261223')
  })
  it('avec heure : 1 h, ou jusqu\'au soir du dernier jour', () => {
    expect(eventSpan({ ...base, at_time: '20:30:00' })).toEqual({ allDay: false, start: '20261220T203000', end: '20261220T213000' })
    expect(eventSpan({ ...base, at_time: '23:30:00' }).end).toBe('20261220T235900')
    expect(eventSpan({ ...base, at_time: '10:00', end_day: '2026-12-21' }).end).toBe('20261221T235900')
  })
  it('récurrence', () => {
    expect(rrule(base)).toBeNull()
    expect(rrule({ ...base, repeat: 'week' })).toBe('RRULE:FREQ=WEEKLY')
    expect(rrule({ ...base, repeat: 'month', repeat_until: '2027-06-01' })).toBe('RRULE:FREQ=MONTHLY;UNTIL=20270601')
    expect(rrule({ ...base, repeat: 'day', at_time: '08:00', repeat_until: '2027-01-01' })).toBe('RRULE:FREQ=DAILY;UNTIL=20270101T235959')
  })
  it('.ics échappé, plié, avec UID stable', () => {
    const ics = buildIcs({ ...base, repeat: 'year', place: 'x'.repeat(100) }, 'https://a.b/calendar/abc', new Date('2026-12-12T10:00:00Z'))
    expect(ics).toContain('UID:abc@leptigrp')
    expect(ics).toContain('SUMMARY:Apéro\\, chez Léa')
    expect(ics).toContain('DTSTART;VALUE=DATE:20261220')
    expect(ics).toContain('RRULE:FREQ=YEARLY')
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
  })
  it('lien Google Agenda', () => {
    const u = new URL(googleUrl({ ...base, repeat: 'week' }))
    expect(u.searchParams.get('dates')).toBe('20261220/20261221')
    expect(u.searchParams.get('recur')).toBe('RRULE:FREQ=WEEKLY')
  })
})
