export type Days = { day: Date | null; end: Date | null }

const same = (a: Date | null, b: Date) => !!a && a.toDateString() === b.toDateString()

/**
 * Jour touché en créant un événement. Sur plusieurs jours : toucher un jour choisi le désélectionne,
 * sinon le jour touché devient le début (s'il manque, ou s'il est avant le début actuel) ou la fin.
 */
export function pickDay({ day, end }: Days, d: Date, multi: boolean): Days {
  if (!multi) return { day: d, end: null }
  if (same(day, d)) return { day: null, end }
  if (same(end, d)) return { day, end: null }
  if (day && d > day) return { day, end: d }
  return { day: d, end: end && d < end ? end : null }
}
