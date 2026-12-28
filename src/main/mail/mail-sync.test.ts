// Tests du suivi des changements d'un compte (src/main/mail/mail-sync.ts, PLU-141),
// avec un faux Gmail qui se souvient de ses fils et de son historique. Lancés par
// npm test.

import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import { ensureHistoryPoint, forgetHistory, syncChanges, verifyThreads } from './mail-sync.ts'
import { MailFailure, type MailProvider } from './provider.ts'
import {
  cachedThread,
  forgetCachedAccount,
  forgetThread,
  historyPoint,
  keepContents,
  keptBox,
  keptContents,
  markBoxRead,
  oldestListed,
  readMark,
  rememberThread,
  uncheckedThreads
} from './thread-cache.ts'

const ACCOUNT = 'a1'
const MAX = 30

interface FakeThread {
  historyId: number
  inInbox: boolean
  unread: boolean
}

// Un Gmail de poche : chaque changement avance son point et entre dans l'historique.
class FakeGmail {
  threads = new Map<string, FakeThread>()
  history: { at: number; threadId: string }[] = []
  point = 100
  // Plus ancien point encore connu.
  oldest = 0
  // Fils que la lecture refuse, et avec quelle erreur.
  failing = new Map<string, MailFailure>()
  calls: string[] = []
  // Appelé pendant la lecture d'un fil.
  onRead: (id: string) => void = () => undefined

  change(id: string, changes: Partial<FakeThread> = {}): void {
    this.point += 1
    const known = this.threads.get(id) ?? { historyId: 0, inInbox: true, unread: false }
    this.threads.set(id, { ...known, ...changes, historyId: this.point })
    this.history.push({ at: this.point, threadId: id })
  }

  delete(id: string): void {
    this.point += 1
    this.threads.delete(id)
    this.history.push({ at: this.point, threadId: id })
  }

  summary(id: string, { inInbox, unread }: FakeThread): MailThread {
    const date = Number(id.slice(1))
    return {
      accountId: ACCOUNT,
      id,
      date,
      categoryDate: date,
      inInbox,
      inTrash: false,
      unread,
      folders: [],
      category: 'primary'
    } as unknown as MailThread
  }

  read(id: string): MailThread[] | null {
    this.calls.push(`lire ${id}`)
    const failure = this.failing.get(id)
    if (failure) throw failure
    const since = readMark()
    const thread = this.threads.get(id)
    if (!thread) {
      forgetThread(ACCOUNT, id)
      return null
    }
    const pieces = [this.summary(id, thread)]
    const members = new Map([[id, [`m-${id}`]]])
    const messages = [{ id: `m-${id}`, labelIds: [] }]
    const entry = { historyId: String(thread.historyId), pieces, members, messages }
    this.onRead(id)
    return rememberThread(ACCOUNT, id, entry, since).pieces
  }

  provider: Pick<MailProvider, 'getProfile' | 'changesSince' | 'refreshThreads' | 'kept'> = {
    getProfile: () => {
      this.calls.push('profil')
      return Promise.resolve({ email: 'moi@exemple.fr', historyId: String(this.point) })
    },
    changesSince: (historyId) => {
      this.calls.push('historique')
      const from = Number(historyId)
      if (from < this.oldest) return Promise.resolve({ tooOld: true as const })
      const threadIds = [
        ...new Set(this.history.filter(({ at }) => at > from).map(({ threadId }) => threadId))
      ]
      return Promise.resolve({
        changed: threadIds.length > 0,
        historyId: String(this.point),
        added: [],
        threadIds
      })
    },
    refreshThreads: (ids) =>
      new Promise((resolve) => {
        resolve(new Map(ids.map((id) => [id, this.read(id)])))
      }),
    kept: {
      keptThread: () => null,
      threadVersions: () => {
        this.calls.push('versions')
        const threads = [...this.threads].map(([id, { historyId }]) => ({
          id,
          historyId: String(historyId)
        }))
        return Promise.resolve({ threads, nextPageToken: null })
      }
    }
  }
}

let gmail: FakeGmail
const sync = (): ReturnType<typeof syncChanges> => syncChanges(gmail.provider, ACCOUNT, MAX)
const isUnread = (id: string): boolean | undefined => cachedThread(ACCOUNT, id)?.pieces[0]?.unread
const isChecked = (id: string): boolean | undefined => cachedThread(ACCOUNT, id)?.isChecked

// Une première lecture : le point, les fils et leur contenu.
beforeEach(async () => {
  forgetCachedAccount(ACCOUNT)
  forgetHistory(ACCOUNT)
  gmail = new FakeGmail()
  for (let index = 1; index <= 5; index++) gmail.change(`t${String(index)}`, { unread: true })
  await ensureHistoryPoint(gmail.provider, ACCOUNT)
  const since = readMark()
  const listed = [...gmail.threads.keys()].flatMap((id) => gmail.read(id) ?? [])
  markBoxRead(ACCOUNT, 'primary', oldestListed(listed, true), since)
  keepContents(ACCOUNT, new Map([...gmail.threads.keys()].map((id) => [`m-${id}`, `texte ${id}`])))
  gmail.calls = []
})

describe('ne demander que les changements', () => {
  test('rien n’a changé : un regard sur l’historique, et c’est tout', async () => {
    const { changed } = await sync()
    assert.equal(changed, false)
    assert.deepEqual(gmail.calls, ['historique'])
    assert.equal(keptBox(ACCOUNT, 'primary', 25)?.threads.length, 5)
  })

  test('lu, archivé, supprimé, répondu ailleurs : seuls ces fils sont relus', async () => {
    gmail.change('t1', { unread: false })
    gmail.change('t2', { inInbox: false })
    gmail.delete('t3')
    gmail.change('t4')
    const { threads } = await sync()
    assert.deepEqual([...(threads?.keys() ?? [])], ['t1', 't2', 't3', 't4'])
    assert.equal(gmail.calls.length, 5)
    assert.equal(isUnread('t1'), false)
    assert.deepEqual(
      keptBox(ACCOUNT, 'primary', 25)?.threads.map(({ id }) => id),
      ['t5', 't4', 't1']
    )
    // Supprimé pour de bon : son contenu aussi. Les autres n'ont pas été redemandés.
    assert.equal(cachedThread(ACCOUNT, 't3'), undefined)
    assert.equal(keptContents(ACCOUNT, 't3').size, 0)
    assert.equal(keptContents(ACCOUNT, 't1').get('m-t1'), 'texte t1')
    assert.equal(historyPoint(ACCOUNT), String(gmail.point))
  })

  test('réseau coupé pendant la relecture : le point n’avance pas, rien n’est manqué', async () => {
    const before = historyPoint(ACCOUNT)
    gmail.change('t1', { unread: false })
    gmail.change('t2', { unread: false })
    gmail.failing.set('t2', new MailFailure('offline'))
    await assert.rejects(sync())
    assert.equal(historyPoint(ACCOUNT), before)
    gmail.failing.clear()
    await sync()
    assert.equal(isUnread('t1'), false)
    assert.equal(isUnread('t2'), false)
    assert.equal(historyPoint(ACCOUNT), String(gmail.point))
  })

  test('un fil illisible ne bloque pas la suite : il est à vérifier', async () => {
    gmail.change('t1')
    gmail.failing.set('t1', new MailFailure('unknown'))
    const { isReset } = await sync()
    assert.equal(isReset, true)
    assert.deepEqual(uncheckedThreads(ACCOUNT), ['t1'])
    assert.equal(historyPoint(ACCOUNT), String(gmail.point))
  })
})

describe('quand l’historique ne suffit pas', () => {
  test('expiré (404) : chaque fil est vérifié avant de resservir, sans relire les mails', async () => {
    gmail.change('t1', { unread: false })
    gmail.delete('t2')
    gmail.oldest = gmail.point
    const { isReset, threads } = await sync()
    assert.equal(isReset, true)
    assert.equal(threads, null)
    assert.equal(uncheckedThreads(ACCOUNT).length, 5)
    assert.equal(keptBox(ACCOUNT, 'primary', 25), null)
    gmail.calls = []
    await verifyThreads(gmail.provider, ACCOUNT)
    // Une page de versions, et le fil absent : il a bien été supprimé.
    assert.deepEqual(gmail.calls, ['versions', 'lire t2'])
    assert.equal(cachedThread(ACCOUNT, 't2'), undefined)
    assert.deepEqual(uncheckedThreads(ACCOUNT), ['t1'])
    assert.equal(isChecked('t3'), true)
    assert.equal(keptContents(ACCOUNT, 't3').get('m-t3'), 'texte t3')
  })

  test('plus de 30 fils changés : eux seuls sont à vérifier', async () => {
    for (let index = 1; index <= 40; index++) {
      if (index !== 5) gmail.change(`t${String(index)}`, { unread: false })
    }
    const { isReset } = await sync()
    assert.equal(isReset, true)
    assert.deepEqual(gmail.calls, ['historique'])
    assert.deepEqual(uncheckedThreads(ACCOUNT).sort(), ['t1', 't2', 't3', 't4'])
    assert.equal(isChecked('t5'), true)
    assert.equal(keptBox(ACCOUNT, 'primary', 25), null)
    assert.equal(historyPoint(ACCOUNT), String(gmail.point))
  })

  test('une lecture partie avant l’expiration ne rend pas confiance à un fil', async () => {
    const since = readMark()
    gmail.change('t1')
    gmail.oldest = gmail.point
    await sync()
    const entry = cachedThread(ACCOUNT, 't2')
    assert.ok(entry)
    rememberThread(ACCOUNT, 't2', entry, since)
    assert.equal(isChecked('t2'), false)
  })

  test('un fil changé pendant sa relecture est repris au regard suivant', async () => {
    gmail.change('t1', { unread: false })
    gmail.onRead = () => {
      gmail.onRead = () => undefined
      gmail.change('t1', { unread: true })
    }
    await sync()
    await sync()
    assert.equal(isUnread('t1'), true)
  })
})
