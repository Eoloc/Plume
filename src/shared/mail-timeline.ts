// Plume Mail : le déroulé d'une conversation façon messagerie (PLU-62), en
// fonctions pures (sans Electron ni DOM), testées par npm test
// (src/main/mail/mail-timeline.test.ts) : les séparateurs de jour et les
// groupes de bulles.
//
// Ce fichier n'importe rien : Node le charge tel quel pour les tests.

// Écart au-delà duquel deux messages du même expéditeur ne sont plus dans le
// même groupe de bulles.
export const MAIL_GROUP_GAP_MS = 60 * 60 * 1000

const startOfDay = (date: Date): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate())

// Vrai si les deux dates (millisecondes) tombent le même jour, à l'heure locale.
export function sameDay(a: number, b: number): boolean {
  return startOfDay(new Date(a)).getTime() === startOfDay(new Date(b)).getTime()
}

// Libellé d'un séparateur de jour : « Aujourd'hui », « Hier », « lundi 1
// décembre » cette année, « 12 novembre 2025 » une autre année.
export function dayLabel(time: number, now: number): string {
  const date = new Date(time)
  const today = startOfDay(new Date(now))
  const day = startOfDay(date)
  if (day.getTime() === today.getTime()) return "Aujourd'hui"
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (day.getTime() === yesterday.getTime()) return 'Hier'
  if (date.getFullYear() === today.getFullYear()) {
    return date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  }
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

// Groupe de bulles : des messages qui se suivent, du même expéditeur, le
// même jour, sans écart de plus de MAIL_GROUP_GAP_MS entre deux.
// newDay : le groupe commence un nouveau jour (séparateur avant lui).
export interface MessageGroup<T> {
  newDay: boolean
  messages: T[]
}

// Découpe des messages (du plus ancien au plus récent) en groupes.
// senderOf : ce qui identifie l'expéditeur (son adresse, ou une même clé
// pour tous les messages du compte lui-même).
export function groupMessages<T extends { date: number }>(
  messages: readonly T[],
  senderOf: (message: T) => string,
  gapMs = MAIL_GROUP_GAP_MS
): MessageGroup<T>[] {
  const groups: MessageGroup<T>[] = []
  let previous: T | undefined
  for (const message of messages) {
    const newDay = previous === undefined || !sameDay(previous.date, message.date)
    const current = groups.at(-1)
    if (
      current &&
      previous &&
      !newDay &&
      senderOf(previous) === senderOf(message) &&
      message.date - previous.date <= gapMs
    ) {
      current.messages.push(message)
    } else {
      groups.push({ newDay, messages: [message] })
    }
    previous = message
  }
  return groups
}
