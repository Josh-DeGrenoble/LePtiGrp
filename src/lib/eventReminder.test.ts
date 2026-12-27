import { describe, expect, it } from 'vitest'
import { fromMinutes, remindLabel, toMinutes } from './eventReminder'

describe('rappel d\'un événement', () => {
  it('garde la plus grande unité exacte', () => {
    expect(fromMinutes(1440)).toEqual({ n: 1, unit: 2 })
    expect(fromMinutes(120)).toEqual({ n: 2, unit: 1 })
    expect(fromMinutes(90)).toEqual({ n: 90, unit: 0 })
  })
  it('reste entre 1 minute et un an', () => {
    expect(toMinutes(0, 0)).toBe(1)
    expect(toMinutes(999, 2)).toBe(525600)
  })
  it('se lit en français', () => {
    expect(remindLabel([1440, 0], true)).toBe("À l'heure de l'événement et 1 jour avant")
    expect(remindLabel([0], false)).toBe('Le jour même à 9h')
    expect(remindLabel([120], true)).toBe('2 heures avant')
    expect(remindLabel(null, true)).toBe('Aucun')
  })
})
