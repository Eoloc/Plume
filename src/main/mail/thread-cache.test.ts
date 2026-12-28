// Tests du cache des fils (src/main/mail/thread-cache.ts, PLU-140) : les actions
// faites dans Plume, avant et après la réponse du service, et les fils archivés ou
// supprimés ailleurs pendant que Plume était fermé. Lancés par npm test.

import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import { applyFiling, applyThreadAction } from '../../shared/mail-list.ts'
import {
  beginChange,
  cachedFolder,
  cachedThread,
  changedSince,
  endChange,
  forgetCachedAccount,
  forgetThread,
  importThreads,
  readMark,
  rememberThread,
  unlistedThreads,
  withPending
} from './thread-cache.ts'

const ACCOUNT = 'a1'

function thread(id: string, date: number, fields: Partial<MailThread> = {}): MailThread {
  return {
    accountId: ACCOUNT,
    id,
    threadIds: [id],
    subject: `Objet ${id}`,
    snippet: '',
    senders: ['Paul'],
    recipients: [],
    date,
    firstDate: date,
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
    categoryDate: date,
    ...fields
  }
}

const remember = (item: MailThread, since?: number): void => {
  rememberThread(
    ACCOUNT,
    item.id,
    { historyId: `h-${item.id}`, pieces: [item], members: new Map(), messages: [] },
    since
  )
}
const shown = (folder: 'primary' | 'promotions' | 'trash' = 'primary'): string[] =>
  cachedFolder(ACCOUNT, folder, 25).map(({ id }) => id)

beforeEach(() => {
  forgetCachedAccount(ACCOUNT)
  for (const [id, date] of [
    ['t1', 10],
    ['t2', 20],
    ['t3', 30]
  ] as const) {
    remember(thread(id, date))
  }
})

describe('actions faites dans Plume', () => {
  const archive = (): ReturnType<typeof beginChange> =>
    beginChange(ACCOUNT, ['t2'], (item) => applyThreadAction(item, 'archive'))

  test('archivé : hors de la boîte avant même la réponse de Gmail, puis pour de bon', () => {
    const local = archive()
    assert.deepEqual(shown(), ['t3', 't1'])
    endChange(local, true)
    assert.deepEqual(shown(), ['t3', 't1'])
    assert.equal(cachedThread(ACCOUNT, 't2')?.pieces[0]?.inInbox, false)
  })

  test('refusé par Gmail : le mail est toujours là', () => {
    const local = archive()
    endChange(local, false)
    assert.deepEqual(shown(), ['t3', 't2', 't1'])
  })

  test('Annuler : il revient tout de suite', () => {
    endChange(archive(), true)
    const undo = beginChange(ACCOUNT, ['t2'], (item) => applyThreadAction(item, 'unarchive'))
    assert.deepEqual(shown(), ['t3', 't2', 't1'])
    endChange(undo, true)
    assert.deepEqual(shown(), ['t3', 't2', 't1'])
  })

  test('une lecture partie avant l’action ne ramène pas le mail', () => {
    const since = readMark()
    endChange(archive(), true)
    remember(thread('t2', 20), since)
    assert.deepEqual(shown(), ['t3', 't1'])
    // Partie après, elle dit vrai (remis dans la boîte depuis un téléphone).
    remember(thread('t2', 20), readMark())
    assert.deepEqual(shown(), ['t3', 't2', 't1'])
  })

  test('une lecture arrivée pendant l’action non plus, et le refus la rend', () => {
    const local = archive()
    remember(thread('t2', 20))
    assert.deepEqual(shown(), ['t3', 't1'])
    endChange(local, false)
    assert.deepEqual(shown(), ['t3', 't2', 't1'])
  })

  test('supprimé, classé : il change de boîte', () => {
    endChange(
      beginChange(ACCOUNT, ['t1'], (item) => applyThreadAction(item, 'trash')),
      true
    )
    beginChange(ACCOUNT, ['t3'], (item) => applyFiling(item, { category: 'promotions' }))
    assert.deepEqual(shown(), ['t2'])
    assert.deepEqual(shown('trash'), ['t1'])
    assert.deepEqual(shown('promotions'), ['t3'])
  })

  test('seulement le compte et les fils visés', () => {
    archive()
    const other = { ...thread('t2', 20), accountId: 'a2' }
    assert.deepEqual(
      withPending([thread('t2', 20), other, thread('t3', 30)]).map(({ inInbox }) => inInbox),
      [false, true, true]
    )
  })
})

describe('archivé ou supprimé ailleurs, Plume fermé', () => {
  // Au démarrage : le cache relu du disque, puis la réponse de Gmail.
  const restart = (threads: readonly MailThread[]): void => {
    forgetCachedAccount(ACCOUNT)
    importThreads(
      ACCOUNT,
      threads.map((item) => ({
        id: item.id,
        historyId: `h-${item.id}`,
        pieces: [item],
        members: [],
        messages: [],
        isChecked: false
      })),
      []
    )
  }
  const gone = (listed: readonly MailThread[], isComplete = false): string[] =>
    unlistedThreads(ACCOUNT, 'primary', listed, isComplete, readMark()).map(({ id }) => id)

  test('un fil plus récent que la page, absent de la réponse, n’est plus dans la boîte', () => {
    restart([thread('t1', 10), thread('t2', 20), thread('t3', 30), thread('t4', 40)])
    const listed = [thread('t3', 30), thread('t1', 10)]
    assert.deepEqual(gone(listed), ['t4', 't2'])
    for (const id of gone(listed)) forgetThread(ACCOUNT, id)
    // Il ne revient pas à l'ouverture suivante.
    assert.deepEqual(shown(), ['t3', 't1'])
    assert.deepEqual(gone(listed), [])
  })

  test('un fil plus ancien que la page peut y être encore, sauf si elle est complète', () => {
    restart([thread('t0', 5), thread('t1', 10), thread('t2', 20)])
    const listed = [thread('t2', 20), thread('t1', 10)]
    assert.deepEqual(gone(listed), [])
    assert.deepEqual(gone(listed, true), ['t0'])
    assert.deepEqual(gone([], true), ['t2', 't1', 't0'])
    assert.deepEqual(gone([]), [])
  })

  test('une réponse envoyée ne fait pas croire un vieux fil récent', () => {
    // Son dernier message est de moi : Gmail le range à la date du dernier reçu.
    restart([thread('t1', 50, { categoryDate: 5, lastIsOwn: true }), thread('t2', 20)])
    assert.deepEqual(gone([thread('t2', 20)]), [])
  })

  test('les fils des autres boîtes ne sont pas concernés', () => {
    restart([thread('t1', 50, { category: 'promotions' }), thread('t3', 40, { inInbox: false })])
    assert.deepEqual(gone([thread('t2', 20)]), [])
  })

  test('un mail arrivé pendant la lecture n’est pas pris pour un mail parti', () => {
    restart([thread('t2', 20)])
    const since = readMark()
    remember(thread('t9', 90))
    assert.deepEqual(unlistedThreads(ACCOUNT, 'primary', [thread('t2', 20)], false, since), [])
    assert.deepEqual([...changedSince(ACCOUNT, since).keys()], ['t9'])
  })
})
