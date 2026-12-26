// Tests des mouvements de la note rapide (PLU-133), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  easeOpening,
  flightPose,
  foldedPose,
  foldedScale,
  mixBox,
  openingPose,
  partAtSize
} from './quick-note-motion.ts'
import { quickNoteView } from './quick-note.ts'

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

describe('à côté de la page (PLU-134)', () => {
  const card = { x: 862, y: 342, width: 360, height: 348, docked: 0 }
  const side = { x: 828, y: 8, width: 420, height: 700, docked: 1 }

  test('d’une place à l’autre, sans dépasser', () => {
    assert.deepEqual(mixBox(card, side, 0), card)
    assert.deepEqual(mixBox(card, side, 1), side)
    assert.deepEqual(mixBox(card, side, 0.5), {
      x: 845,
      y: 175,
      width: 390,
      height: 524,
      docked: 0.5
    })
  })

  test('la page se règle sur la taille de sa vue, dans les deux sens', () => {
    for (const [from, to] of [
      [card, side],
      [side, card]
    ] as const) {
      for (const part of [0, 0.3, 0.8, 1]) {
        const box = mixBox(from, to, part)
        const at = partAtSize(from, to, quickNoteView(box, box.docked))
        assert.ok(at !== null && Math.abs(at - part) < 0.01, String(part))
      }
    }
    assert.equal(partAtSize(card, card, card), null)
  })

  test('pliée, elle rétrécit jusqu’à la taille de la carte', () => {
    assert.equal(foldedScale(side, 0), 1)
    assert.equal(foldedScale(side, 0.36), 0.5)
    assert.equal(foldedScale(card, 1), 1)
  })
})
