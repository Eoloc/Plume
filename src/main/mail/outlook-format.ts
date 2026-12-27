// Outlook (PLU-49) : ce qui traduit Microsoft Graph dans la langue de Plume
// Mail, en fonctions pures, sans Electron. src/main/mail/outlook.ts s'en sert
// pour chaque appel, et src/main/mail/outlook-format.test.ts les teste.
//
// Plume Mail a été écrit pour Gmail : fils, libellés (INBOX, UNREAD…), en-têtes
// des messages et recherche à la façon de Gmail. Un message de Graph y est
// donc présenté comme un message de Gmail (asGmailMessage) : ses dossiers et
// ses états deviennent des libellés, ses champs des en-têtes. Le résumé des
// fils, leur découpage en transferts et le cache restent ceux de Gmail
// (src/main/mail/gmail.ts).

import type { GmailHeader, GmailMessage } from './gmail'

// ----- Identifiants -----

// Graph écrit ses identifiants en base64 « pour adresse » (avec « - » et
// « _ ») ; Plume Mail réserve « - » à ses morceaux de fil
// (« <fil>-<message> », src/shared/mail-forward.ts). Il devient « . »,
// absent du base64.
export const toLocalId = (graphId: string): string => graphId.replace(/-/g, '.')
export const toGraphId = (localId: string): string => localId.replace(/\./g, '-')

// ----- Messages -----

export interface GraphRecipient {
  emailAddress?: { name?: string; address?: string }
}

export interface GraphMessage {
  id: string
  conversationId?: string
  conversationIndex?: string
  changeKey?: string
  subject?: string
  bodyPreview?: string
  from?: GraphRecipient
  toRecipients?: GraphRecipient[]
  ccRecipients?: GraphRecipient[]
  bccRecipients?: GraphRecipient[]
  replyTo?: GraphRecipient[]
  receivedDateTime?: string
  sentDateTime?: string
  isRead?: boolean
  isDraft?: boolean
  flag?: { flagStatus?: string }
  parentFolderId?: string
  internetMessageId?: string
  internetMessageHeaders?: { name?: string; value?: string }[]
  singleValueExtendedProperties?: { id?: string; value?: string }[]
  body?: { contentType?: string; content?: string }
  hasAttachments?: boolean
}

// Propriétés MAPI lues avec chaque message (Graph ne donne pas ces en-têtes,
// sauf pour un message reçu, et seulement tous ensemble) : In-Reply-To,
// References, List-Unsubscribe, et Auto-Submitted (PLU-136), que Microsoft range
// sous le nom de l'en-tête (PS_INTERNET_HEADERS) : ce nom compte ses majuscules,
// d'où les deux écritures.
export const EXTENDED_HEADERS: Readonly<Record<string, string>> = {
  'String 0x1042': 'In-Reply-To',
  'String 0x1039': 'References',
  'String 0x1045': 'List-Unsubscribe',
  'String {00020386-0000-0000-C000-000000000046} Name Auto-Submitted': 'Auto-Submitted',
  'String {00020386-0000-0000-C000-000000000046} Name auto-submitted': 'Auto-Submitted'
}

// En-têtes Internet gardés d'un message reçu (internetMessageHeaders).
const INTERNET_HEADERS = [
  'Authentication-Results',
  'List-Unsubscribe',
  'List-Unsubscribe-Post',
  'List-Id'
]

// $expand qui demande ces propriétés.
export const EXTENDED_EXPAND = `singleValueExtendedProperties($filter=${Object.keys(
  EXTENDED_HEADERS
)
  .map((id) => `id eq '${id}'`)
  .join(' or ')})`

// Identifiants (Graph) des dossiers connus du compte ; '' : dossier absent.
export interface OutlookFolders {
  inbox: string
  sentitems: string
  deleteditems: string
  junkemail: string
  drafts: string
  archive: string
  outbox: string
}

// Identifiants des dossiers connus (ceux qui ne sont pas des dossiers de
// l'utilisateur, PLU-89).
export const knownFolderIds = (folders: OutlookFolders): Set<string> =>
  new Set(
    [
      folders.inbox,
      folders.sentitems,
      folders.deleteditems,
      folders.junkemail,
      folders.drafts,
      folders.archive,
      folders.outbox
    ].filter((id) => id !== '')
  )

// Libellés Gmail d'un message : son dossier (boîte de réception, envoyés,
// éléments supprimés, courrier indésirable, brouillons), lu ou non, et
// l'indicateur de suivi (STARRED). Un message d'un autre dossier (Archive, ou
// un dossier à soi) n'en a aucun : il est archivé. Un dossier à soi (PLU-89)
// ajoute son identifiant, qui lui sert de libellé.
export function messageLabels(message: GraphMessage, folders: OutlookFolders): string[] {
  const folder = message.parentFolderId ?? ''
  const labels: string[] = []
  const isIn = (id: string): boolean => id !== '' && folder === id
  if (folder !== '' && !knownFolderIds(folders).has(folder)) labels.push(folder)
  if (isIn(folders.inbox)) labels.push('INBOX')
  if (isIn(folders.sentitems)) labels.push('SENT')
  if (isIn(folders.deleteditems)) labels.push('TRASH')
  if (isIn(folders.junkemail)) labels.push('SPAM')
  if (message.isDraft === true || isIn(folders.drafts)) labels.push('DRAFT')
  if (message.isRead === false) labels.push('UNREAD')
  if (message.flag?.flagStatus === 'flagged') labels.push('STARRED')
  return labels
}

// Une adresse comme dans un en-tête : « Jean Dupont <jean@exemple.fr> », le
// nom entre guillemets s'il contient une virgule ou un autre séparateur.
export function formatRecipient(recipient: GraphRecipient | undefined): string {
  const email = recipient?.emailAddress?.address?.trim() ?? ''
  const name = (recipient?.emailAddress?.name ?? '').replace(/["\\\r\n]/g, '').trim()
  if (email === '') return name
  if (name === '' || name.toLowerCase() === email.toLowerCase()) return email
  return /[,;:<>@()[\]]/.test(name) ? `"${name}" <${email}>` : `${name} <${email}>`
}

const formatRecipients = (recipients: readonly GraphRecipient[] | undefined): string =>
  (recipients ?? [])
    .map(formatRecipient)
    .filter((value) => value !== '')
    .join(', ')

// Heure d'un message (millisecondes) : sa réception, ou son envoi.
export function messageTime(message: GraphMessage): number {
  const time = Date.parse(message.receivedDateTime ?? message.sentDateTime ?? '')
  return Number.isNaN(time) ? 0 : time
}

// En-têtes d'un message rebâtis à partir de ses champs.
function messageHeaders(message: GraphMessage): GmailHeader[] {
  const headers: GmailHeader[] = [
    { name: 'From', value: formatRecipient(message.from) },
    { name: 'To', value: formatRecipients(message.toRecipients) },
    { name: 'Cc', value: formatRecipients(message.ccRecipients) },
    { name: 'Reply-To', value: formatRecipients(message.replyTo) },
    { name: 'Subject', value: message.subject ?? '' },
    { name: 'Message-ID', value: message.internetMessageId ?? '' }
  ]
  for (const { id, value } of message.singleValueExtendedProperties ?? []) {
    const name = Object.entries(EXTENDED_HEADERS).find(
      ([known]) => known.toLowerCase() === (id ?? '').toLowerCase()
    )?.[1]
    if (name !== undefined && value) headers.push({ name, value })
  }
  // En-têtes Internet d'un message reçu (format complet seulement) : le
  // verdict de Microsoft à la réception (PLU-66), et de quoi se désabonner
  // d'une lettre d'information (PLU-79) ; List-Unsubscribe seulement s'il
  // manquait aux propriétés MAPI.
  const hasListUnsubscribe = headers.some(({ name }) => name === 'List-Unsubscribe')
  for (const { name, value } of message.internetMessageHeaders ?? []) {
    const known = INTERNET_HEADERS.find((header) => header.toLowerCase() === name?.toLowerCase())
    if (known === undefined || !value) continue
    if (known === 'List-Unsubscribe' && hasListUnsubscribe) continue
    headers.push({ name: known, value })
  }
  return headers.filter(({ value }) => value !== '')
}

// Un message de Graph présenté comme un message de Gmail (format metadata) :
// identifiants pour Plume Mail, libellés, extrait, heure et en-têtes.
export function asGmailMessage(message: GraphMessage, folders: OutlookFolders): GmailMessage {
  return {
    id: toLocalId(message.id),
    threadId: toLocalId(message.conversationId ?? message.id),
    labelIds: messageLabels(message, folders),
    snippet: (message.bodyPreview ?? '').replace(/\s+/g, ' ').trim(),
    internalDate: String(messageTime(message)),
    payload: { headers: messageHeaders(message) }
  }
}

// ----- Recherche -----

// Recherche demandée à Graph : un filtre OData ($filter), ou une recherche
// KQL ($search) ; null : rien à chercher.
export type GraphSearch = { filter: string } | { search: string } | null

const quoteOData = (value: string): string => `'${value.replace(/'/g, "''")}'`

// Un mot de la recherche de Gmail dans la syntaxe KQL d'Outlook ; null : il
// n'a pas d'équivalent (is:, in:, label:…) et est laissé de côté.
function kqlTerm(term: string, email: string): string | null {
  const match = /^([a-z_]+):(.*)$/i.exec(term)
  if (!match) return term
  const name = (match[1] ?? '').toLowerCase()
  const value = match[2] ?? ''
  const own = (text: string): string => (text.toLowerCase() === 'me' ? email : text)
  switch (name) {
    case 'from':
    case 'to':
    case 'cc':
    case 'bcc':
    case 'subject':
      return value === '' ? null : `${name}:${own(value)}`
    case 'has':
      return value.toLowerCase() === 'attachment' ? 'hasattachments:true' : null
    case 'is':
    case 'in':
    case 'label':
    case 'category':
    case 'rfc822msgid':
    case 'newer_than':
    case 'older_than':
    case 'after':
    case 'before':
      return null
    default:
      return term
  }
}

// Traduit une recherche écrite à la façon de Gmail (celles de la page et
// celles de Plume Mail : rfc822msgid:, from:, subject:"…", {a b} pour « a ou
// b ») pour Graph. email : l'adresse du compte (« me »).
export function graphSearch(search: string, email: string): GraphSearch {
  const text = search.trim()
  if (text === '') return null
  const messageId = /^rfc822msgid:(\S+)$/i.exec(text)?.[1]
  if (messageId !== undefined) {
    const id = messageId.replace(/^<|>$/g, '')
    return { filter: `internetMessageId eq ${quoteOData(`<${id}>`)}` }
  }
  const terms = text.match(/\{[^}]*\}|[^\s:]+:"[^"]*"|"[^"]*"|\S+/g) ?? []
  const parts = terms.flatMap((term): string[] => {
    if (term.startsWith('{') && term.endsWith('}')) {
      const options = term
        .slice(1, -1)
        .trim()
        .split(/\s+/)
        .map((option) => kqlTerm(option, email))
        .filter((option) => option !== null)
      if (options.length === 0) return []
      return [options.length === 1 ? (options[0] ?? '') : `(${options.join(' OR ')})`]
    }
    const translated = kqlTerm(term, email)
    return translated === null ? [] : [translated]
  })
  if (parts.length === 0) return null
  return { search: parts.join(' ') }
}

// Valeur du paramètre $search : la recherche entre guillemets, les siens
// protégés par une barre oblique inverse.
export const searchParam = (search: string): string =>
  `"${search.replace(/\\/g, '').replace(/"/g, '\\"')}"`

// ----- Réponses -----

// Différence entre l'an 1601 (FILETIME de Windows) et 1970, en millisecondes.
const FILETIME_EPOCH_MS = 11644473600000n

// En-tête Thread-Index d'une réponse : l'index de conversation du message
// auquel on répond, suivi d'un bloc de 5 octets (MS-OXOMSG 2.2.1.3 : l'écart
// de temps avec le début de la conversation, puis 4 bits au hasard et 4 bits
// de séquence). Exchange s'en sert pour ranger la réponse dans la même
// conversation. null si l'index est illisible.
export function replyThreadIndex(parent: string, now: number, random: number): string | null {
  const bytes = Buffer.from(parent, 'base64')
  if (bytes.length < 22 || (bytes.length - 22) % 5 !== 0) return null
  // Le bloc d'en-tête garde les 40 bits de poids fort de son heure (FILETIME).
  const start = BigInt(`0x${bytes.subarray(1, 6).toString('hex')}`) << 24n
  const current = (BigInt(Math.floor(now)) + FILETIME_EPOCH_MS) * 10000n
  const delta = current > start ? current - start : 0n
  const block =
    delta < 1n << 49n ? (delta >> 18n) & 0x7fffffffn : (1n << 31n) | ((delta >> 23n) & 0x7fffffffn)
  const child = Buffer.alloc(5)
  child.writeUInt32BE(Number(block), 0)
  child[4] = (Math.floor(random * 16) & 0x0f) << 4
  return Buffer.concat([bytes, child]).toString('base64')
}
