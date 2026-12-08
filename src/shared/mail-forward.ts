// Plume Mail : les transferts (PLU-67), en fonctions pures (sans Electron ni
// DOM), testées par npm test (src/main/mail/mail-forward.test.ts).
//
// Un transfert part à d'autres personnes : il forme sa propre conversation,
// reliée à celle du message d'origine (« Vous avez transféré ce message à
// Paul → » d'un côté, carte « Mail d'origine » de l'autre). Ce fichier :
// - reconnaît un transfert, par son objet (« Fwd: », « TR: »…) ou par le bloc
//   d'en-tête du message transféré (« ---------- Message transféré --------- »
//   de Plume et de Gmail, « De : … Envoyé : … » d'Outlook), et lit ce bloc ;
// - découpe un fil Gmail en morceaux : le fil lui-même, puis un morceau par
//   transfert à d'autres personnes, avec les réponses à ce transfert ;
// - dit si un message est l'original d'un transfert (expéditeur, objet et
//   date du bloc).

import {
  decodeEntities,
  emailAddress,
  firstName,
  isForwardSubject,
  isReplySubject,
  messageIdsOf,
  normalizeSubject,
  peopleLabel,
  splitAddresses
} from './mail-list.ts'

// Titre du bloc d'un message transféré, n'importe où dans le texte (l'extrait
// de Gmail le met sur la même ligne que le reste) : Plume, Gmail et d'autres
// messageries, puis Apple Mail.
const FORWARD_TITLE =
  /-{2,}\s*(?:forwarded message|message transféré|weitergeleitete nachricht|mensaje reenviado|messaggio inoltrato|doorgestuurd bericht)\s*-{2,}/i
const APPLE_FORWARD_TITLE = /(?:begin forwarded message|début du message réexpédié)\s*:/i

// Vrai si le texte contient le bloc d'en-tête d'un message transféré.
export function isForwardText(text: string): boolean {
  return FORWARD_TITLE.test(text) || APPLE_FORWARD_TITLE.test(text)
}

// Vrai si le message est un transfert : un objet de transfert (« Fwd: »,
// « TR: », « WG: »…), ou, sans préfixe de réponse (« Re: Fwd: » est une
// réponse qui cite un transfert), un bloc d'en-tête de transfert dans son texte.
export function isForwardMessage(subject: string, text: string): boolean {
  if (isForwardSubject(subject)) return true
  if (isReplySubject(subject)) return false
  return isForwardText(text)
}

// Texte brut d'un message qui n'a que du HTML, assez pour y lire le bloc
// d'un transfert : une ligne par bloc (<br>, <div>, <p>…), sans balises ni
// styles, entités décodées. Rien n'est interprété : ce n'est que du texte.
export function plainText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(style|script|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li|tr|h[1-6]|blockquote)\s*>/gi, '\n')
      .replace(/<[^>]*>/g, '')
  )
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
}

// ----- Bloc d'en-tête du message transféré -----

// Ce que dit le bloc : l'expéditeur d'origine (« Jean <jean@x.fr> »), la
// date (null si elle n'a pas pu être lue), l'objet, et les deux premières
// lignes du message transféré. start : numéro de la ligne où le bloc
// commence (tout ce qui suit est le message transféré).
export interface ForwardedHeader {
  from: string
  date: number | null
  subject: string
  excerpt: string[]
  start: number
}

type HeaderField = 'from' | 'date' | 'subject' | 'to' | 'cc'

// Libellés des champs du bloc, en minuscules, dans plusieurs langues.
const FIELD_LABELS: Readonly<Record<string, HeaderField>> = {
  de: 'from',
  from: 'from',
  von: 'from',
  da: 'from',
  van: 'from',
  date: 'date',
  envoyé: 'date',
  'envoyé le': 'date',
  sent: 'date',
  gesendet: 'date',
  inviato: 'date',
  datum: 'date',
  enviado: 'date',
  fecha: 'date',
  objet: 'subject',
  subject: 'subject',
  betreff: 'subject',
  oggetto: 'subject',
  asunto: 'subject',
  onderwerp: 'subject',
  à: 'to',
  a: 'to',
  to: 'to',
  an: 'to',
  para: 'to',
  aan: 'to',
  cc: 'cc'
}

// Ligne « Libellé : valeur », le libellé parfois en gras (« *De :* » en texte brut).
const FIELD_LINE = /^\s*\*?([\p{L} ]{1,12}?)\s*\*?\s*:\s*\*?\s*(.*?)\s*$/u
// Trait qu'Outlook met avant l'en-tête du message cité.
const SEPARATOR_LINE = /^\s*[_\-—=]{8,}\s*$/
// Lignes examinées après « De : » pour y trouver la date (Outlook).
const OUTLOOK_HEADER_SPAN = 4

function fieldOf(line: string): { field: HeaderField; value: string } | null {
  const match = FIELD_LINE.exec(line)
  if (!match) return null
  const field = FIELD_LABELS[(match[1] ?? '').trim().toLowerCase()]
  return field === undefined ? null : { field, value: match[2] ?? '' }
}

const isBlank = (line: string | undefined): boolean => (line ?? '').trim() === ''

// Ligne du titre du bloc (« ---------- Forwarded message --------- »), ou,
// pour un transfert d'Outlook (outlook vrai : l'objet dit que c'est un
// transfert), la ligne « De : » suivie de près d'une date (« Envoyé : »).
// Renvoie le début du bloc et la première ligne de ses champs, ou null.
function findBlock(
  lines: readonly string[],
  outlook: boolean
): { start: number; fields: number } | null {
  const title = lines.findIndex((line) => isForwardText(line))
  if (title >= 0) return { start: title, fields: title + 1 }
  if (!outlook) return null
  for (let index = 0; index < lines.length; index++) {
    if (fieldOf(lines[index] ?? '')?.field !== 'from') continue
    for (let offset = 1; offset <= OUTLOOK_HEADER_SPAN; offset++) {
      if (fieldOf(lines[index + offset] ?? '')?.field !== 'date') continue
      const start = index > 0 && SEPARATOR_LINE.test(lines[index - 1] ?? '') ? index - 1 : index
      return { start, fields: index }
    }
  }
  return null
}

// Numéro de la ligne où commence le bloc du message transféré (titre, ou
// en-tête d'Outlook si outlook) ; lines.length s'il n'y en a pas. La bulle
// d'un transfert s'arrête là : la carte « Mail d'origine » le remplace.
export function forwardedStart(lines: readonly string[], outlook: boolean): number {
  return findBlock(lines, outlook)?.start ?? lines.length
}

// Lit le bloc d'en-tête du message transféré dans le texte d'un transfert ;
// null s'il n'y en a pas, ou s'il ne donne pas l'expéditeur. outlook : l'objet
// est celui d'un transfert, l'en-tête d'Outlook (« De : … Envoyé : … », le
// même que pour une réponse) compte alors aussi.
export function parseForwarded(text: string, outlook: boolean): ForwardedHeader | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const block = findBlock(lines, outlook)
  if (!block) return null
  const values: Partial<Record<HeaderField, string>> = {}
  let index = block.fields
  // Quelques lignes vides avant les champs (Apple Mail).
  while (index < lines.length && isBlank(lines[index]) && index < block.fields + 2) index++
  for (; index < lines.length; index++) {
    const found = fieldOf(lines[index] ?? '')
    if (!found) break
    values[found.field] ??= found.value
  }
  const from = values.from ?? ''
  if (from.trim() === '') return null
  const excerpt: string[] = []
  for (; index < lines.length && excerpt.length < 2; index++) {
    const line = (lines[index] ?? '').trim()
    if (line !== '' && !/^>+$/.test(line)) excerpt.push(line)
  }
  return {
    from: from.trim(),
    date: parseForwardDate(values.date ?? ''),
    subject: (values.subject ?? '').trim(),
    excerpt,
    start: block.start
  }
}

// Mois en français et en anglais, par leur début.
const MONTHS: readonly [RegExp, number][] = [
  [/^jan/, 0],
  [/^f[ée]v|^feb/, 1],
  [/^mar/, 2],
  [/^avr|^apr/, 3],
  [/^mai|^may/, 4],
  [/^jui?n/, 5],
  [/^jui?l/, 6],
  [/^ao[uû]|^aug/, 7],
  [/^sep/, 8],
  [/^oct/, 9],
  [/^nov/, 10],
  [/^d[ée]c/, 11]
]

const monthOf = (word: string): number | null =>
  MONTHS.find(([pattern]) => pattern.test(word.toLowerCase()))?.[1] ?? null

// Date d'un bloc de transfert, en millisecondes ; null si elle ne se lit pas.
// Formats : Gmail (« Mon, Dec 7, 2026 at 10:00 AM », « lun. 7 déc. 2026 à
// 10:00 »), Plume (« lun. 7 déc. 2026, 10:00 »), Outlook (« lundi 7 décembre
// 2026 10:00 », « Monday, December 7, 2026 10:00 AM ») et RFC 2822 (« Mon, 7
// Dec 2026 10:00:00 +0100 »). Sans fuseau, c'est l'heure locale : celle de
// qui a transféré, en général soi-même.
export function parseForwardDate(value: string): number | null {
  const text = value.trim()
  if (text === '') return null
  if (/[+-]\d{4}\b|\b(GMT|UTC)\b/.test(text)) {
    const parsed = Date.parse(text)
    if (!Number.isNaN(parsed)) return parsed
  }
  const year = /\b(\d{4})\b/.exec(text)?.[1]
  const time = /\b(\d{1,2})[:h](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?/i.exec(text)
  if (year === undefined || !time) return null
  const beforeTime = text.slice(0, time.index)
  const words = /\b(\d{1,2})(?:er)?\.?\s+([\p{L}]+)/u.exec(beforeTime)
  const reversed = /([\p{L}]+)\.?\s+(\d{1,2})\b/u.exec(beforeTime)
  let day: number | null = null
  let month: number | null = null
  if (words && monthOf(words[2] ?? '') !== null) {
    day = Number(words[1])
    month = monthOf(words[2] ?? '')
  } else if (reversed && monthOf(reversed[1] ?? '') !== null) {
    day = Number(reversed[2])
    month = monthOf(reversed[1] ?? '')
  }
  if (day === null || month === null) return null
  let hour = Number(time[1])
  const meridiem = (time[3] ?? '').toLowerCase().replace(/\./g, '')
  if (meridiem === 'pm' && hour < 12) hour += 12
  if (meridiem === 'am' && hour === 12) hour = 0
  return new Date(Number(year), month, day, hour, Number(time[2])).getTime()
}

// Écart toléré entre la date du bloc (à la minute près, heure de l'envoi) et
// celle de l'original chez Gmail (heure de réception).
export const FORWARD_DATE_TOLERANCE_MS = 5 * 60 * 1000

// Message candidat pour être l'original d'un transfert.
export interface ForwardCandidate {
  from: string
  subject: string
  date: number
}

// Vrai si le message est celui que le bloc décrit : même expéditeur, même
// objet (sans « Re: », « TR: » ni casse) et même date, à quelques minutes
// près. Une date illisible dans le bloc ne départage pas.
export function matchesForwarded(header: ForwardedHeader, candidate: ForwardCandidate): boolean {
  return (
    emailAddress(header.from) === emailAddress(candidate.from) &&
    normalizeSubject(header.subject) === normalizeSubject(candidate.subject) &&
    (header.date === null || Math.abs(header.date - candidate.date) <= FORWARD_DATE_TOLERANCE_MS)
  )
}

// Recherche Gmail de l'original décrit par le bloc : son expéditeur et son
// objet (sans préfixes ni guillemets). null : l'adresse ne se prête pas à la
// recherche.
export function forwardedSearch(header: ForwardedHeader): string | null {
  const email = emailAddress(header.from)
  if (!/^[^\s"(){}]+@[^\s"(){}]+$/.test(email)) return null
  const subject = normalizeSubject(header.subject)
    .replace(/["{}()]/g, ' ')
    .trim()
  return subject === '' ? `from:${email}` : `from:${email} subject:"${subject}"`
}

// ----- Un fil Gmail découpé en morceaux -----

// Ce qu'il faut savoir d'un message pour découper son fil : ses en-têtes
// d'adresses, d'objet et de réponse, et un texte où chercher le bloc d'un
// transfert (l'extrait de Gmail, le même dans la liste et à la lecture).
export interface SplitMessage {
  from: string
  to: string
  cc: string
  subject: string
  text: string
  messageId: string
  inReplyTo: string
  references: string
}

const addressesOf = (message: SplitMessage, fields: readonly ('from' | 'to' | 'cc')[]): string[] =>
  fields
    .flatMap((field) => splitAddresses(message[field]))
    .map(emailAddress)
    .filter((email) => email.includes('@'))

// Messages que cite un message, du plus proche au plus lointain : son
// In-Reply-To, puis ses References de la fin au début.
export function citedOrder(inReplyTo: string, references: string): string[] {
  return [...new Set([...messageIdsOf(inReplyTo), ...messageIdsOf(references).reverse()])]
}

// Découpe un fil Gmail (ses messages du plus ancien au plus récent) en
// morceaux. Pour chaque message, renvoie le numéro du premier message de son
// morceau (0 : le fil lui-même). Un message va dans le morceau du message
// qu'il cite (In-Reply-To, puis References), sinon dans le fil. Un transfert
// (isForwardMessage) envoyé à quelqu'un qui n'est pas encore dans ce morceau
// en commence un nouveau ; envoyé aux mêmes personnes, il y reste. Le compte
// (ownEmail) et celui qui transfère ne comptent pas parmi les destinataires.
export function splitThread(messages: readonly SplitMessage[], ownEmail: string): number[] {
  const own = ownEmail.toLowerCase()
  const roots: number[] = []
  const people = new Map<number, Set<string>>()
  const byMessageId = new Map<string, number>()
  messages.forEach((message, index) => {
    const cited = citedOrder(message.inReplyTo, message.references)
      .map((id) => byMessageId.get(id))
      .find((found) => found !== undefined)
    let root = cited === undefined ? 0 : (roots[cited] ?? 0)
    if (index > 0 && isForwardMessage(message.subject, message.text)) {
      const forwarder = emailAddress(message.from)
      const known = people.get(root) ?? new Set<string>()
      const recipients = addressesOf(message, ['to', 'cc']).filter(
        (email) => email !== own && email !== forwarder
      )
      if (recipients.some((email) => !known.has(email))) root = index
    }
    roots.push(root)
    const members = people.get(root) ?? new Set<string>()
    for (const email of addressesOf(message, ['from', 'to', 'cc'])) {
      if (email !== own) members.add(email)
    }
    people.set(root, members)
    for (const id of messageIdsOf(message.messageId)) byMessageId.set(id, index)
  })
  return roots
}

// Identifiant d'un morceau de fil : celui du fil Gmail pour le fil lui-même,
// « <fil>-<message> » pour un transfert (son premier message).
export function pieceId(threadId: string, firstMessageId: string | null): string {
  return firstMessageId === null ? threadId : `${threadId}-${firstMessageId}`
}

// Fil Gmail d'un morceau.
export function threadOfPiece(id: string): string {
  return id.split('-')[0] ?? id
}

// ----- Les liens entre les deux conversations -----

// Ligne sous le message transféré : « Vous avez transféré ce message à Paul
// Martin » (un seul destinataire : son nom entier), « Jean a transféré ce
// message à Paul et Léa » (à plusieurs, les prénoms).
export function forwardLineText(isOwn: boolean, by: string, recipients: readonly string[]): string {
  const names = recipients.length > 1 || !isOwn ? recipients.map(firstName) : recipients
  const who = isOwn ? 'Vous avez' : `${firstName(by) || 'Quelqu’un'} a`
  const to = peopleLabel(names)
  return to === '' ? `${who} transféré ce message` : `${who} transféré ce message à ${to}`
}
