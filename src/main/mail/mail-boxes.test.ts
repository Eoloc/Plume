// Ouvrir Principale, Promotions, Réseaux sociaux et Notifications à la suite
// (PLU-140) : le vrai code de src/main/mail/gmail.ts et quota.ts, face à un faux
// Gmail et à une fausse horloge. Lancés par npm test.
//
// gmail.ts est écrit pour Electron : ici, un crochet de Node (registerHooks)
// remplace electron et le journal, et ajoute l'extension .ts à ses imports.

import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import type { MailProvider, ThreadQuery } from './provider.ts'
import type { BudgetWaitEntry, MailPriority } from './quota.ts'

type Category = 'primary' | 'promotions' | 'social' | 'updates'
const BOXES: readonly Category[] = ['primary', 'promotions', 'social', 'updates']
const LIST_MS = 200
const THREAD_MS = 150
const PAGE_SIZE = 25
const PREPARED = 10

const shared = globalThis as unknown as {
  fakeFetch: (url: string) => Promise<Response>
  budgetWaits: BudgetWaitEntry[]
}
const STUBS: Readonly<Record<string, string>> = {
  electron: 'export const net = { fetch: (url) => globalThis.fakeFetch(url) }',
  './mail-log':
    'export const logMailError = () => {}; ' +
    'export const logBudgetWait = (_id, entry) => { globalThis.budgetWaits.push(entry) }'
}
registerHooks({
  resolve: (specifier, context, next) => {
    const stub = STUBS[specifier]
    if (stub !== undefined) {
      return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
    }
    const isBare = /^\.\.?\//.test(specifier) && !/\.[a-z]+$/.test(specifier)
    return next(isBare ? `${specifier}.ts` : specifier, context)
  }
})
const { createGmail, forgetGmailAccount, limiterOf } = await import('./gmail.ts')

// Faux Gmail : 60 fils par boîte, dont les 25 premiers de Principale non lus.
const LABELS: Readonly<Record<Category, string>> = {
  primary: 'CATEGORY_PERSONAL',
  promotions: 'CATEGORY_PROMOTIONS',
  social: 'CATEGORY_SOCIAL',
  updates: 'CATEGORY_UPDATES'
}
let asked: string[] = []

const later = (ms: number, body: unknown): Promise<Response> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve(new Response(JSON.stringify(body)))
    }, ms)
  })

function fakeGmail(address: string): Promise<Response> {
  const url = new URL(address)
  const path = url.pathname.replace(/^.*\/users\/me\//, '')
  if (path === 'threads') {
    const q = url.searchParams.get('q') ?? ''
    const box = BOXES.find((name) => q === `category:${name}`) ?? 'primary'
    const isUnread = url.searchParams.getAll('labelIds').includes('UNREAD')
    const total = isUnread ? (box === 'primary' ? PAGE_SIZE : 0) : 60
    const size = Math.min(total, Number(url.searchParams.get('maxResults')))
    asked.push(`liste ${box}`)
    return later(LIST_MS, {
      threads: Array.from({ length: size }, (_, index) => ({
        id: `${box}${String(index)}`,
        historyId: '1'
      })),
      ...(size < total && { nextPageToken: 'suite' })
    })
  }
  const id = path.replace('threads/', '')
  const box = BOXES.find((name) => id.startsWith(name)) ?? 'primary'
  const index = Number(id.slice(box.length))
  asked.push(id)
  return later(THREAD_MS, {
    id,
    historyId: '1',
    messages: [
      {
        id: `m${id}`,
        threadId: id,
        labelIds: ['INBOX', LABELS[box], ...(box === 'primary' && index < 25 ? ['UNREAD'] : [])],
        internalDate: String(1_000_000 - index),
        payload: { headers: [{ name: 'From', value: 'paul@exemple.fr' }] }
      }
    ]
  })
}

const query = (category: Category, pageSize = PAGE_SIZE): ThreadQuery => ({
  labelIds: ['INBOX'],
  category,
  search: '',
  pageToken: null,
  pageSize
})
const gmail = (priority: MailPriority): MailProvider =>
  createGmail('a1', 'moi@exemple.fr', () => Promise.resolve('jeton'), priority)

const turn = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve)
  })

// Fait passer le temps jusqu'à la fin de work ; renvoie sa durée.
async function timed(work: Promise<unknown>): Promise<number> {
  const startedAt = Date.now()
  const state = { isDone: false }
  const done = (): void => {
    state.isDone = true
  }
  work.then(done, done)
  await turn()
  while (!state.isDone && Date.now() - startedAt < 5 * 60_000) {
    mock.timers.tick(10)
    await turn()
  }
  return Date.now() - startedAt
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000_000 })
  asked = []
  shared.budgetWaits = []
  shared.fakeFetch = fakeGmail
})
afterEach(() => {
  forgetGmailAccount('a1')
  mock.timers.reset()
})

describe('les quatre boîtes à la suite, cache vide', () => {
  // L'arrière-plan de src/main/mail/index.ts : les non lus (accountUnread,
  // prefetchUnread), et les boîtes à préparer (prepareBoxes).
  const readUnread = async (): Promise<void> => {
    const provider = gmail('background')
    const { missing } = await provider.unreadInbox()
    await provider.refreshThreads(missing.map(({ id }) => id))
  }
  const prepare = async (done: Set<Category>, signal: AbortSignal): Promise<void> => {
    for (const box of BOXES) {
      if (done.has(box)) continue
      await gmail('background').listThreads(query(box, PREPARED), { signal })
      done.add(box)
    }
  }

  // pause : temps passé sur chaque boîte avant de cliquer la suivante.
  for (const pause of [0, 300, 3000]) {
    test(`aucune attente due au budget (${String(pause)} ms sur chaque boîte)`, async () => {
      const done = new Set<Category>()
      let displayed = new AbortController()
      const background: Promise<unknown>[] = [readUnread()]
      let highest = 0
      for (const box of BOXES) {
        displayed.abort()
        displayed = new AbortController()
        const { signal } = displayed
        const duration = await timed(gmail('list').listThreads(query(box), { signal }))
        assert.ok(duration <= 2500, `${box} : ${String(duration)} ms`)
        done.add(box)
        background.push(prepare(done, signal).catch(() => undefined))
        await timed(
          new Promise((resolve) => {
            setTimeout(resolve, pause)
          })
        )
        highest = Math.max(highest, limiterOf('a1').spent())
      }
      await timed(Promise.all(background))
      assert.deepEqual(
        shared.budgetWaits.filter(({ priority }) => priority !== 'background'),
        []
      )
      assert.ok(highest <= 5500, `${String(highest)} unités`)
    })
  }

  test('une boîte préparée ne relit que ce qui manque', async () => {
    await timed(gmail('background').listThreads(query('social', PREPARED)))
    asked = []
    await timed(gmail('list').listThreads(query('social')))
    assert.equal(asked.length, 1 + PAGE_SIZE - PREPARED)
  })
})

describe('une boîte jamais lue', () => {
  test('se remplit par petits groupes, les fils déjà connus d’abord', async () => {
    await timed(gmail('background').listThreads(query('social', PREPARED)))
    const steps: { at: number; count: number }[] = []
    const startedAt = Date.now()
    const onProgress = (threads: MailThread[]): void => {
      steps.push({ at: Date.now() - startedAt, count: threads.length })
    }
    await timed(gmail('list').listThreads(query('social'), { onProgress }))
    assert.deepEqual(
      steps.map(({ count }) => count),
      [10, 15, 20]
    )
    assert.ok((steps[0]?.at ?? Infinity) <= LIST_MS + 20)
  })

  test('changer de boîte abandonne ses fils pas encore demandés', async () => {
    const left = new AbortController()
    const reading = gmail('list').listThreads(query('social'), { signal: left.signal })
    const refused = assert.rejects(reading)
    await timed(
      new Promise((resolve) => {
        setTimeout(resolve, LIST_MS + 50)
      })
    )
    const before = asked.length
    left.abort()
    await timed(refused)
    await timed(gmail('list').listThreads(query('updates')))
    assert.ok(before <= 6)
    assert.equal(asked.filter((id) => id.startsWith('social')).length, before - 1)
  })
})
