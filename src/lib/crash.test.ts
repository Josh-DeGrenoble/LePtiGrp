import { describe, expect, it, vi } from 'vitest'
vi.mock('./supabase', () => ({ supabase: {} }))
import { friendlyError } from './crash'

describe('messages d’erreur pour l’utilisateur', () => {
  it('nouvelle version déployée : proposer de mettre à jour', () => {
    expect(friendlyError(new Error('Failed to fetch dynamically imported module: /assets/Chat-x.js')).reload).toBe(true)
  })
  it('jamais le texte technique brut', () => {
    const f = friendlyError(new Error("Cannot read properties of undefined (reading 'map')"))
    expect(f.text).not.toContain('undefined')
    expect(f.reload).toBe(false)
  })
})
