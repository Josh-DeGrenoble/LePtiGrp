import { describe, expect, it } from 'vitest'
import data from 'emojibase-data/fr/data.json'
import { autoEmoji, entries, withEmoji } from './itemEmoji'

describe('emoji automatique', () => {
  it.each([
    ['Lait', '🥛'], ['6 tomates', '🍅'], ['2kg de patates', '🥔'], ['Pommes de terre', '🥔'], ['pommes', '🍎'],
    ['Papier toilette', '🧻'], ['Jus d’orange', '🧃'], ['Œufs', '🥚'], ['oeufs x6', '🥚'], ['Pizza au fromage', '🍕'],
    ['Paquet de chips', '🍟'], ['bouteille d\'eau', '💧'], ['Eau de javel', '🧴'], ['Crème solaire', '🧴'], ['CREME FRAICHE', '🥛'],
    ['Brosse à dents', '🪥'], ['Sac de couchage', '🛏️'], ['Sac à dos', '🎒'], ['Sacs poubelle', '🗑️'], ['Choux', '🥬'], ['gâteaux', '🍰'],
    ['Gâteaux apéro', '🥨'], ['Noix de coco', '🥥'], ['T-shirt', '👕'], ['Maillot de bain', '👙'], ['Riz', '🍚'], ['Pâte à tartiner', '🍫'],
  ])('%s → %s', (text, emoji) => expect(autoEmoji(text)).toBe(emoji))
  it.each([
    ['Charcut\'', '🥓'], ['Charcut’', '🥓'], ['champis', '🍄'], ['Champi', '🍄'], ['P\'tit déj', '🍳'], ['apéro', '🥨'], ['Mozza', '🧀'],
    ['Restau', '🍽️'], ['aubergi', '🍆'], ['Barbeuc', '🍖'], ['Médocs', '💊'], ['Champ\'', '🍾'], ['Mousse à raser', '🪒'], ['Binouzes', '🍺'],
  ])('abrégé ou familier : %s → %s', (text, emoji) => expect(autoEmoji(text)).toBe(emoji))
  it('mot inconnu ou morceau de mot : rien', () => {
    for (const t of ['', 'Truc de Léa', 'Laitier', 'barbe', 'pince', '12', 'constructor']) expect(autoEmoji(t)).toBeNull()
  })
  it('un emoji écrit au début remplace l’automatique, sans doublon', () => {
    expect(withEmoji('🐄 Lait')).toEqual({ emoji: '🐄', text: 'Lait' })
    expect(withEmoji('🇫🇷 Drapeau')).toEqual({ emoji: '🇫🇷', text: 'Drapeau' })
    expect(withEmoji('👨‍👩‍👧 Photo')).toEqual({ emoji: '👨‍👩‍👧', text: 'Photo' })
    expect(withEmoji('🍕')).toEqual({ emoji: null, text: '🍕' })
    expect(withEmoji('Lait')).toEqual({ emoji: '🥛', text: 'Lait' })
  })
  it('dictionnaire : aucun mot en double, emojis connus des vieux Android', () => {
    const keys = entries.flatMap((e) => e.keys)
    expect(keys.filter((k, i) => !k || keys.indexOf(k) !== i)).toEqual([])
    const version = new Map((data as { emoji: string; version: number }[]).map((e) => [e.emoji.replace(/\uFE0F/g, ''), e.version]))
    expect(entries.filter((e) => !((version.get(e.emoji.replace(/\uFE0F/g, '')) ?? 99) <= 13)).map((e) => e.emoji)).toEqual([])
  })
})
