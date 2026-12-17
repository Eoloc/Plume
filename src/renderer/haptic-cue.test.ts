// Tests de la règle du retour haptique pendant un glisser
// (src/renderer/haptic-cue.ts), lancés par npm test : un retour seulement
// quand la place montrée change.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createHapticCue } from './haptic-cue.ts'

// Un glisser qui compte ses retours.
function counted(): { cue: ReturnType<typeof createHapticCue>; count: () => number } {
  let performed = 0
  const cue = createHapticCue(() => {
    performed += 1
  })
  return { cue, count: () => performed }
}

describe('createHapticCue', () => {
  test('un retour à chaque nouvelle place', () => {
    const { cue, count } = counted()
    cue(2)
    cue(3)
    cue(4)
    assert.equal(count(), 3)
  })

  test('rien tant que la place ne change pas', () => {
    const { cue, count } = counted()
    cue(2)
    cue(2)
    cue(2)
    assert.equal(count(), 1)
  })

  test('rien quand la marque disparaît, un retour quand elle revient', () => {
    const { cue, count } = counted()
    cue(1)
    cue(null)
    cue(null)
    assert.equal(count(), 1)
    cue(1)
    assert.equal(count(), 2)
  })

  test('le trait qui passe de l’autre côté de la même tuile change de place', () => {
    const { cue, count } = counted()
    const tile = {}
    cue(tile, 'before')
    cue(tile, 'before')
    cue(tile, 'after')
    cue(tile, 'into')
    assert.equal(count(), 3)
  })

  test('chaque élément compte pour lui-même, même identique', () => {
    const { cue, count } = counted()
    cue({})
    cue({})
    assert.equal(count(), 2)
  })

  test('aucun retour sans marque', () => {
    const { cue, count } = counted()
    cue(null)
    cue(null, 'after')
    assert.equal(count(), 0)
  })
})
