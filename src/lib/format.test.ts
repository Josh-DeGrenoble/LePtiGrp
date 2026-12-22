import { describe, expect, it } from 'vitest'
import { toolLine } from './format'

describe('carte d\'un outil dans le chat', () => {
  it('ne montre que la création, pas les modifs regroupées à la suite', () => {
    expect(toolLine('📝 Nouveau pense-bête\n+ Pain\n✓ Pain', 'list')).toBe('📝 Nouveau pense-bête')
    expect(toolLine('🗑 Compte supprimé', 'ledger')).toBe('🗑 Compte supprimé')
  })
  it('retrouve la création quand les modifs ont poussé la 1re ligne dehors', () => {
    expect(toolLine('💶 Pizza : 12,00 €\n💶 Bières : 8,00 €', 'ledger')).toBe('💶 Nouveau compte')
    expect(toolLine('+ Pain\n+ Lait', 'list')).toBe('📝 Nouveau pense-bête')
  })
})
