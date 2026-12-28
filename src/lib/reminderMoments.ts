export type Moment = { key: string; label: string; date: Date; hint: string }

const at = (now: Date, days: number, h: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h)
const hm = (d: Date) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
/** Nombre de jours de calendrier entre deux dates (insensible au changement d'heure) */
const daysTo = (d: Date, now: Date) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400e3)
const dayMonth = (d: Date, now: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() && daysTo(d, now) > 180 && { year: 'numeric' }) })

/** « à 18:52 », « demain à 09:00 », « jeudi à 18:30 », « le 4 janv. à 09:00 » */
export function momentLabel(d: Date, now = new Date()) {
  const n = daysTo(d, now)
  const day = n === 0 ? '' : n === 1 ? 'demain ' : n > 1 && n < 7 ? `${d.toLocaleDateString('fr-FR', { weekday: 'long' })} ` : `le ${dayMonth(d, now)} `
  return `${day}à ${hm(d)}`
}

/** Les six moments proposés : toujours à venir, jamais deux fois le même */
export function reminderMoments(now = new Date()): Moment[] {
  const dow = now.getDay()  // 0 = dimanche
  const night = now.getHours() < 5  // après minuit, « demain matin » veut dire tout à l'heure
  const evening = +now < +at(now, 0, 20) - 30 * 60e3
  const weekend = dow === 0 || dow === 6
  const list: [string, string, Date][] = [
    ['10min', 'Dans 10 min', new Date(+now + 600e3)],
    ['1h', 'Dans 1 heure', new Date(+now + 3600e3)],
    ['evening', evening ? 'Ce soir' : 'Demain soir', at(now, evening ? 0 : 1, 20)],
    ['morning', night ? 'Ce matin' : 'Demain matin', at(now, night ? 0 : 1, 9)],
    ['weekend', weekend ? 'Week-end prochain' : 'Ce week-end', at(now, dow === 6 ? 7 : 6 - dow, 10)],
    // le dimanche, lundi = demain matin : on propose la semaine d'après
    dow === 0 && !night ? ['week', 'Dans 1 semaine', at(now, 7, 9)] : ['monday', 'Lundi prochain', at(now, ((8 - dow) % 7) || 7, 9)],
  ]
  return list.map(([key, label, date]) => {
    const n = daysTo(date, now)
    const hint = n === 0 ? hm(date) : n < 7 && key !== 'monday' ? `${date.toLocaleDateString('fr-FR', { weekday: 'long' })}, ${hm(date)}` : `${dayMonth(date, now)}, ${hm(date)}`
    return { key, label, date, hint }
  })
}
