// Gmail, branché à Plume Mail par l'interface de fournisseur
// (src/main/mail/provider.ts), avec l'API REST de Gmail
// (https://developers.google.com/gmail/api/reference/rest).
//
// Chaque fil de la liste demande un appel threads.get (en format metadata :
// seulement les en-têtes From, To, Subject et Date), au plus quelques-uns à
// la fois pour rester sous les quotas de Google. Le résultat est gardé en
// mémoire tant que le fil ne change pas (son historyId) : une liste rechargée
// ne redemande que les fils qui ont bougé.

import { net } from 'electron'
import type { MailAccountId, MailMessage, MailThread } from '../../shared/mail'
import { decodeEntities, displayName, emailAddress, splitAddresses } from '../../shared/mail-list'
import { MailFailure, type MailProvider, type ThreadPage, type ThreadQuery } from './provider'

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
function decodeBody(part: GmailPart): string {
  const data = part.body?.data
  if (!data) return ''
  const bytes = Buffer.from(data, 'base64url')
  const charset = /charset="?([^";]+)"?/i.exec(header(part, 'Content-Type'))?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

function findPart(part: GmailPart | undefined, mimeType: string): GmailPart | null {
  if (!part) return null
  if (part.mimeType === mimeType && !part.filename && part.body?.data) return part
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType)
    if (found) return found
  }
  return null
}

// Texte brut d'un message HTML : balises retirées, sauts de ligne gardés. Le
// résultat n'est affiché que comme du texte (la vraie lecture, avec son HTML,
// arrive avec PLU-47).
function htmlToText(html: string): string {
  const text = html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decodeEntities(text)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function messageText(payload: GmailPart | undefined): string {
  const plain = findPart(payload, 'text/plain')
  if (plain) return decodeBody(plain).trim()
  const html = findPart(payload, 'text/html')
  return html ? htmlToText(decodeBody(html)) : ''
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
      const last = thread.messages?.at(-1)
      const message: MailMessage = {
        from: header(last?.payload, 'From'),
        to: header(last?.payload, 'To'),
        subject: header(thread.messages?.[0]?.payload, 'Subject'),
        date: Number(last?.internalDate ?? 0),
        text: messageText(last?.payload)
      }
      return message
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
