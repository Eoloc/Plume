// Tests du retour haptique (haptics.ts) : motifs acceptés et limite de
// cadence du main, lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createHapticThrottle, HAPTIC_MIN_INTERVAL, isHapticPattern } from './haptics.ts'

describe('isHapticPattern', () => {
  test('les trois motifs de macOS', () => {
    assert.equal(isHapticPattern('alignment'), true)
    assert.equal(isHapticPattern('levelChange'), true)
    assert.equal(isHapticPattern('generic'), true)
  })

  test('rien d’autre', () => {
    assert.equal(isHapticPattern('Alignment'), false)
    assert.equal(isHapticPattern(''), false)
    assert.equal(isHapticPattern(1), false)
    assert.equal(isHapticPattern(undefined), false)
    assert.equal(isHapticPattern({ toString: () => 'alignment' }), false)
  })
})

describe('createHapticThrottle', () => {
  test('le premier retour part toujours', () => {
    assert.equal(createHapticThrottle()(0), true)
  })

  test('au plus un retour toutes les 50 ms', () => {
    assert.equal(HAPTIC_MIN_INTERVAL, 50)
    const canPerform = createHapticThrottle()
    assert.equal(canPerform(1000), true)
    assert.equal(canPerform(1010), false)
    assert.equal(canPerform(1049), false)
    assert.equal(canPerform(1050), true)
  })

  test('un retour abandonné ne repousse pas le suivant', () => {
    const canPerform = createHapticThrottle()
    assert.equal(canPerform(0), true)
    assert.equal(canPerform(30), false)
    // 50 ms après le dernier retour joué, pas après celui abandonné.
    assert.equal(canPerform(50), true)
  })

  test('un glisser rapide : un retour sur deux quand ils arrivent toutes les 30 ms', () => {
    const canPerform = createHapticThrottle()
    const played = [0, 30, 60, 90, 120, 150].filter((now) => canPerform(now))
    assert.deepEqual(played, [0, 60, 120])
  })
})
