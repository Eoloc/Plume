// Tests du zoom des pages (zoom.ts) et de la bulle qui l'affiche (PLU-116),
// lancés par npm test.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  ZOOM_BUBBLE_GAP,
  ZOOM_BUBBLE_HEIGHT,
  ZOOM_BUBBLE_SHADOW_SIZE,
  ZOOM_BUBBLE_WIDTH
} from './layout.ts'
import { formatZoom, nextZoom, ZOOM_LEVELS, zoomLabel } from './zoom.ts'

describe('paliers du zoom', () => {
  test('avancent et reculent d’un cran', () => {
    assert.equal(nextZoom(100, 1), 110)
    assert.equal(nextZoom(110, 1), 125)
    assert.equal(nextZoom(100, -1), 90)
  })

  test('s’arrêtent aux deux bouts', () => {
    assert.equal(nextZoom(500, 1), 500)
    assert.equal(nextZoom(25, -1), 25)
  })

  test('entre deux paliers, passent au plus proche dans la direction', () => {
    assert.equal(nextZoom(105, 1), 110)
    assert.equal(nextZoom(105, -1), 100)
  })

  test('reviennent au même zoom après un aller-retour', () => {
    for (const level of ZOOM_LEVELS.slice(0, -1)) {
      assert.equal(nextZoom(nextZoom(level, 1), -1), level)
    }
  })
})

test('le pourcentage suit la typographie française', () => {
  assert.equal(formatZoom(125), '125\u202f%')
  assert.equal(zoomLabel(125), 'Zoom\u00a0: 125\u202f%')
})

test('la vue de la bulle a la taille de la bulle dessinée (tokens.css)', () => {
  const tokens = readFileSync(new URL('../renderer/styles/tokens.css', import.meta.url), 'utf8')
  for (const [name, value] of [
    ['width', ZOOM_BUBBLE_WIDTH],
    ['height', ZOOM_BUBBLE_HEIGHT],
    ['gap', ZOOM_BUBBLE_GAP],
    ['shadow-size', ZOOM_BUBBLE_SHADOW_SIZE]
  ] as const) {
    assert.ok(tokens.includes(`--zoom-bubble-${name}: ${String(value)}px;`), name)
  }
})
