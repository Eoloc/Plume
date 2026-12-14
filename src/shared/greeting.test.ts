// Tests de la salutation de l'écran d'accueil (greeting.ts), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { greeting, msUntilNextHour } from './greeting.ts'

describe('salutation', () => {
  test("change avec l'heure", () => {
    assert.equal(greeting(5), 'Bonjour.')
    assert.equal(greeting(11), 'Bonjour.')
    assert.equal(greeting(12), 'Bon après-midi.')
    assert.equal(greeting(17), 'Bon après-midi.')
    assert.equal(greeting(18), 'Bonsoir.')
    assert.equal(greeting(22), 'Bonsoir.')
    assert.equal(greeting(23), 'Encore debout ?')
    assert.equal(greeting(0), 'Encore debout ?')
    assert.equal(greeting(4), 'Encore debout ?')
  })

  test('ajoute le prénom, sans les espaces autour', () => {
    assert.equal(greeting(20, '  Alexandre '), 'Bonsoir Alexandre.')
    assert.equal(greeting(9, 'Alexandre'), 'Bonjour Alexandre.')
    assert.equal(greeting(2, 'Alexandre'), 'Encore debout, Alexandre ?')
    assert.equal(greeting(14, '   '), 'Bon après-midi.')
  })
})

describe('prochaine heure pile', () => {
  test("compte jusqu'à l'heure suivante", () => {
    assert.equal(msUntilNextHour(new Date(2026, 11, 14, 17, 59, 30)), 30_000)
    assert.equal(msUntilNextHour(new Date(2026, 11, 14, 23, 0, 0)), 3_600_000)
  })
})
