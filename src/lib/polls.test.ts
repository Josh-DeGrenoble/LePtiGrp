import { describe, expect, it } from 'vitest'
import { NEW_POLL_TYPES, rankVotes, voteModeLabel } from './polls'

describe('sondages', () => {
  it('ne propose que choix, dates et texte à la création', () => {
    expect(NEW_POLL_TYPES.map((t) => t.key)).toEqual(['choice', 'dates', 'text'])
  })
  it('classe par moyenne avec des notes, sans note en dernier', () => {
    const r = [{ k: 'a', votes: [] }, { k: 'b', votes: [{ value: 0 }] }, { k: 'c', votes: [{ value: 9 }, { value: 7 }] }, { k: 'd', votes: [{ value: 10 }] }]
    expect(rankVotes(r, true).map((x) => x.k)).toEqual(['d', 'c', 'b', 'a'])
    expect(rankVotes(r, false).map((x) => x.k)[0]).toBe('c')
  })
  it('nomme la façon de voter', () => {
    expect(voteModeLabel({})).toBe('1 vote chacun')
    expect(voteModeLabel({ votes_per_person: 3, vote_mode: 'votes' })).toBe('3 votes chacun')
    expect(voteModeLabel({ vote_mode: 'percent' })).toBe('en pourcentage')
  })
})
