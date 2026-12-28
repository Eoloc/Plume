// Tests du contenu des mails gardé sur le PC (PLU-141), avec le vrai
// src/main/mail/gmail.ts et un faux Gmail : ce qui est redemandé, ou non, quand on
// rouvre un mail. Lancés par npm test.
//
// gmail.ts importe Electron (net.fetch) et ses voisins sans extension, que Vite
// retrouve mais pas Node : resolve remplace le premier et complète les autres.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { beforeEach, describe, test } from 'node:test'
import type { GmailMessage, GmailPart } from './gmail.ts'
import type { MailProvider } from './provider.ts'
import {
  cachedThread,
  distrustCache,
  forgetCachedAccount,
  hasKeptContents,
  keptContents
} from './thread-cache.ts'

const ELECTRON = `
  export const net = { fetch: (url, init) => globalThis.fakeGmail(url, init), isOnline: () => true }
  export const app = { getPath: () => '', isPackaged: false, on: () => {} }
  export const shell = {}
  export const safeStorage = {}
`
registerHooks({
  resolve: (specifier, context, next) => {
    if (specifier === 'electron') {
      return { url: `data:text/javascript,${encodeURIComponent(ELECTRON)}`, shortCircuit: true }
    }
    if (specifier.startsWith('.') && !specifier.endsWith('.ts')) {
      const url = new URL(`${specifier}.ts`, context.parentURL)
      if (existsSync(url)) return next(url.href, context)
    }
    return next(specifier, context)
  }
})
const { createGmail } = await import('./gmail.ts')
const { isGone } = await import('./provider.ts')

const ACCOUNT = 'a1'
const base64 = (text: string): string => Buffer.from(text).toString('base64url')

// Fils du faux Gmail, pièces jointes par identifiant, et appels reçus.
let threads: Map<string, { historyId: string; messages: GmailMessage[] }>
let attachments: Map<string, string>
let calls: string[]
let isOffline = false

const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status })

function answer(address: string): Response {
  const url = new URL(address)
  const path = url.pathname.replace('/gmail/v1/users/me/', '')
  const format = url.searchParams.get('format')
  calls.push(format === null ? path : `${path} ${format}`)
  const [kind, id = '', action, attachmentId = ''] = path.split('/')
  const notFound = json({ error: { code: 404 } }, 404)
  if (kind === 'threads') {
    const thread = threads.get(id)
    if (!thread) return notFound
    if (action !== undefined) return json({})
    return json({ id, historyId: thread.historyId, messages: thread.messages })
  }
  if (action === 'attachments') {
    const data = attachments.get(attachmentId)
    // Un identifiant périmé est refusé par Google : 400.
    return data === undefined
      ? json({ error: { code: 400, status: 'INVALID_ARGUMENT' } }, 400)
      : json({ data: base64(data) })
  }
  const message = [...threads.values()]
    .flatMap(({ messages }) => messages)
    .find((item) => item.id === id)
  return message ? json(message) : notFound
}
Object.assign(globalThis, {
  fakeGmail: (address: string) =>
    isOffline ? Promise.reject(new Error('hors ligne')) : Promise.resolve(answer(address))
})

const part = (
  partId: string,
  mimeType: string,
  body: GmailPart['body'],
  others: Partial<GmailPart> = {}
): GmailPart => ({ partId, mimeType, filename: '', headers: [], ...(body && { body }), ...others })

function message(id: string, text: string, parts: GmailPart[] = []): GmailMessage {
  return {
    id,
    threadId: 't1',
    labelIds: ['INBOX', 'UNREAD'],
    snippet: text,
    internalDate: String(1000 + Number(id.slice(1))),
    payload: {
      partId: '',
      mimeType: 'multipart/mixed',
      filename: '',
      headers: [
        { name: 'From', value: 'Paul <paul@exemple.fr>' },
        { name: 'To', value: 'moi@exemple.fr' },
        { name: 'Subject', value: 'Facture' },
        { name: 'Message-ID', value: `<${id}@exemple.fr>` }
      ],
      parts: [part('0', 'text/plain', { data: base64(text) }), ...parts]
    }
  }
}

let gmail: MailProvider
beforeEach(() => {
  forgetCachedAccount(ACCOUNT)
  isOffline = false
  calls = []
  attachments = new Map()
  threads = new Map([['t1', { historyId: '10', messages: [message('m1', 'Bonjour')] }]])
  gmail = createGmail(ACCOUNT, 'moi@exemple.fr', () => Promise.resolve('jeton'))
})

const texts = async (): Promise<string[]> =>
  (await gmail.readThread('t1')).conversation.messages.map(({ text }) => text)

describe('rouvrir un mail', () => {
  test('la seconde fois, rien n’est demandé à Gmail', async () => {
    assert.deepEqual(await texts(), ['Bonjour'])
    assert.deepEqual(calls, ['threads/t1 full'])
    calls = []
    assert.deepEqual(await texts(), ['Bonjour'])
    const kept = gmail.kept?.keptThread('t1')
    assert.equal(kept?.isComplete, true)
    assert.equal(kept.content.conversation.subject, 'Facture')
    assert.deepEqual(calls, [])
  })

  test('deux lectures en même temps n’en font qu’une', async () => {
    await Promise.all([gmail.readThread('t1'), gmail.readThread('t1')])
    assert.deepEqual(calls, ['threads/t1 full'])
  })

  test('à vérifier : ses en-têtes seulement, et la copie reste lisible hors ligne', async () => {
    await gmail.readThread('t1')
    distrustCache(ACCOUNT, '20')
    calls = []
    isOffline = true
    await assert.rejects(gmail.readThread('t1'))
    assert.equal(gmail.kept?.keptThread('t1')?.isComplete, true)
    isOffline = false
    assert.deepEqual(await texts(), ['Bonjour'])
    assert.deepEqual(calls, ['threads/t1 metadata'])
  })

  test('une réponse arrivée : elle seule est lue en entier', async () => {
    await gmail.readThread('t1')
    threads.set('t1', {
      historyId: '11',
      messages: [message('m1', 'Bonjour'), message('m2', 'Et la suite')]
    })
    await gmail.refreshThreads(['t1'])
    assert.equal(gmail.kept?.keptThread('t1')?.isComplete, false)
    calls = []
    assert.deepEqual(await texts(), ['Bonjour', 'Et la suite'])
    assert.deepEqual(calls, ['messages/m2 full'])
  })

  test('supprimé pour de bon : on le dit, et sa copie s’efface', async () => {
    await gmail.readThread('t1')
    distrustCache(ACCOUNT, '20')
    threads.clear()
    await assert.rejects(gmail.readThread('t1'), (error) => isGone(error))
    assert.equal(cachedThread(ACCOUNT, 't1'), undefined)
    assert.equal(keptContents(ACCOUNT, 't1').size, 0)
  })

  test('marqué lu depuis Plume : la copie suit, sans relecture', async () => {
    assert.equal((await gmail.readThread('t1')).unread, true)
    await gmail.modifyLabels('t1', [], ['UNREAD'])
    assert.equal(gmail.kept?.keptThread('t1')?.content.unread, false)
  })
})

describe('ce qui est gardé', () => {
  test('un texte trop long, donné à part, n’est lu qu’une fois', async () => {
    attachments.set('long', 'Un très long texte')
    const html = part('1', 'text/html', { attachmentId: 'long', size: 18 })
    threads.set('t1', { historyId: '10', messages: [message('m1', 'Bonjour', [html])] })
    const [first] = (await gmail.readThread('t1')).conversation.messages
    assert.equal(first?.html, 'Un très long texte')
    calls = []
    attachments.clear()
    const [again] = (await gmail.readThread('t1')).conversation.messages
    assert.equal(again?.html, 'Un très long texte')
    assert.deepEqual(calls, [])
  })

  test('jamais le contenu d’une pièce jointe, qui se retrouve à sa place', async () => {
    const note = part(
      '1',
      'text/plain',
      { data: base64('Contenu joint'), size: 13 },
      { filename: 'note.txt' }
    )
    threads.set('t1', { historyId: '10', messages: [message('m1', 'Bonjour', [note])] })
    const [source] = (await gmail.readThread('t1')).sources
    assert.equal(source?.part.filename, 'note.txt')
    assert.equal(source.data, null)
    assert.equal(hasKeptContents(ACCOUNT, 't1'), true)
    assert.ok(!JSON.stringify([...keptContents(ACCOUNT, 't1')]).includes(base64('Contenu joint')))
    const bytes = await gmail.readAttachment({ messageId: 'm1', partId: '1', attachmentId: '' })
    assert.equal(bytes.toString(), 'Contenu joint')
  })

  test('identifiant de pièce jointe périmé : le message est relu avant d’échouer', async () => {
    attachments.set('nouveau', 'le fichier')
    const file = part(
      '1',
      'application/pdf',
      { attachmentId: 'nouveau', size: 10 },
      { filename: 'a.pdf' }
    )
    threads.set('t1', { historyId: '10', messages: [message('m1', 'Bonjour', [file])] })
    const read = (partId: string): Promise<Buffer> =>
      gmail.readAttachment({ messageId: 'm1', partId, attachmentId: 'ancien' })
    assert.equal((await read('1')).toString(), 'le fichier')
    assert.deepEqual(calls, [
      'messages/m1/attachments/ancien',
      'messages/m1 full',
      'messages/m1/attachments/nouveau'
    ])
    await assert.rejects(read('7'))
  })
})
