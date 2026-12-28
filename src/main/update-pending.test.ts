import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import {
  INSTALL_TIMEOUT_MS,
  installPendingUpdate,
  isInstallerIntact,
  isInstallerRunning,
  notePendingUpdate,
  parsePendingUpdate,
  replaceAppImage,
  type PendingUpdate,
  type PendingUpdateDeps,
  type PendingUpdateResult
} from './update-pending.ts'

const DOWNLOADED: PendingUpdate = {
  version: '0.6.0',
  file: 'C:\\cache\\Plume-Setup-0.6.0.exe',
  sha512: 'abc=',
  isRequested: false,
  attemptedAt: null,
  urls: []
}

// Faux disque et faux installeur, pour une suite de démarrages de Plume.
interface Harness {
  pending: () => PendingUpdate | null
  launches: string[]
  options: {
    version: string
    autoInstall: boolean
    isIntact: boolean
    isRunning: boolean
    canLaunch: boolean
    canWrite: boolean
    urls: string[]
  }
  start: () => Promise<PendingUpdateResult>
}

function harness(initial: PendingUpdate | null): Harness {
  let pending = initial
  const launches: string[] = []
  const options = {
    version: '0.5.0',
    autoInstall: true,
    isIntact: true,
    isRunning: false,
    canLaunch: true,
    canWrite: true,
    urls: [] as string[]
  }
  return {
    pending: () => pending,
    launches,
    options,
    start: () => {
      const deps: PendingUpdateDeps = {
        version: options.version,
        autoInstall: options.autoInstall,
        read: () => pending,
        write: (next) => {
          if (options.canWrite) pending = next
        },
        isIntact: () => Promise.resolve(options.isIntact),
        isInstallerRunning: () => options.isRunning,
        launch: (file) => {
          // L'essai est noté avant de lancer l'installeur.
          assert.notEqual(pending?.attemptedAt, null)
          launches.push(file)
          return Promise.resolve(options.canLaunch)
        },
        launchUrls: () => options.urls
      }
      return installPendingUpdate(deps)
    }
  }
}

const OPEN: PendingUpdateResult = { isInstalling: false, urls: [] }
const INSTALLING: PendingUpdateResult = { isInstalling: true, urls: [] }

describe('démarrage de Plume', () => {
  test('sans mise à jour en attente : s’ouvre', async () => {
    const h = harness(null)
    assert.deepEqual(await h.start(), OPEN)
    assert.deepEqual(h.launches, [])
  })

  test('mise à jour en attente : l’installe, puis l’oublie dans la nouvelle version', async () => {
    const h = harness(DOWNLOADED)
    assert.deepEqual(await h.start(), INSTALLING)
    assert.deepEqual(h.launches, [DOWNLOADED.file])
    h.options.version = '0.6.0'
    assert.deepEqual(await h.start(), OPEN)
    assert.equal(h.pending(), null)
    assert.equal(h.launches.length, 1)
  })

  test('installation échouée : s’ouvre, et ne réessaie pas', async () => {
    const h = harness(DOWNLOADED)
    await h.start()
    assert.deepEqual(await h.start(), OPEN)
    assert.deepEqual(await h.start(), OPEN)
    assert.equal(h.launches.length, 1)
  })

  test('installeur impossible à lancer : s’ouvre aussitôt, et ne réessaie pas', async () => {
    const h = harness(DOWNLOADED)
    h.options.canLaunch = false
    assert.deepEqual(await h.start(), OPEN)
    assert.deepEqual(await h.start(), OPEN)
    assert.equal(h.launches.length, 1)
  })

  test('essai impossible à noter : n’installe rien', async () => {
    const h = harness(DOWNLOADED)
    h.options.canWrite = false
    assert.deepEqual(await h.start(), OPEN)
    assert.deepEqual(h.launches, [])
  })

  test('installeur abîmé ou absent : s’ouvre et l’oublie', async () => {
    const h = harness(DOWNLOADED)
    h.options.isIntact = false
    assert.deepEqual(await h.start(), OPEN)
    assert.deepEqual(h.launches, [])
    assert.equal(h.pending(), null)
  })

  test('« seulement prévenir » : rien sans clic', async () => {
    const h = harness(DOWNLOADED)
    h.options.autoInstall = false
    assert.deepEqual(await h.start(), OPEN)
    assert.deepEqual(h.launches, [])
    assert.deepEqual(h.pending(), DOWNLOADED)
  })

  test('« seulement prévenir », demandée d’un clic : l’installe', async () => {
    const h = harness({ ...DOWNLOADED, isRequested: true })
    h.options.autoInstall = false
    assert.deepEqual(await h.start(), INSTALLING)
  })

  test('relancé pendant l’installation : s’efface devant elle', async () => {
    const h = harness(DOWNLOADED)
    await h.start()
    h.options.isRunning = true
    assert.deepEqual(await h.start(), INSTALLING)
    assert.equal(h.launches.length, 1)
  })

  test('installeur bloqué : s’ouvre quand même au bout d’un moment', async () => {
    const h = harness({ ...DOWNLOADED, attemptedAt: Date.now() - INSTALL_TIMEOUT_MS })
    h.options.isRunning = true
    assert.deepEqual(await h.start(), OPEN)
  })

  test('les liens reçus pendant l’installation s’ouvrent ensuite, une seule fois', async () => {
    const h = harness(DOWNLOADED)
    h.options.urls = ['https://un.fr/']
    await h.start()
    h.options.isRunning = true
    h.options.urls = ['https://deux.fr/']
    await h.start()
    // Échec : l'ancienne version les ouvre.
    h.options.isRunning = false
    h.options.urls = []
    assert.deepEqual((await h.start()).urls, ['https://un.fr/', 'https://deux.fr/'])
    assert.deepEqual((await h.start()).urls, [])
  })

  test('installeur impossible à lancer : le lien de ce lancement n’est pas ouvert deux fois', async () => {
    const h = harness(DOWNLOADED)
    h.options.canLaunch = false
    h.options.urls = ['https://un.fr/']
    assert.deepEqual((await h.start()).urls, [])
    assert.deepEqual(h.pending()?.urls, [])
  })
})

describe('mise à jour téléchargée', () => {
  const { version, file, sha512, isRequested } = DOWNLOADED
  const downloaded = { version, file, sha512, isRequested }

  test('retrouvée sur le disque : l’essai et le clic comptent toujours', () => {
    const tried = { ...DOWNLOADED, attemptedAt: 12, isRequested: true }
    assert.deepEqual(notePendingUpdate(tried, downloaded), tried)
  })

  test('plus récente : un nouvel essai', () => {
    const next = { ...downloaded, version: '0.7.0', sha512: 'def=' }
    const noted = notePendingUpdate({ ...DOWNLOADED, attemptedAt: 12, isRequested: true }, next)
    assert.deepEqual(noted, { ...next, attemptedAt: null, urls: [] })
  })

  test('relecture : fichier abîmé ignoré, liens douteux retirés', () => {
    assert.equal(parsePendingUpdate(null), null)
    assert.equal(parsePendingUpdate({ ...DOWNLOADED, version: 6 }), null)
    assert.equal(parsePendingUpdate({ ...DOWNLOADED, file: '' }), null)
    assert.equal(parsePendingUpdate({ version: '0.6.0', file: 'a' }), null)
    const urls = ['https://un.fr/', '--gpu-launcher=x', 'file:///C:/', 3]
    assert.deepEqual(parsePendingUpdate({ ...DOWNLOADED, urls })?.urls, ['https://un.fr/'])
  })
})

describe('fichiers', () => {
  const withFolder = async (run: (folder: string) => Promise<void> | void): Promise<void> => {
    const folder = mkdtempSync(join(tmpdir(), 'plume-maj-'))
    try {
      await run(folder)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }

  test('empreinte de l’installeur', () =>
    withFolder(async (folder) => {
      const file = join(folder, 'Plume-Setup.exe')
      writeFileSync(file, 'plume')
      const sha512 = createHash('sha512').update('plume').digest('base64')
      assert.equal(await isInstallerIntact({ file, sha512 }), true)
      writeFileSync(file, 'plum')
      assert.equal(await isInstallerIntact({ file, sha512 }), false)
      assert.equal(await isInstallerIntact({ file: join(folder, 'absent.exe'), sha512 }), false)
    }))

  test('un programme qui tourne est reconnu, pas un fichier absent', () =>
    withFolder(async (folder) => {
      const file = join(folder, 'Plume-Setup.exe')
      assert.equal(isInstallerRunning(file), false)
      copyFileSync(process.execPath, file)
      assert.equal(isInstallerRunning(file), false)
      // macOS laisse écrire dans un programme en cours d'exécution.
      if (process.platform !== 'win32') return
      const running = spawn(file, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
      try {
        await once(running, 'spawn')
        assert.equal(isInstallerRunning(file), true)
      } finally {
        running.kill()
        await once(running, 'exit')
      }
    }))

  test('AppImage remplacée d’un coup', () =>
    withFolder((folder) => {
      const [next, appImage] = [join(folder, 'next'), join(folder, 'Plume.AppImage')]
      writeFileSync(next, 'nouvelle')
      writeFileSync(appImage, 'ancienne')
      replaceAppImage(next, appImage)
      assert.equal(readFileSync(appImage, 'utf8'), 'nouvelle')
    }))
})
