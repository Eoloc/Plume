// Tests du niveau de version déduit des labels des pull requests
// (release-level.mjs), lancés par npm test (lanceur de tests intégré à Node).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { highestLevel, levelFromLabels, releaseLevel } from './release-level.mjs'

describe('levelFromLabels', () => {
  test('un label de version', () => {
    assert.equal(levelFromLabels(['version: patch']), 'patch')
    assert.equal(levelFromLabels(['version: minor']), 'minor')
    assert.equal(levelFromLabels(['version: major']), 'major')
  })

  test('autres labels ignorés', () => {
    assert.equal(levelFromLabels(['dependencies', 'javascript', 'version: patch']), 'patch')
    assert.equal(levelFromLabels(['minor', 'version:minor', 'Version: minor']), null)
  })

  test('sans label de version : null', () => {
    assert.equal(levelFromLabels([]), null)
    assert.equal(levelFromLabels(['bug']), null)
  })

  test('deux labels de version : le plus haut', () => {
    assert.equal(levelFromLabels(['version: minor', 'version: patch']), 'minor')
    assert.equal(levelFromLabels(['version: major', 'version: minor']), 'major')
  })
})

describe('highestLevel', () => {
  test('le plus haut des PR : major > minor > patch', () => {
    assert.equal(highestLevel([['version: patch'], ['version: minor']]), 'minor')
    assert.equal(
      highestLevel([['version: minor'], ['version: major'], ['version: patch']]),
      'major'
    )
    assert.equal(highestLevel([['version: patch'], ['version: patch']]), 'patch')
  })

  test('PR sans label : patch', () => {
    assert.equal(highestLevel([[]]), 'patch')
    assert.equal(highestLevel([['bug'], ['version: minor']]), 'minor')
  })

  test('aucune PR : patch', () => {
    assert.equal(highestLevel([]), 'patch')
  })
})

describe('releaseLevel', () => {
  test('détail de chaque PR et niveau retenu', () => {
    const prs = [
      { number: 108, title: 'Volume de chaque onglet', labels: ['version: minor'] },
      { number: 109, title: 'Secrets de publication', labels: [] },
      { number: 111, title: 'Dépendances', labels: ['dependencies', 'version: patch'] }
    ]
    assert.deepEqual(releaseLevel(prs), {
      level: 'minor',
      details: [
        { number: 108, title: 'Volume de chaque onglet', level: 'minor', sansLabel: false },
        { number: 109, title: 'Secrets de publication', level: 'patch', sansLabel: true },
        { number: 111, title: 'Dépendances', level: 'patch', sansLabel: false }
      ]
    })
  })
})
