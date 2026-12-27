// Gmail, branché à Plume Mail par l'interface de fournisseur
// (src/main/mail/provider.ts), avec l'API REST de Gmail
// (https://developers.google.com/gmail/api/reference/rest).
//
// Chaque fil de la liste demande un appel threads.get (en format metadata :
// seulement les en-têtes From, To, Cc, Subject, Date, List-Unsubscribe et
// les en-têtes de réponse Message-ID, In-Reply-To et References, de quoi
// regrouper les fils en conversations), au plus quelques-uns à
// la fois pour rester sous les quotas de Google. Le résultat est gardé en
// mémoire tant que le fil ne change pas (son historyId) : une liste rechargée
// ne redemande que les fils qui ont bougé.
//
// Un fil ouvert est lu en entier (threads.get en format full) : pour chaque
// message, ses en-têtes, sa partie text/plain, sa partie text/html et la
// liste de ses pièces (pièces jointes, images intégrées), dont le contenu
// n'est lu qu'à la demande (messages.attachments.get).
//
// Les brouillons d'un fil (libellé DRAFT) n'apparaissent ni dans la liste ni
// dans la conversation. Un message de plus de quelques Mo (pièces jointes)
// part par le point d'accès /upload de Gmail plutôt qu'en JSON.
//
// Quotas (PLU-70) : chaque appel passe par le limiteur de son compte
// (src/main/mail/quota.ts), avec la priorité de qui l'a demandé, et est refait
// seul si Google freine ou a une panne passagère ; chaque erreur de Google
// est notée dans le journal (src/main/mail/mail-log.ts). Les résumés des fils
// gardés en mémoire sont aussi enregistrés sur le disque, chiffrés
// (src/main/mail/cache-store.ts) : au démarrage, la liste s'affiche sans
// relire Gmail.
//
// Transferts (PLU-67) : un fil Gmail est découpé en morceaux (splitThread,
// src/shared/mail-forward.ts), le fil lui-même et un morceau par transfert à
// d'autres personnes. La liste reçoit un résumé par morceau ; ranger un
// morceau d'un fil découpé ne touche que ses messages (messages.batchModify,
// messages.trash), pas tout le fil.
//
// Outlook (PLU-49, src/main/mail/outlook.ts) présente ses messages comme ceux
// de Gmail et partage ce qui suit : résumé des fils, découpage, cache et
// limiteur de chaque compte (les fonctions exportées ci-dessous).

import { net } from 'electron'
import type { MailAccountId, MailMessage, MailPart, MailThread } from '../../shared/mail'
import {
  categoryOfLabels,
  classifyMessage,
  decidingMessage,
  gmailCategorySearch,
  labelsOfCategory,
  MAIL_CATEGORIES,
  type SenderKnowledge
} from '../../shared/mail-categories'
import {
  isForwardMessage,
  pieceId,
  splitThread,
  threadOfPiece,
  type SplitMessage
} from '../../shared/mail-forward'
import {
  decodeEntities,
  displayName,
  emailAddress,
  messageIdsOf,
  splitAddresses
} from '../../shared/mail-list'
import {
  gmailFolders,
  gmailLabelPath,
  isFolderLabel,
  type GmailLabelInfo
} from '../../shared/mail-folders'
import type { AddedMessage, IncomingMessage } from '../../shared/mail-live'
import { isUnverifiedSender } from '../../shared/mail-safety'
import { logMailError } from './mail-log'
import { uploadBody } from './mime'
import {
  MailFailure,
  UNREAD_PAGE_SIZE,
  type FoundMessage,
  type MailProvider,
  type PartSource,
  type ProviderFolder,
  type ReplyHeaders,
  type ThreadContent,
  type ThreadPage,
  type ThreadQuery,
  type UnreadInbox
} from './provider'
import {
  QuotaLimiter,
  sendWithRetries,
  unitCost,
  type GmailMethod,
  type GoogleResponse,
  type MailPriority
} from './quota'

const API_URL = 'https://gmail.googleapis.com/gmail/v1/users/me'
const UPLOAD_URL = 'https://gmail.googleapis.com/upload/gmail/v1/users/me'
// Au-delà, un message part par /upload (uploadType=multipart) : en JSON, son
// contenu en base64 grossit d'un tiers, et Gmail limite la taille d'une requête.
const UPLOAD_THRESHOLD_BYTES = 3 * 1024 * 1024
// Appels threads.get menés en même temps.
const METADATA_CONCURRENCY = 5
// Appels labels.get menés en même temps (non lus de chaque dossier, PLU-89).
const LABEL_CONCURRENCY = 5
// Fils gardés en mémoire, tous comptes confondus.
const MAX_CACHED_THREADS = 2000
// Historique lu à chaque regard sur les changements (PLU-68) : entrées par
// page, et pages au plus.
const HISTORY_PAGE_SIZE = 100
const HISTORY_PAGES = 3
// Changements suivis dans l'historique : de quoi savoir quels fils relire.
const HISTORY_TYPES = ['messageAdded', 'messageDeleted', 'labelAdded', 'labelRemoved']
// En-têtes lus en format metadata pour la liste.
const LIST_HEADERS = [
  'From',
  'To',
  'Cc',
  'Subject',
  'Date',
  'List-Unsubscribe',
  'Message-ID',
  'In-Reply-To',
  'References'
]

// Jeton d'accès du compte ; forceRefresh : celui qu'on a vient d'être refusé.
export type AccessToken = (forceRefresh: boolean) => Promise<string>

export interface GmailHeader {
  name: string
  value: string
}

export interface GmailPart {
  partId?: string
  mimeType?: string
  filename?: string
  headers?: GmailHeader[]
  body?: { data?: string; size?: number; attachmentId?: string }
  parts?: GmailPart[]
}

export interface GmailMessage {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  payload?: GmailPart
}

// Réponse de history.list : chaque entrée dit ce qui a changé (messages
// ajoutés, supprimés, libellés ajoutés ou retirés), avec leurs fils.
interface GmailHistory {
  history?: {
    messages?: { threadId?: string }[]
    messagesAdded?: { message: GmailMessage }[]
    messagesDeleted?: { message: { threadId?: string } }[]
    labelsAdded?: { message: { threadId?: string } }[]
    labelsRemoved?: { message: { threadId?: string } }[]
  }[]
  historyId?: string
  nextPageToken?: string
}

export interface GmailThread {
  id: string
  historyId?: string
  messages?: GmailMessage[]
}

// Un fil déjà lu : le résumé de chacun de ses morceaux (le fil lui-même en
// premier) et les identifiants Gmail de leurs messages, par morceau.
export interface CachedThread {
  historyId: string
  pieces: MailThread[]
  members: Map<string, string[]>
}

// Fils déjà lus, par compte et fil, avec l'historyId du fil.
const threadCache = new Map<string, CachedThread>()
// Prévenus quand les fils gardés d'un compte changent (enregistrement sur le disque).
const cacheListeners: ((accountId: MailAccountId) => void)[] = []
// Limiteur de chaque compte ('' : un compte en cours de connexion).
const limiters = new Map<MailAccountId, QuotaLimiter>()

const cacheKey = (accountId: MailAccountId, threadId: string): string => `${accountId}:${threadId}`

export function limiterOf(accountId: MailAccountId): QuotaLimiter {
  let limiter = limiters.get(accountId)
  if (!limiter) {
    limiter = new QuotaLimiter()
    limiters.set(accountId, limiter)
  }
  return limiter
}

// Le fil passe en dernier (le plus récemment utilisé) ; le plus ancien laisse
// sa place au-delà de MAX_CACHED_THREADS.
function touchThread(key: string, entry: CachedThread): void {
  threadCache.delete(key)
  threadCache.set(key, entry)
  if (threadCache.size > MAX_CACHED_THREADS) {
    const oldest = threadCache.keys().next().value
    if (oldest !== undefined) threadCache.delete(oldest)
  }
}

function notifyCache(accountId: MailAccountId): void {
  for (const listener of cacheListeners) listener(accountId)
}

export function rememberThread(
  accountId: MailAccountId,
  threadId: string,
  entry: CachedThread
): void {
  touchThread(cacheKey(accountId, threadId), entry)
  notifyCache(accountId)
}

export function forgetThread(accountId: MailAccountId, threadId: string): void {
  if (threadCache.delete(cacheKey(accountId, threadId))) notifyCache(accountId)
}

// Fil gardé d'un compte (il passe en dernier) ; undefined s'il ne l'est pas.
export function cachedThread(accountId: MailAccountId, threadId: string): CachedThread | undefined {
  const key = cacheKey(accountId, threadId)
  const entry = threadCache.get(key)
  if (entry) touchThread(key, entry)
  return entry
}

// Fil gardé qui contient ce message ; null s'il n'y en a pas.
export function cachedThreadOf(accountId: MailAccountId, messageId: string): string | null {
  const prefix = `${accountId}:`
  for (const [key, { members }] of threadCache) {
    if (!key.startsWith(prefix)) continue
    for (const ids of members.values()) {
      if (ids.includes(messageId)) return key.slice(prefix.length)
    }
  }
  return null
}

// Oublie les fils d'un compte retiré.
export function forgetGmailAccount(accountId: MailAccountId): void {
  for (const key of [...threadCache.keys()]) {
    if (key.startsWith(`${accountId}:`)) threadCache.delete(key)
  }
  limiters.delete(accountId)
}

// Appelée quand les fils gardés d'un compte changent.
export function onGmailCacheChange(listener: (accountId: MailAccountId) => void): void {
  cacheListeners.push(listener)
}

// Fil gardé, tel qu'il est enregistré sur le disque (src/main/mail/cache-store.ts).
export interface StoredThread {
  id: string
  historyId: string
  pieces: MailThread[]
  members: [string, string[]][]
}

// Fils gardés d'un compte, du plus récemment utilisé au plus ancien, au plus max.
export function exportGmailCache(accountId: MailAccountId, max: number): StoredThread[] {
  const prefix = `${accountId}:`
  return [...threadCache]
    .filter(([key]) => key.startsWith(prefix))
    .reverse()
    .slice(0, max)
    .map(([key, entry]) => ({
      id: key.slice(prefix.length),
      historyId: entry.historyId,
      pieces: entry.pieces,
      members: [...entry.members]
    }))
}

// Remet en mémoire les fils enregistrés d'un compte (au démarrage), sans
// remplacer un fil déjà relu depuis.
export function restoreGmailCache(
  accountId: MailAccountId,
  threads: readonly StoredThread[]
): void {
  for (const { id, historyId, pieces, members } of [...threads].reverse()) {
    const key = cacheKey(accountId, id)
    if (threadCache.has(key)) continue
    touchThread(key, { historyId, pieces, members: new Map(members) })
  }
}

// Résumés des fils gardés d'un compte (tous leurs morceaux), pour afficher
// la liste sans relire Gmail.
export function cachedGmailThreads(accountId: MailAccountId): MailThread[] {
  const prefix = `${accountId}:`
  return [...threadCache]
    .filter(([key]) => key.startsWith(prefix))
    .flatMap(([, { pieces }]) => pieces)
}

export function header(part: GmailPart | undefined, name: string): string {
  const lower = name.toLowerCase()
  return part?.headers?.find((item) => item.name.toLowerCase() === lower)?.value ?? ''
}

// Toutes les valeurs d'un en-tête répété, de haut en bas du message.
export function headerValues(part: GmailPart | undefined, name: string): string[] {
  const lower = name.toLowerCase()
  return (part?.headers ?? [])
    .filter((item) => item.name.toLowerCase() === lower)
    .map(({ value }) => value)
}

// Exécute fn sur chaque élément, au plus limit à la fois, dans l'ordre.
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

// Texte d'une partie du message, dans son jeu de caractères.
function decodeText(part: GmailPart, bytes: Buffer): string {
  const charset = /charset="?([^";]+)"?/i.exec(header(part, 'Content-Type'))?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

// Partie de texte du message (text/plain ou text/html), hors pièces jointes.
function findPart(part: GmailPart | undefined, mimeType: string): GmailPart | null {
  if (!part) return null
  const hasBody = part.body?.data !== undefined || part.body?.attachmentId !== undefined
  if (part.mimeType === mimeType && !part.filename && hasBody) return part
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType)
    if (found) return found
  }
  return null
}

// Pièces d'un message : toute partie qui n'est pas son texte et qui a un
// contenu. Une partie avec un Content-ID que le HTML désigne (cid:) est une
// image intégrée ; une autre n'est retenue que si elle a un nom de fichier.
function collectParts(
  messageId: string,
  payload: GmailPart | undefined,
  html: string
): PartSource[] {
  const sources: PartSource[] = []
  const lowerHtml = html.toLowerCase()
  const walk = (part: GmailPart): void => {
    for (const child of part.parts ?? []) walk(child)
    const mimeType = (part.mimeType ?? '').toLowerCase()
    if (mimeType.startsWith('multipart/') || part.partId === undefined) return
    const attachmentId = part.body?.attachmentId ?? null
    const data = part.body?.data ?? null
    if (attachmentId === null && data === null) return
    const filename = part.filename ?? ''
    const isText = mimeType === 'text/plain' || mimeType === 'text/html'
    if (isText && filename === '') return
    const contentId = header(part, 'Content-ID').trim().replace(/^<|>$/g, '').trim() || null
    const isInline = contentId !== null && lowerHtml.includes(`cid:${contentId.toLowerCase()}`)
    if (!isInline && filename === '') return
    const mailPart: MailPart = {
      partId: part.partId,
      filename,
      mimeType,
      size: part.body?.size ?? 0,
      contentId,
      isInline
    }
    sources.push({ messageId, part: mailPart, attachmentId, data })
  }
  if (payload) walk(payload)
  return sources
}

const hasLabel = (message: GmailMessage, label: string): boolean =>
  message.labelIds?.includes(label) ?? false

// Messages d'un morceau, sans ceux mis seuls à la corbeille (sauf s'il n'a
// que cela : un morceau entier à la corbeille).
export function shownMessages(messages: readonly GmailMessage[]): GmailMessage[] {
  const shown = messages.filter((message) => !hasLabel(message, 'TRASH'))
  return shown.length > 0 ? shown : [...messages]
}

// Ce que splitThread lit d'un message : ses en-têtes et son extrait (le même
// en format metadata et full : la liste et la lecture découpent pareil).
function splitInput(message: GmailMessage): SplitMessage {
  const { payload } = message
  return {
    from: header(payload, 'From'),
    to: header(payload, 'To'),
    cc: header(payload, 'Cc'),
    subject: header(payload, 'Subject'),
    text: decodeEntities(message.snippet ?? ''),
    messageId: header(payload, 'Message-ID'),
    inReplyTo: header(payload, 'In-Reply-To'),
    references: header(payload, 'References')
  }
}

// Morceau d'un fil Gmail (PLU-67) : le fil lui-même, ou un transfert à
// d'autres personnes avec ses réponses.
export interface Piece {
  id: string
  messages: GmailMessage[]
}

// Morceaux d'un fil, sans ses brouillons (sauf s'il n'a que cela), le fil
// lui-même en premier.
export function piecesOf(thread: GmailThread, email: string): Piece[] {
  const all = thread.messages ?? []
  const sent = all.filter((message) => !hasLabel(message, 'DRAFT'))
  const kept = sent.length > 0 ? sent : all
  const roots = splitThread(kept.map(splitInput), email)
  const pieces = new Map<number, GmailMessage[]>()
  kept.forEach((message, index) => {
    const root = roots[index] ?? 0
    pieces.set(root, [...(pieces.get(root) ?? []), message])
  })
  return [...pieces].map(([root, messages]) => ({
    id: pieceId(thread.id, root === 0 ? null : (kept[root]?.id ?? null)),
    messages
  }))
}

// Résumés et membres des morceaux d'un fil, pour le cache.
export function cacheEntry(
  accountId: MailAccountId,
  email: string,
  thread: GmailThread,
  historyId: string
): CachedThread {
  const pieces = piecesOf(thread, email)
  return {
    historyId,
    pieces: pieces.map(({ id, messages }) => summarize(accountId, email, id, messages)),
    members: new Map(pieces.map(({ id, messages }) => [id, messages.map((message) => message.id)]))
  }
}

// Message d'un service sans catégories (IMAP, Outlook), avec le libellé de la
// boîte où Plume le classe (PLU-136), comme chez Gmail.
export function withCategory(message: GmailMessage, knowledge: SenderKnowledge): GmailMessage {
  const category = classifyMessage(
    {
      sender: emailAddress(header(message.payload, 'From')),
      isNewsletter: header(message.payload, 'List-Unsubscribe') !== '',
      autoSubmitted: header(message.payload, 'Auto-Submitted')
    },
    knowledge
  )
  return { ...message, labelIds: [...(message.labelIds ?? []), ...labelsOfCategory(category)] }
}

// Résumé d'un morceau de fil pour la liste.
export function summarize(
  accountId: MailAccountId,
  email: string,
  id: string,
  pieceMessages: readonly GmailMessage[]
): MailThread {
  const messages = shownMessages(pieceMessages)
  const first = messages[0]
  const last = messages.at(-1)
  const own = email.toLowerCase()
  // Envoyé par le compte : libellé SENT, ou son adresse en expéditeur.
  const isOwn = (message: GmailMessage): boolean =>
    hasLabel(message, 'SENT') || emailAddress(header(message.payload, 'From')) === own
  const deciding = decidingMessage(messages, (message) => hasLabel(message, 'INBOX'), isOwn)
  const senders: string[] = []
  for (const message of messages) {
    const from = header(message.payload, 'From')
    const name = emailAddress(from) === own ? 'moi' : displayName(from)
    if (name !== '' && !senders.includes(name)) senders.push(name)
  }
  const recipients = splitAddresses(header(last?.payload, 'To')).map(displayName)
  const correspondents = messages
    .flatMap((message) =>
      ['From', 'To', 'Cc'].flatMap((name) => splitAddresses(header(message.payload, name)))
    )
    .map(emailAddress)
    .filter((address) => address.includes('@') && address !== own)
  const addresses = [
    ...messages.map((message) => header(message.payload, 'From')),
    ...splitAddresses(header(last?.payload, 'To')),
    ...splitAddresses(header(last?.payload, 'Cc'))
  ].filter((address) => address.includes('@'))
  const subject = header(first?.payload, 'Subject').trim()
  return {
    accountId,
    id,
    threadIds: [id],
    subject,
    // Gmail renvoie l'extrait avec ses entités HTML (&#39;…).
    snippet: decodeEntities(last?.snippet ?? ''),
    senders,
    recipients,
    date: Number(last?.internalDate ?? 0),
    firstDate: Number(first?.internalDate ?? 0),
    messageCount: messages.length,
    lastIsOwn: last !== undefined && isOwn(last),
    unread: messages.some((message) => hasLabel(message, 'UNREAD')),
    starred: messages.some((message) => hasLabel(message, 'STARRED')),
    inInbox: messages.some((message) => hasLabel(message, 'INBOX')),
    // À la corbeille : tous ses messages (un message supprimé seul laisse
    // le reste du fil à sa place).
    inTrash: messages.length > 0 && messages.every((message) => hasLabel(message, 'TRASH')),
    addresses: [...new Set(addresses)],
    correspondents: [...new Set(correspondents)],
    isNewsletter: messages.some((message) => header(message.payload, 'List-Unsubscribe') !== ''),
    messageIds: [
      ...new Set(messages.flatMap((message) => messageIdsOf(header(message.payload, 'Message-ID'))))
    ],
    citedIds: [
      ...new Set(
        ['In-Reply-To', 'References'].flatMap((name) => messageIdsOf(header(first?.payload, name)))
      )
    ],
    firstSender: emailAddress(header(first?.payload, 'From')),
    isForward:
      first !== undefined && isForwardMessage(subject, decodeEntities(first.snippet ?? '')),
    forwardTo: ['To', 'Cc']
      .flatMap((name) => splitAddresses(header(first?.payload, name)))
      .filter((address) => address.includes('@')),
    // Dossiers (PLU-89) : les libellés de l'utilisateur de ses messages.
    folders: [
      ...new Set(messages.flatMap(({ labelIds }) => (labelIds ?? []).filter(isFolderLabel)))
    ],
    category: categoryOfLabels(deciding?.labelIds ?? []),
    categorySender: emailAddress(header(deciding?.payload, 'From')),
    categoryDate: deciding && !isOwn(deciding) ? Number(deciding.internalDate ?? 0) : 0
  }
}

// Gmail pour un compte : email sert à reconnaître « moi » parmi les
// expéditeurs ; priority : qui attend les réponses (src/main/mail/quota.ts).
// Réglages « Envoyer en tant que » d'une adresse (settings.sendAs).
interface GmailSendAs {
  sendAsEmail?: string
  displayName?: string
  signature?: string
  isPrimary?: boolean
}

export function createGmail(
  accountId: MailAccountId,
  email: string,
  accessToken: AccessToken,
  priority: MailPriority = 'user'
): MailProvider {
  const limiter = limiterOf(accountId)
  // Appel à l'API (method : son nom, pour son coût et le journal), à son tour
  // dans le budget du compte, refait seul si Google freine ou a une panne
  // passagère. Un jeton refusé (401) est renouvelé une fois. null : la
  // ressource n'existe pas (404). isFull : format=full, qui coûte plus.
  // upload : envoi par le point d'accès /upload (message lourd), en
  // multipart/related : les métadonnées en JSON, puis le message.
  const call = async <T>(
    method: GmailMethod,
    path: string,
    init: {
      method?: string
      body?: string
      upload?: { metadata: unknown; raw: Buffer }
      isFull?: boolean
    } = {},
    retried = false
  ): Promise<T | null> => {
    const token = await accessToken(retried)
    const upload = init.upload ? uploadBody(init.upload.metadata, init.upload.raw) : null
    const url = upload
      ? `${UPLOAD_URL}/${path}${path.includes('?') ? '&' : '?'}uploadType=multipart`
      : `${API_URL}/${path}`
    const contentType = upload
      ? upload.contentType
      : init.body === undefined
        ? null
        : 'application/json'
    const send = (): Promise<GoogleResponse> =>
      net.fetch(url, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(contentType === null ? {} : { 'Content-Type': contentType })
        },
        ...(upload ? { body: upload.body } : init.body === undefined ? {} : { body: init.body })
      })
    let sent: Awaited<ReturnType<typeof sendWithRetries>>
    try {
      sent = await sendWithRetries(send, {
        method,
        cost: unitCost(method, init.isFull === true),
        priority,
        limiter,
        log: (entry) => {
          logMailError(accountId, entry)
        }
      })
    } catch (error) {
      throw new MailFailure('offline', String(error))
    }
    const { response, error } = sent
    if (response.status === 401 && !retried) return call<T>(method, path, init, true)
    if (response.status === 404) return null
    if (response.status === 401) throw new MailFailure('reconnect', method)
    // Un libellé du même nom existe déjà (labels.create, labels.patch).
    if (response.status === 409) throw new MailFailure('folderExists', method)
    if (error) throw new MailFailure(error.kind, `${String(response.status)} ${method}`)
    const text = response.status === 204 ? '' : await response.text()
    return text === '' ? null : (JSON.parse(text) as T)
  }

  const required = <T>(value: T | null, path: string): T => {
    if (value === null) throw new MailFailure('unknown', `introuvable : ${path}`)
    return value
  }

  // Un fil relu en format metadata et gardé en mémoire ; null s'il n'existe plus.
  const fetchThread = async (
    id: string,
    historyId: string | null
  ): Promise<CachedThread | null> => {
    const fields = LIST_HEADERS.map((name) => `metadataHeaders=${name}`).join('&')
    const path = `threads/${encodeURIComponent(id)}?format=metadata&${fields}`
    const thread = await call<GmailThread>('threads.get', path)
    if (!thread) {
      forgetThread(accountId, id)
      return null
    }
    const entry = cacheEntry(accountId, email, thread, historyId ?? thread.historyId ?? '')
    rememberThread(accountId, id, entry)
    return entry
  }

  // Morceaux d'un fil, lus en format metadata, ou gardés s'il n'a pas changé
  // (historyId ; null : celui du cache convient, quel qu'il soit).
  const loadThread = async (id: string, historyId: string | null): Promise<CachedThread> => {
    const key = cacheKey(accountId, id)
    const cached = threadCache.get(key)
    if (cached && (historyId === null || cached.historyId === historyId)) {
      touchThread(key, cached)
      return cached
    }
    const entry = await fetchThread(id, historyId)
    if (!entry) throw new MailFailure('unknown', `introuvable : fil ${id}`)
    return entry
  }

  // Identifiants (et historyId) des fils d'une page de la liste.
  const listThreadIds = async ({
    labelIds,
    category,
    search,
    pageToken,
    pageSize
  }: ThreadQuery): Promise<{
    threads: { id: string; historyId: string }[]
    nextPageToken: string | null
  }> => {
    const params = new URLSearchParams({ maxResults: String(pageSize) })
    for (const label of labelIds) params.append('labelIds', label)
    // La corbeille n'est listée que si on la demande expressément.
    if (labelIds.includes('TRASH')) params.set('includeSpamTrash', 'true')
    const terms = [category === null ? '' : gmailCategorySearch(category), search.trim()]
    const q = terms.filter((term) => term !== '').join(' ')
    if (q !== '') params.set('q', q)
    if (pageToken) params.set('pageToken', pageToken)
    const path = `threads?${params.toString()}`
    const page = required(
      await call<{
        threads?: { id: string; historyId: string }[]
        nextPageToken?: string
      }>('threads.list', path),
      path
    )
    return { threads: page.threads ?? [], nextPageToken: page.nextPageToken ?? null }
  }

  // Le morceau d'un fil qui contient ce message ; null s'il n'y est plus.
  const pieceOfMessage = async (
    threadId: string,
    messageId: string
  ): Promise<MailThread | null> => {
    const entry = await loadThread(threadId, null)
    const id = [...entry.members].find(([, ids]) => ids.includes(messageId))?.[0]
    return entry.pieces.find((piece) => piece.id === id) ?? null
  }

  // Réglages « Envoyer en tant que » de l'adresse du compte (sinon de
  // l'adresse principale) : nom affiché et signature.
  const ownSendAs = async (): Promise<GmailSendAs | undefined> => {
    const result = await call<{ sendAs?: GmailSendAs[] }>('settings.sendAs.list', 'settings/sendAs')
    const own = email.toLowerCase()
    return (
      result?.sendAs?.find((item) => item.sendAsEmail?.toLowerCase() === own) ??
      result?.sendAs?.find((item) => item.isPrimary === true)
    )
  }

  // ----- Dossiers (PLU-89) -----

  // Libellés du compte (systèmes compris), d'un seul appel.
  const listLabels = async (): Promise<GmailLabelInfo[]> =>
    (await call<{ labels?: GmailLabelInfo[] }>('labels.list', 'labels'))?.labels ?? []

  const labelOf = async (id: string): Promise<GmailLabelInfo> => {
    const path = `labels/${encodeURIComponent(id)}`
    return required(await call<GmailLabelInfo>('labels.get', path), path)
  }

  const patchLabel = async (id: string, name: string): Promise<void> => {
    await call('labels.patch', `labels/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name })
    })
  }

  return {
    getProfile: async () => {
      const profile = required(
        await call<{ emailAddress?: string; historyId?: string }>('getProfile', 'profile'),
        'profile'
      )
      return { email: profile.emailAddress ?? '', historyId: profile.historyId ?? '' }
    },

    listThreads: async (query) => {
      const page = await listThreadIds(query)
      const entries = await mapLimit(page.threads, METADATA_CONCURRENCY, (item) =>
        loadThread(item.id, item.historyId)
      )
      const result: ThreadPage = {
        threads: entries.flatMap(({ pieces }) => pieces),
        nextPageToken: page.nextPageToken
      }
      return result
    },

    cachedThreads: async (query) => {
      const page = await listThreadIds(query)
      const threads: MailThread[] = []
      const missing: { id: string; historyId: string }[] = []
      for (const item of page.threads) {
        const cached = threadCache.get(cacheKey(accountId, item.id))
        if (cached?.historyId === item.historyId) threads.push(...cached.pieces)
        else missing.push(item)
      }
      return { threads, missing, listed: page.threads.length }
    },

    refreshThreads: async (ids) => {
      const entries = await mapLimit(ids, METADATA_CONCURRENCY, async (id) => {
        const entry = await fetchThread(id, null)
        return [id, entry ? entry.pieces : null] as const
      })
      return new Map(entries)
    },

    readThread: async (id) => {
      const threadId = threadOfPiece(id)
      const path = `threads/${encodeURIComponent(threadId)}?format=full`
      const thread = required(await call<GmailThread>('threads.get', path, { isFull: true }), path)
      const entry = cacheEntry(accountId, email, thread, thread.historyId ?? '')
      rememberThread(accountId, threadId, entry)
      const pieces = piecesOf(thread, email)
      const piece = pieces.find((item) => item.id === id)
      if (!piece) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      const pieceOf = new Map(
        pieces.flatMap((item) => item.messages.map((message) => [message.id, item.id] as const))
      )
      const own = email.toLowerCase()
      const sources: PartSource[] = []
      const replyHeaders = new Map<string, ReplyHeaders>()
      // Texte d'une partie : déjà dans le message, ou à lire comme une pièce jointe.
      const text = async (messageId: string, part: GmailPart | null): Promise<string> => {
        if (!part) return ''
        const { data, attachmentId } = part.body ?? {}
        if (data !== undefined) return decodeText(part, Buffer.from(data, 'base64url'))
        if (attachmentId === undefined) return ''
        const attachmentPath = `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
        const attachment = await call<{ data?: string }>('messages.attachments.get', attachmentPath)
        return decodeText(part, Buffer.from(attachment?.data ?? '', 'base64url'))
      }
      // Les messages de tous les morceaux : ceux des autres morceaux servent
      // aux liens entre un transfert et son original. La page ne reçoit que
      // les pièces des messages du morceau demandé.
      const all = await Promise.all(
        pieces
          .flatMap(({ messages }) => shownMessages(messages))
          .map(async (message): Promise<MailMessage> => {
            const { payload } = message
            const isShown = pieceOf.get(message.id) === id
            replyHeaders.set(message.id, {
              messageId: header(payload, 'Message-ID').trim(),
              inReplyTo: header(payload, 'In-Reply-To').trim(),
              references: header(payload, 'References').trim(),
              listUnsubscribe: header(payload, 'List-Unsubscribe').trim(),
              listUnsubscribePost: header(payload, 'List-Unsubscribe-Post').trim(),
              listId: header(payload, 'List-Id').trim(),
              isSpam: message.labelIds?.includes('SPAM') ?? false
            })
            const [plain, html] = await Promise.all([
              text(message.id, findPart(payload, 'text/plain')),
              text(message.id, findPart(payload, 'text/html'))
            ])
            const parts = collectParts(message.id, payload, html)
            if (isShown) sources.push(...parts)
            const from = header(payload, 'From')
            const isOwn =
              (message.labelIds?.includes('SENT') ?? false) || emailAddress(from) === own
            return {
              id: message.id,
              threadId: thread.id,
              from,
              to: header(payload, 'To'),
              cc: header(payload, 'Cc'),
              replyTo: header(payload, 'Reply-To'),
              date: Number(message.internalDate ?? 0),
              subject: header(payload, 'Subject').trim(),
              isOwn,
              text: plain,
              html,
              parts: parts.map(({ part }) => part),
              isNewsletter: header(payload, 'List-Unsubscribe') !== '',
              // Calculé par src/main/mail/index.ts (PLU-79).
              unsubscribe: null,
              // Calculé avec les autres fils de la conversation (src/main/mail/index.ts).
              isReply: false,
              // Verdict de Google à la réception (PLU-66) : le premier en-tête
              // Authentication-Results, écrit par mx.google.com.
              isUnverified:
                !isOwn && isUnverifiedSender(headerValues(payload, 'Authentication-Results'))
            }
          })
      )
      const messages = all.filter((message) => pieceOf.get(message.id) === id)
      const content: ThreadContent = {
        conversation: {
          accountId,
          threadIds: [id],
          subject: messages[0]?.subject ?? '',
          messages,
          hasOlder: false,
          forwards: [],
          origin: null
        },
        // Le format full porte tous les en-têtes : le résumé du morceau en vient.
        summary: summarize(accountId, email, id, piece.messages),
        unread: piece.messages.some(({ labelIds }) => labelIds?.includes('UNREAD') ?? false),
        sources,
        replyHeaders,
        pieces: entry.pieces,
        others: all.filter((message) => pieceOf.get(message.id) !== id),
        pieceOf
      }
      return content
    },

    pieceMessages: async (id) => {
      const threadId = threadOfPiece(id)
      const entry = await loadThread(threadId, null)
      if (id === threadId && entry.pieces.length <= 1) return null
      const members = entry.members.get(id)
      if (!members) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      return members
    },

    findMessages: async (search, max) => {
      const params = new URLSearchParams({ q: search, maxResults: String(max) })
      const path = `messages?${params.toString()}`
      const page = required(
        await call<{ messages?: { id: string; threadId: string }[] }>('messages.list', path),
        path
      )
      const found = await mapLimit(page.messages ?? [], METADATA_CONCURRENCY, async (item) => {
        const fields = ['From', 'Subject'].map((name) => `metadataHeaders=${name}`).join('&')
        const messagePath = `messages/${encodeURIComponent(item.id)}?format=metadata&${fields}`
        const message = await call<GmailMessage>('messages.get', messagePath)
        const thread = message ? await pieceOfMessage(item.threadId, item.id) : null
        if (!message || !thread || hasLabel(message, 'DRAFT')) return null
        const result: FoundMessage = {
          id: item.id,
          from: header(message.payload, 'From'),
          subject: header(message.payload, 'Subject').trim(),
          date: Number(message.internalDate ?? 0),
          snippet: decodeEntities(message.snippet ?? ''),
          thread
        }
        return result
      })
      return found.filter((message) => message !== null)
    },

    readAttachment: async ({ messageId, attachmentId }) => {
      const path = `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
      const attachment = required(
        await call<{ data?: string }>('messages.attachments.get', path),
        path
      )
      return Buffer.from(attachment.data ?? '', 'base64url')
    },

    senderName: async () => (await ownSendAs())?.displayName?.trim() ?? '',

    // Lue avec l'autorisation gmail.modify, déjà accordée (PLU-78).
    signature: async () => (await ownSendAs())?.signature ?? '',

    // La limite de Gmail : 25 Mo de pièces jointes (MAX_MAIL_ATTACHMENTS_BYTES),
    // un peu plus une fois encodées.
    maxMessageBytes: 35 * 1024 * 1024,

    send: async (raw, threadId) => {
      const thread = threadId === null ? {} : { threadId }
      await call(
        'messages.send',
        'messages/send',
        raw.byteLength > UPLOAD_THRESHOLD_BYTES
          ? { method: 'POST', upload: { metadata: thread, raw } }
          : { method: 'POST', body: JSON.stringify({ raw: raw.toString('base64url'), ...thread }) }
      )
    },

    createDraft: async (raw, threadId) => {
      const thread = threadId === null ? {} : { threadId }
      const draft = await call<{ id?: string }>(
        'drafts.create',
        'drafts',
        raw.byteLength > UPLOAD_THRESHOLD_BYTES
          ? { method: 'POST', upload: { metadata: { message: thread }, raw } }
          : {
              method: 'POST',
              body: JSON.stringify({ message: { raw: raw.toString('base64url'), ...thread } })
            }
      )
      return required(draft?.id ?? null, 'drafts')
    },

    updateDraft: async (draftId, raw, threadId) => {
      const thread = threadId === null ? {} : { threadId }
      const path = `drafts/${encodeURIComponent(draftId)}`
      const updated = await call(
        'drafts.update',
        path,
        raw.byteLength > UPLOAD_THRESHOLD_BYTES
          ? { method: 'PUT', upload: { metadata: { id: draftId, message: thread }, raw } }
          : {
              method: 'PUT',
              body: JSON.stringify({
                id: draftId,
                message: { raw: raw.toString('base64url'), ...thread }
              })
            }
      )
      // Brouillon effacé entre-temps (dans Gmail) : la page en créera un autre.
      required(updated, path)
      return draftId
    },

    deleteDraft: async (draftId) => {
      await call('drafts.delete', `drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' })
    },

    modifyLabels: async (threadId, add, remove) => {
      await call('threads.modify', `threads/${encodeURIComponent(threadId)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove })
      })
    },

    trash: async (threadId) => {
      await call('threads.trash', `threads/${encodeURIComponent(threadId)}/trash`, {
        method: 'POST'
      })
    },

    untrash: async (threadId) => {
      await call('threads.untrash', `threads/${encodeURIComponent(threadId)}/untrash`, {
        method: 'POST'
      })
    },

    modifyMessageLabels: async (messageId, add, remove) => {
      await call('messages.modify', `messages/${encodeURIComponent(messageId)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove })
      })
    },

    modifyMessagesLabels: async (messageIds, add, remove) => {
      await call('messages.batchModify', 'messages/batchModify', {
        method: 'POST',
        body: JSON.stringify({ ids: messageIds, addLabelIds: add, removeLabelIds: remove })
      })
    },

    trashMessage: async (messageId) => {
      await call('messages.trash', `messages/${encodeURIComponent(messageId)}/trash`, {
        method: 'POST'
      })
    },

    untrashMessage: async (messageId) => {
      await call('messages.untrash', `messages/${encodeURIComponent(messageId)}/untrash`, {
        method: 'POST'
      })
    },

    // Une page d'identifiants par boîte (quatre threads.list) : labels.get sur
    // CATEGORY_… compterait aussi les mails archivés. Un fil trouvé dans deux
    // boîtes (ses messages n'ont pas la même) n'est gardé qu'une fois.
    unreadInbox: async () => {
      const pages = await Promise.all(
        MAIL_CATEGORIES.map(async (category) => {
          const page = await listThreadIds({
            labelIds: ['INBOX', 'UNREAD'],
            category,
            search: '',
            pageToken: null,
            pageSize: UNREAD_PAGE_SIZE
          })
          return { category, ...page }
        })
      )
      const result: UnreadInbox = {
        threads: [],
        missing: [],
        overflow: pages
          .filter(({ nextPageToken }) => nextPageToken !== null)
          .map(({ category }) => category)
      }
      const seen = new Set<string>()
      for (const { category, threads } of pages) {
        for (const item of threads) {
          if (seen.has(item.id)) continue
          seen.add(item.id)
          const cached = threadCache.get(cacheKey(accountId, item.id))
          if (cached?.historyId === item.historyId) result.threads.push(...cached.pieces)
          else result.missing.push({ ...item, category })
        }
      }
      return result
    },

    // Tout l'historique depuis ce point (lu, archivé… et messages ajoutés),
    // au plus HISTORY_PAGES pages : au-delà, les messages ajoutés ne sont
    // plus signalés, mais le compte compte bien comme changé, et les fils
    // changés ne sont pas tous connus (threadIds : null).
    changesSince: async (historyId) => {
      const added: AddedMessage[] = []
      const threadIds = new Set<string>()
      let changed = false
      let latest = historyId
      let pageToken: string | null = null
      let isComplete = false
      for (let pages = 0; pages < HISTORY_PAGES; pages++) {
        const params = new URLSearchParams({
          startHistoryId: historyId,
          maxResults: String(HISTORY_PAGE_SIZE)
        })
        for (const type of HISTORY_TYPES) params.append('historyTypes', type)
        if (pageToken !== null) params.set('pageToken', pageToken)
        const history = await call<GmailHistory>('history.list', `history?${params.toString()}`)
        // Google ne garde l'historique qu'un temps (une semaine environ) : 404.
        if (history === null) return { tooOld: true }
        changed ||= (history.history?.length ?? 0) > 0
        latest = history.historyId ?? latest
        for (const record of history.history ?? []) {
          for (const { message } of record.messagesAdded ?? []) {
            added.push({
              id: message.id,
              threadId: message.threadId,
              labelIds: message.labelIds ?? []
            })
          }
          const touched = [
            ...(record.messages ?? []),
            ...[
              ...(record.messagesAdded ?? []),
              ...(record.messagesDeleted ?? []),
              ...(record.labelsAdded ?? []),
              ...(record.labelsRemoved ?? [])
            ].map(({ message }) => message)
          ]
          for (const { threadId } of touched) {
            if (threadId !== undefined && threadId !== '') threadIds.add(threadId)
          }
        }
        pageToken = history.nextPageToken ?? null
        if (pageToken === null) {
          isComplete = true
          break
        }
      }
      return { changed, historyId: latest, added, threadIds: isComplete ? [...threadIds] : null }
    },

    incomingMessage: async (messageId) => {
      const fields = ['From', 'Subject', 'List-Unsubscribe']
        .map((name) => `metadataHeaders=${name}`)
        .join('&')
      const message = await call<GmailMessage>(
        'messages.get',
        `messages/${encodeURIComponent(messageId)}?format=metadata&${fields}`
      )
      if (!message) return null
      const result: IncomingMessage = {
        id: message.id,
        threadId: message.threadId,
        labelIds: message.labelIds ?? [],
        from: header(message.payload, 'From'),
        subject: header(message.payload, 'Subject').trim(),
        snippet: decodeEntities(message.snippet ?? ''),
        isNewsletter: header(message.payload, 'List-Unsubscribe') !== ''
      }
      return result
    },

    // Un fil peut avoir plusieurs libellés : on les ajoute et les retire.
    multipleFolders: true,

    // Libellés de l'utilisateur, avec le nombre de fils non lus de chacun
    // (labels.get, quelques-uns à la fois ; null si l'appel échoue).
    listFolders: async () => {
      const folders = gmailFolders(await listLabels())
      return mapLimit(folders, LABEL_CONCURRENCY, async (folder): Promise<ProviderFolder> => {
        const label = await call<{ threadsUnread?: number }>(
          'labels.get',
          `labels/${encodeURIComponent(folder.id)}`
        ).catch(() => null)
        return { ...folder, unread: label?.threadsUnread ?? null }
      })
    },

    // Un sous-libellé est un libellé nommé « Parent/Enfant ».
    createFolder: async (name, parentId) => {
      const parent = parentId === null ? [] : gmailLabelPath((await labelOf(parentId)).name ?? '')
      const label = await call<{ id?: string }>('labels.create', 'labels', {
        method: 'POST',
        body: JSON.stringify({
          name: [...parent, name.trim()].join('/'),
          labelListVisibility: 'labelShow',
          messageListVisibility: 'show'
        })
      })
      return required(label?.id ?? null, 'labels.create')
    },

    // Les sous-libellés suivent (« Ancien/2026 » devient « Nouveau/2026 »),
    // comme dans Gmail.
    renameFolder: async (id, name) => {
      const labels = await listLabels()
      const old = gmailLabelPath(labels.find((label) => label.id === id)?.name ?? '')
      if (old.length === 0) throw new MailFailure('unknown', 'libellé introuvable')
      const renamed = [...old.slice(0, -1), name.trim()]
      await patchLabel(id, renamed.join('/'))
      const prefix = `${old.join('/')}/`
      for (const label of labels) {
        const path = gmailLabelPath(label.name ?? '')
        if (label.id === id || label.type !== 'user' || !`${path.join('/')}/`.startsWith(prefix))
          continue
        await patchLabel(label.id, [...renamed, ...path.slice(old.length)].join('/'))
      }
      return id
    },

    // Les mails restent : seul le libellé disparaît (comme dans Gmail).
    deleteFolder: async (id) => {
      await call('labels.delete', `labels/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },

    // Déplacer, à la façon de Gmail : le libellé, et plus la boîte de
    // réception ('archive' : seulement plus la boîte de réception).
    moveThread: async (threadId, target) => {
      const add = target === 'inbox' ? ['INBOX'] : target === 'archive' ? [] : [target]
      const remove = target === 'inbox' ? [] : ['INBOX']
      await call('threads.modify', `threads/${encodeURIComponent(threadId)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove })
      })
    },

    moveMessages: async (messageIds, target) => {
      await call('messages.batchModify', 'messages/batchModify', {
        method: 'POST',
        body: JSON.stringify({
          ids: messageIds,
          addLabelIds: target === 'inbox' ? ['INBOX'] : target === 'archive' ? [] : [target],
          removeLabelIds: target === 'inbox' ? [] : ['INBOX']
        })
      })
    }
  }
}
