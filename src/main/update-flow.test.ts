import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import type { UpdateMethod, UpdateState } from '../shared/updates.ts'
import {
  CLICK_TIMEOUT_MS,
  createUpdateFlow,
  VERIFYING_DELAY_MS,
  type UpdateFlow
} from './update-flow.ts'

// Promesse terminée à la main par le test.
interface Pending<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function pending<T>(): Pending<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

// Laisse passer les promesses (setImmediate n'est pas simulé).
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

// Faux electron-updater : chaque vérification et chaque téléchargement attend
// que le test y réponde.
interface Harness {
  flow: UpdateFlow
  checks: Pending<string | null>[]
  downloads: Pending<string>[]
  states: UpdateState[]
  restarts: () => number
  settings: { autoInstall: boolean; canRestart: boolean }
  answer: (version: string | null) => Promise<void>
  finish: (version: string) => Promise<void>
  label: () => string
}

function harness(method: UpdateMethod = 'install'): Harness {
  const checks: Pending<string | null>[] = []
  const downloads: Pending<string>[] = []
  const states: UpdateState[] = []
  const settings = { autoInstall: true, canRestart: true }
  let restarts = 0
  const start = <T>(list: Pending<T>[]): Promise<T> => {
    const next = pending<T>()
    list.push(next)
    return next.promise
  }
  const flow = createUpdateFlow(method, {
    autoInstall: () => settings.autoInstall,
    findLatest: () => start(checks),
    download: () => start(downloads),
    restart: () => {
      restarts++
      return settings.canRestart
    },
    isOnline: () => true,
    onChange: (state) => states.push(state)
  })
  return {
    flow,
    checks,
    downloads,
    states,
    settings,
    restarts: () => restarts,
    answer: async (version) => {
      checks.at(-1)?.resolve(version)
      await settle()
    },
    finish: async (version) => {
      downloads.at(-1)?.resolve(version)
      await settle()
    },
    // « ready 0.5.0 », « upToDate »…
    label: () => {
      const { status } = flow.state()
      return 'version' in status ? `${status.type} ${status.version}` : status.type
    }
  }
}

async function withReady(version = '0.5.0'): Promise<Harness> {
  const h = harness()
  h.flow.check()
  await h.answer(version)
  await h.finish(version)
  assert.equal(h.label(), `ready ${version}`)
  return h
}

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout'] })
  // Les échecs simulés sont journalisés : inutile de les afficher.
  mock.method(console, 'error', () => undefined)
})
afterEach(() => {
  mock.timers.reset()
  mock.restoreAll()
})

describe('clic sur « Mise à jour prête »', () => {
  test('rien de plus récent : redémarre, sans rien télécharger', async () => {
    const h = await withReady()
    h.flow.install()
    assert.equal(h.restarts(), 0)
    await h.answer('0.5.0')
    assert.equal(h.restarts(), 1)
    assert.equal(h.downloads.length, 1)
  })

  test('une version plus récente : la télécharge en le montrant, puis redémarre seul', async () => {
    const h = await withReady()
    h.flow.install()
    await h.answer('0.6.0')
    h.flow.setProgress(0.45)
    assert.deepEqual(h.flow.state().status, {
      type: 'downloading',
      version: '0.6.0',
      progress: 0.45,
      background: false
    })
    assert.equal(h.restarts(), 0)
    await h.finish('0.6.0')
    assert.equal(h.restarts(), 1)
    assert.equal(h.label(), 'ready 0.6.0')
    // Une seule vérification par clic.
    assert.equal(h.checks.length, 2)
  })

  test('« Vérification » seulement si elle dure plus d’un instant', async () => {
    const h = await withReady()
    h.flow.install()
    mock.timers.tick(VERIFYING_DELAY_MS - 1)
    assert.equal(h.flow.state().isVerifying, false)
    mock.timers.tick(1)
    assert.equal(h.states.at(-1)?.isVerifying, true)
    assert.equal(h.label(), 'ready 0.5.0')
    await h.answer('0.6.0')
    assert.equal(h.flow.state().isVerifying, false)
  })

  test('vérification impossible : installe la version prête', async () => {
    const h = await withReady()
    h.flow.install()
    h.checks.at(-1)?.reject(new Error('net::ERR_INTERNET_DISCONNECTED'))
    await settle()
    assert.equal(h.restarts(), 1)
  })

  test('pas de réponse : installe au bout de 5 s, et ignore la réponse tardive', async () => {
    const h = await withReady()
    h.flow.install()
    mock.timers.tick(CLICK_TIMEOUT_MS - 1)
    await settle()
    assert.equal(h.restarts(), 0)
    mock.timers.tick(1)
    await settle()
    assert.equal(h.restarts(), 1)
    await h.answer('0.6.0')
    assert.equal(h.downloads.length, 1)
    assert.equal(h.label(), 'ready 0.5.0')
  })

  test('clics répétés : un seul téléchargement, un seul redémarrage', async () => {
    const h = await withReady()
    h.flow.install()
    h.flow.install()
    await h.answer('0.6.0')
    h.flow.install()
    await h.finish('0.6.0')
    h.flow.install()
    await settle()
    assert.deepEqual([h.checks.length, h.downloads.length, h.restarts()], [2, 2, 1])
  })

  test('téléchargement coupé : plus rien n’est prêt, la ligne propose d’installer', async () => {
    const h = await withReady()
    h.flow.install()
    await h.answer('0.6.0')
    h.downloads.at(-1)?.reject(new Error('net::ERR_CONNECTION_RESET'))
    await settle()
    assert.equal(h.label(), 'available 0.6.0')
    assert.equal(h.restarts(), 0)
    // Le clic suivant télécharge de nouveau.
    h.flow.install()
    await h.answer('0.6.0')
    await h.finish('0.6.0')
    assert.equal(h.label(), 'ready 0.6.0')
  })

  test('installeur impossible à lancer : la ligne propose d’installer', async () => {
    const h = await withReady()
    h.settings.canRestart = false
    h.flow.install()
    await h.answer('0.5.0')
    assert.equal(h.label(), 'available 0.5.0')
  })

  test('pendant une vérification en arrière-plan : le clic prend sa place', async () => {
    const h = await withReady()
    h.flow.check()
    h.flow.install()
    h.checks[1]?.resolve('0.6.0')
    await settle()
    assert.equal(h.downloads.length, 1)
    await h.answer('0.6.0')
    await h.finish('0.6.0')
    assert.deepEqual([h.downloads.length, h.restarts()], [2, 1])
  })
})

describe('sans clic, une mise à jour prête', () => {
  test('la même version n’est pas retéléchargée', async () => {
    const h = await withReady()
    h.flow.check()
    await h.answer('0.5.0')
    assert.equal(h.downloads.length, 1)
    assert.equal(h.label(), 'ready 0.5.0')
  })

  test('une plus récente la remplace, sans que la ligne disparaisse', async () => {
    const h = await withReady()
    const before = h.states.length
    h.flow.check()
    await h.answer('0.6.0')
    h.flow.setProgress(0.5)
    await h.finish('0.6.0')
    assert.equal(h.label(), 'ready 0.6.0')
    assert.equal(h.restarts(), 0)
    assert.ok(h.states.slice(before).every(({ status }) => status.type === 'ready'))
  })

  test('un clic pendant ce remplacement le montre, puis redémarre dessus', async () => {
    const h = await withReady()
    h.flow.check()
    await h.answer('0.6.0')
    h.flow.setProgress(0.5)
    h.flow.install()
    assert.deepEqual(h.flow.state().status, {
      type: 'downloading',
      version: '0.6.0',
      progress: 0.5,
      background: false
    })
    await h.finish('0.6.0')
    assert.deepEqual([h.checks.length, h.downloads.length, h.restarts()], [2, 2, 1])
  })

  test('une vérification ratée la laisse prête', async () => {
    const h = await withReady()
    h.flow.check()
    h.checks.at(-1)?.reject(new Error('net::ERR_TIMED_OUT'))
    await settle()
    assert.equal(h.label(), 'ready 0.5.0')
    h.flow.install()
    await h.answer('0.5.0')
    assert.equal(h.restarts(), 1)
  })

  test('remplacement coupé : à installer, puis réessayé à la vérification suivante', async () => {
    const h = await withReady()
    h.flow.check()
    await h.answer('0.6.0')
    h.downloads.at(-1)?.reject(new Error('net::ERR_CONNECTION_RESET'))
    await settle()
    assert.equal(h.label(), 'available 0.6.0')
    h.flow.check()
    await h.answer('0.6.0')
    assert.equal(h.label(), 'available 0.6.0')
    await h.finish('0.6.0')
    assert.equal(h.label(), 'ready 0.6.0')
  })
})

describe('réglage « seulement prévenir »', () => {
  test('le clic télécharge la plus récente, puis attend « Redémarrer »', async () => {
    const h = harness()
    h.settings.autoInstall = false
    h.flow.check()
    await h.answer('0.5.0')
    assert.equal(h.label(), 'available 0.5.0')
    assert.equal(h.downloads.length, 0)
    h.flow.install()
    await h.answer('0.6.0')
    assert.equal(h.label(), 'downloading 0.6.0')
    await h.finish('0.6.0')
    assert.equal(h.label(), 'ready 0.6.0')
    assert.equal(h.restarts(), 0)
  })

  test('sans réponse, le clic télécharge la version annoncée', async () => {
    const h = harness()
    h.settings.autoInstall = false
    h.flow.check()
    await h.answer('0.5.0')
    h.flow.install()
    mock.timers.tick(CLICK_TIMEOUT_MS)
    await settle()
    assert.equal(h.label(), 'downloading 0.5.0')
  })

  test('une version prête n’est pas remplacée sans clic', async () => {
    const h = await withReady()
    h.settings.autoInstall = false
    h.flow.check()
    await h.answer('0.6.0')
    assert.equal(h.downloads.length, 1)
    assert.equal(h.label(), 'ready 0.5.0')
  })
})

describe('mise à jour à installer soi-même', () => {
  for (const method of ['download', 'link'] as const) {
    test(`« ${method} » : le clic donne la dernière version, une seule fois`, async () => {
      const h = harness(method)
      h.flow.check()
      await h.answer('0.5.0')
      assert.equal(h.label(), 'available 0.5.0')
      const first = h.flow.latestVersion()
      assert.equal(await h.flow.latestVersion(), null)
      await h.answer('0.6.0')
      assert.equal(await first, '0.6.0')
      assert.equal(h.label(), 'available 0.6.0')
      assert.equal(h.downloads.length, 0)
    })

    test(`« ${method} » : sans réponse, celle de la version annoncée`, async () => {
      const h = harness(method)
      h.flow.check()
      await h.answer('0.5.0')
      const clicked = h.flow.latestVersion()
      mock.timers.tick(CLICK_TIMEOUT_MS)
      assert.equal(await clicked, '0.5.0')
    })
  }

  test('rien d’annoncé : le clic ne donne rien', async () => {
    const h = harness('download')
    assert.equal(await h.flow.latestVersion(), null)
    assert.equal(h.checks.length, 0)
  })
})

describe('sans mise à jour prête', () => {
  test('premier téléchargement automatique invisible ; son échec est expliqué', async () => {
    const h = harness()
    h.flow.check()
    assert.equal(h.label(), 'checking')
    await h.answer('0.5.0')
    assert.deepEqual(h.flow.state().status, {
      type: 'downloading',
      version: '0.5.0',
      progress: null,
      background: true
    })
    h.downloads.at(-1)?.reject(new Error('net::ERR_CONNECTION_RESET'))
    await settle()
    assert.equal(h.label(), 'failed')
  })

  test('Plume est à jour', async () => {
    const h = harness()
    h.flow.check()
    await h.answer(null)
    assert.equal(h.label(), 'upToDate')
    assert.notEqual(h.flow.state().checkedAt, null)
  })
})
