// Tests du ciel des pages d'erreur (PLU-125), lancés par npm test. Node n'a pas
// de canvas : on ne vérifie que la simulation, pas le dessin.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PageErrorKind } from '../shared/page-errors.ts'
import type { Color, Palette } from './day-opening-palette.ts'
import type { ErrorSky, ErrorSkyOptions } from './error-sky.ts'

// Ce que le navigateur fournit au chargement et à la création du ciel.
Object.assign(globalThis, {
  window: { matchMedia: () => ({ matches: false }) },
  Path2D: function Path2D() {
    // Aucun tracé : rien n'est dessiné.
  }
})
const { createErrorSky, ERROR_REST_S, hasErrorScene } = await import('./error-sky.ts')

const color: Color = { rgb: '0,0,0', alpha: 1 }
const palette = new Proxy({} as Palette, {
  get: (_, name) => {
    if (name === 'isNight') return true
    if (name === 'cloud' || name === 'farCloud') return { light: color, body: color, shade: color }
    return name === 'sky' ? [color, color, color] : color
  }
})

const PLAYED: readonly PageErrorKind[] = [
  'offline',
  'notFound',
  'unreachable',
  'timeout',
  'redirects',
  'crashed',
  'oom'
]

function sky(kind: PageErrorKind, options: Partial<ErrorSkyOptions> = {}): ErrorSky {
  const canvas = { width: 0, height: 0, getContext: () => ({}) } as unknown as HTMLCanvasElement
  return createErrorSky(canvas, {
    kind,
    palette,
    width: 1000,
    height: 700,
    ratio: 1,
    isSmall: false,
    spot: [400, 300],
    texts: [{ left: 260, top: 320, right: 700, bottom: 500 }],
    isStill: false,
    time: 0,
    ...options
  })
}

function play(target: ErrorSky, seconds: number, rate = 60): void {
  for (let i = 0; i < seconds * rate; i++) target.advance(1 / rate)
}

test('la plume joue chaque erreur, sauf les alertes de sécurité et les erreurs rares', () => {
  for (const kind of PLAYED) {
    assert.ok(hasErrorScene(kind), kind)
    assert.ok(sky(kind).feather, kind)
  }
  for (const kind of ['certificate', 'blocked', 'other'] as const) {
    assert.ok(!hasErrorScene(kind), kind)
    assert.equal(sky(kind).feather, null, kind)
  }
})

test('petite carte : seulement les nuages, sans plume', () => {
  for (const kind of PLAYED) assert.equal(sky(kind, { isSmall: true }).feather, null, kind)
})

test('la plume ne quitte jamais sa petite scène, au-dessus du titre', () => {
  for (const kind of PLAYED) {
    const scene = sky(kind)
    for (let i = 0; i < 30 * 60; i++) {
      scene.advance(1 / 60)
      const { x, y } = scene.feather ?? assert.fail()
      assert.ok(Number.isFinite(x) && Math.abs(x - 400) < 260, `${kind} : x = ${String(x)}`)
      // Elle peut arriver du haut de la carte, jamais descendre sur le texte.
      assert.ok(y < 320, `${kind} : y = ${String(y)}`)
    }
  }
})

test('hors ligne, tout s’arrête ; les autres scènes continuent', () => {
  const offline = sky('offline')
  play(offline, ERROR_REST_S - 0.2)
  assert.ok(!offline.isOver)
  play(offline, 0.4)
  assert.ok(offline.isOver)
  for (const kind of [...PLAYED.slice(1), 'certificate', 'blocked', 'other'] as const) {
    const scene = sky(kind)
    play(scene, 20)
    assert.ok(!scene.isOver, kind)
  }
})

test('refaite en cours de route, la scène reprend au même endroit', () => {
  for (const kind of PLAYED) {
    const before = sky(kind)
    play(before, 8)
    const after = sky(kind, { time: before.time })
    assert.ok(Math.abs(after.time - before.time) < 0.02, kind)
    const [a, b] = [before.feather ?? assert.fail(), after.feather ?? assert.fail()]
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 6, `${kind} : la plume saute`)
  }
})
