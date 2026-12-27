/**
 * Prévisions par ville : gardées pour plusieurs villes (revenir sur une favorite est instantané), et chargées
 * sans jamais rester bloquées : une demande par ville, abandonnée au bout de 12 s, puis réessayée toute seule.
 */
const TIMEOUT = 12e3
const RETRY = [2e3, 5e3, 15e3, 30e3, 60e3]  // ensuite : au retour du réseau, de l'appli ou de la page

type Entry<T> = { at: number; days: T }
type Opts<T> = { cache: string; ttl: number; keep: number; fetch: (key: string, signal: AbortSignal) => Promise<T>; changed: () => void }

export function weatherStore<T>({ cache, ttl, keep, fetch, changed }: Opts<T>) {
  let all: Record<string, Entry<T>> | null = null  // en mémoire : la météo s'affiche même si le stockage est plein
  const flying = new Map<string, Promise<void>>()
  const failed = new Map<string, { n: number; timer?: ReturnType<typeof setTimeout> }>()

  const entries = () => {
    if (!all) { try { all = JSON.parse(localStorage.getItem(cache) ?? '{}') ?? {} } catch { all = {} } }
    return all!
  }
  const save = (key: string, days: T) => {
    const kept = Object.entries({ ...entries(), [key]: { at: Date.now(), days } }).sort((a, b) => b[1].at - a[1].at).slice(0, keep)
    all = Object.fromEntries(kept)
    try { localStorage.setItem(cache, JSON.stringify(all)) } catch { /* stockage plein : reste en mémoire */ }
  }

  const load = (key: string, wanted: () => boolean): Promise<void> => {
    const e = entries()[key], pending = flying.get(key)
    if (pending) return pending
    if ((e && Date.now() - e.at < ttl) || !navigator.onLine) return Promise.resolve()
    clearTimeout(failed.get(key)?.timer)
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), TIMEOUT)
    const run = fetch(key, stop.signal)
      .then((days) => { save(key, days); failed.delete(key) })
      .catch(() => {
        const n = failed.get(key)?.n ?? 0
        failed.set(key, { n: n + 1, timer: n < RETRY.length ? setTimeout(() => { if (wanted()) load(key, wanted) }, RETRY[n]) : undefined })
      })
      .finally(() => { clearTimeout(timer); flying.delete(key); changed() })
    flying.set(key, run)
    return run
  }

  return {
    get: (key: string): T | null => entries()[key]?.days ?? null,
    failed: (key: string) => failed.has(key),
    load,
    /** Nouvel essai tout de suite, avec de nouveau toute la série de réessais derrière */
    retry: (key: string, wanted: () => boolean) => {
      const f = failed.get(key)
      if (f) { clearTimeout(f.timer); failed.set(key, { n: 0 }) }
      return load(key, wanted)
    },
  }
}
