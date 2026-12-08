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

import { net } from 'electron'
import type { MailAccountId, MailMessage, MailPart, MailThread } from '../../shared/mail'
import {
  decodeEntities,
  displayName,
  emailAddress,
  messageIdsOf,
  splitAddresses
} from '../../shared/mail-list'
import { isUnverifiedSender } from '../../shared/mail-safety'
import { uploadBody } from './mime'
import {
  MailFailure,
  type MailProvider,
  type PartSource,
  type ReplyHeaders,
  type ThreadContent,
  type ThreadPage,
  type ThreadQuery
} from './provider'

const API_URL = 'https://gmail.googleapis.com/gmail/v1/users/me'
const UPLOAD_URL = 'https://gmail.googleapis.com/upload/gmail/v1/users/me'
// Au-delà, un message part par /upload (uploadType=multipart) : en JSON, son
// contenu en base64 grossit d'un tiers, et Gmail limite la taille d'une requête.
const UPLOAD_THRESHOLD_BYTES = 3 * 1024 * 1024
// Appels threads.get menés en même temps.
const METADATA_CONCURRENCY = 5
// Fils gardés en mémoire, tous comptes confondus.
const MAX_CACHED_THREADS = 2000

// Jeton d'accès du compte ; forceRefresh : celui qu'on a vient d'être refusé.
export type AccessToken = (forceRefresh: boolean) => Promise<string>

interface GmailHeader {
  name: string
  value: string
}

interface GmailPart {
  partId?: string
  mimeType?: string
  filename?: string
  headers?: GmailHeader[]
  body?: { data?: string; size?: number; attachmentId?: string }
  parts?: GmailPart[]
}

interface GmailMessage {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  payload?: GmailPart
}

interface GmailThread {
  id: string
  historyId?: string
  messages?: GmailMessage[]
}

// Résumé des fils déjà lus, par compte et fil, avec l'historyId du fil.
const threadCache = new Map<string, { historyId: string; thread: MailThread }>()

function rememberThread(key: string, historyId: string, thread: MailThread): void {
  threadCache.delete(key)
  threadCache.set(key, { historyId, thread })
  // Le plus ancien (le premier inséré) laisse sa place.
  if (threadCache.size > MAX_CACHED_THREADS) {
    const oldest = threadCache.keys().next().value
    if (oldest !== undefined) threadCache.delete(oldest)
  }
}

// Oublie les fils d'un compte retiré.
export function forgetGmailAccount(accountId: MailAccountId): void {
  for (const key of [...threadCache.keys()]) {
    if (key.startsWith(`${accountId}:`)) threadCache.delete(key)
  }
}

function header(part: GmailPart | undefined, name: string): string {
  const lower = name.toLowerCase()
  return part?.headers?.find((item) => item.name.toLowerCase() === lower)?.value ?? ''
}

// Toutes les valeurs d'un en-tête répété, de haut en bas du message.
function headerValues(part: GmailPart | undefined, name: string): string[] {
  const lower = name.toLowerCase()
  return (part?.headers ?? [])
    .filter((item) => item.name.toLowerCase() === lower)
    .map(({ value }) => value)
}

// Exécute fn sur chaque élément, au plus limit à la fois, dans l'ordre.
async function mapLimit<T, R>(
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

// Messages d'un fil, sans ses brouillons ni ceux mis seuls à la corbeille
// (sauf s'il n'a que cela : un brouillon seul, un fil entier à la corbeille).
function sentMessages(thread: GmailThread): GmailMessage[] {
  const all = thread.messages ?? []
  const sent = all.filter((message) => !hasLabel(message, 'DRAFT'))
  const kept = sent.length > 0 ? sent : all
  const shown = kept.filter((message) => !hasLabel(message, 'TRASH'))
  return shown.length > 0 ? shown : kept
}

// Résumé d'un fil pour la liste.
function summarize(accountId: MailAccountId, email: string, thread: GmailThread): MailThread {
  const messages = sentMessages(thread)
  const first = messages[0]
  const last = messages.at(-1)
  const own = email.toLowerCase()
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
  return {
    accountId,
    id: thread.id,
    threadIds: [thread.id],
    subject: header(first?.payload, 'Subject').trim(),
    // Gmail renvoie l'extrait avec ses entités HTML (&#39;…).
    snippet: decodeEntities(last?.snippet ?? ''),
    senders,
    recipients,
    date: Number(last?.internalDate ?? 0),
    firstDate: Number(first?.internalDate ?? 0),
    messageCount: messages.length,
    // Envoyé par le compte : libellé SENT, ou son adresse en expéditeur.
    lastIsOwn:
      last !== undefined &&
      (hasLabel(last, 'SENT') || emailAddress(header(last.payload, 'From')) === own),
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
    firstSender: emailAddress(header(first?.payload, 'From'))
  }
}

// Gmail pour un compte : email sert à reconnaître « moi » parmi les expéditeurs.
export function createGmail(
  accountId: MailAccountId,
  email: string,
  accessToken: AccessToken
): MailProvider {
  // Appel à l'API ; un jeton refusé (401) est renouvelé une fois. null :
  // la ressource n'existe pas (404).
  // upload : envoi par le point d'accès /upload (message lourd), en
  // multipart/related : les métadonnées en JSON, puis le message.
  const call = async <T>(
    path: string,
    init: { method?: string; body?: string; upload?: { metadata: unknown; raw: Buffer } } = {},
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
    let response: Response
    try {
      response = await net.fetch(url, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(contentType === null ? {} : { 'Content-Type': contentType })
        },
        ...(upload ? { body: upload.body } : init.body === undefined ? {} : { body: init.body })
      })
    } catch (error) {
      throw new MailFailure('offline', String(error))
    }
    if (response.status === 401 && !retried) return call<T>(path, init, true)
    if (response.status === 404) return null
    if (response.status === 401) throw new MailFailure('reconnect', path)
    if (!response.ok) throw new MailFailure('unknown', `${String(response.status)} ${path}`)
    if (response.status === 204) return null
    return (await response.json()) as T
  }

  const required = <T>(value: T | null, path: string): T => {
    if (value === null) throw new MailFailure('unknown', `introuvable : ${path}`)
    return value
  }

  const threadSummary = async (id: string, historyId: string): Promise<MailThread> => {
    const key = `${accountId}:${id}`
    const cached = threadCache.get(key)
    if (cached && cached.historyId === historyId) return cached.thread
    const fields = [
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
      .map((name) => `metadataHeaders=${name}`)
      .join('&')
    const path = `threads/${encodeURIComponent(id)}?format=metadata&${fields}`
    const thread = summarize(accountId, email, required(await call<GmailThread>(path), path))
    rememberThread(key, historyId, thread)
    return thread
  }

  return {
    getProfile: async () => {
      const profile = required(
        await call<{ emailAddress?: string; historyId?: string }>('profile'),
        'profile'
      )
      return { email: profile.emailAddress ?? '', historyId: profile.historyId ?? '' }
    },

    listThreads: async ({ labelIds, search, pageToken, pageSize }: ThreadQuery) => {
      const params = new URLSearchParams({ maxResults: String(pageSize) })
      for (const label of labelIds) params.append('labelIds', label)
      // La corbeille n'est listée que si on la demande expressément.
      if (labelIds.includes('TRASH')) params.set('includeSpamTrash', 'true')
      if (search.trim() !== '') params.set('q', search.trim())
      if (pageToken) params.set('pageToken', pageToken)
      const path = `threads?${params.toString()}`
      const page = required(
        await call<{
          threads?: { id: string; historyId: string }[]
          nextPageToken?: string
        }>(path),
        path
      )
      const threads = await mapLimit(page.threads ?? [], METADATA_CONCURRENCY, (item) =>
        threadSummary(item.id, item.historyId)
      )
      const result: ThreadPage = { threads, nextPageToken: page.nextPageToken ?? null }
      return result
    },

    readThread: async (threadId) => {
      const path = `threads/${encodeURIComponent(threadId)}?format=full`
      const thread = required(await call<GmailThread>(path), path)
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
        const attachment = await call<{ data?: string }>(attachmentPath)
        return decodeText(part, Buffer.from(attachment?.data ?? '', 'base64url'))
      }
      const messages = await Promise.all(
        sentMessages(thread).map(async (message): Promise<MailMessage> => {
          const { payload } = message
          replyHeaders.set(message.id, {
            messageId: header(payload, 'Message-ID').trim(),
            inReplyTo: header(payload, 'In-Reply-To').trim(),
            references: header(payload, 'References').trim()
          })
          const [plain, html] = await Promise.all([
            text(message.id, findPart(payload, 'text/plain')),
            text(message.id, findPart(payload, 'text/html'))
          ])
          const parts = collectParts(message.id, payload, html)
          sources.push(...parts)
          const from = header(payload, 'From')
          const isOwn = (message.labelIds?.includes('SENT') ?? false) || emailAddress(from) === own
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
            // Calculé avec les autres fils de la conversation (src/main/mail/index.ts).
            isReply: false,
            // Verdict de Google à la réception (PLU-66) : le premier en-tête
            // Authentication-Results, écrit par mx.google.com.
            isUnverified:
              !isOwn && isUnverifiedSender(headerValues(payload, 'Authentication-Results'))
          }
        })
      )
      const content: ThreadContent = {
        conversation: {
          accountId,
          threadIds: [thread.id],
          subject: messages[0]?.subject ?? '',
          messages,
          hasOlder: false
        },
        // Le format full porte tous les en-têtes : le résumé du fil en vient.
        summary: summarize(accountId, email, thread),
        unread: (thread.messages ?? []).some(
          ({ labelIds }) => labelIds?.includes('UNREAD') ?? false
        ),
        sources,
        replyHeaders
      }
      return content
    },

    readAttachment: async ({ messageId, attachmentId }) => {
      const path = `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
      const attachment = required(await call<{ data?: string }>(path), path)
      return Buffer.from(attachment.data ?? '', 'base64url')
    },

    senderName: async () => {
      const result = await call<{
        sendAs?: { sendAsEmail?: string; displayName?: string; isPrimary?: boolean }[]
      }>('settings/sendAs')
      const own = email.toLowerCase()
      const entry =
        result?.sendAs?.find((item) => item.sendAsEmail?.toLowerCase() === own) ??
        result?.sendAs?.find((item) => item.isPrimary === true)
      return entry?.displayName?.trim() ?? ''
    },

    send: async (raw, threadId) => {
      const thread = threadId === null ? {} : { threadId }
      await call(
        'messages/send',
        raw.byteLength > UPLOAD_THRESHOLD_BYTES
          ? { method: 'POST', upload: { metadata: thread, raw } }
          : { method: 'POST', body: JSON.stringify({ raw: raw.toString('base64url'), ...thread }) }
      )
    },

    createDraft: async (raw, threadId) => {
      const thread = threadId === null ? {} : { threadId }
      const draft = await call<{ id?: string }>(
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
    },

    deleteDraft: async (draftId) => {
      await call(`drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' })
    },

    modifyLabels: async (threadId, add, remove) => {
      await call(`threads/${encodeURIComponent(threadId)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove })
      })
    },

    trash: async (threadId) => {
      await call(`threads/${encodeURIComponent(threadId)}/trash`, { method: 'POST' })
    },

    untrash: async (threadId) => {
      await call(`threads/${encodeURIComponent(threadId)}/untrash`, { method: 'POST' })
    },

    modifyMessageLabels: async (messageId, add, remove) => {
      await call(`messages/${encodeURIComponent(messageId)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove })
      })
    },

    trashMessage: async (messageId) => {
      await call(`messages/${encodeURIComponent(messageId)}/trash`, { method: 'POST' })
    },

    untrashMessage: async (messageId) => {
      await call(`messages/${encodeURIComponent(messageId)}/untrash`, { method: 'POST' })
    },

    inboxUnread: async () => {
      const label = required(await call<{ threadsUnread?: number }>('labels/INBOX'), 'labels/INBOX')
      return label.threadsUnread ?? 0
    },

    changesSince: async (historyId) => {
      const params = new URLSearchParams({ startHistoryId: historyId, maxResults: '1' })
      const history = await call<{ history?: unknown[]; historyId?: string }>(
        `history?${params.toString()}`
      )
      // Google ne garde l'historique qu'un temps (une semaine environ) : 404.
      if (history === null) return { tooOld: true }
      return {
        changed: (history.history?.length ?? 0) > 0,
        historyId: history.historyId ?? historyId
      }
    }
  }
}
