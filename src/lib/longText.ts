/** Longs messages : limite d'un message (séparé au-delà), et endroit où reprendre la lecture dans la pop-up */
export const MAX_TEXT = 5000
/** Place du texte dans un message chiffré (24 000 caractères en base, soit 18 000 octets, moins signature, citation, mentions…) */
const MAX_BYTES = 15000

/** Octets du texte une fois dans le message (mis en JSON deux fois : voir sealMessage) */
const bytes = (s: string) => new TextEncoder().encode(JSON.stringify(JSON.stringify(s))).length

/** part : morceau i sur n d'un long message, g = identifiant commun à tous ses morceaux */
export type PartRef = { g: string; i: number; n: number }

/** Coupe un texte trop long en morceaux, si possible entre deux paragraphes, sinon deux lignes, deux phrases ou deux mots.
 *  `taken` : octets déjà pris par la pièce jointe du premier morceau. */
export function splitText(text: string, taken = 0): string[] {
  const out: string[] = []
  let rest = text
  let room = Math.max(1000, MAX_BYTES - taken)
  for (;;) {
    let max = Math.min(rest.length, MAX_TEXT)
    while (max > 1 && bytes(rest.slice(0, max)) > room) max = Math.floor(max * 0.9)
    if (max >= rest.length) { out.push(rest); return out }
    // jamais au milieu d'un emoji (deux unités, ou plusieurs symboles liés)
    while (max > 1 && (/^[\udc00-\udfff\u200d\ufe0f]/.test(rest.slice(max, max + 1)) || rest[max - 1] === '\u200d')) max--
    const head = rest.slice(0, max)
    const at = lastEnd(head, /\n\s*\n/g, 0.5) ?? lastEnd(head, /\n/g, 0.6) ?? lastEnd(head, /[.!?…]\s+/g, 0.6) ?? lastEnd(head, /\s+/g, 0.5) ?? max
    out.push(rest.slice(0, at).trimEnd())
    rest = rest.slice(at).trimStart()
    room = MAX_BYTES
    if (!rest) return out
  }
}
/** Fin du dernier séparateur, s'il est assez loin dans le texte */
function lastEnd(s: string, re: RegExp, min: number) {
  let at: number | undefined
  for (const m of s.matchAll(re)) at = m.index + m[0].length
  return at !== undefined && at >= s.length * min ? at : undefined
}

/** Fin de ce qui a été lu dans la bulle, reculée si besoin pour ne pas couper un mot, un lien, un numéro ou une @mention */
export function readCut(text: string, at: number, names: Iterable<string>) {
  if (at <= 0) return 0
  if (at >= text.length) return text.length
  let cut = at
  while (cut > 0 && !/\s/.test(text[cut - 1])) cut--
  while (cut > 0 && /[\d.]\s+$/.test(text.slice(Math.max(0, cut - 4), cut)) && /\d/.test(text[cut])) {
    cut = text.slice(0, cut).trimEnd().length
    while (cut > 0 && !/\s/.test(text[cut - 1])) cut--
  }
  for (const n of names) {
    const from = text.lastIndexOf(`@${n}`, cut - 1)
    if (from >= 0 && from < cut && cut < from + n.length + 1) cut = from
  }
  return cut
}
