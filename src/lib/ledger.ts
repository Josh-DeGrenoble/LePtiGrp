import type { Expense } from './supabase'

/** Dates où une dépense a eu lieu jusqu'à maintenant (une seule, ou chaque semaine / mois / an jusqu'à son arrêt) */
export function occurrences(e: Pick<Expense, 'spent_at' | 'created_at' | 'repeat' | 'repeat_until'>, now = Date.now()): Date[] {
  const start = new Date(e.spent_at ?? e.created_at)
  if (!e.repeat) return [start]
  const end = Math.min(now, e.repeat_until ? Date.parse(e.repeat_until) : Infinity)
  const out: Date[] = []
  for (let k = 0; k < 600; k++) {
    const d = new Date(start)
    if (e.repeat === 'week') d.setDate(d.getDate() + 7 * k)
    else {
      // 31 janv. + 1 mois = 28/29 févr. (pas 3 mars) ; 29 févr. + 1 an = 28 févr.
      const months = e.repeat === 'month' ? k : 12 * k
      d.setDate(1); d.setMonth(d.getMonth() + months)
      d.setDate(Math.min(start.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
    }
    if (+d > end) break
    out.push(d)
  }
  return out
}

/** Soldes en centimes : ce que chacun a payé moins sa part (une dépense récurrente compte autant de fois qu'elle a eu lieu) */
export function balances(expenses: Expense[], now = Date.now()) {
  const b = new Map<string, number>()
  const add = (id: string, c: number) => b.set(id, (b.get(id) ?? 0) + c)
  for (const e of expenses) {
    const times = occurrences(e, now).length
    const cents = Math.round(Number(e.amount) * 100)
    add(e.paid_by, cents * times)
    const part = Math.floor(cents / e.split.length)
    e.split.forEach((id, i) => add(id, -(part + (i < cents % e.split.length ? 1 : 0)) * times))
  }
  return b
}

/** Remboursements simplifiés : le plus gros débiteur rembourse le plus gros créancier, et ainsi de suite */
export function settle(b: Map<string, number>) {
  const debt = [...b].filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v })).sort((x, y) => y.v - x.v)
  const cred = [...b].filter(([, v]) => v > 0).map(([id, v]) => ({ id, v })).sort((x, y) => y.v - x.v)
  const out: { from: string; to: string; cents: number }[] = []
  for (let i = 0, j = 0; i < debt.length && j < cred.length;) {
    const c = Math.min(debt[i].v, cred[j].v)
    out.push({ from: debt[i].id, to: cred[j].id, cents: c })
    debt[i].v -= c; cred[j].v -= c
    if (!debt[i].v) i++
    if (!cred[j].v) j++
  }
  return out
}

