import { describe, expect, it, vi } from 'vitest'
vi.mock('./iban', () => ({ loadLedgerIbans: vi.fn() }))
import { debtLine, debtText } from './debts'

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')
const lea = { f: 'lea', fn: 'Léa', to: 'jo', tn: 'Jo', c: 2450 }
const tom = { f: 'tom', fn: 'Tom', to: 'jo', tn: 'Jo', c: 500 }

describe('état des comptes dans le chat', () => {
  it('la phrase change selon qui regarde', () => {
    expect(plain(debtLine(lea, 'lea'))).toBe('Tu dois 24,50 € à Jo')
    expect(plain(debtLine(lea, 'jo'))).toBe('Léa te doit 24,50 €')
    expect(plain(debtLine(lea, 'tom'))).toBe('Léa doit 24,50 € à Jo')
  })
  it('texte de la notif : en privé puis dans la conv', () => {
    expect(plain(debtText({ l: 'x', n: 'Annecy', t: [lea] }, 'lea'))).toBe('💶 Annecy : tu dois 24,50 € à Jo')
    expect(plain(debtText({ l: 'x', n: 'Annecy', t: [lea, tom] }))).toBe('💶 Annecy\n• Léa doit 24,50 € à Jo\n• Tom doit 5,00 € à Jo')
  })
})
