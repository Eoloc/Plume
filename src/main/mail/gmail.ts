// Gmail, branché à Plume Mail par l'interface de fournisseur
// (src/main/mail/provider.ts), avec l'API REST de Gmail
// (https://developers.google.com/gmail/api/reference/rest).
//
// Chaque fil de la liste demande un appel threads.get (en format metadata :
// seulement les en-têtes From, To, Subject et Date), au plus quelques-uns à
// la fois pour rester sous les quotas de Google. Le résultat est gardé en
// mémoire tant que le fil ne change pas (son historyId) : une liste rechargée
// ne redemande que les fils qui ont bougé.
//
// Un fil ouvert est lu en entier (threads.get en format full) : pour chaque
// message, ses en-têtes, sa partie text/plain, sa partie text/html et la
// liste de ses pièces (pièces jointes, images intégrées), dont le contenu
// n'est lu qu'à la demande (messages.attachments.get).

import { net } from 'electron'
import type { MailAccountId, MailMessage, MailPart, MailThread } from '../../shared/mail'
import { decodeEntities, displayName, emailAddress, splitAddresses } from '../../shared/mail-list'
import {
  MailFailure,
  type MailProvider,
  type PartSource,
  type ThreadContent,
  type ThreadPage,
  type ThreadQuery
} from './provider'

const API_URL = 'https://gmail.googleapis.com/gmail/v1/users/me'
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

// Résumé d'un fil pour la liste.
function summarize(accountId: MailAccountId, email: string, thread: GmailThread): MailThread {
  const messages = thread.messages ?? []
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
  return {
    accountId,
    id: thread.id,
    subject: header(first?.payload, 'Subject').trim(),
    // Gmail renvoie l'extrait avec ses entités HTML (&#39;…).
    snippet: decodeEntities(last?.snippet ?? ''),
    senders,
    recipients,
    date: Number(last?.internalDate ?? 0),
    messageCount: messages.length,
    unread: messages.some(({ labelIds }) => labelIds?.includes('UNREAD') ?? false)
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
  const call = async <T>(
    path: string,
    init: { method?: string; body?: string } = {},
    retried = false
  ): Promise<T | null> => {
    const token = await accessToken(retried)
    let response: Response
    try {
      response = await net.fetch(`${API_URL}/${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        ...(init.body === undefined ? {} : { body: init.body })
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
    const fields = ['From', 'To', 'Subject', 'Date']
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
        (thread.messages ?? []).map(async (message): Promise<MailMessage> => {
          const { payload } = message
          const [plain, html] = await Promise.all([
            text(message.id, findPart(payload, 'text/plain')),
            text(message.id, findPart(payload, 'text/html'))
          ])
          const parts = collectParts(message.id, payload, html)
          sources.push(...parts)
          const from = header(payload, 'From')
          return {
            id: message.id,
            from,
            to: header(payload, 'To'),
            cc: header(payload, 'Cc'),
            date: Number(message.internalDate ?? 0),
            subject: header(payload, 'Subject').trim(),
            isOwn: (message.labelIds?.includes('SENT') ?? false) || emailAddress(from) === own,
            text: plain,
            html,
            parts: parts.map(({ part }) => part),
            isNewsletter: header(payload, 'List-Unsubscribe') !== ''
          }
        })
      )
      const content: ThreadContent = {
        conversation: {
          accountId,
          threadId: thread.id,
          subject: messages[0]?.subject ?? '',
          messages
        },
        unread: (thread.messages ?? []).some(
          ({ labelIds }) => labelIds?.includes('UNREAD') ?? false
        ),
        sources
      }
      return content
    },

    readAttachment: async ({ messageId, attachmentId }) => {
      const path = `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`
      const attachment = required(await call<{ data?: string }>(path), path)
      return Buffer.from(attachment.data ?? '', 'base64url')
    },

    send: async (raw, threadId) => {
      await call('messages/send', {
        method: 'POST',
        body: JSON.stringify({
          raw: raw.toString('base64url'),
          ...(threadId === null ? {} : { threadId })
        })
      })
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
