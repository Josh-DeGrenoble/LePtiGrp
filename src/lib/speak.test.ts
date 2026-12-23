import { afterEach, describe, expect, it, vi } from 'vitest'
import { chunks, pickVoice, speak, speakable } from './speak'

const v = (lang: string, localService = true, def = false) => ({ lang, localService, default: def })

describe('choix de la voix', () => {
  it('ne prend jamais une voix en ligne, même par défaut', () => {
    expect(pickVoice([v('fr-FR', false, true), v('en-US')])).toBeUndefined()
    const local = v('fr-CA')
    expect(pickVoice([v('fr-FR', false, true), local])).toBe(local)
  })
  it('préfère le français de France, y compris écrit fr_FR (Android)', () => {
    const fr = v('fr_FR')
    expect(pickVoice([v('fr_CA'), fr, v('fy-NL')])).toBe(fr)
  })
})

describe('texte lu', () => {
  it('remplace les liens, enlève les arobases et les smileys répétés', () => {
    expect(speakable('@Tibo regarde https://x.fr/a?b=1 😂😂😂')).toBe('Tibo regarde lien 😂')
    expect(speakable('jo@mail.fr, 1000 € et 11')).toBe('jo@mail.fr, 1000 € et 11')
  })
  it('découpe sans rien perdre', () => {
    const t = 'Salut tout le monde. '.repeat(40) + 'x'.repeat(450)
    const c = chunks(t)
    expect(c.every((x) => x.length <= 200)).toBe(true)
    expect(c.join('').replace(/\s/g, '')).toBe(t.replace(/\s/g, ''))
  })
})

describe('lecture', () => {
  afterEach(() => vi.unstubAllGlobals())
  type U = { text: string; onend?: () => void }
  const setup = (voices: unknown[]) => {
    const said: U[] = []
    const cancel = vi.fn()
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; constructor(t: string) { this.text = t } })
    vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak: (u: U) => said.push(u), cancel })
    return { said, cancel }
  }
  it('enchaîne les morceaux puis prévient de la fin', () => {
    const { said } = setup([v('fr-FR')])
    const end = vi.fn()
    speak('Un\nDeux', end)
    said[0].onend!()
    expect(said.map((u) => u.text)).toEqual(['Un', 'Deux'])
    expect(end).not.toHaveBeenCalled()
    said[1].onend!()
    expect(end).toHaveBeenCalledWith('done')
  })
  it('arrêtée, elle ne reprend pas', () => {
    const { said, cancel } = setup([v('fr-FR')])
    const stop = speak('Un\nDeux', vi.fn())
    cancel.mockClear()
    stop()
    said[0].onend!()
    expect(cancel).toHaveBeenCalledOnce()
    expect(said).toHaveLength(1)
  })
  it('sans voix locale, rien n\'est lu', () => {
    const { said } = setup([v('fr-FR', false)])
    const end = vi.fn()
    speak('Secret', end)
    expect(said).toHaveLength(0)
    expect(end).toHaveBeenCalledWith('no-voice')
  })
})
