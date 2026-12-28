// Tests des quotas de Gmail (src/main/mail/quota.ts, PLU-70) : classement des
// erreurs de Google, délais des nouveaux essais, limiteur par compte, une
// requête refaite face à un faux Google, ligne du journal ; et, côté liste,
// le compteur de non-lus depuis le cache et l'actualisation fil par fil.
// Lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import { unreadByCategory } from '../../shared/mail-list.ts'
import {
  applyThreadChanges,
  checkDelay,
  MAIL_RATE_LIMIT_RETRY_MS,
  MAIL_RETRY_DELAYS_MS
} from '../../shared/mail-live.ts'
import {
  classifyGoogleError,
  logLine,
  MAX_RETRIES,
  parseErrorBody,
  QuotaLimiter,
  RequestAborted,
  retryDelay,
  sendWithRetries,
  unitCost,
  waitLogLine,
  type BudgetWaitEntry,
  type GoogleResponse,
  type LimiterClock,
  type MailLogEntry
} from './quota.ts'

// Corps d'erreur réels de l'API de Gmail.
const BODY_429 = JSON.stringify({
  error: {
    code: 429,
    message: 'Too many concurrent requests for user. Retry after 2026-12-07T10:15:02.000Z',
    errors: [
      {
        message: 'Too many concurrent requests for user.',
        domain: 'global',
        reason: 'rateLimitExceeded'
      }
    ],
    status: 'RESOURCE_EXHAUSTED'
  }
})
const BODY_403_USER_RATE = JSON.stringify({
  error: {
    code: 403,
    message: 'User Rate Limit Exceeded',
    errors: [
      {
        message: 'User Rate Limit Exceeded',
        domain: 'usageLimits',
        reason: 'userRateLimitExceeded'
      }
    ]
  }
})
const BODY_403_EXHAUSTED = JSON.stringify({
  error: { code: 403, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' }
})
const BODY_403_SCOPES = JSON.stringify({
  error: {
    code: 403,
    message: 'Request had insufficient authentication scopes.',
    errors: [
      { message: 'Insufficient Permission', domain: 'global', reason: 'insufficientPermissions' }
    ],
    status: 'PERMISSION_DENIED'
  }
})
const BODY_503 = JSON.stringify({
  error: {
    code: 503,
    message: 'The service is currently unavailable.',
    errors: [{ message: 'Backend Error', domain: 'global', reason: 'backendError' }],
    status: 'UNAVAILABLE'
  }
})

describe('classifyGoogleError', () => {
  test('429 : trop de requêtes', () => {
    assert.deepEqual(classifyGoogleError(429, parseErrorBody(BODY_429)), {
      kind: 'rateLimited',
      reason: 'rateLimitExceeded'
    })
  })

  test('429 sans corps lisible : trop de requêtes', () => {
    assert.equal(classifyGoogleError(429, parseErrorBody('<html>')).kind, 'rateLimited')
  })

  test('403 userRateLimitExceeded : trop de requêtes', () => {
    assert.deepEqual(classifyGoogleError(403, parseErrorBody(BODY_403_USER_RATE)), {
      kind: 'rateLimited',
      reason: 'userRateLimitExceeded'
    })
  })

  test('403 RESOURCE_EXHAUSTED : trop de requêtes', () => {
    assert.deepEqual(classifyGoogleError(403, parseErrorBody(BODY_403_EXHAUSTED)), {
      kind: 'rateLimited',
      reason: 'RESOURCE_EXHAUSTED'
    })
  })

  test('403 pour une autre raison : refusé', () => {
    assert.deepEqual(classifyGoogleError(403, parseErrorBody(BODY_403_SCOPES)), {
      kind: 'refused',
      reason: 'insufficientPermissions'
    })
  })

  test('500, 502, 503, 504 : indisponible', () => {
    assert.deepEqual(classifyGoogleError(503, parseErrorBody(BODY_503)), {
      kind: 'unavailable',
      reason: 'backendError'
    })
    for (const status of [500, 502, 504]) {
      assert.equal(classifyGoogleError(status, null).kind, 'unavailable')
    }
  })

  test('le reste : inconnu', () => {
    assert.equal(classifyGoogleError(400, null).kind, 'unknown')
    assert.equal(classifyGoogleError(501, null).kind, 'unknown')
  })
})

describe('retryDelay', () => {
  const middle = (): number => 0.5

  test('1, 2, 4, 8, 16 s, puis 32 s au plus', () => {
    const delays = [1, 2, 3, 4, 5, 6, 7].map((retry) => retryDelay(retry, null, 0, middle))
    assert.deepEqual(delays, [1000, 2000, 4000, 8000, 16000, 32000, 32000])
  })

  test('± 20 % de hasard', () => {
    assert.equal(
      retryDelay(3, null, 0, () => 0),
      3200
    )
    assert.equal(
      retryDelay(3, null, 0, () => 1),
      4800
    )
    assert.equal(
      retryDelay(6, null, 0, () => 1),
      32000
    )
  })

  test('Retry-After en secondes', () => {
    assert.equal(retryDelay(1, '7', 0, middle), 7000)
  })

  test('Retry-After en date HTTP', () => {
    const now = Date.parse('2026-12-07T10:15:00Z')
    assert.equal(retryDelay(1, 'Mon, 07 Dec 2026 10:15:05 GMT', now, middle), 5000)
  })

  test('Retry-After trop long : 32 s au plus', () => {
    assert.equal(retryDelay(1, '120', 0, middle), 32000)
  })

  test('Retry-After illisible : le délai habituel', () => {
    assert.equal(retryDelay(2, 'bientôt', 0, middle), 2000)
  })
})

describe('unitCost', () => {
  test('coûts de Google, format full compris', () => {
    assert.equal(unitCost('threads.list'), 10)
    assert.equal(unitCost('threads.get'), 40)
    assert.equal(unitCost('threads.get', true), 120)
    assert.equal(unitCost('messages.get', true), 60)
    assert.equal(unitCost('history.list'), 2)
    assert.equal(unitCost('labels.get', true), 1)
  })
})

// Horloge factice : le temps n'avance que quand le test le dit.
function fakeClock(): { clock: LimiterClock; advance: (ms: number) => void } {
  let now = 0
  const timers: { at: number; fn: () => void; isActive: boolean }[] = []
  return {
    clock: {
      now: () => now,
      setTimer: (fn, ms) => {
        const timer = { at: now + ms, fn, isActive: true }
        timers.push(timer)
        return () => {
          timer.isActive = false
        }
      }
    },
    advance: (ms) => {
      now += ms
      for (const timer of timers) {
        if (timer.isActive && timer.at <= now) {
          timer.isActive = false
          timer.fn()
        }
      }
    }
  }
}

// Laisse les promesses déjà résolues avancer.
const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve)
  })

describe('QuotaLimiter', () => {
  test('une requête qui dépasserait le budget attend que la minute passe', async () => {
    const { clock, advance } = fakeClock()
    const limiter = new QuotaLimiter(clock, 100)
    const first = await limiter.acquire(80, 'user')
    first()
    let isStarted = false
    void limiter.acquire(40, 'user').then((release) => {
      isStarted = true
      release()
    })
    await settle()
    assert.equal(isStarted, false)
    assert.equal(limiter.spent(), 80)
    advance(59_000)
    await settle()
    assert.equal(isStarted, false)
    advance(2_000)
    await settle()
    assert.equal(isStarted, true)
    assert.equal(limiter.spent(), 40)
  })

  test('Alexandre passe avant la liste, la liste avant l’arrière-plan', async () => {
    const { clock, advance } = fakeClock()
    const limiter = new QuotaLimiter(clock, 100)
    const blocker = await limiter.acquire(100, 'user')
    blocker()
    const order: string[] = []
    const ask = (name: string, priority: 'user' | 'list' | 'background'): void => {
      void limiter.acquire(10, priority).then((release) => {
        order.push(name)
        release()
      })
    }
    ask('compteur', 'background')
    ask('liste', 'list')
    ask('conversation', 'user')
    await settle()
    assert.deepEqual(order, [])
    advance(61_000)
    await settle()
    assert.deepEqual(order, ['conversation', 'liste', 'compteur'])
  })

  test('5 requêtes à la fois, dont 3 en arrière-plan', async () => {
    const limiter = new QuotaLimiter(fakeClock().clock, 4000)
    const releases: (() => void)[] = []
    let started = 0
    const ask = (priority: 'user' | 'background'): void => {
      void limiter.acquire(1, priority).then((release) => {
        started += 1
        releases.push(release)
      })
    }
    for (let index = 0; index < 4; index++) ask('background')
    await settle()
    assert.equal(started, 3)
    ask('user')
    ask('user')
    ask('user')
    await settle()
    assert.equal(started, 5)
    assert.equal(limiter.waiting(), 2)
    releases[0]?.()
    await settle()
    assert.equal(started, 6)
  })
})

describe('QuotaLimiter : deux plafonds (PLU-140)', () => {
  const ask = async (
    limiter: QuotaLimiter,
    priority: 'user' | 'list' | 'background',
    count: number
  ): Promise<() => number> => {
    let started = 0
    for (let index = 0; index < count; index++) {
      void limiter.acquire(40, priority).then((release) => {
        started += 1
        release()
      })
    }
    await settle()
    return () => started
  }

  test('l’arrière-plan s’arrête à 4 000, la liste passe encore, jamais plus de 5 500', async () => {
    const { clock, advance } = fakeClock()
    const limiter = new QuotaLimiter(clock)
    const background = await ask(limiter, 'background', 120)
    assert.equal(background(), 100)
    assert.equal(limiter.spent(), 4000)
    const list = await ask(limiter, 'list', 40)
    assert.equal(list(), 37)
    assert.equal(limiter.spent(), 5480)
    advance(61_000)
    await settle()
    // La liste d'abord, puis le reste de l'arrière-plan.
    assert.equal(list(), 40)
    assert.equal(background(), 120)
  })

  test('une liste arrivée pendant l’attente du fond a son propre minuteur', async () => {
    const { clock, advance } = fakeClock()
    const limiter = new QuotaLimiter(clock, 200, 100)
    ;(await limiter.acquire(40, 'list'))()
    advance(30_000)
    ;(await limiter.acquire(60, 'background'))()
    // Le fond attend la sortie des deux dépenses : 60 s après la seconde.
    const background = await ask(limiter, 'background', 1)
    ;(await limiter.acquire(100, 'list'))()
    const list = await ask(limiter, 'list', 1)
    assert.equal(list(), 0)
    advance(30_002)
    await settle()
    assert.equal(list(), 1)
    assert.equal(background(), 0)
  })

  test('une demande abandonnée quitte la file, et laisse passer la suivante', async () => {
    const { clock, advance } = fakeClock()
    const limiter = new QuotaLimiter(clock, 100)
    ;(await limiter.acquire(80, 'list'))()
    const left = new AbortController()
    const waits: number[] = []
    const abandoned = limiter.acquire(90, 'list', {
      signal: left.signal,
      onBudgetWait: (ms) => waits.push(ms)
    })
    const next = limiter.acquire(20, 'list')
    advance(5000)
    left.abort()
    await assert.rejects(abandoned, RequestAborted)
    ;(await next)()
    assert.equal(limiter.waiting(), 0)
    assert.equal(limiter.spent(), 100)
    assert.deepEqual(waits, [5000])
    await assert.rejects(limiter.acquire(1, 'list', { signal: left.signal }), RequestAborted)
  })

  test('une requête retenue plus de 2 s est notée, une plus courte non', async () => {
    const { clock, advance } = fakeClock()
    const limiter = new QuotaLimiter(clock, 100)
    const waits: BudgetWaitEntry[] = []
    const send = (): Promise<unknown> =>
      sendWithRetries(() => Promise.resolve(new Response('{}')), {
        method: 'threads.get',
        cost: 80,
        priority: 'list',
        limiter,
        log: () => undefined,
        logWait: (entry) => waits.push(entry)
      })
    await send()
    assert.deepEqual(waits, [])
    advance(59_000)
    const short = send()
    advance(1001)
    await short
    assert.deepEqual(waits, [])
    const long = send()
    advance(60_001)
    await long
    assert.deepEqual(waits, [
      { method: 'threads.get', priority: 'list', waitedMs: 60_001, cost: 80, spent: 80 }
    ])
  })

  test('ligne du journal d’une attente', () => {
    assert.equal(
      waitLogLine(new Date(2026, 11, 28, 10, 15, 2), 'Perso', {
        method: 'threads.get',
        priority: 'list',
        waitedMs: 12_340,
        cost: 40,
        spent: 5480
      }),
      '2026-12-28 10:15:02  Perso  threads.get  attente du budget  liste  12,3 s  40 unités  5480 unités/min'
    )
  })
})

// Faux Google : répond dans l'ordre les codes donnés (le dernier se répète).
function fakeGoogle(
  statuses: number[],
  body = BODY_429,
  retryAfter: string | null = null
): { send: () => Promise<GoogleResponse>; calls: () => number } {
  let calls = 0
  return {
    send: () => {
      const status = statuses[Math.min(calls, statuses.length - 1)] ?? 200
      calls += 1
      return Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name: string) => (name === 'Retry-After' ? retryAfter : null) },
        text: () => Promise.resolve(status === 200 ? '{"id":"1"}' : body)
      })
    },
    calls: () => calls
  }
}

describe('sendWithRetries', () => {
  const options = (log: MailLogEntry[], sleeps: number[]) => ({
    cost: 40,
    priority: 'list' as const,
    limiter: new QuotaLimiter(fakeClock().clock),
    log: (entry: MailLogEntry) => {
      log.push(entry)
    },
    sleep: (ms: number) => {
      sleeps.push(ms)
      return Promise.resolve()
    },
    random: () => 0.5,
    now: () => 0
  })

  test('429 deux fois puis 200 : la réponse, et deux lignes au journal', async () => {
    const google = fakeGoogle([429, 429, 200])
    const log: MailLogEntry[] = []
    const sleeps: number[] = []
    const { response, error } = await sendWithRetries(google.send, {
      ...options(log, sleeps),
      method: 'threads.get'
    })
    assert.equal(response.status, 200)
    assert.equal(error, null)
    assert.equal(google.calls(), 3)
    assert.deepEqual(sleeps, [1000, 2000])
    assert.deepEqual(
      log.map(({ status, reason, attempt, delayMs }) => ({ status, reason, attempt, delayMs })),
      [
        { status: 429, reason: 'rateLimitExceeded', attempt: 1, delayMs: 1000 },
        { status: 429, reason: 'rateLimitExceeded', attempt: 2, delayMs: 2000 }
      ]
    )
    assert.equal(log[1]?.spent, 80)
  })

  test('Retry-After est respecté', async () => {
    const google = fakeGoogle([503, 200], BODY_503, '3')
    const sleeps: number[] = []
    await sendWithRetries(google.send, { ...options([], sleeps), method: 'history.list' })
    assert.deepEqual(sleeps, [3000])
  })

  test('panne qui dure : abandon après MAX_RETRIES nouveaux essais', async () => {
    const google = fakeGoogle([503], BODY_503)
    const log: MailLogEntry[] = []
    const sleeps: number[] = []
    const { error } = await sendWithRetries(google.send, {
      ...options(log, sleeps),
      method: 'threads.list'
    })
    assert.deepEqual(error, { kind: 'unavailable', reason: 'backendError' })
    assert.equal(google.calls(), MAX_RETRIES + 1)
    assert.equal(sleeps.length, MAX_RETRIES)
    assert.equal(log.at(-1)?.delayMs, null)
  })

  test('un envoi en erreur n’est jamais refait', async () => {
    const google = fakeGoogle([429, 200])
    const log: MailLogEntry[] = []
    const sleeps: number[] = []
    const { error } = await sendWithRetries(google.send, {
      ...options(log, sleeps),
      method: 'messages.send'
    })
    assert.equal(error?.kind, 'rateLimited')
    assert.equal(google.calls(), 1)
    assert.deepEqual(sleeps, [])
    assert.equal(log.length, 1)
    assert.equal(log[0]?.delayMs, null)
  })

  test('une demande refusée n’est pas refaite', async () => {
    const google = fakeGoogle([403, 200], BODY_403_SCOPES)
    const { error } = await sendWithRetries(google.send, {
      ...options([], []),
      method: 'labels.get'
    })
    assert.equal(error?.kind, 'refused')
    assert.equal(google.calls(), 1)
  })

  test('le limiteur rend sa place même si le réseau échoue', async () => {
    const limiter = new QuotaLimiter(fakeClock().clock)
    await assert.rejects(
      sendWithRetries(() => Promise.reject(new Error('hors ligne')), {
        ...options([], []),
        limiter,
        method: 'threads.get'
      })
    )
    const release = await limiter.acquire(1, 'user')
    release()
  })
})

describe('logLine', () => {
  test('heure, compte, appel, code, raison, essai, délai, unités', () => {
    const line = logLine(new Date(2026, 11, 8, 9, 5, 3), 'Perso', {
      method: 'threads.get',
      status: 429,
      reason: 'rateLimitExceeded',
      attempt: 2,
      delayMs: 2180,
      spent: 1240
    })
    assert.equal(
      line,
      '2026-12-08 09:05:03  Perso  threads.get  429 rateLimitExceeded  essai 2  nouvel essai dans 2,2 s  1240 unités/min'
    )
  })

  test('sans nouvel essai', () => {
    const line = logLine(new Date(2026, 0, 1), 'Pro', {
      method: 'messages.send',
      status: 500,
      reason: '',
      attempt: 1,
      delayMs: null,
      spent: 100
    })
    assert.match(line, /messages\.send {2}500 - {2}essai 1 {2}pas de nouvel essai/)
  })
})

describe('checkDelay après un freinage de Gmail', () => {
  test('nouvel essai dans 30 s, comme l’annonce la page', () => {
    assert.equal(checkDelay(true, 1, true), MAIL_RATE_LIMIT_RETRY_MS)
    assert.equal(checkDelay(false, 3, true), 30_000)
    assert.equal(checkDelay(true, 1, false), MAIL_RETRY_DELAYS_MS[0])
  })
})

// Résumé de fil minimal pour la liste.
function thread(id: string, fields: Partial<MailThread> = {}): MailThread {
  return {
    accountId: 'a1',
    id,
    threadIds: [id],
    subject: `Objet ${id}`,
    snippet: '',
    senders: ['Paul'],
    recipients: [],
    date: 0,
    firstDate: 0,
    messageCount: 1,
    lastIsOwn: false,
    unread: false,
    starred: false,
    inInbox: true,
    inTrash: false,
    addresses: [],
    correspondents: ['paul@exemple.fr'],
    isNewsletter: false,
    messageIds: [],
    citedIds: [],
    firstSender: 'paul@exemple.fr',
    isForward: false,
    forwardTo: [],
    folders: [],
    category: 'primary',
    categorySender: '',
    categoryDate: 0,
    ...fields
  }
}

describe('unreadByCategory', () => {
  const none = { primary: 0, promotions: 0, social: 0, updates: 0 }

  test('les fils gardés sont réunis, les autres comptent pour un, dans leur boîte', () => {
    const threads = [
      thread('t1', { unread: true, subject: 'Réunion', date: 3 }),
      thread('t2', { unread: true, subject: 'RE: Réunion', date: 2 }),
      thread('t3', { unread: true, subject: 'Facture', date: 1, category: 'updates' })
    ]
    const missing = [
      { id: 't4', category: 'primary' as const },
      { id: 't5', category: 'promotions' as const }
    ]
    const counts = unreadByCategory({ threads, missing, overflow: [] }, [], 'subject', 100)
    assert.deepEqual(counts, { primary: 2, promotions: 1, social: 0, updates: 1 })
  })

  test('un fil gardé lu entre-temps ou hors de la boîte ne compte pas', () => {
    const threads = [
      thread('t1', { unread: false }),
      thread('t2', { unread: true, inInbox: false }),
      thread('t3', { unread: true })
    ]
    const counts = unreadByCategory({ threads, missing: [], overflow: [] }, [], 'people', 100)
    assert.deepEqual(counts, { ...none, primary: 1 })
  })

  test('une boîte qui déborde de la page lue compte « 99+ »', () => {
    const threads = [thread('t1', { unread: true, category: 'promotions' })]
    const counts = unreadByCategory(
      { threads, missing: [], overflow: ['promotions'] },
      [],
      'subject',
      100
    )
    assert.deepEqual(counts, { ...none, promotions: 100 })
  })

  test('une conversation compte dans la boîte où la liste la montre', () => {
    // Son fil non lu est dans Principale, mais son dernier message reçu est
    // dans Notifications, déjà lu.
    const threads = [thread('t1', { unread: true, subject: 'Commande', date: 1, categoryDate: 1 })]
    const others = [
      thread('t2', {
        subject: 'Re: Commande',
        date: 2,
        firstDate: 2,
        categoryDate: 2,
        category: 'updates'
      })
    ]
    const counts = unreadByCategory({ threads, missing: [], overflow: [] }, others, 'subject', 100)
    assert.deepEqual(counts, { ...none, updates: 1 })
  })

  test('un autre fil resté « non lu » en mémoire, mais lu ailleurs, ne compte pas', () => {
    const others = [thread('t2', { unread: true })]
    const counts = unreadByCategory(
      { threads: [], missing: [], overflow: [] },
      others,
      'subject',
      100
    )
    assert.deepEqual(counts, none)
  })
})

describe('applyThreadChanges', () => {
  const listed = [
    thread('t3', { date: 30 }),
    thread('t2', { date: 20 }),
    thread('t1', { date: 10 })
  ]

  test('un fil changé est remplacé, un fil supprimé disparaît', () => {
    const changes = new Map([
      ['t2', [thread('t2', { date: 20, unread: true })]],
      ['t1', null]
    ])
    const next = applyThreadChanges(listed, changes, 'primary', false)
    assert.deepEqual(
      next.map(({ id, unread }) => [id, unread]),
      [
        ['t3', false],
        ['t2', true]
      ]
    )
  })

  test('un nouveau fil récent entre en tête, un ancien attend les pages suivantes', () => {
    const changes = new Map([
      ['t9', [thread('t9', { date: 40 })]],
      ['t0', [thread('t0', { date: 5 })]],
      ['t8', [thread('t8', { date: 35, inInbox: false })]]
    ])
    const next = applyThreadChanges(listed, changes, 'primary', false)
    assert.deepEqual(
      next.map(({ id }) => id),
      ['t9', 't3', 't2', 't1']
    )
    const complete = applyThreadChanges(listed, changes, 'primary', true)
    assert.deepEqual(
      complete.map(({ id }) => id),
      ['t9', 't3', 't2', 't1', 't0']
    )
  })

  test('un fil découpé (transfert) garde tous ses morceaux', () => {
    const changes = new Map([['t2', [thread('t2', { date: 20 }), thread('t2-m5', { date: 25 })]]])
    const next = applyThreadChanges(listed, changes, 'primary', false)
    assert.deepEqual(
      next.map(({ id }) => id),
      ['t3', 't2-m5', 't2', 't1']
    )
  })
})
