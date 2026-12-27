import { describe, expect, it } from 'vitest'
import { isRatedChoice, rankVotes, voteLimit, voteModeLabel } from './polls'

describe('sondages', () => {
  it('limite les votes seulement pour un choix à cocher plusieurs fois', () => {
    expect(voteLimit({ multiple: true, votes_per_person: 3 })).toBe(3)
    expect(voteLimit({ multiple: true, votes_per_person: 1 })).toBeNull()  // sondages d'avant : sans limite
    expect(voteLimit({ multiple: true })).toBeNull()
    expect(voteLimit({ multiple: false, votes_per_person: 3 })).toBeNull()
    expect(voteLimit({ kind: 'text', multiple: true, votes_per_person: 3 })).toBeNull()
    expect(voteLimit({ multiple: true, vote_mode: 'scale', votes_per_person: 3 })).toBeNull()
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

describe('choix notés', () => {
  it('seulement pour un choix avec note ou %', () => {
    expect(isRatedChoice({ kind: 'choice', vote_mode: 'scale' })).toBe(true)
    expect(isRatedChoice({ kind: 'choice', vote_mode: 'votes' })).toBe(false)
    expect(isRatedChoice({ kind: 'text', vote_mode: 'percent' })).toBe(false)
    expect(isRatedChoice({})).toBe(false)
  })
})
