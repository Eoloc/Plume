// Les jours de Tâches (PLU-135) : « 2026-12-26 », sans heure ni fuseau. Les
// calculs se font sur le calendrier, à midi en temps universel : un changement
// d'heure ne décale jamais un jour. Testé par tasks-days.test.ts.

export type Day = string

const DAY_MS = 24 * 60 * 60 * 1000

export const WEEKDAYS = [
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
  'dimanche'
] as const

const pad = (value: number): string => String(value).padStart(2, '0')

const timeOf = (day: Day): number => Date.parse(`${day}T12:00:00Z`)

const dayAt = (time: number): Day => new Date(time).toISOString().slice(0, 10)

// Le jour qu'il est ici, à l'heure de l'ordinateur.
export function localDay(time: number): Day {
  const date = new Date(time)
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// Temps à attendre avant le prochain minuit d'ici.
export function untilTomorrow(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() - time
}

// Une date écrite qui existe : pas de 30 février.
export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^[12]\d{3}-\d\d-\d\d$/.test(value)) return false
  const time = timeOf(value)
  return !Number.isNaN(time) && dayAt(time) === value
}

export function addDays(day: Day, count: number): Day {
  return dayAt(timeOf(day) + count * DAY_MS)
}

export function daysBetween(from: Day, to: Day): number {
  return Math.round((timeOf(to) - timeOf(from)) / DAY_MS)
}

// Rang dans la semaine : 0 lundi, 6 dimanche.
export function weekdayIndex(day: Day): number {
  return (new Date(timeOf(day)).getUTCDay() + 6) % 7
}

export function isMonday(day: Day): boolean {
  return weekdayIndex(day) === 0
}

// Lundi de la semaine d'un jour.
export function weekOf(day: Day): Day {
  return addDays(day, -weekdayIndex(day))
}

export function weekdayName(day: Day): string {
  return WEEKDAYS[weekdayIndex(day)] ?? ''
}

// Prochain jour de ce nom : « samedi » dit un samedi, c'est aujourd'hui.
export function nextWeekday(today: Day, index: number): Day {
  return addDays(today, (index - weekdayIndex(today) + 7) % 7)
}

// Semaine du calendrier (ISO 8601), écrite « 2026-S52 » dans Objectifs.md.
export function weekCode(monday: Day): string {
  const thursday = addDays(monday, 3)
  const year = thursday.slice(0, 4)
  const week = Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1
  return `${year}-S${pad(week)}`
}

// Lundi de cette semaine, null si elle n'existe pas.
export function weekOfCode(code: string): Day | null {
  const [, year = '', week = ''] = /^([12]\d{3})-S(\d\d)$/.exec(code) ?? []
  if (year === '') return null
  // Le 4 janvier est toujours dans la première semaine.
  const monday = addDays(weekOf(`${year}-01-04`), (Number(week) - 1) * 7)
  return weekCode(monday) === code ? monday : null
}

// ----- En toutes lettres -----

const DATE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const DATE_YEAR = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC'
})
const MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

// « 26 décembre », avec l'année quand elle est loin.
function dateLabel(day: Day, today: Day): string {
  const isFar = Math.abs(daysBetween(today, day)) > 200
  return (isFar ? DATE_YEAR : DATE).format(timeOf(day)).replace(/^1 /, '1er ')
}

// « Vendredi 25 décembre »
export function dayTitle(day: Day, today: Day): string {
  return capitalize(`${weekdayName(day)} ${dateLabel(day, today)}`)
}

export function monthLabel(day: Day): string {
  return capitalize(MONTH.format(timeOf(day)))
}

// « aujourd’hui », « demain », « samedi », « 4 janvier », « un jour ».
export function dayLabel(day: Day | null, today: Day): string {
  if (day === null) return 'un jour'
  const days = daysBetween(today, day)
  if (days === 0) return 'aujourd’hui'
  if (days === 1) return 'demain'
  if (days === -1) return 'hier'
  return days > 1 && days < 7 ? weekdayName(day) : dateLabel(day, today)
}

// « Posé samedi », « Posé le 4 janvier », pour la phrase du bas.
export function placedLabel(day: Day | null, today: Day): string {
  if (day === null) return 'Gardé pour un jour'
  const label = dayLabel(day, today)
  return /^\d/.test(label) ? `Posé le ${label}` : `Posé ${label}`
}

// « Semaine du 28 décembre », pour les semaines d'avant et d'après.
export function weekLabel(monday: Day, today: Day): string {
  const weeks = daysBetween(weekOf(today), monday) / 7
  if (weeks === 0) return 'Cette semaine'
  if (weeks === 1) return 'Semaine prochaine'
  if (weeks === -1) return 'Semaine dernière'
  return `Semaine du ${dateLabel(monday, today)}`
}
