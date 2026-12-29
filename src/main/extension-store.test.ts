// Tests du téléchargement des extensions et de la recherche de leurs mises à
// jour (extension-store.ts, PLU-142), lancés par npm test, sans Electron ni
// réseau : le fetch de la session est remplacé.

import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { testCrx, testKey, testZip } from './extension-crx-fixture.ts'
import {
  compareVersions,
  downloadExtension,
  findUpdates,
  packageUrl,
  readUpdates,
  type Fetcher
} from './extension-store.ts'

const KEEPER = 'bfogiafebfohielmmehodmfbbebbbpei'
const GONE = 'a'.repeat(32)

const app = (appid: string, version: string, codebase = 'https://exemple.test/p/'): object => ({
  appid,
  status: 'ok',
  updatecheck: { status: 'ok', urls: { url: [{ codebase }] }, manifest: { version } }
})
const answer = (...apps: object[]): string =>
  `)]}'\n${JSON.stringify({ response: { protocol: '3.1', app: apps } })}`

describe('downloadExtension', () => {
  const key = testKey()
  const url = packageUrl(key.id, '140.0.0.0')
  let root = ''
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'plume-store-'))
  })
  after(async () => {
    await rm(root, { recursive: true, force: true })
  })

  test('télécharge par le fetch donné, vérifie et range le paquet', async () => {
    const file = testCrx(testZip({ 'manifest.json': '{"version":"2.0"}' }), [key])
    const asked: string[] = []
    const fetcher: Fetcher = (address) => {
      asked.push(address)
      return Promise.resolve(new Response(new Uint8Array(file)))
    }
    assert.equal(await downloadExtension(fetcher, url, key.id, root), join(root, key.id, '2.0_0'))
    assert.deepEqual(asked, [url])
  })

  test('refuse un paquet d’un autre identifiant, sans rien écrire', async () => {
    const other = testKey()
    const file = testCrx(testZip({ 'manifest.json': '{"version":"2.0"}' }), [other])
    const fetcher: Fetcher = () => Promise.resolve(new Response(new Uint8Array(file)))
    await assert.rejects(downloadExtension(fetcher, url, KEEPER, root), /Paquet CRX refusé/)
    assert.deepEqual(await readdir(root), [key.id])
  })

  test('une extension absente du store (204, 404) est un échec', async () => {
    for (const status of [204, 404]) {
      const fetcher: Fetcher = () => Promise.resolve(new Response(null, { status }))
      await assert.rejects(
        downloadExtension(fetcher, url, KEEPER, root),
        new RegExp(`Réponse HTTP ${String(status)} de clients2\\.google\\.com`)
      )
    }
  })

  test('l’erreur de Chromium arrive telle quelle', async () => {
    const fetcher: Fetcher = () => Promise.reject(new Error('net::ERR_CERT_AUTHORITY_INVALID'))
    await assert.rejects(downloadExtension(fetcher, url, KEEPER, root), /^Error: net::ERR_CERT_/)
  })

  test('un serveur qui ne répond plus est abandonné', async () => {
    const stalled: Fetcher = (_url, init) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(10))
              init?.signal?.addEventListener('abort', () => {
                controller.error(new DOMException('aborted', 'AbortError'))
              })
            }
          })
        )
      )
    await assert.rejects(downloadExtension(stalled, url, KEEPER, root, 20), /timeout/)
  })
})

describe('mises à jour', () => {
  const installed = [
    { id: GONE, version: '1.0' },
    { id: KEEPER, version: '17.9.1' }
  ]

  test('ne garde que les versions plus récentes, malgré une extension retirée du store', () => {
    const gone = { appid: GONE, status: 'error-unknownApplication' }
    assert.deepEqual(readUpdates(answer(gone, app(KEEPER, '18.3.1')), installed), [
      { id: KEEPER, version: '18.3.1', url: 'https://exemple.test/p/' }
    ])
    assert.deepEqual(readUpdates(answer(app(KEEPER, '17.9.1')), installed), [])
    assert.deepEqual(readUpdates(answer(app(KEEPER, '17.10')), installed).length, 1)
  })

  test('ignore une adresse sans HTTPS et une extension pas demandée', () => {
    const apps = [app(KEEPER, '18.0', 'http://exemple.test/p/'), app('b'.repeat(32), '9.0')]
    assert.deepEqual(readUpdates(answer(...apps), installed), [])
  })

  test('une réponse qui n’est pas celle de Google est un échec', () => {
    assert.throws(() => readUpdates('<html></html>', installed), /illisible/)
  })

  test('demande toutes les extensions en une fois, aucune requête sans extension', async () => {
    const requests: RequestInit[] = []
    const fetcher: Fetcher = (_url, init) => {
      requests.push(init ?? {})
      return Promise.resolve(new Response(answer(app(KEEPER, '18.3.1'))))
    }
    assert.deepEqual(await findUpdates(fetcher, [], '140.0.0.0'), [])
    assert.equal(requests.length, 0)
    assert.equal((await findUpdates(fetcher, installed, '140.0.0.0')).length, 1)
    assert.equal(requests[0]?.method, 'POST')
    const body = JSON.parse(requests[0].body as string) as { request: { app: unknown[] } }
    assert.equal(body.request.app.length, 2)
  })

  test('compareVersions compare nombre par nombre', () => {
    assert.ok(compareVersions('4.10', '4.9.86') > 0)
    assert.equal(compareVersions('1.0', '1.0.0'), 0)
  })
})
