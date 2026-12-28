// Tests des mails gardés sur le PC (src/main/mail/mail-store.ts, PLU-141) : ce qui
// s'écrit ensemble, le chiffrement, les limites et la vitesse avec 10 000
// conversations. Lancés par npm test.

import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import type { MailThread } from '../../shared/mail.ts'
import {
  MailStore,
  WHOLE_BOX,
  type KeyVault,
  type StoreBatch,
  type StoredThread,
  type StoreOptions
} from './mail-store.ts'

const root = mkdtempSync(join(tmpdir(), 'plume-mails-'))
after(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})
let paths = 0
const newPath = (): string => join(root, `${String(++paths)}.sqlite`)

// Chiffrement du système, simulé : la clé écrite n'est pas la clé en clair.
const flip = (bytes: Buffer): Buffer => Buffer.from(bytes.map((byte) => byte ^ 0x5a))
const vault: KeyVault = {
  encrypt: (secret) => Promise.resolve(flip(Buffer.from(secret))),
  decrypt: (encrypted) => Promise.resolve(flip(encrypted).toString())
}
const LIMITS: StoreOptions = {
  maxBytes: 500 * 1024 * 1024,
  maxThreads: 10_000,
  canAdd: () => true
}
const open = (path: string, options: Partial<StoreOptions> = {}): Promise<MailStore> =>
  MailStore.open(path, vault, { ...LIMITS, ...options })

const stored = (id: string, subject = `Objet ${id}`): StoredThread => ({
  id,
  historyId: `h-${id}`,
  isChecked: true,
  pieces: [{ id, subject } as MailThread],
  members: [[id, [`m-${id}`]]],
  messages: [{ id: `m-${id}`, labelIds: ['INBOX'] }]
})
const batch = (changes: Partial<StoreBatch> = {}): StoreBatch => ({
  uncheck: false,
  threads: [],
  checked: [],
  aside: [],
  gone: [],
  reads: new Map(),
  historyId: null,
  ...changes
})
const placed = (id: string, date: number, subject?: string): StoreBatch['threads'][number] => ({
  thread: stored(id, subject),
  places: [{ box: 'primary', date, sureDate: date }]
})

describe('mails gardés sur le PC', () => {
  test('tout est là après un redémarrage : fils, contenu, images, liens et point', async () => {
    const path = newPath()
    const store = await open(path)
    store.commit(
      batch({
        threads: [placed('t1', 10), placed('t2', 20)],
        reads: new Map([['primary', WHOLE_BOX]]),
        historyId: '42'
      })
    )
    store.keepContents(new Map([['m-t1', { snippet: 'Bonjour' }]]))
    store.keepImage('m-t1', '2', Buffer.from('image'))
    store.keepLinks('t1', { ids: ['t2'] })
    store.close()

    const again = await open(path)
    assert.deepEqual(again.thread('t1'), stored('t1'))
    assert.deepEqual(again.newest('primary', 10), ['t2', 't1'])
    assert.equal(again.historyId(), '42')
    assert.equal(again.coveredFrom('primary'), WHOLE_BOX)
    assert.deepEqual([...again.contents('t1')], [['m-t1', { snippet: 'Bonjour' }]])
    assert.equal(again.hasContents('t1'), true)
    assert.equal(again.hasContents('t2'), false)
    assert.equal(again.image('m-t1', '2')?.toString(), 'image')
    assert.deepEqual(again.links('t1'), { ids: ['t2'] })
    again.close()
  })

  test('aucun texte lisible dans les fichiers, même avant la fermeture', async () => {
    const path = newPath()
    const store = await open(path)
    const secret = 'RendezVousSecretChezLeNotaire'
    store.commit(batch({ threads: [placed('t1', 10, secret)], historyId: '1' }))
    store.keepContents(new Map([['m-t1', { snippet: secret.repeat(50) }]]))
    store.keepImage('m-t1', '2', Buffer.from(secret))
    store.keepLinks('t1', { subject: secret })
    const written = (): string =>
      readdirSync(root)
        .filter((name) => join(root, name).startsWith(path))
        .map((name) => readFileSync(join(root, name), 'latin1'))
        .join('')
    assert.ok(written().includes('m-t1'), 'les fichiers sont bien ceux de la base')
    assert.ok(!written().includes('RendezVous'))
    // Supprimé : plus rien, pas même chiffré.
    store.commit(batch({ gone: ['t1'] }))
    assert.equal(store.count(), 0)
    store.close()
    assert.ok(!written().includes('m-t1'))
  })

  test('une valeur déplacée sur une autre ligne ne se lit plus', async () => {
    const path = newPath()
    const store = await open(path)
    store.commit(batch({ threads: [placed('t1', 10), placed('t2', 20)] }))
    store.close()
    const raw = new DatabaseSync(path)
    raw.exec(
      "UPDATE threads SET summary = (SELECT summary FROM threads WHERE id = 't1') WHERE id = 't2'"
    )
    raw.close()
    const again = await open(path)
    assert.notEqual(again.thread('t1'), null)
    assert.equal(again.thread('t2'), null)
    again.close()
  })

  test('une base illisible est refusée, sans rester ouverte', async () => {
    const path = newPath()
    const store = await open(path)
    store.close()
    const other: KeyVault = { ...vault, decrypt: () => Promise.reject(new Error('autre session')) }
    await assert.rejects(MailStore.open(path, other, LIMITS))
    rmSync(path)
  })

  test('coupure entre les changements et le point : ni l’un ni l’autre', async () => {
    const path = newPath()
    const store = await open(path)
    store.commit(batch({ threads: [placed('t1', 10)], historyId: '1' }))
    // La panne arrive au moment d'écrire le point, une fois les fils écrits.
    const saboteur = new DatabaseSync(path)
    saboteur.exec(`CREATE TRIGGER panne BEFORE UPDATE ON meta
      BEGIN SELECT RAISE(ABORT, 'coupure'); END`)
    const change = batch({ threads: [placed('t2', 20)], gone: ['t1'], historyId: '2' })
    assert.throws(() => {
      store.commit(change)
    }, /coupure/)
    assert.equal(store.historyId(), '1')
    assert.deepEqual(store.newest('primary', 10), ['t1'])
    // Réessayé, tout passe ensemble.
    saboteur.exec('DROP TRIGGER panne')
    saboteur.close()
    store.commit(change)
    assert.equal(store.historyId(), '2')
    assert.deepEqual(store.newest('primary', 10), ['t2'])
    store.close()
  })

  test('un message disparu emporte son contenu, les autres le gardent', () => {
    const store = MailStore.inMemory(LIMITS)
    const thread = { ...stored('t1'), members: [['t1', ['m1', 'm2']]] as [string, string[]][] }
    store.commit(batch({ threads: [{ thread, places: [] }] }))
    store.keepContents(
      new Map([
        ['m1', 'un'],
        ['m2', 'deux']
      ])
    )
    const next = { ...thread, members: [['t1', ['m2', 'm3']]] as [string, string[]][] }
    store.commit(batch({ threads: [{ thread: next, places: [] }] }))
    assert.deepEqual([...store.contents('t1')], [['m2', 'deux']])
    assert.equal(store.hasContents('t1'), false)
    store.close()
  })
})

describe('limites', () => {
  test('trop de conversations : les plus anciennement ouvertes s’effacent, par lots', () => {
    let time = 0
    const store = MailStore.inMemory({ ...LIMITS, maxThreads: 5, now: () => ++time })
    for (let index = 1; index <= 8; index++) {
      store.commit(batch({ threads: [placed(`t${String(index)}`, index)] }))
    }
    store.commit(batch({ reads: new Map([['primary', WHOLE_BOX]]) }))
    store.touch('t1')
    assert.deepEqual(store.evict(2), ['t2', 't3'])
    assert.deepEqual(store.evict(2), ['t4'])
    assert.deepEqual(store.evict(2), [])
    assert.deepEqual(store.newest('primary', 10), ['t8', 't7', 't6', 't5', 't1'])
    // La boîte n'est plus connue en entier que depuis le premier fil encore sûr.
    assert.equal(store.coveredFrom('primary'), 5)
    store.close()
  })

  test('trop de place : on efface jusqu’à la limite, et le fichier rétrécit', async () => {
    const path = newPath()
    const store = await open(path, { maxBytes: 2 * 1024 * 1024 })
    for (let index = 0; index < 40; index++) {
      const id = `t${String(index).padStart(2, '0')}`
      store.commit(batch({ threads: [placed(id, index)] }))
      const noise = Array.from({ length: 9000 }, () => Math.random().toString(36)).join('')
      store.keepContents(new Map([[`m-${id}`, noise]]))
    }
    const before = store.bytes()
    assert.ok(before > 2 * 1024 * 1024)
    while (store.evict(5).length > 0);
    assert.ok(store.bytes() <= 2 * 1024 * 1024)
    assert.ok(store.count() > 0)
    assert.equal(store.thread('t00'), null)
    assert.notEqual(store.thread('t39'), null)
    store.close()
    assert.ok(readFileSync(path).byteLength < before)
  })

  test('disque presque plein : rien ne s’ajoute, ce qui est gardé suit encore', () => {
    let canAdd = true
    const store = MailStore.inMemory({ ...LIMITS, canAdd: () => canAdd })
    store.commit(batch({ threads: [placed('t1', 10)], reads: new Map([['primary', WHOLE_BOX]]) }))
    canAdd = false
    store.commit(batch({ threads: [placed('t1', 30), placed('t2', 20)], historyId: '7' }))
    store.keepContents(new Map([['m-t1', 'texte']]))
    assert.deepEqual(store.newest('primary', 10), ['t1'])
    assert.deepEqual(store.contents('t1').size, 0)
    assert.equal(store.historyId(), '7')
    // Il manque un fil : la boîte est à relire chez le service.
    assert.equal(store.coveredFrom('primary'), null)
    store.close()
  })
})

describe('10 000 conversations', () => {
  const COUNTS = [100, 10_000] as const
  const text = 'Bonjour, voici le compte rendu de la réunion de ce matin. '.repeat(20)

  async function fill(count: number): Promise<string> {
    const path = newPath()
    const store = await open(path)
    const ids = Array.from({ length: count }, (_, index) => `t${String(index)}`)
    store.commit(batch({ threads: ids.map((id, index) => placed(id, index)), historyId: '1' }))
    store.keepContents(new Map(ids.map((id) => [`m-${id}`, { text: text + id }])))
    store.close()
    return path
  }

  // Le meilleur de plusieurs essais : une pause de la machine ne compte pas.
  async function best(run: () => Promise<void> | void): Promise<number> {
    let time = Infinity
    for (let tries = 0; tries < 5; tries++) {
      const start = performance.now()
      await run()
      time = Math.min(time, performance.now() - start)
    }
    return time
  }

  test('ouvrir la base, une boîte et un mail ne ralentit pas', async () => {
    const times = []
    for (const count of COUNTS) {
      const path = await fill(count)
      const opening = await best(async () => {
        ;(await open(path)).close()
      })
      const store = await open(path)
      const box = await best(() => {
        const ids = store.newest('primary', 25)
        assert.equal(ids.length, 25)
        for (const id of ids) assert.notEqual(store.thread(id), null)
      })
      const mail = await best(() => {
        assert.equal(store.contents('t50').size, 1)
      })
      store.close()
      times.push({ opening, box, mail })
    }
    const [few, many] = times
    assert.ok(few && many)
    // 20 ms de marge : largement sous ce qui se remarque, loin d'une lecture entière.
    for (const step of ['opening', 'box', 'mail'] as const) {
      assert.ok(
        many[step] < few[step] + 20,
        `${step} : ${many[step].toFixed(1)} ms contre ${few[step].toFixed(1)} ms`
      )
    }
  })
})
