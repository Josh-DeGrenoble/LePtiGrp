import { describe, expect, it } from 'vitest'
import { momentLabel, reminderMoments } from './reminderMoments'

const view = (d: Date) => reminderMoments(d).map((m) => `${m.label} | ${m.hint}`)

describe('moments proposés pour un rappel', () => {
  it('un lundi en fin de journée', () => {
    expect(view(new Date(2026, 11, 28, 18, 42))).toEqual([
      'Dans 10 min | 18:52', 'Dans 1 heure | 19:42', 'Ce soir | 20:00',
      'Demain matin | mardi, 09:00', 'Ce week-end | samedi, 10:00', 'Lundi prochain | 4 janv., 09:00'])
  })
  it('tard le soir : demain soir, et l\'heure passe au lendemain', () => {
    const v = view(new Date(2026, 11, 28, 23, 30))
    expect(v[1]).toBe('Dans 1 heure | mardi, 00:30')
    expect(v[2]).toBe('Demain soir | mardi, 20:00')
  })
  it('après minuit : ce matin', () => {
    expect(view(new Date(2026, 11, 29, 1, 0))[3]).toBe('Ce matin | 09:00')
  })
  it('le dimanche : pas deux fois lundi', () => {
    const v = view(new Date(2027, 0, 3, 11, 0))
    expect(v[4]).toBe('Week-end prochain | samedi, 10:00')
    expect(v[5]).toBe('Dans 1 semaine | 10 janv., 09:00')
  })
  it('toujours à venir et tous différents, à toute heure de la semaine', () => {
    for (let h = 0; h < 24 * 7 * 4; h++) {
      const now = new Date(2026, 11, 28, 0, h * 15)
      const t = reminderMoments(now).map((m) => +m.date)
      expect(Math.min(...t)).toBeGreaterThan(+now)
      // une durée (« dans 1 heure ») peut tomber pile sur une heure ronde ; les quatre autres sont distincts
      expect(new Set(t.slice(2)).size).toBe(4)
    }
  })
  it('se lit dans le bouton', () => {
    const now = new Date(2026, 11, 28, 18, 42)
    expect(momentLabel(new Date(2026, 11, 28, 18, 52), now)).toBe('à 18:52')
    expect(momentLabel(new Date(2026, 11, 29, 9), now)).toBe('demain à 09:00')
    expect(momentLabel(new Date(2026, 11, 31, 18, 30), now)).toBe('jeudi à 18:30')
    expect(momentLabel(new Date(2027, 0, 4, 9), now)).toBe('le 4 janv. à 09:00')
  })
})
