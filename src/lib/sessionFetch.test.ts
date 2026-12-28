import { expect, test, vi } from 'vitest'
import { sessionFetch } from './sessionFetch'

const REST = 'https://x.supabase.co/rest/v1/lists'
const make = (signedIn: boolean) => {
  const send = vi.fn(async () => new Response('[]'))
  return { send, ...sessionFetch({ key: 'anon', signedIn: () => signedIn, fetch: send as unknown as typeof fetch }) }
}
const as = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })

test('compte connecté mais jeton pas prêt : comme une coupure de réseau, rien ne part', async () => {
  const f = make(true)
  await expect(f.fetch(REST, as('anon'))).rejects.toThrow(/Failed to fetch/)
  await expect(f.fetch(REST)).rejects.toThrow(/Failed to fetch/)
  expect(f.send).not.toHaveBeenCalled()
  expect(f.takeBlocked()).toBe(true)
  expect(f.takeBlocked()).toBe(false)
})

test('avec le jeton du compte : la requête part', async () => {
  const f = make(true)
  await f.fetch(REST, as('jeton'))
  expect(f.send).toHaveBeenCalledTimes(1)
  expect(f.takeBlocked()).toBe(false)
})

test('connexion, ou personne de connecté : jamais retenu', async () => {
  const f = make(true)
  await f.fetch('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', as('anon'))
  const out = make(false)
  await out.fetch(REST, as('anon'))
  expect(f.send).toHaveBeenCalledTimes(1)
  expect(out.send).toHaveBeenCalledTimes(1)
})
