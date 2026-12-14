// Tests du mouvement des pages de la vue partagée (page-motion.ts) et de
// l'origine des animations (motion-origin.ts), lancés par npm test
// (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { barEdgeOrigin, clampPoint } from './motion-origin.ts'
import { fadePageMotion, planPageMotion } from './page-motion.ts'

// Zone des pages : 1000 × 600, à 10 px du coin de la fenêtre.
const AREA = { x: 10, y: 10, width: 1000, height: 600 }
const FULL = { x: 10, y: 10, width: 1000, height: 600 }
const LEFT = { x: 10, y: 10, width: 496, height: 600 }
const RIGHT = { x: 514, y: 10, width: 496, height: 600 }

describe('planPageMotion', () => {
  test('former : la page se resserre sur sa moitié, l’autre arrive de son bord', () => {
    const cards = planPageMotion(
      [{ id: 1, bounds: FULL }],
      [
        { id: 1, bounds: LEFT },
        { id: 2, bounds: RIGHT }
      ],
      AREA,
      1
    )
    assert.deepEqual(cards, [
      {
        id: 2,
        kind: 'enter',
        from: { x: 1000, y: 0, width: 496, height: 600 },
        to: { x: 504, y: 0, width: 496, height: 600 }
      },
      {
        id: 1,
        kind: 'resize',
        from: { x: 0, y: 0, width: 1000, height: 600 },
        to: { x: 0, y: 0, width: 496, height: 600 }
      }
    ])
  })

  test('une page qui arrive à gauche vient du bord gauche', () => {
    const [enter] = planPageMotion(
      [{ id: 1, bounds: FULL }],
      [
        { id: 2, bounds: LEFT },
        { id: 1, bounds: RIGHT }
      ],
      AREA,
      1
    )
    assert.equal(enter?.kind, 'enter')
    assert.equal(enter.from.x, -496)
  })

  test('inverser : les deux pages glissent, la page active passe dessus', () => {
    const cards = planPageMotion(
      [
        { id: 1, bounds: LEFT },
        { id: 2, bounds: RIGHT }
      ],
      [
        { id: 2, bounds: LEFT },
        { id: 1, bounds: RIGHT }
      ],
      AREA,
      1
    )
    assert.deepEqual(
      cards.map(({ id, kind }) => [id, kind]),
      [
        [2, 'move'],
        [1, 'move']
      ]
    )
  })

  test('quitter : la page qui reste s’élargit, l’autre s’efface dessous', () => {
    const cards = planPageMotion(
      [
        { id: 1, bounds: LEFT },
        { id: 2, bounds: RIGHT }
      ],
      [{ id: 1, bounds: FULL }],
      AREA,
      1
    )
    assert.deepEqual(
      cards.map(({ id, kind }) => [id, kind]),
      [
        [2, 'leave'],
        [1, 'resize']
      ]
    )
  })

  test('une page qui prend la place exacte d’une autre arrive en fondu', () => {
    const cards = planPageMotion(
      [
        { id: 1, bounds: LEFT },
        { id: 2, bounds: RIGHT }
      ],
      [
        { id: 1, bounds: LEFT },
        { id: 3, bounds: RIGHT }
      ],
      AREA,
      3
    )
    const enter = cards.find((card) => card.id === 3)
    assert.deepEqual(enter?.from, enter?.to)
    // La page de gauche ne bouge pas : elle n'a pas de carte.
    assert.equal(
      cards.some((card) => card.id === 1),
      false
    )
  })

  test('sans changement, rien à animer', () => {
    assert.deepEqual(
      planPageMotion([{ id: 1, bounds: FULL }], [{ id: 1, bounds: FULL }], AREA, 1),
      []
    )
  })
})

describe('fadePageMotion', () => {
  test('mouvements réduits : seules les anciennes places s’effacent', () => {
    const cards = fadePageMotion(
      planPageMotion(
        [{ id: 1, bounds: FULL }],
        [
          { id: 1, bounds: LEFT },
          { id: 2, bounds: RIGHT }
        ],
        AREA,
        1
      )
    )
    assert.deepEqual(cards, [
      {
        id: 1,
        kind: 'leave',
        from: { x: 0, y: 0, width: 1000, height: 600 },
        to: { x: 0, y: 0, width: 1000, height: 600 }
      }
    ])
  })
})

describe('barEdgeOrigin', () => {
  test('le bord de la barre tourné vers la page, en face de son milieu', () => {
    const page = { x: 240, y: 8, width: 800, height: 600 }
    assert.deepEqual(barEdgeOrigin('left', page), { x: 240, y: 308 })
    assert.deepEqual(barEdgeOrigin('right', page), { x: 1040, y: 308 })
    assert.deepEqual(barEdgeOrigin('top', page), { x: 640, y: 8 })
    assert.deepEqual(barEdgeOrigin('bottom', page), { x: 640, y: 608 })
  })
})

describe('clampPoint', () => {
  test('un point hors de la zone est ramené à son bord', () => {
    assert.deepEqual(clampPoint({ x: -5, y: 700 }, AREA), { x: 10, y: 610 })
    assert.deepEqual(clampPoint({ x: 50, y: 60 }, AREA), { x: 50, y: 60 })
  })
})
