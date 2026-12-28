// Gmail, branché à Plume Mail par l'interface de fournisseur
// (src/main/mail/provider.ts), avec l'API REST de Gmail
// (https://developers.google.com/gmail/api/reference/rest).
//
// Chaque fil de la liste demande un appel threads.get (en format metadata :
// seulement les en-têtes From, To, Cc, Subject, Date, List-Unsubscribe et
// les en-têtes de réponse Message-ID, In-Reply-To et References, de quoi
// regrouper les fils en conversations), au plus quelques-uns à
// la fois pour rester sous les quotas de Google. Le résultat est gardé en
// mémoire (src/main/mail/thread-cache.ts) tant que le fil ne change pas (son
// historyId) : une liste rechargée ne redemande que les fils qui ont bougé. Une
// longue liste arrive par petits groupes, et s'abandonne (PLU-140, loadInGroups).
//
// Un fil ouvert est lu en entier (threads.get en format full) : pour chaque
// message, ses en-têtes, sa partie text/plain, sa partie text/html et la
// liste de ses pièces (pièces jointes, images intégrées), dont le contenu
// n'est lu qu'à la demande (messages.attachments.get). Le contenu d'un message reçu
// ne change jamais : il est gardé sur le PC, tel que Gmail l'a donné (sans les
// pièces jointes), et n'est plus redemandé (PLU-141, readThread).
//
// Les brouillons d'un fil (libellé DRAFT) n'apparaissent ni dans la liste ni
// dans la conversation. Un message de plus de quelques Mo (pièces jointes)
// part par le point d'accès /upload de Gmail plutôt qu'en JSON.
//
// Quotas (PLU-70) : chaque appel passe par le limiteur de son compte
// (src/main/mail/quota.ts), avec la priorité de qui l'a demandé, et est refait
// seul si Google freine ou a une panne passagère ; chaque erreur de Google
// est notée dans le journal (src/main/mail/mail-log.ts). Les résumés des fils
// gardés en mémoire et le contenu des mails lus sont aussi enregistrés sur le
// disque, chiffrés (src/main/mail/cache-store.ts) : au démarrage, la liste
// s'affiche sans relire Gmail.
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
import { logBudgetWait, logMailError } from './mail-log'
import { uploadBody } from './mime'
import {
  goneFailure,
  MailFailure,
  UNREAD_PAGE_SIZE,
  type FoundMessage,
  type KeptContent,
  type ListOptions,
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
  MAX_BACKGROUND_CONCURRENT,
  QuotaLimiter,
  RequestAborted,
  sendWithRetries,
  unitCost,
  type GmailMethod,
  type GoogleResponse,
  type MailPriority
} from './quota'
import {
  cachedThread,
  cachedThreadOf,
  confirmThreads,
  forgetCachedAccount,
  forgetThread,
  keepContents,
  keptContents,
  readMark,
  relabelMessages,
  rememberThread,
  type CachedThread
} from './thread-cache'

const API_URL = 'https://gmail.googleapis.com/gmail/v1/users/me'
const UPLOAD_URL = 'https://gmail.googleapis.com/upload/gmail/v1/users/me'
// Au-delà, un message part par /upload (uploadType=multipart) : en JSON, son
// contenu en base64 grossit d'un tiers, et Gmail limite la taille d'une requête.
const UPLOAD_THRESHOLD_BYTES = 3 * 1024 * 1024
// Appels threads.get menés en même temps.
const METADATA_CONCURRENCY = 5
// Appels labels.get menés en même temps (non lus de chaque dossier, PLU-89).
const LABEL_CONCURRENCY = 5
// Fils lus entre deux envois d'une liste qui se remplit (PLU-140).
const PROGRESS_GROUP = 5
// Historique lu à chaque regard sur les changements (PLU-68) : entrées par
// page, et pages au plus.
const HISTORY_PAGE_SIZE = 100
const HISTORY_PAGES = 3
// Changements suivis dans l'historique : de quoi savoir quels fils relire.
const HISTORY_TYPES = ['messageAdded', 'messageDeleted', 'labelAdded', 'labelRemoved']
// Fils par page pour lire toutes leurs versions (le plus que Gmail donne, PLU-141).
const VERSIONS_PAGE_SIZE = 500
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

// Limiteur de chaque compte ('' : un compte en cours de connexion).
const limiters = new Map<MailAccountId, QuotaLimiter>()

export function limiterOf(accountId: MailAccountId): QuotaLimiter {
  let limiter = limiters.get(accountId)
  if (!limiter) {
    limiter = new QuotaLimiter()
    limiters.set(accountId, limiter)
  }
  return limiter
}

// Lectures en cours du contenu d'un fil, par « compte:priorité:fil » : une seconde
// demande attend la première.
const threadReads = new Map<string, Promise<GmailThread>>()

// Oublie le cache et le limiteur d'un compte retiré.
export function forgetGmailAccount(accountId: MailAccountId): void {
  forgetCachedAccount(accountId)
  limiters.delete(accountId)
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

// Lit les fils d'une page de la liste, au plus limit à la fois, dans l'ordre :
// known donne ceux déjà gardés et à jour, load lit les autres. onProgress reçoit
// les fils déjà connus, puis ce qui est lu, par petits groupes ; signal arrête
// la lecture (RequestAborted) : les fils pas encore demandés ne le sont plus
// (PLU-140).
export async function loadInGroups<T>(
  items: readonly T[],
  limit: number,
  known: (item: T) => CachedThread | undefined,
  load: (item: T) => Promise<CachedThread>,
  { signal, onProgress }: ListOptions = {}
): Promise<CachedThread[]> {
  const entries = items.map(known)
  const missing = items.flatMap((item, index) => (entries[index] ? [] : [{ item, index }]))
  const report = (): void => {
    onProgress?.(entries.flatMap((entry) => entry?.pieces ?? []))
  }
  if (missing.length > 0 && missing.length < items.length) report()
  let read = 0
  await mapLimit(missing, limit, async ({ item, index }) => {
    if (signal?.aborted) throw new RequestAborted()
    entries[index] = await load(item)
    read += 1
    if (read % PROGRESS_GROUP === 0 && read < missing.length && !signal?.aborted) report()
  })
  return entries.filter((entry) => entry !== undefined)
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

// Partie d'un message par sa place ; null si elle n'y est pas.
function partById(part: GmailPart | undefined, partId: string): GmailPart | null {
  if (!part) return null
  if (part.partId === partId) return part
  for (const child of part.parts ?? []) {
    const found = partById(child, partId)
    if (found) return found
  }
  return null
}

const partText = (part: GmailPart | null): string =>
  part ? decodeText(part, Buffer.from(part.body?.data ?? '', 'base64url')) : ''

// Le contenu d'un message tel qu'il se garde (PLU-141) : sans ses libellés (gardés
// avec le fil, ils changent) ni le contenu de ses pièces jointes, relues à la demande
// (attachmentId vide : à retrouver par partId). Son texte et ses images intégrées
// restent.
export function keptContent(message: GmailMessage): GmailMessage {
  const { id, threadId, snippet, internalDate, payload } = message
  const texts = [findPart(payload, 'text/plain'), findPart(payload, 'text/html')]
  const heavy = new Set(
    collectParts(id, payload, partText(texts[1] ?? null))
      .filter(({ part, data }) => data !== null && !part.isInline)
      .map(({ part }) => part.partId)
  )
  const strip = (part: GmailPart): GmailPart => {
    const { body, parts } = part
    const isStripped = part.partId !== undefined && heavy.has(part.partId)
    return {
      ...part,
      ...(isStripped
        ? { body: { size: body?.size ?? 0, attachmentId: body?.attachmentId ?? '' } }
        : {}),
      ...(parts ? { parts: parts.map(strip) } : {})
    }
  }
  return {
    id,
    threadId,
    ...(snippet === undefined ? {} : { snippet }),
    ...(internalDate === undefined ? {} : { internalDate }),
    ...(payload ? { payload: strip(payload) } : {})
  }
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
  const shown = new Set(pieces.flatMap(({ messages }) => messages))
  return {
    historyId,
    pieces: pieces.map(({ id, messages }) => summarize(accountId, email, id, messages)),
    members: new Map(pieces.map(({ id, messages }) => [id, messages.map((message) => message.id)])),
    messages: (thread.messages ?? [])
      .filter((message) => shown.has(message))
      .map(({ id, labelIds }) => ({ id, labelIds: labelIds ?? [] }))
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
  // En arrière-plan, pas plus de fils à la fois que le limiteur n'en laisse
  // passer : aucun n'attend dans la file quand la lecture est abandonnée.
  const concurrency = priority === 'background' ? MAX_BACKGROUND_CONCURRENT : METADATA_CONCURRENCY
  // Appel à l'API (method : son nom, pour son coût et le journal), à son tour
  // dans le budget du compte, refait seul si Google freine ou a une panne
  // passagère. Un jeton refusé (401) est renouvelé une fois. null : la
  // ressource n'existe pas (404). isFull : format=full, qui coûte plus.
  // upload : envoi par le point d'accès /upload (message lourd), en
  // multipart/related : les métadonnées en JSON, puis le message. signal :
  // abandonne l'appel s'il n'est pas encore parti (RequestAborted).
  const call = async <T>(
    method: GmailMethod,
    path: string,
    init: {
      method?: string
      body?: string
      upload?: { metadata: unknown; raw: Buffer }
      isFull?: boolean
      signal?: AbortSignal | undefined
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
        },
        logWait: (entry) => {
          logBudgetWait(accountId, entry)
        },
        signal: init.signal
      })
    } catch (error) {
      if (error instanceof RequestAborted) throw error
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
    historyId: string | null,
    signal?: AbortSignal
  ): Promise<CachedThread | null> => {
    const since = readMark()
    const fields = LIST_HEADERS.map((name) => `metadataHeaders=${name}`).join('&')
    const path = `threads/${encodeURIComponent(id)}?format=metadata&${fields}`
    const thread = await call<GmailThread>('threads.get', path, { signal })
    if (!thread) {
      forgetThread(accountId, id)
      return null
    }
    const entry = cacheEntry(accountId, email, thread, historyId ?? thread.historyId ?? '')
    return rememberThread(accountId, id, entry, since)
  }

  // Morceaux d'un fil, lus en format metadata, ou gardés s'il n'a pas changé
  // (historyId ; null : celui du cache convient, s'il est vérifié).
  const loadThread = async (
    id: string,
    historyId: string | null,
    signal?: AbortSignal
  ): Promise<CachedThread> => {
    const cached = cachedThread(accountId, id)
    if (cached && (historyId === null ? cached.isChecked : cached.historyId === historyId)) {
      return cached
    }
    const entry = await fetchThread(id, historyId, signal)
    if (!entry) throw goneFailure(id)
    return entry
  }

  // ----- Contenu des mails (PLU-141) -----

  // Garde le contenu de messages lus en format full. Un texte long arrive à part,
  // comme une pièce jointe : il est lu maintenant, pour ne plus l'être.
  const keepMessages = async (messages: readonly GmailMessage[]): Promise<GmailMessage[]> => {
    const completed = await Promise.all(
      messages.map(async (message) => {
        for (const mimeType of ['text/plain', 'text/html']) {
          const part = findPart(message.payload, mimeType)
          const attachmentId = part?.body?.attachmentId
          if (!part || part.body?.data !== undefined || attachmentId === undefined) continue
          const path = `messages/${encodeURIComponent(message.id)}/attachments/${encodeURIComponent(attachmentId)}`
          const attachment = await call<{ data?: string }>('messages.attachments.get', path)
          part.body = { ...part.body, data: attachment?.data ?? '' }
        }
        return message
      })
    )
    const contents = completed.map(keptContent)
    keepContents(accountId, new Map(contents.map((content) => [content.id, content])))
    return contents.map((content, index) => ({
      ...content,
      labelIds: completed[index]?.labelIds ?? []
    }))
  }

  // Le fil d'une entrée du cache, avec le contenu gardé de ses messages, et ceux dont
  // le contenu manque.
  const keptMessages = (
    threadId: string,
    entry: CachedThread
  ): { messages: GmailMessage[]; missing: string[] } => {
    const contents = keptContents(accountId, threadId)
    const messages: GmailMessage[] = []
    const missing: string[] = []
    for (const { id, labelIds } of entry.messages) {
      const content = contents.get(id) as GmailMessage | undefined
      if (content) messages.push({ ...content, labelIds })
      else missing.push(id)
    }
    return { messages, missing }
  }

  // Les messages d'un fil, avec leur contenu : ceux gardés sur le PC s'il y en a, et
  // les nouveaux lus chez Gmail. Un fil dont on a presque tout ne coûte ainsi qu'une
  // vérification (threads.get, format metadata) et son nouveau message.
  const readMessages = async (threadId: string): Promise<GmailThread> => {
    let entry = cachedThread(accountId, threadId)
    if (entry && keptMessages(threadId, entry).messages.length > 0) {
      if (!entry.isChecked) {
        const fresh = await fetchThread(threadId, null)
        if (!fresh) throw goneFailure(threadId)
        entry = cachedThread(accountId, threadId) ?? entry
      }
      const { messages, missing } = keptMessages(threadId, entry)
      const [missingId, ...others] = missing
      if (missingId === undefined) return { id: threadId, messages }
      if (others.length === 0) {
        const path = `messages/${encodeURIComponent(missingId)}?format=full`
        const message = await call<GmailMessage>('messages.get', path, { isFull: true })
        if (message) {
          const added = await keepMessages([message])
          const order = entry.messages.map(({ id }) => id)
          return {
            id: threadId,
            messages: [...messages, ...added].sort(
              (a, b) => order.indexOf(a.id) - order.indexOf(b.id)
            )
          }
        }
      }
    }
    const since = readMark()
    const path = `threads/${encodeURIComponent(threadId)}?format=full`
    const thread = await call<GmailThread>('threads.get', path, { isFull: true })
    if (!thread) {
      forgetThread(accountId, threadId)
      throw goneFailure(threadId)
    }
    rememberThread(
      accountId,
      threadId,
      cacheEntry(accountId, email, thread, thread.historyId ?? ''),
      since
    )
    return { id: threadId, messages: await keepMessages(thread.messages ?? []) }
  }

  // Un morceau de fil pour la page, à partir des messages de tout le fil ; null s'il
  // n'y est plus.
  const contentOf = (thread: GmailThread, id: string): ThreadContent | null => {
    const pieces = piecesOf(thread, email)
    const piece = pieces.find((item) => item.id === id)
    if (!piece) return null
    const pieceOf = new Map(
      pieces.flatMap((item) => item.messages.map((message) => [message.id, item.id] as const))
    )
    const own = email.toLowerCase()
    const sources: PartSource[] = []
    const replyHeaders = new Map<string, ReplyHeaders>()
    // Les messages de tous les morceaux : ceux des autres morceaux servent
    // aux liens entre un transfert et son original. La page ne reçoit que
    // les pièces des messages du morceau demandé.
    const all = pieces
      .flatMap(({ messages }) => shownMessages(messages))
      .map((message): MailMessage => {
        const { payload } = message
        replyHeaders.set(message.id, {
          messageId: header(payload, 'Message-ID').trim(),
          inReplyTo: header(payload, 'In-Reply-To').trim(),
          references: header(payload, 'References').trim(),
          listUnsubscribe: header(payload, 'List-Unsubscribe').trim(),
          listUnsubscribePost: header(payload, 'List-Unsubscribe-Post').trim(),
          listId: header(payload, 'List-Id').trim(),
          isSpam: hasLabel(message, 'SPAM')
        })
        const html = partText(findPart(payload, 'text/html'))
        const parts = collectParts(message.id, payload, html)
        if (pieceOf.get(message.id) === id) sources.push(...parts)
        const from = header(payload, 'From')
        const isOwn = hasLabel(message, 'SENT') || emailAddress(from) === own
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
          text: partText(findPart(payload, 'text/plain')),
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
    const messages = all.filter((message) => pieceOf.get(message.id) === id)
    return {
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
      unread: piece.messages.some((message) => hasLabel(message, 'UNREAD')),
      sources,
      replyHeaders,
      pieces: pieces.map((item) => summarize(accountId, email, item.id, item.messages)),
      others: all.filter((message) => pieceOf.get(message.id) !== id),
      pieceOf
    }
  }

  const keptThread = (id: string): KeptContent | null => {
    const threadId = threadOfPiece(id)
    const entry = cachedThread(accountId, threadId)
    if (!entry) return null
    const { messages, missing } = keptMessages(threadId, entry)
    const content = messages.length > 0 ? contentOf({ id: threadId, messages }, id) : null
    return content && { content, isComplete: missing.length === 0 }
  }

  // Des libellés viennent de changer chez Gmail : les copies de ces messages suivent.
  const relabel = (
    messageIds: readonly string[],
    add: readonly string[],
    remove: readonly string[]
  ): void => {
    for (const threadId of new Set(messageIds.map((id) => cachedThreadOf(accountId, id)))) {
      if (threadId !== null) relabelMessages(accountId, threadId, messageIds, add, remove)
    }
  }

  // Identifiants (et historyId) des fils d'une page de la liste.
  const listThreadIds = async (
    { labelIds, category, search, pageToken, pageSize }: ThreadQuery,
    signal?: AbortSignal
  ): Promise<{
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
      }>('threads.list', path, { signal }),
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

    listThreads: async (query, options = {}) => {
      const since = readMark()
      const page = await listThreadIds(query, options.signal)
      confirmThreads(accountId, page.threads, since)
      const entries = await loadInGroups(
        page.threads,
        concurrency,
        ({ id, historyId }) => {
          const cached = cachedThread(accountId, id)
          return cached?.historyId === historyId ? cached : undefined
        },
        ({ id, historyId }) => loadThread(id, historyId, options.signal),
        options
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
        const cached = cachedThread(accountId, item.id)
        if (cached?.historyId === item.historyId) threads.push(...cached.pieces)
        else missing.push(item)
      }
      return { threads, missing, listed: page.threads.length }
    },

    refreshThreads: async (ids) => {
      const entries = await mapLimit(ids, concurrency, async (id) => {
        const entry = await fetchThread(id, null)
        return [id, entry ? entry.pieces : null] as const
      })
      return new Map(entries)
    },

    readThread: async (id) => {
      const threadId = threadOfPiece(id)
      const key = `${accountId}:${priority}:${threadId}`
      let read = threadReads.get(key)
      if (!read) {
        read = readMessages(threadId).finally(() => {
          threadReads.delete(key)
        })
        threadReads.set(key, read)
      }
      const content = contentOf(await read, id)
      if (!content) throw new MailFailure('unknown', `morceau introuvable : ${id}`)
      return content
    },

    kept: {
      keptThread,

      threadVersions: async (pageToken) => {
        const params = new URLSearchParams({
          maxResults: String(VERSIONS_PAGE_SIZE),
          includeSpamTrash: 'true',
          fields: 'threads(id,historyId),nextPageToken'
        })
        if (pageToken !== null) params.set('pageToken', pageToken)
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

    // L'identifiant d'une pièce peut changer d'une lecture à l'autre : refusé, on
    // relit le message pour la retrouver à la même place.
    readAttachment: async ({ messageId, partId, attachmentId }) => {
      const messagePath = `messages/${encodeURIComponent(messageId)}`
      const read = async (id: string): Promise<string | null> => {
        const path = `${messagePath}/attachments/${encodeURIComponent(id)}`
        const attachment = await call<{ data?: string }>('messages.attachments.get', path)
        return attachment && (attachment.data ?? '')
      }
      let data: string | null = null
      if (attachmentId !== '') {
        try {
          data = await read(attachmentId)
        } catch (error) {
          if (!(error instanceof MailFailure) || error.kind !== 'unknown') throw error
        }
      }
      if (data === null) {
        const path = `${messagePath}?format=full`
        const message = required(
          await call<GmailMessage>('messages.get', path, { isFull: true }),
          path
        )
        const body = partById(message.payload, partId)?.body
        data = body?.data ?? (body?.attachmentId ? await read(body.attachmentId) : null)
      }
      return Buffer.from(required(data, messagePath), 'base64url')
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
      relabelMessages(accountId, threadId, null, add, remove)
    },

    trash: async (threadId) => {
      await call('threads.trash', `threads/${encodeURIComponent(threadId)}/trash`, {
        method: 'POST'
      })
      relabelMessages(accountId, threadId, null, ['TRASH'], ['INBOX'])
    },

    untrash: async (threadId) => {
      await call('threads.untrash', `threads/${encodeURIComponent(threadId)}/untrash`, {
        method: 'POST'
      })
      relabelMessages(accountId, threadId, null, [], ['TRASH'])
    },

    modifyMessageLabels: async (messageId, add, remove) => {
      await call('messages.modify', `messages/${encodeURIComponent(messageId)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove })
      })
      relabel([messageId], add, remove)
    },

    modifyMessagesLabels: async (messageIds, add, remove) => {
      await call('messages.batchModify', 'messages/batchModify', {
        method: 'POST',
        body: JSON.stringify({ ids: messageIds, addLabelIds: add, removeLabelIds: remove })
      })
      relabel(messageIds, add, remove)
    },

    trashMessage: async (messageId) => {
      await call('messages.trash', `messages/${encodeURIComponent(messageId)}/trash`, {
        method: 'POST'
      })
      relabel([messageId], ['TRASH'], ['INBOX'])
    },

    untrashMessage: async (messageId) => {
      await call('messages.untrash', `messages/${encodeURIComponent(messageId)}/untrash`, {
        method: 'POST'
      })
      relabel([messageId], [], ['TRASH'])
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
          const cached = cachedThread(accountId, item.id)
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
      relabelMessages(accountId, threadId, null, add, remove)
    },

    moveMessages: async (messageIds, target) => {
      const add = target === 'inbox' ? ['INBOX'] : target === 'archive' ? [] : [target]
      const remove = target === 'inbox' ? [] : ['INBOX']
      await call('messages.batchModify', 'messages/batchModify', {
        method: 'POST',
        body: JSON.stringify({ ids: messageIds, addLabelIds: add, removeLabelIds: remove })
      })
      relabel(messageIds, add, remove)
    }
  }
}
