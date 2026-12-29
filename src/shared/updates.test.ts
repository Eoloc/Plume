import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  hasDiskImage,
  isMolting,
  manualUpdate,
  nextUpdateStep,
  releaseUrl,
  upcomingVersion,
  type UpdateStatus
} from './updates.ts'

describe('la mue (PLU-124)', () => {
  test('une version plus récente que la dernière lancée est une mue', () => {
    assert.equal(isMolting('0.19.1', '0.20.0', true), true)
    // Mise à jour posée à la main : Plume ne l'a pas redémarré lui-même.
    assert.equal(isMolting('0.9.0', '0.10.0', false), true)
  })

  test('la même version, au lancement suivant, n’en est pas une', () => {
    assert.equal(isMolting('0.20.0', '0.20.0', false), false)
    assert.equal(isMolting('0.20.0', '0.20.0', true), false)
  })

  test('un retour à une version plus ancienne n’en est pas une', () => {
    assert.equal(isMolting('0.20.0', '0.19.1', false), false)
  })

  test('version inconnue : seul le redémarrage d’une mise à jour en est une', () => {
    assert.equal(isMolting(null, '0.20.0', false), false)
    assert.equal(isMolting(null, '0.20.0', true), true)
  })

  test('les notes sont celles de la version', () => {
    assert.equal(releaseUrl('0.20.0'), 'https://github.com/Eoloc/Plume/releases/tag/v0.20.0')
  })
})

describe('version à venir (PLU-127)', () => {
  test('annoncée, en téléchargement ou prête : la sienne', () => {
    const version = '0.21.0'
    const statuses: UpdateStatus[] = [
      { type: 'available', version, url: releaseUrl(version) },
      { type: 'downloading', version, progress: null, background: true },
      { type: 'ready', version }
    ]
    for (const status of statuses) assert.equal(upcomingVersion(status), version, status.type)
  })

  test('rien de plus récent : aucune', () => {
    const statuses: UpdateStatus[] = [
      { type: 'idle' },
      { type: 'checking' },
      { type: 'upToDate' },
      { type: 'noRelease' },
      { type: 'failed', reason: 'offline', detail: '' }
    ]
    for (const status of statuses) assert.equal(upcomingVersion(status), null, status.type)
  })
})

describe('mise à jour à installer soi-même (PLU-143)', () => {
  const page = { type: 'page', url: 'https://github.com/Eoloc/Plume/releases/tag/v0.32.0' }

  test('macOS : télécharge l’image disque de la version', () => {
    assert.deepEqual(manualUpdate('download', '0.32.0', true), {
      type: 'download',
      url: 'https://github.com/Eoloc/Plume/releases/download/v0.32.0/Plume-0.32.0-universal.dmg'
    })
  })

  test('macOS sans image disque, et .deb : ouvre la page de la version', () => {
    assert.deepEqual(manualUpdate('download', '0.32.0', false), page)
    assert.deepEqual(manualUpdate('link', '0.32.0', true), page)
    assert.deepEqual(manualUpdate('link', '0.32.0', false), page)
  })

  test('image disque : seulement le fichier exact de cette version', () => {
    const release = (...names: string[]): unknown => ({ assets: names.map((name) => ({ name })) })
    const windows = 'Plume-Setup-0.32.0.exe'
    assert.equal(hasDiskImage(release(windows, 'Plume-0.32.0-universal.dmg'), '0.32.0'), true)
    assert.equal(hasDiskImage(release(windows), '0.32.0'), false)
    assert.equal(hasDiskImage(release('Plume-0.31.1-universal.dmg'), '0.32.0'), false)
    assert.equal(hasDiskImage(release('Plume-0.32.0-arm64.dmg'), '0.32.0'), false)
  })

  test('réponse inattendue de GitHub : pas d’image', () => {
    for (const release of [null, 'texte', {}, { assets: null }, { assets: [null, 3, {}] }]) {
      assert.equal(hasDiskImage(release, '0.32.0'), false)
    }
  })
})

describe('suite d’une vérification (PLU-138)', () => {
  const step = (
    ready: string | null,
    found: string | null,
    isClicked: boolean,
    autoInstall = true
  ): string => {
    const next = nextUpdateStep({ ready, found, isClicked, autoInstall })
    return 'version' in next ? `${next.type} ${next.version}` : next.type
  }

  test('au clic : la plus récente, sinon celle qui est prête', () => {
    assert.equal(step('0.5.0', '0.5.0', true), 'restart')
    assert.equal(step('0.5.0', null, true), 'restart')
    assert.equal(step('0.10.0', '0.9.0', true), 'restart')
    assert.equal(step('0.5.0', '0.6.0', true), 'download 0.6.0')
    assert.equal(step('0.5.0', '0.6.0', true, false), 'download 0.6.0')
    assert.equal(step(null, '0.6.0', true, false), 'download 0.6.0')
  })

  test('sans clic : télécharge seulement ce qui est nouveau, selon le réglage', () => {
    assert.equal(step(null, null, false), 'keep')
    assert.equal(step('0.5.0', '0.5.0', false), 'keep')
    assert.equal(step('0.5.0', '0.6.0', false), 'download 0.6.0')
    assert.equal(step(null, '0.6.0', false), 'download 0.6.0')
    assert.equal(step(null, '0.6.0', false, false), 'announce 0.6.0')
    assert.equal(step('0.5.0', '0.6.0', false, false), 'keep')
  })
})
