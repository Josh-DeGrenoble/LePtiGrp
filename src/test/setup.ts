// Environnement minimal du téléphone pour les tests (Node) : localStorage, IndexedDB, navigator.onLine
import 'fake-indexeddb/auto'

class MemoryStorage {
  private m = new Map<string, string>()
  get length() { return this.m.size }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
  clear() { this.m.clear() }
}
const store = new MemoryStorage()
// Object.keys(localStorage) doit lister les clés (comme dans le navigateur)
const ls = new Proxy(store, { ownKeys: () => [...Array(store.length)].map((_, i) => store.key(i)!), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) })
Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true })
Object.defineProperty(globalThis, 'sessionStorage', { value: new MemoryStorage(), configurable: true })

let online = true
Object.defineProperty(globalThis.navigator, 'onLine', { get: () => online, configurable: true })
export const setOnline = (v: boolean) => { online = v }

// window : juste les écouteurs d'événements (online, error…)
if (typeof window === 'undefined') Object.defineProperty(globalThis, 'window', { value: Object.assign(new EventTarget(), { location: { pathname: '/' } }), configurable: true })
