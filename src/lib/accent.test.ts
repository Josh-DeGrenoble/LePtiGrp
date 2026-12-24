import { expect, test } from 'vitest'
import { ACCENTS, appColor, palette } from './accent'

test('ordre des catégories : appli, vert, jaune, bleu, marron', () => {
  expect(palette('#4a5563')).toEqual(['#4a5563', '#2f7d5b', '#d4901a', '#1a8cc2', '#8a5a36'])
})
test('une couleur trop proche de celle de l’appli est sautée', () => {
  expect(palette('#0ea5e9')).toEqual(['#1a8cc2', '#2f7d5b', '#d4901a', '#8a5a36'])
  expect(palette('#2f7d5b')).toEqual(['#2f7d5b', '#d4901a', '#1a8cc2', '#8a5a36'])
})
test('au moins 3 couleurs, sans doublon, pour chaque couleur d’appli', () => {
  for (const a of ACCENTS) {
    const p = palette(a)
    expect(p[0]).toBe(appColor(a))
    expect(p.length).toBeGreaterThanOrEqual(3)
    expect(new Set(p).size).toBe(p.length)
  }
})
test('toutes les teintes viennent des couleurs de l’appli', () => {
  const app = ACCENTS.map(appColor)
  for (const a of ACCENTS) for (const c of palette(a)) expect(app).toContain(c)
})
