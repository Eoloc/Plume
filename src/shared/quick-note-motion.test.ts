// Tests des mouvements de la note rapide (PLU-133), lancés par npm test.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { easeOpening, flightPose, foldedPose, openingPose } from './quick-note-motion.ts'

const GOAL = { x: -700, y: -400 }

test('elle s’ouvre jusqu’à sa place exacte', () => {
  for (const from of [null, { x: -600, y: -300 }]) {
    const end = openingPose(1, from)
    assert.deepEqual([end.x, end.y, end.scaleX, Math.abs(end.angle), end.opacity], [0, 0, 1, 0, 1])
  }
  assert.equal(easeOpening(0.42), 1.02)
  assert.equal(openingPose(0, null).scaleX, 0.06)
})

test('le vol part de la carte, finit dans le bouton, sans saut', () => {
  assert.equal(flightPose(0, GOAL).x, 0)
  const end = flightPose(1, GOAL)
  assert.deepEqual([end.x, end.y, end.opacity], [GOAL.x, GOAL.y, 0])
  assert.equal(flightPose(0.98, GOAL).opacity, 1)
  let before = flightPose(0, GOAL)
  for (let part = 0.005; part <= 1; part += 0.005) {
    const now = flightPose(part, GOAL)
    assert.ok(Math.hypot(now.x - before.x, now.y - before.y) < 40, String(part))
    before = now
  }
})

test('sur place, elle ne va nulle part et s’efface', () => {
  assert.equal(foldedPose(0.36).opacity, 1)
  assert.equal(foldedPose(0.7).opacity, 0)
  assert.equal(foldedPose(0.7).x, 0)
})
