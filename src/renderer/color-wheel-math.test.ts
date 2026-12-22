// Tests du cercle de couleurs (PLU-118), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { customColor, wheelPlace } from '../shared/custom-color.ts'
import { SPACE_COLOR_IDS } from '../shared/space-colors.ts'
import {
  clampToDisc,
  colorToPoint,
  describeColor,
  freeSide,
  HANDLE_RADIUS,
  moveByKey,
  PELLET_RADIUS,
  pointToColor,
  snapIndex,
  spreadPoints,
  stepAside,
  stepSpring,
  WHEEL_RADIUS
} from './color-wheel-math.ts'

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

describe('place d’une couleur', () => {
  test('aller et retour', () => {
    for (const hue of [0, 45, 90, 210, 359]) {
      const color = customColor(hue, 0.6)
      assert.deepEqual(pointToColor(colorToPoint(color)), color)
    }
  })

  test('hors du disque : la couleur du bord', () => {
    assert.deepEqual(pointToColor({ x: 900, y: 0 }), { hue: 90, intensity: 1 })
    assert.deepEqual(clampToDisc({ x: 900, y: 0 }), { x: WHEEL_RADIUS, y: 0 })
    assert.deepEqual(pointToColor({ x: 0, y: 0 }), { hue: 0, intensity: 0 })
  })
})

describe('couleurs prêtes', () => {
  const wanted = SPACE_COLOR_IDS.map((id) => colorToPoint(wheelPlace(id)))
  const homes = spreadPoints(wanted)

  test('aucune n’en touche une autre ni ne dépasse du disque', () => {
    homes.forEach((home, index) => {
      assert.ok(Math.hypot(home.x, home.y) + PELLET_RADIUS <= WHEEL_RADIUS)
      for (const other of homes.slice(index + 1)) {
        assert.ok(distance(home, other) >= 2 * PELLET_RADIUS, SPACE_COLOR_IDS[index])
      }
    })
  })

  test('chacune reste près de sa vraie place', () => {
    homes.forEach((home, index) => {
      const place = wanted[index]
      assert.ok(place && distance(home, place) <= 32, SPACE_COLOR_IDS[index])
    })
  })

  test('la pastille lâchée tout près s’y aimante, plus loin non', () => {
    const home = homes[3]
    assert.ok(home)
    assert.equal(snapIndex({ x: home.x + 4, y: home.y - 4 }, homes), 3)
    assert.equal(snapIndex({ x: 40, y: 0 }, [{ x: 0, y: 0 }]), -1)
  })

  test('elles s’écartent de la pastille qui passe', () => {
    const reach = HANDLE_RADIUS + PELLET_RADIUS
    for (const home of homes) {
      for (const handle of [home, { x: home.x + 6, y: home.y }]) {
        assert.ok(distance(stepAside(home, handle, freeSide(home, homes)), handle) >= reach)
      }
      const far = { x: home.x + 80, y: home.y }
      assert.deepEqual(stepAside(home, far, { x: 0, y: 1 }), home)
    }
  })
})

describe('mouvement', () => {
  test('le ressort atteint sa cible, même après une image en retard', () => {
    const spring = { value: 0, velocity: 0 }
    const shape = { stiffness: 700, damping: 42 }
    stepSpring(spring, 100, shape, 0.4)
    assert.ok(Number.isFinite(spring.value))
    for (let frame = 0; frame < 60; frame++) stepSpring(spring, 100, shape, 1 / 60)
    assert.ok(Math.abs(spring.value - 100) < 0.01)
  })

  test('flèches : teinte et intensité, dans leurs limites', () => {
    const color = customColor(1, 0.99)
    assert.deepEqual(moveByKey(color, 'ArrowLeft', false), { hue: 358, intensity: 0.99 })
    assert.deepEqual(moveByKey(color, 'ArrowRight', true), { hue: 16, intensity: 0.99 })
    assert.deepEqual(moveByKey(color, 'ArrowUp', false), { hue: 1, intensity: 1 })
    assert.deepEqual(moveByKey(color, 'ArrowDown', false), { hue: 1, intensity: 0.96 })
    assert.equal(moveByKey(color, 'Enter', false), null)
  })

  test('texte des lecteurs d’écran', () => {
    assert.equal(describeColor(customColor(210, 0.6)), 'Teinte 210°, intensité 60\u00a0%')
  })
})
