// Plume Mail : se désabonner d'une lettre d'information (PLU-79), comme dans
// Gmail, en fonctions pures (sans Electron ni DOM), testées par npm test
// (src/main/mail/mail-unsubscribe.test.ts).
//
// Une lettre d'information donne ses adresses de désabonnement dans l'en-tête
// List-Unsubscribe (RFC 2369), entre chevrons : « <https://…>, <mailto:…> ».
// Si elle porte aussi « List-Unsubscribe-Post: List-Unsubscribe=One-Click »
// (RFC 8058), son adresse https accepte un désabonnement en un clic. Plume
// choisit, dans cet ordre :
// - un clic : une requête POST envoyée par le main, sans cookies ;
// - par mail : un court message envoyé depuis le compte qui a reçu la lettre ;
// - lien seul : la page de désabonnement du site, ouverte dans un onglet.
// Seul https est accepté pour un lien : une adresse http: est ignorée.
//
// Jamais pour un message d'un expéditeur non vérifié (PLU-66) ni pour un
// spam : s'y désabonner confirmerait son adresse à un expéditeur douteux.
//
// Les en-têtes restent dans le main : la page ne reçoit que la méthode et
// l'adresse ou le site à montrer dans la confirmation (MailUnsubscribeOffer),
// et ne peut demander le désabonnement que d'un message qu'on lui a remis.

import type { MailErrorKind } from './mail'
import { parseMailto, parseRecipients } from './mail-compose.ts'
import { emailAddress } from './mail-list.ts'

export type MailUnsubscribeMethod = 'oneClick' | 'mailto' | 'link'

// Ce que le main fait pour se désabonner, d'après les en-têtes du message.
export type UnsubscribeAction =
  | { method: 'oneClick'; url: string }
  | { method: 'mailto'; to: string; subject: string; body: string }
  | { method: 'link'; url: string }

// Ce que la page reçoit avec un message qu'on peut quitter : la méthode,
// l'adresse qui recevra le mail (mailto) ou le site du lien, et la date d'un
// désabonnement déjà demandé (millisecondes ; null : jamais).
export interface MailUnsubscribeOffer {
  method: MailUnsubscribeMethod
  target: string
  requestedAt: number | null
}

// Pourquoi un désabonnement a échoué : une erreur du service de mail (envoi
// par mail, réseau), le site qui ne répond pas dans le délai (timeout) ou
// refuse (siteRefused), ou le message qui ne le permet plus (unavailable).
export type MailUnsubscribeError = MailErrorKind | 'timeout' | 'siteRefused' | 'unavailable'

export type MailUnsubscribeResult =
  | { ok: true; method: MailUnsubscribeMethod; requestedAt: number }
  | { ok: false; error: MailUnsubscribeError }

export const MAIL_UNSUBSCRIBE_ERROR_MESSAGES = {
  timeout: 'Le site de la lettre ne répond pas : réessaie plus tard.',
  siteRefused: 'Le site de la lettre a refusé le désabonnement.',
  unavailable: 'Plume Mail ne sait pas te désabonner de cette lettre.'
} as const

// Délai laissé au site pour répondre à un désabonnement en un clic.
export const UNSUBSCRIBE_TIMEOUT_MS = 10 * 1000
// Corps de la requête en un clic (RFC 8058).
export const ONE_CLICK_BODY = 'List-Unsubscribe=One-Click'
// Objet du mail de désabonnement quand le lien mailto: n'en donne pas.
export const DEFAULT_UNSUBSCRIBE_SUBJECT = 'unsubscribe'

// Au-delà, une adresse de désabonnement est ignorée (en-tête piégé).
const MAX_URI_LENGTH = 2048
const MAX_URIS = 10

// Adresses de l'en-tête List-Unsubscribe, dans l'ordre, sans les chevrons ni
// les espaces qu'un en-tête replié peut y laisser.
export function listUnsubscribeUris(value: string): string[] {
  return [...value.matchAll(/<([^<>]*)>/g)]
    .map(([, uri = '']) => uri.replace(/\s+/g, ''))
    .filter((uri) => uri !== '' && uri.length <= MAX_URI_LENGTH)
    .slice(0, MAX_URIS)
}

// Vrai : List-Unsubscribe-Post demande le désabonnement en un clic.
export function isOneClick(listUnsubscribePost: string): boolean {
  return /^\s*List-Unsubscribe\s*=\s*One-Click\s*$/i.test(listUnsubscribePost)
}

// Adresse https: utilisable (ni identifiants ni autre protocole) ; null sinon.
export function httpsUrl(uri: string): string | null {
  try {
    const url = new URL(uri)
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null
    return url.href
  } catch {
    return null
  }
}

// Mail de désabonnement d'un lien mailto: : une seule adresse (ni copie ni
// copie cachée), l'objet du lien sinon « unsubscribe », et son texte. null si
// le lien ne désigne pas exactement une adresse valide.
export function unsubscribeMail(uri: string): { to: string; subject: string; body: string } | null {
  const prefill = parseMailto(uri)
  if (!prefill) return null
  const recipients = parseRecipients(prefill.to)
  const [recipient] = recipients ?? []
  if (recipients?.length !== 1 || !recipient) return null
  return {
    to: recipient.email,
    subject: prefill.subject.trim() || DEFAULT_UNSUBSCRIBE_SUBJECT,
    body: prefill.body.trim() || DEFAULT_UNSUBSCRIBE_SUBJECT
  }
}

// Méthode choisie d'après les en-têtes : un clic (https + One-Click), sinon
// par mail, sinon le lien https seul ; null s'il n'y a rien d'utilisable.
export function unsubscribeAction(
  listUnsubscribe: string,
  listUnsubscribePost: string
): UnsubscribeAction | null {
  const uris = listUnsubscribeUris(listUnsubscribe)
  const url = uris.map(httpsUrl).find((value) => value !== null) ?? null
  if (url !== null && isOneClick(listUnsubscribePost)) return { method: 'oneClick', url }
  for (const uri of uris) {
    const mail = /^mailto:/i.test(uri) ? unsubscribeMail(uri) : null
    if (mail) return { method: 'mailto', ...mail }
  }
  return url === null ? null : { method: 'link', url }
}

// Ce qu'on sait du message, en plus de ses en-têtes.
export interface UnsubscribeContext {
  isOwn: boolean
  isUnverified: boolean
  isSpam: boolean
}

// Offre remise à la page ; null pour un message à soi, d'un expéditeur non
// vérifié, dans les spams, ou sans méthode utilisable.
export function unsubscribeOffer(
  action: UnsubscribeAction | null,
  { isOwn, isUnverified, isSpam }: UnsubscribeContext,
  requestedAt: number | null
): MailUnsubscribeOffer | null {
  if (!action || isOwn || isUnverified || isSpam) return null
  const target = action.method === 'mailto' ? action.to : new URL(action.url).hostname
  return { method: action.method, target, requestedAt }
}

// Ce qui désigne une lettre d'information pour s'en souvenir : son List-Id
// (« Nom <liste.exemple.fr> »), sinon l'adresse de son expéditeur.
export function unsubscribeKey(listId: string, from: string): string {
  const id = (/<([^<>\s]+)>/.exec(listId)?.[1] ?? '').toLowerCase()
  return id === '' ? `from:${emailAddress(from)}` : `list:${id}`
}

// « Désabonnement demandé le 9 déc. » (avec l'année si ce n'est pas celle-ci).
export function requestedLabel(time: number, now = Date.now()): string {
  const date = new Date(time)
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  const day = date.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' })
  })
  return `Désabonnement demandé le ${day}`
}
