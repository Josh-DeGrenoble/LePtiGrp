import { describe, expect, it } from 'vitest'
import { waveOf, VOICE_BARS } from './voice'
import { fileLabel, voiceTime } from './format'
import { readVoice } from './crypto/core'

describe('forme du son', () => {
  it('garde toujours le même nombre de barres, le plus fort en haut', () => {
    for (const n of [1, 7, 40, 3600]) {
      const w = waveOf(Array.from({ length: n }, (_, i) => (i % 5) / 10))
      expect(w).toMatch(new RegExp(`^[1-9a-f]{${VOICE_BARS}}$`))
    }
    expect(waveOf([0.1, 0.4], 2)).toBe('4f')
  })
  it('silence ou pas de mesure : barres au minimum', () => {
    expect(waveOf([], 4)).toBe('1111')
    expect(waveOf([0, 0, 0, 0], 4)).toBe('1111')
  })
})

describe('libellés', () => {
  it('durée et type', () => {
    expect(voiceTime(180)).toBe('3:00')
    expect(voiceTime(59.99)).toBe('1:00')
    expect(voiceTime(7.4)).toBe('0:07')
    expect(fileLabel({ n: 'x.webm', a: { d: 42 } })).toBe('🎤 Message vocal (0:42)')
    expect(fileLabel({ n: 'billet.pdf' })).toBe('📎 billet.pdf')
  })
})

describe('vocal reçu', () => {
  const f = { path: 'a/b', k: 'k', n: 'n', m: 'audio/mp4', s: 1 }
  it('refuse un type, une durée ou une forme inattendus', () => {
    expect(readVoice({ ...f, a: { d: 12, w: '1af' } })).toEqual({ d: 12, w: '1af' })
    expect(readVoice({ ...f, m: 'text/html', a: { d: 12, w: '1' } })).toBeUndefined()
    expect(readVoice({ ...f, a: { d: Infinity, w: '1' } })).toBeUndefined()
    expect(readVoice({ ...f, a: { d: 5, w: 'zz' } })).toEqual({ d: 5, w: '1' })
    expect(readVoice(f)).toBeUndefined()
  })
})
