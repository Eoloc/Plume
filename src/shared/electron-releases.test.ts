// Tests de la comparaison aux versions publiées d'Electron et d'ECS
// (electron-releases.ts), lancés par npm test (lanceur de tests intégré à
// Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  checkElectron,
  parseEcsReleases,
  withoutEcsSuffix,
  type ElectronCheck,
  type ElectronRelease
} from './electron-releases.ts'

// Versions officielles (releases.json).
const OFFICIAL: ElectronRelease[] = [
  { version: '47.0.0', date: '2026-12-01', chrome: '158.0.1.0' },
  { version: '46.2.0', date: '2026-11-20', chrome: '157.0.2.0' },
  { version: '45.6.1', date: '2026-12-10', chrome: '156.0.9000.1' },
  { version: '45.5.0', date: '2026-11-25', chrome: '156.0.8078.109' },
  { version: '45.4.1', date: '2026-11-10', chrome: '156.0.7000.1' },
  { version: '46.0.0-beta.3', date: '2026-10-01', chrome: '157.0.1.0' }
]

// Réponse de l'API GitHub pour castlabs/electron-releases (champs utiles).
const ECS_JSON = [
  {
    tag_name: 'v46.0.0-alpha.15+wvcus',
    published_at: '2026-12-03T16:25:51Z',
    draft: false,
    prerelease: true
  },
  { tag_name: 'v45.5.0+wvcus', published_at: '2026-12-03T16:12:51Z', draft: false },
  { tag_name: 'v45.2.1+wvcus', published_at: '2026-11-05T00:53:29Z', draft: false },
  { tag_name: 'v45.9.9+wvcus', published_at: '2026-12-15T00:00:00Z', draft: true },
  { tag_name: 'v44.11.6+wvvmp', published_at: '2026-12-03T16:19:34Z', draft: false },
  { tag_name: 'v44.11.6+wvcus', published_at: 'pas une date', draft: false },
  { tag_name: 'v44.11.5+wvcus', published_at: '2026-11-01T00:00:00Z', draft: false },
  { tag_name: 42, published_at: '2026-12-03T16:19:34Z' },
  null
]

describe('withoutEcsSuffix', () => {
  test('retire « +wvcus », garde le reste', () => {
    assert.equal(withoutEcsSuffix('45.5.0+wvcus'), '45.5.0')
    assert.equal(withoutEcsSuffix('45.5.0'), '45.5.0')
    assert.equal(withoutEcsSuffix('46.0.0-alpha.15+wvcus'), '46.0.0-alpha.15')
  })
})

describe('parseEcsReleases', () => {
  test('versions publiées avec Widevine, Chromium repris des versions officielles', () => {
    assert.deepEqual(parseEcsReleases(ECS_JSON, OFFICIAL), [
      { version: '46.0.0-alpha.15', date: '2026-12-03', chrome: '' },
      { version: '45.5.0', date: '2026-12-03', chrome: '156.0.8078.109' },
      { version: '45.2.1', date: '2026-11-05', chrome: '' },
      { version: '44.11.5', date: '2026-11-01', chrome: '' }
    ])
  })

  test('réponse inattendue : rien', () => {
    assert.deepEqual(parseEcsReleases({ message: 'API rate limit exceeded' }, OFFICIAL), [])
    assert.deepEqual(parseEcsReleases(null, OFFICIAL), [])
  })
})

describe('checkElectron', () => {
  const ecs = parseEcsReleases(ECS_JSON, OFFICIAL)

  // Comparaison d'une version stable, qui ne peut pas être null.
  function check(version: string, builds?: readonly ElectronRelease[]): ElectronCheck {
    const result = checkElectron(version, OFFICIAL, builds)
    assert.ok(result)
    return result
  }

  test('à jour chez castlabs, version officielle plus récente en attente', () => {
    const result = check('45.5.0+wvcus', ecs)
    assert.equal(result.patch, null)
    assert.equal(result.pending?.version, '45.6.1')
    assert.equal(result.latestMajor, 47)
    assert.equal(result.isSupported, true)
  })

  test('castlabs a publié une version corrective : installable', () => {
    const result = check('45.2.1', ecs)
    assert.deepEqual(result.patch, {
      version: '45.5.0',
      date: '2026-12-03',
      chrome: '156.0.8078.109'
    })
    assert.equal(result.pending?.version, '45.6.1')
  })

  test('castlabs a rattrapé Electron : rien en attente', () => {
    const caughtUp = [...ecs, { version: '45.6.1', date: '2026-12-16', chrome: '156.0.9000.1' }]
    const result = check('45.5.0', caughtUp)
    assert.equal(result.patch?.version, '45.6.1')
    assert.equal(result.pending, null)
  })

  test('sans versions d’ECS : comparaison aux seules versions officielles', () => {
    const result = check('45.4.1')
    assert.equal(result.patch?.version, '45.6.1')
    assert.equal(result.pending, null)
  })

  test('majeure plus maintenue', () => {
    assert.equal(check('44.11.6', ecs).isSupported, false)
  })

  test('préversion ou texte invalide : null', () => {
    assert.equal(checkElectron('46.0.0-alpha.15+wvcus', OFFICIAL, ecs), null)
    assert.equal(checkElectron('n’importe quoi', OFFICIAL, ecs), null)
  })
})
