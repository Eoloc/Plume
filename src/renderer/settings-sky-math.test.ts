// Tests de settings-sky-math.ts (la plume des paramètres qui se remplit au
// défilement), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  FEATHER_LENGTH,
  FEATHER_TIP,
  fillFraction,
  progressAt,
  scrollTopTo,
  scrollTopToOpen,
  spinePoint,
  type ScrollMetrics
} from './settings-sky-math.ts'

// Hauteurs relevées dans Plume (fenêtre de 1280 × 820, 17 sections).
const PAGE: ScrollMetrics = {
  tops: [
    69, 358, 803, 1449, 1848, 1993, 2220, 2447, 2770, 2897, 3076, 3314, 3413, 3558, 4656, 6863, 7292
  ],
  clientHeight: 786,
  maxScroll: 7070
}
const COUNT = PAGE.tops.length

describe('section en cours', () => {
  test('la première en haut, la dernière tout en bas', () => {
    assert.equal(progressAt(0, PAGE).index, 0)
    assert.deepEqual(progressAt(PAGE.maxScroll, PAGE), { index: COUNT - 1, part: 1 })
  })

  test('avance sans jamais reculer, et n’en saute aucune', () => {
    const seen = new Set<number>()
    let previous = 0
    for (let scrollTop = 0; scrollTop <= PAGE.maxScroll; scrollTop += 1) {
      const { index, part } = progressAt(scrollTop, PAGE)
      assert.ok(index + part >= previous, `recul à ${String(scrollTop)}`)
      previous = index + part
      seen.add(index)
    }
    assert.equal(seen.size, COUNT)
  })

  test('page qui ne défile pas, ou sans section', () => {
    const short = { tops: [10, 200], clientHeight: 800, maxScroll: 0 }
    assert.equal(progressAt(0, short).index, 0)
    assert.equal(scrollTopTo(1, short), 0)
    assert.equal(progressAt(0, { tops: [], clientHeight: 800, maxScroll: 0 }).index, 0)
  })
})

describe('aller à une section', () => {
  test('chaque section atteinte est celle en cours, la dernière comprise', () => {
    for (let index = 0; index < COUNT; index += 1) {
      for (const target of [scrollTopTo(index, PAGE), scrollTopToOpen(index, PAGE)]) {
        // Au pixel près : l'écran arrondit le défilement.
        for (const scrollTop of [target - 0.5, target, target + 0.5]) {
          assert.equal(progressAt(scrollTop, PAGE).index, index, `section ${String(index)}`)
        }
      }
    }
  })

  test('ouverte par sa commande, une section longue a son titre en haut', () => {
    assert.equal(scrollTopToOpen(14, PAGE), 4656)
    assert.equal(scrollTopToOpen(COUNT - 1, PAGE), PAGE.maxScroll)
  })
})

describe('remplissage de la plume', () => {
  test('commence dès la première section, entière à la fin', () => {
    assert.equal(fillFraction({ index: 0, part: 0 }, 10), 0.05)
    assert.equal(fillFraction({ index: 3, part: 0.8 }, 10), 0.38)
    assert.equal(fillFraction({ index: 9, part: 1 }, 10), 1)
    assert.equal(fillFraction({ index: 0, part: 0 }, 0), 0)
  })

  test('le duvet est sur la nervure, au bord de la couleur', () => {
    for (let radius = 0; radius <= FEATHER_LENGTH; radius += 7) {
      const { x, y } = spinePoint(radius)
      const distance = Math.hypot(x - FEATHER_TIP.x, y - FEATHER_TIP.y)
      assert.ok(Math.abs(distance - radius) < 0.5, `rayon ${String(radius)}`)
    }
    assert.deepEqual(spinePoint(1000), { x: 150, y: 396 })
  })
})
