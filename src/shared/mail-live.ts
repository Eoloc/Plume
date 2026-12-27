// Plume Mail en direct (PLU-68) : ce qui décide, sans rien demander à Gmail,
// quand regarder les changements d'un compte, quels messages ajoutés sont de
// vrais nouveaux mails, s'il faut jouer le son et quoi écrire dans la
// notification. Le main s'en sert (src/main/mail/index.ts) ; testé par
// src/main/mail/mail-live.test.ts.

import type { MailBox, MailListQuery, MailThread } from './mail'
import { categoryOfLabels, isMailCategory, type MailCategory } from './mail-categories.ts'
import { threadOfPiece } from './mail-forward.ts'
import { displayName, emailAddress, matchesFolder } from './mail-list.ts'

// Entre deux regards sur les changements d'un compte : plus souvent quand un
// onglet Plume Mail est affiché.
export const MAIL_CHECK_SHOWN_MS = 30 * 1000
export const MAIL_CHECK_HIDDEN_MS = 60 * 1000
// Après une erreur (hors ligne, Google injoignable), le délai s'allonge à
// chaque nouvel échec : 1, 2, puis 5 minutes.
export const MAIL_RETRY_DELAYS_MS: readonly number[] = [60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000]
// Gmail freine Plume Mail (PLU-70) : nouvel essai au bout de 30 s, comme
// l'annonce la page (« nouvel essai dans 30 s »).
export const MAIL_RATE_LIMIT_RETRY_MS = 30 * 1000
// Au plus un son toutes les 10 s, même si plusieurs regards trouvent du nouveau.
export const MAIL_SOUND_GAP_MS = 10 * 1000

// Libellés d'un message qui n'est pas un mail reçu : envoyé, brouillon,
// indésirable, à la corbeille.
const NOT_RECEIVED_LABELS: readonly string[] = ['SENT', 'DRAFT', 'SPAM', 'TRASH']

// Message ajouté au compte, d'après l'historique de Gmail (history.list) :
// identifiants et libellés seulement.
export interface AddedMessage {
  id: string
  threadId: string
  labelIds: readonly string[]
}

// Message ajouté, avec ses en-têtes (lus chez Gmail pour les seuls messages
// qui ont passé le premier tri).
export interface IncomingMessage extends AddedMessage {
  from: string
  subject: string
  snippet: string
  // Lettre d'information (en-tête List-Unsubscribe).
  isNewsletter: boolean
}

// Nouveau mail d'un compte, prêt à signaler.
export interface NewMail extends IncomingMessage {
  accountId: string
  // Nom du compte (ou son adresse), pour la notification.
  account: string
}

// Délai avant le prochain regard sur un compte : selon qu'un onglet Plume
// Mail est affiché, ou après failures échecs de suite (isRateLimited : le
// dernier parce que Gmail freinait).
export function checkDelay(isShown: boolean, failures: number, isRateLimited = false): number {
  if (failures > 0 && isRateLimited) return MAIL_RATE_LIMIT_RETRY_MS
  if (failures > 0) {
    return MAIL_RETRY_DELAYS_MS[Math.min(failures, MAIL_RETRY_DELAYS_MS.length) - 1] ?? 0
  }
  return isShown ? MAIL_CHECK_SHOWN_MS : MAIL_CHECK_HIDDEN_MS
}

// Boîtes dont Plume sait dire, d'après un résumé de fil, s'il en fait partie
// (matchesFolder) : leur liste peut suivre les fils changés un par un, ou
// s'afficher depuis le cache (PLU-70). Les autres sont relues chez Gmail.
export type TrackedFolder = MailCategory | 'trash'

export function isTrackedFolder(folder: MailBox): folder is TrackedFolder {
  return isMailCategory(folder) || folder === 'trash'
}

// La boîte suivie d'une liste, entière : ni recherche, ni « Non lus » ; null :
// la liste est à relire chez Gmail.
export function trackedFolder({
  folder,
  search,
  unreadOnly
}: Pick<MailListQuery, 'folder' | 'search' | 'unreadOnly'>): TrackedFolder | null {
  return search === '' && !unreadOnly && isTrackedFolder(folder) ? folder : null
}

// Liste d'une boîte après des changements lus dans l'historique (PLU-70) :
// changes donne, pour chaque fil Gmail changé, les résumés de ses morceaux,
// relus (null : le fil n'existe plus). Un fil déjà dans la liste y est
// remplacé ; un autre n'y entre que s'il a sa place dans la boîte et qu'il
// n'est pas plus ancien que le dernier fil chargé (sauf si la liste est
// complète, isComplete) : les fils plus anciens viendront avec les pages
// suivantes. Du plus récent au plus ancien.
export function applyThreadChanges(
  listed: readonly MailThread[],
  changes: ReadonlyMap<string, readonly MailThread[] | null>,
  folder: MailBox,
  isComplete: boolean
): MailThread[] {
  const known = new Set(listed.map(({ id }) => threadOfPiece(id)))
  const kept = listed.filter(({ id }) => !changes.has(threadOfPiece(id)))
  const cutoff =
    isComplete || listed.length === 0 ? -Infinity : Math.min(...listed.map(({ date }) => date))
  const added = [...changes].flatMap(([threadId, pieces]) => {
    if (!pieces) return []
    if (known.has(threadId)) return pieces
    return pieces.filter((piece) => matchesFolder(piece, folder) && piece.date >= cutoff)
  })
  return [...kept, ...added].sort((a, b) => b.date - a.date)
}

// Vrai pour un mail reçu : dans la boîte de réception, ni envoyé, ni
// brouillon, ni indésirable, ni à la corbeille.
export function isReceived(labelIds: readonly string[]): boolean {
  return (
    labelIds.includes('INBOX') && !labelIds.some((label) => NOT_RECEIVED_LABELS.includes(label))
  )
}

// Premier tri, d'après l'historique : les messages reçus, chacun une fois.
export function receivedMessages(added: readonly AddedMessage[]): AddedMessage[] {
  const seen = new Set<string>()
  return added.filter(({ id, labelIds }) => {
    if (seen.has(id) || !isReceived(labelIds)) return false
    seen.add(id)
    return true
  })
}

// Second tri, avec les en-têtes et les libellés relus : toujours reçus, pas
// encore lus (pas lus entre-temps sur le téléphone), et pas envoyés par le
// compte lui-même (ownEmail). Seule la boîte Principale prévient (PLU-136) :
// ni son ni notification pour Promotions, Réseaux sociaux et Notifications.
export function newMails(
  messages: readonly IncomingMessage[],
  ownEmail: string
): IncomingMessage[] {
  const own = ownEmail.toLowerCase()
  return messages.filter(
    ({ labelIds, from }) =>
      isReceived(labelIds) &&
      labelIds.includes('UNREAD') &&
      categoryOfLabels(labelIds) === 'primary' &&
      emailAddress(from) !== own
  )
}

// Réglages du son et de la notification (Paramètres > Mail).
export interface MailAlertSettings {
  sound: boolean
  newsletterSound: boolean
  notifications: boolean
}

// Ce qu'il faut faire pour les nouveaux mails d'un regard : un seul son
// (s'il est activé, au plus un toutes les MAIL_SOUND_GAP_MS, jamais pour une
// lettre d'information seule sauf réglage contraire) et les mails à notifier.
// lastSoundAt : heure du dernier son joué (0 : aucun).
export function mailAlert(
  mails: readonly NewMail[],
  settings: MailAlertSettings,
  now: number,
  lastSoundAt: number
): { sound: boolean; notify: NewMail[] } {
  const ringing = mails.filter(({ isNewsletter }) => !isNewsletter || settings.newsletterSound)
  return {
    sound: settings.sound && ringing.length > 0 && now - lastSoundAt >= MAIL_SOUND_GAP_MS,
    notify: settings.notifications ? [...mails] : []
  }
}

// Texte de la notification : l'expéditeur en titre, puis l'objet, la
// première ligne et le compte. Plusieurs mails : « 3 nouveaux messages », et
// leurs expéditeurs.
export function notificationText(mails: readonly NewMail[]): { title: string; body: string } {
  const [first] = mails
  if (!first) return { title: '', body: '' }
  const sender = (from: string): string => displayName(from) || '(expéditeur inconnu)'
  if (mails.length === 1) {
    const subject = first.subject.trim() || '(sans objet)'
    const line = first.snippet.trim()
    return {
      title: sender(first.from),
      body: [subject, line, first.account].filter((part) => part !== '').join('\n')
    }
  }
  const senders = [...new Set(mails.map(({ from }) => sender(from)))]
  const accounts = [...new Set(mails.map(({ account }) => account))]
  return {
    title: `${String(mails.length)} nouveaux messages`,
    body: [senders.join(', '), accounts.join(', ')].join('\n')
  }
}
