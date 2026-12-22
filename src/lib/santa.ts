/** Père Noël secret : `giver` ne peut pas tirer `receiver` */
export type Exclusion = { giver: string; receiver: string }

/** Exclusions à afficher : une seule ligne (`both`) quand elle existe dans les deux sens */
export function exclusionRows(list: Exclusion[]): (Exclusion & { both: boolean })[] {
  const has = new Set(list.map((e) => `${e.giver}>${e.receiver}`))
  return list.map((e) => ({ giver: e.giver, receiver: e.receiver, both: has.has(`${e.receiver}>${e.giver}`) }))
    .filter((e) => !e.both || e.giver < e.receiver)
}
