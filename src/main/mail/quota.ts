// Quotas de Gmail (PLU-70) : ce que coûte chaque appel, le budget de chaque
// compte, le classement des erreurs de Google et les nouveaux essais. Sans
// Electron : src/main/mail/gmail.ts s'en sert pour chaque appel, et
// src/main/mail/mail-quota.test.ts le teste avec un faux Google.
//
// Google accorde à chaque utilisateur 6 000 unités par minute
// (https://developers.google.com/workspace/gmail/api/reference/quota) ; chaque
// appel en coûte quelques-unes (UNIT_COSTS). Plume s'en tient à 4 000 par
// minute et par compte (MINUTE_BUDGET) : une requête qui dépasserait le budget
// attend son tour, et les demandes d'Alexandre passent avant la liste, puis
// l'arrière-plan (compteur de non-lus, surveillance, préchargement).
//
// Quand Google freine (429, ou 403 rateLimitExceeded) ou a une panne
// passagère (500, 502, 503, 504), l'appel est refait seul, après 1, 2, 4, 8
// puis 16 s (un peu au hasard, ± 20 %), ou le délai de l'en-tête Retry-After.
// Jamais pour un envoi : un message déjà parti partirait deux fois.
//
// Outlook (PLU-49) passe par les mêmes limiteur et nouveaux essais. Microsoft
// Graph accorde 10 000 requêtes par 10 minutes et par boîte : chaque appel y
// coûte GRAPH_COST unités, soit au plus 1 000 appels par minute.

import type { MailErrorKind } from '../../shared/mail'

// ----- Coûts -----

// Appels de l'API de Gmail utilisés par Plume Mail.
export type GmailMethod =
  | 'getProfile'
  | 'threads.list'
  | 'threads.get'
  | 'threads.modify'
  | 'threads.trash'
  | 'threads.untrash'
  | 'messages.list'
  | 'messages.get'
  | 'messages.attachments.get'
  | 'messages.send'
  | 'messages.modify'
  | 'messages.batchModify'
  | 'messages.trash'
  | 'messages.untrash'
  | 'drafts.create'
  | 'drafts.update'
  | 'drafts.delete'
  | 'labels.get'
  | 'labels.list'
  | 'labels.create'
  | 'labels.patch'
  | 'labels.delete'
  | 'history.list'
  | 'settings.sendAs.list'

// Appels de Microsoft Graph utilisés par Plume Mail (src/main/mail/outlook.ts).
export type GraphMethod =
  | 'graph.me'
  | 'graph.folder'
  | 'graph.list'
  | 'graph.conversation'
  | 'graph.message'
  | 'graph.attachments'
  | 'graph.attachment'
  | 'graph.delta'
  | 'graph.update'
  | 'graph.move'
  | 'graph.send'
  | 'graph.draft'
  | 'graph.delete'
  | 'graph.createFolder'

export type MailMethod = GmailMethod | GraphMethod

// Opérations d'un compte IMAP (PLU-73), notées dans le journal seulement.
export type ImapMethod = `imap.${string}` | `smtp.${string}`

const GRAPH_COST = 4

const isGraphMethod = (method: MailMethod): method is GraphMethod => method.startsWith('graph.')

// Unités par appel (en format metadata pour threads.get et messages.get).
const UNIT_COSTS: Readonly<Record<GmailMethod, number>> = {
  getProfile: 1,
  'threads.list': 10,
  'threads.get': 40,
  'threads.modify': 10,
  'threads.trash': 10,
  'threads.untrash': 10,
  'messages.list': 5,
  'messages.get': 20,
  'messages.attachments.get': 5,
  'messages.send': 100,
  'messages.modify': 5,
  'messages.batchModify': 50,
  'messages.trash': 5,
  'messages.untrash': 5,
  'drafts.create': 10,
  'drafts.update': 15,
  'drafts.delete': 10,
  'labels.get': 1,
  'labels.list': 1,
  'labels.create': 5,
  'labels.patch': 5,
  'labels.delete': 5,
  'history.list': 2,
  'settings.sendAs.list': 1
}

// En format full (tout le message), threads.get et messages.get coûtent plus.
const FULL_COSTS: Partial<Readonly<Record<GmailMethod, number>>> = {
  'threads.get': 120,
  'messages.get': 60
}

export function unitCost(method: MailMethod, isFull = false): number {
  if (isGraphMethod(method)) return GRAPH_COST
  return (isFull ? FULL_COSTS[method] : undefined) ?? UNIT_COSTS[method]
}

// Appels jamais refaits seuls : refaits, ils pourraient avoir lieu deux fois
// (un message envoyé deux fois, deux brouillons).
const NOT_RETRIED: readonly MailMethod[] = [
  'messages.send',
  'drafts.create',
  'graph.send',
  'graph.draft',
  'graph.createFolder'
]

export const isRetried = (method: MailMethod): boolean => !NOT_RETRIED.includes(method)

// ----- Erreurs de Google -----

// Ce que dit une erreur de Google : trop de requêtes, service indisponible,
// demande refusée, ou autre chose ; reason : la raison donnée par Google
// (« userRateLimitExceeded »…), ou son statut (« RESOURCE_EXHAUSTED »).
export interface GoogleError {
  kind: Extract<MailErrorKind, 'rateLimited' | 'unavailable' | 'refused' | 'unknown'>
  reason: string
}

const RATE_LIMIT_REASONS: readonly string[] = ['rateLimitExceeded', 'userRateLimitExceeded']
const UNAVAILABLE_STATUSES: readonly number[] = [500, 502, 503, 504]

// Corps JSON d'une réponse en erreur ; null s'il n'en est pas un.
export function parseErrorBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

// Raisons et statut du corps d'erreur de Google :
//   { "error": { "code": 429, "status": "RESOURCE_EXHAUSTED",
//     "errors": [{ "reason": "rateLimitExceeded", … }] } }
// Microsoft Graph donne son code en texte : { "error": { "code": "ErrorItemNotFound" } }.
function errorDetails(body: unknown): { reasons: string[]; status: string } {
  const error =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>)['error'] : null
  if (typeof error !== 'object' || error === null) return { reasons: [], status: '' }
  const { errors, status, code } = error as Record<string, unknown>
  const reasons = Array.isArray(errors)
    ? errors.flatMap((item: unknown) => {
        const reason =
          typeof item === 'object' && item !== null
            ? (item as Record<string, unknown>)['reason']
            : null
        return typeof reason === 'string' ? [reason] : []
      })
    : []
  return {
    reasons,
    status: typeof status === 'string' ? status : typeof code === 'string' ? code : ''
  }
}

// Classe une réponse en erreur d'après son code HTTP et son corps JSON.
export function classifyGoogleError(status: number, body: unknown): GoogleError {
  const { reasons, status: googleStatus } = errorDetails(body)
  const reason = reasons[0] ?? googleStatus
  const isRateLimit =
    status === 429 ||
    (status === 403 &&
      (reasons.some((item) => RATE_LIMIT_REASONS.includes(item)) ||
        googleStatus === 'RESOURCE_EXHAUSTED'))
  if (isRateLimit) return { kind: 'rateLimited', reason }
  if (UNAVAILABLE_STATUSES.includes(status)) return { kind: 'unavailable', reason }
  if (status === 403) return { kind: 'refused', reason }
  return { kind: 'unknown', reason }
}

// ----- Nouveaux essais -----

// Nouveaux essais au plus, et délai avant le premier (il double à chaque fois,
// sans dépasser RETRY_MAX_MS), avec ± RETRY_JITTER de hasard : plusieurs
// requêtes freinées en même temps ne repartent pas ensemble.
export const MAX_RETRIES = 5
export const RETRY_BASE_MS = 1000
export const RETRY_MAX_MS = 32 * 1000
export const RETRY_JITTER = 0.2

// Délai demandé par l'en-tête Retry-After (en secondes, ou une date HTTP) ;
// null s'il n'y en a pas ou s'il est illisible.
export function retryAfterMs(value: string | null, now: number): number | null {
  if (value === null || value.trim() === '') return null
  const text = value.trim()
  if (/^\d+$/.test(text)) return Number(text) * 1000
  const date = Date.parse(text)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

// Délai avant le nouvel essai numéro retry (1 pour le premier) : celui de
// Retry-After s'il y en a un, sinon 1, 2, 4, 8, 16 s… avec un peu de hasard
// (random : entre 0 et 1). Jamais plus de RETRY_MAX_MS.
export function retryDelay(
  retry: number,
  retryAfter: string | null,
  now: number,
  random: () => number
): number {
  const asked = retryAfterMs(retryAfter, now)
  if (asked !== null) return Math.min(RETRY_MAX_MS, asked)
  const base = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, retry - 1))
  const jitter = 1 + (random() * 2 - 1) * RETRY_JITTER
  return Math.min(RETRY_MAX_MS, Math.round(base * jitter))
}

// ----- Budget par compte -----

// Qui attend la réponse : Alexandre (ouvrir une conversation, envoyer, ranger,
// rechercher), la liste affichée, ou l'arrière-plan (compteur de non-lus,
// surveillance des nouveaux mails, préchargement).
export type MailPriority = 'user' | 'list' | 'background'

const PRIORITY_RANK: Readonly<Record<MailPriority, number>> = { user: 0, list: 1, background: 2 }

// Unités par minute glissante et par compte, sous les 6 000 de Google.
export const MINUTE_BUDGET = 4000
export const BUDGET_WINDOW_MS = 60 * 1000
// Requêtes menées en même temps par compte, dont au plus
// MAX_BACKGROUND_CONCURRENT pour l'arrière-plan.
export const MAX_CONCURRENT = 5
export const MAX_BACKGROUND_CONCURRENT = 3

// Horloge du limiteur (remplacée dans les tests).
export interface LimiterClock {
  now: () => number
  // Rappelle fn dans ms millisecondes ; renvoie de quoi l'annuler.
  setTimer: (fn: () => void, ms: number) => () => void
}

const systemClock: LimiterClock = {
  now: () => Date.now(),
  setTimer: (fn, ms) => {
    const timer = setTimeout(fn, ms)
    return () => {
      clearTimeout(timer)
    }
  }
}

interface Waiter {
  cost: number
  priority: MailPriority
  order: number
  start: (release: () => void) => void
}

// Limiteur d'un compte : chaque requête demande son tour (acquire) avec son
// coût et sa priorité, et rend sa place une fois finie (release). Les
// requêtes passent par priorité, puis dans l'ordre d'arrivée ; une requête
// qui dépasserait le budget de la minute attend, et celles de moindre
// priorité attendent derrière elle.
export class QuotaLimiter {
  private readonly clock: LimiterClock
  private readonly budget: number
  // Unités dépensées, avec leur heure, sur la dernière minute.
  private spends: { at: number; cost: number }[] = []
  private waiters: Waiter[] = []
  private running = 0
  private runningBackground = 0
  private nextOrder = 0
  private cancelTimer: (() => void) | null = null

  constructor(clock: LimiterClock = systemClock, budget = MINUTE_BUDGET) {
    this.clock = clock
    this.budget = budget
  }

  // Attend son tour ; la fonction renvoyée rend la place (une seule fois).
  acquire(cost: number, priority: MailPriority): Promise<() => void> {
    return new Promise((resolve) => {
      this.waiters.push({ cost, priority, order: this.nextOrder++, start: resolve })
      this.pump()
    })
  }

  // Unités dépensées sur la dernière minute.
  spent(): number {
    this.prune()
    return this.spends.reduce((sum, { cost }) => sum + cost, 0)
  }

  // Requêtes qui attendent leur tour.
  waiting(): number {
    return this.waiters.length
  }

  private prune(): void {
    const since = this.clock.now() - BUDGET_WINDOW_MS
    this.spends = this.spends.filter(({ at }) => at > since)
  }

  // Lance les requêtes qui peuvent partir, la plus prioritaire d'abord.
  private pump(): void {
    this.waiters.sort(
      (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.order - b.order
    )
    while (this.waiters.length > 0 && this.running < MAX_CONCURRENT) {
      const index = this.waiters.findIndex(
        ({ priority }) =>
          priority !== 'background' || this.runningBackground < MAX_BACKGROUND_CONCURRENT
      )
      const waiter = this.waiters[index]
      if (!waiter) return
      const spent = this.spent()
      // Une requête plus chère que tout le budget passe seule, minute vide.
      if (spent > 0 && spent + waiter.cost > this.budget) {
        this.waitForBudget(waiter.cost)
        return
      }
      this.waiters.splice(index, 1)
      this.spends.push({ at: this.clock.now(), cost: waiter.cost })
      this.running += 1
      const isBackground = waiter.priority === 'background'
      if (isBackground) this.runningBackground += 1
      let isReleased = false
      waiter.start(() => {
        if (isReleased) return
        isReleased = true
        this.running -= 1
        if (isBackground) this.runningBackground -= 1
        this.pump()
      })
    }
  }

  // Rappelle pump quand assez d'unités seront sorties de la minute.
  private waitForBudget(cost: number): void {
    if (this.cancelTimer !== null) return
    const now = this.clock.now()
    let left = this.spent()
    let wait = 0
    for (const { at, cost: spentCost } of this.spends) {
      left -= spentCost
      wait = at + BUDGET_WINDOW_MS - now
      if (left + cost <= this.budget) break
    }
    this.cancelTimer = this.clock.setTimer(
      () => {
        this.cancelTimer = null
        this.pump()
      },
      Math.max(1, wait + 1)
    )
  }
}

// ----- Une requête, ses nouveaux essais et le journal -----

// Ce que Plume lit d'une réponse de Google (Response de net.fetch).
export interface GoogleResponse {
  ok: boolean
  status: number
  headers: { get: (name: string) => string | null }
  text: () => Promise<string>
}

// Une ligne du journal : une erreur de Google, et le nouvel essai s'il y en a un.
export interface MailLogEntry {
  method: MailMethod | ImapMethod
  status: number
  reason: string
  // Numéro de l'essai qui a échoué (1 : le premier envoi).
  attempt: number
  // Délai avant le nouvel essai ; null : pas de nouvel essai.
  delayMs: number | null
  // Unités dépensées par le compte sur la dernière minute.
  spent: number
}

export interface RetryOptions {
  method: MailMethod
  cost: number
  priority: MailPriority
  limiter: QuotaLimiter
  log: (entry: MailLogEntry) => void
  sleep?: (ms: number) => Promise<void>
  random?: () => number
  now?: () => number
}

const sleepFor = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

// Envoie une requête (send) à son tour, et la refait seule tant que Google
// freine ou a une panne passagère, au plus MAX_RETRIES fois (jamais pour un
// appel qui ne doit pas être refait). Renvoie la dernière réponse et, si elle
// est en erreur, son classement (son corps a alors été lu). Chaque erreur est
// notée au journal (log). Une erreur du réseau (send rejette) remonte telle quelle.
export async function sendWithRetries(
  send: () => Promise<GoogleResponse>,
  options: RetryOptions
): Promise<{ response: GoogleResponse; error: GoogleError | null }> {
  const { method, cost, priority, limiter, log } = options
  const sleep = options.sleep ?? sleepFor
  const random = options.random ?? Math.random
  const now = options.now ?? Date.now
  for (let attempt = 1; ; attempt++) {
    const release = await limiter.acquire(cost, priority)
    let response: GoogleResponse
    let body: string
    try {
      response = await send()
      if (response.ok) return { response, error: null }
      body = await response.text().catch(() => '')
    } finally {
      release()
    }
    const error = classifyGoogleError(response.status, parseErrorBody(body))
    const canRetry =
      isRetried(method) &&
      (error.kind === 'rateLimited' || error.kind === 'unavailable') &&
      attempt <= MAX_RETRIES
    const delayMs = canRetry
      ? retryDelay(attempt, response.headers.get('Retry-After'), now(), random)
      : null
    log({
      method,
      status: response.status,
      reason: error.reason,
      attempt,
      delayMs,
      spent: limiter.spent()
    })
    if (delayMs === null) return { response, error }
    await sleep(delayMs)
  }
}

const pad = (value: number): string => String(value).padStart(2, '0')

// Heure d'une ligne du journal (« 2026-12-09 14:03:07 »).
export function logTime(at: Date): string {
  return (
    `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ` +
    `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
  )
}

// Ligne du journal, sans jeton, adresse, objet ni contenu de mail :
//   2026-12-08 10:15:02  Perso  threads.get  429 rateLimitExceeded  essai 1  nouvel essai dans 1,1 s  1240 unités/min

export function logLine(at: Date, account: string, entry: MailLogEntry): string {
  const time = logTime(at)
  const retry =
    entry.delayMs === null
      ? 'pas de nouvel essai'
      : `nouvel essai dans ${(entry.delayMs / 1000).toFixed(1).replace('.', ',')} s`
  return [
    time,
    account.replace(/\s+/g, ' ').trim() || '?',
    entry.method,
    `${String(entry.status)} ${entry.reason || '-'}`,
    `essai ${String(entry.attempt)}`,
    retry,
    `${String(entry.spent)} unités/min`
  ].join('  ')
}
