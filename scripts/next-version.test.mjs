// Tests du calcul de la prochaine version (next-version.mjs), lancés par
// npm test (lanceur de tests intégré à Node).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { compareVersions, nextVersion, parseVersion } from './next-version.mjs'

describe('nextVersion', () => {
  test('aucun tag : version de package.json + 1 au correctif', () => {
    assert.equal(nextVersion('0.1.0', []), '0.1.1')
  })

  test('tags existants : plus grand tag + 1 au correctif', () => {
    assert.equal(nextVersion('0.1.0', ['v0.1.1']), '0.1.2')
    assert.equal(nextVersion('0.1.0', ['v0.1.2', 'v0.1.10', 'v0.1.9']), '0.1.11')
  })

  test('tag égal à package.json (publication à la main) : correctif suivant', () => {
    assert.equal(nextVersion('0.1.1', ['v0.1.1']), '0.1.2')
  })

  test('package.json plus récent que tous les tags : exactement sa version', () => {
    assert.equal(nextVersion('0.2.0', ['v0.1.1', 'v0.1.7']), '0.2.0')
    assert.equal(nextVersion('1.0.0', ['v0.9.3']), '1.0.0')
    assert.equal(nextVersion('0.1.5', ['v0.1.3']), '0.1.5')
  })

  test('puis la suite de cette version', () => {
    assert.equal(nextVersion('0.2.0', ['v0.1.7', 'v0.2.0']), '0.2.1')
  })

  test('tags plus récents que package.json (minor à la main) : on continue après eux', () => {
    assert.equal(nextVersion('0.1.0', ['v0.1.4', 'v0.2.0']), '0.2.1')
  })

  test('minor et major', () => {
    assert.equal(nextVersion('0.1.0', [], 'minor'), '0.2.0')
    assert.equal(nextVersion('0.1.0', [], 'major'), '1.0.0')
    assert.equal(nextVersion('0.1.0', ['v0.1.1', 'v0.1.2'], 'minor'), '0.2.0')
    assert.equal(nextVersion('0.1.0', ['v0.1.2'], 'major'), '1.0.0')
    assert.equal(nextVersion('0.1.0', ['v0.2.3'], 'minor'), '0.3.0')
    // package.json déjà en avance : on ne redescend jamais en dessous.
    assert.equal(nextVersion('0.3.0', ['v0.1.2'], 'minor'), '0.3.0')
  })

  test('tags mal formés ignorés', () => {
    const tags = ['v0.1.1', 'v9.9.9-beta', 'v2.0', 'essai', '9.0.0', 'v01.2.3', 'v1.x.0', '']
    assert.equal(nextVersion('0.1.0', tags), '0.1.2')
    assert.equal(nextVersion('0.1.0', ['v1.0.0-rc.1', 'nightly']), '0.1.1')
  })

  test('erreurs : version de package.json ou niveau invalides', () => {
    assert.throws(() => nextVersion('0.1', []), /package\.json invalide/)
    assert.throws(() => nextVersion('0.1.0', [], 'majeur'), /Niveau inconnu/)
  })
})

describe('parseVersion et compareVersions', () => {
  test('lecture', () => {
    assert.deepEqual(parseVersion('10.2.0'), [10, 2, 0])
    assert.equal(parseVersion('v1.2.3'), null)
    assert.equal(parseVersion('1.2.3-beta'), null)
  })

  test('comparaison numérique, pas alphabétique', () => {
    assert.ok(compareVersions([0, 1, 10], [0, 1, 9]) > 0)
    assert.ok(compareVersions([0, 2, 0], [0, 10, 0]) < 0)
    assert.equal(compareVersions([1, 2, 3], [1, 2, 3]), 0)
  })
})
