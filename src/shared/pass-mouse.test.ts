// Tests des gestes rendus à la vue d'en dessous (pass-mouse.ts), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { isPassedMouse } from './pass-mouse.ts'

describe('gestes rendus à la page', () => {
  const mouse = {
    type: 'down',
    x: 4,
    y: 5,
    button: 'left',
    clickCount: 1,
    deltaX: 0,
    deltaY: 0,
    modifiers: ['control']
  }

  test('seul un geste complet et borné est accepté', () => {
    assert.ok(isPassedMouse(mouse))
    for (const wrong of [
      null,
      'down',
      { ...mouse, type: 'click' },
      { ...mouse, x: Number.NaN },
      { ...mouse, deltaY: 1e9 },
      { ...mouse, button: 'back' },
      { ...mouse, modifiers: ['isKeypad'] }
    ]) {
      assert.ok(!isPassedMouse(wrong), JSON.stringify(wrong))
    }
  })
})
