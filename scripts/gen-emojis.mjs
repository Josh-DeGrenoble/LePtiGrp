// Génère src/data/emojis-fr.json (sélecteur de réactions) à partir d'emojibase-data (fr).
// Usage : node scripts/gen-emojis.mjs  — à relancer seulement pour mettre à jour la liste.
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const fr = require('emojibase-data/fr/compact.json')
const en = require('emojibase-data/en/data.json')
const msgs = require('emojibase-data/fr/messages.json')
const MAX_VERSION = 14  // Android 12-13 n'affichent pas les emojis plus récents
const version = new Map(en.map((e) => [e.hexcode, e.version]))
const groups = msgs.groups.filter((g) => g.key !== 'component').map((g) => ({ key: g.key, name: g.message, order: g.order, list: [] }))
for (const e of fr.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
  if (e.group === undefined || (version.get(e.hexcode) ?? 99) > MAX_VERSION) continue
  const g = groups.find((x) => x.order === e.group)
  if (!g) continue
  const words = [e.label, ...(e.tags ?? [])].join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  g.list.push([e.unicode, words])
}
const out = groups.map(({ key, name, list }) => ({ key, name: name[0].toUpperCase() + name.slice(1), list }))
writeFileSync(new URL('../src/data/emojis-fr.json', import.meta.url), JSON.stringify(out))
console.log(out.map((g) => `${g.key}:${g.list.length}`).join(' '), readFileSync(new URL('../src/data/emojis-fr.json', import.meta.url)).length, 'octets')
