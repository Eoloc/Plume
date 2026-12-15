// Tests du fichier de cache de Plume Mail (src/main/mail/cache-format.ts) :
// version actuelle, et reprise d'un fichier de la version 1, d'avant les
// dossiers (PLU-89), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { CACHE_VERSION, parseCacheFile } from './cache-format.ts'

const ACCOUNT = '0123456789abcdef'

// Résumé d'un fil tel qu'enregistré (les champs vérifiés, et quelques autres).
const piece = (id: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
  accountId: ACCOUNT,
  id,
  threadIds: [id],
  subject: 'Facture',
  date: 10,
  senders: ['Jean'],
  inInbox: true,
  ...more
})

const stored = (pieces: unknown[], historyId = 'h42'): Record<string, unknown> => ({
  id: 't1',
  historyId,
  pieces,
  members: [['t1', ['m1', 'm2']]]
})

describe('cache de Plume Mail', () => {
  test('version 2 : relue telle quelle', () => {
    const file = parseCacheFile(
      {
        version: CACHE_VERSION,
        folders: ['inbox', 'trash'],
        threads: [stored([piece('t1', { folders: ['Label_1'] })])]
      },
      ACCOUNT
    )
    assert.ok(file)
    assert.deepEqual(file.folders, ['inbox', 'trash'])
    assert.equal(file.threads.length, 1)
    const [thread] = file.threads
    assert.ok(thread)
    const [first] = thread.pieces
    assert.ok(first)
    assert.equal(thread.historyId, 'h42')
    assert.deepEqual(first.folders, ['Label_1'])
    assert.deepEqual(thread.members, [['t1', ['m1', 'm2']]])
  })

  test('version 1 : chaque fil reçoit ses dossiers (aucun) et sera relu', () => {
    const file = parseCacheFile(
      { version: 1, folders: ['inbox'], threads: [stored([piece('t1')])] },
      ACCOUNT
    )
    assert.ok(file)
    assert.deepEqual(file.folders, ['inbox'])
    const [thread] = file.threads
    assert.ok(thread)
    const [first] = thread.pieces
    assert.ok(first)
    assert.equal(thread.historyId, '')
    assert.deepEqual(first.folders, [])
    assert.equal(first.subject, 'Facture')
  })

  test('version 2 sans dossiers sur un fil : ce fil est laissé de côté', () => {
    const file = parseCacheFile(
      {
        version: CACHE_VERSION,
        folders: [],
        threads: [stored([piece('t1')]), { ...stored([piece('t2', { folders: [] })]), id: 't2' }]
      },
      ACCOUNT
    )
    assert.deepEqual(
      file?.threads.map(({ id }) => id),
      ['t2']
    )
  })

  test('un fil d’un autre compte ou mal formé est laissé de côté', () => {
    const file = parseCacheFile(
      {
        version: 1,
        folders: ['inbox', 3],
        threads: [stored([piece('t1', { accountId: 'fedcba9876543210' })]), 'n’importe quoi']
      },
      ACCOUNT
    )
    assert.deepEqual(file, { folders: ['inbox'], threads: [] })
  })

  test('version inconnue ou fichier illisible : rien', () => {
    assert.equal(parseCacheFile({ version: 3, folders: [], threads: [] }, ACCOUNT), null)
    assert.equal(parseCacheFile({ version: 2, threads: [] }, ACCOUNT), null)
    assert.equal(parseCacheFile(null, ACCOUNT), null)
    assert.equal(parseCacheFile('texte', ACCOUNT), null)
  })
})
