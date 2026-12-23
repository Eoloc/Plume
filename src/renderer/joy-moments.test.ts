// Tests des petits bonheurs (PLU-124), lancés par npm test. Node n'a pas de
// canvas : les tracés vont dans un faux contexte, qui retient où ils passent.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { Color } from './day-opening-palette.ts'
import type { Moment, Place } from './joy-moments.ts'
import type { JoyPalette } from './joy-palette.ts'

// Ce que le navigateur fournit au chargement des modules.
Object.assign(globalThis, {
  window: { matchMedia: () => ({ matches: false }) },
  Path2D: function Path2D() {
    // Aucun tracé : rien n'est dessiné.
  }
})
const { downloadMoment, favoriteMoment, moltMoment, tidyMoment } = await import('./joy-moments.ts')

const color: Color = { rgb: '0,0,0', alpha: 1 }
// Aucune teinte ne compte ici : toutes les mêmes.
const palette = new Proxy({} as JoyPalette, {
  get: (_, name) => {
    if (name === 'isNight') return false
    if (name === 'cloud' || name === 'farCloud') return { light: color, body: color, shade: color }
    return name === 'sky' || name === 'sparks' ? [color, color, color] : color
  }
})

const open: Place = { x: 0, y: 0, k: 1, area: { left: -999, top: -999, right: 999, bottom: 999 } }

// Contexte qui retient les points des tracés faits sans translation : c'est le
// cas des étoiles de la gerbe.
function recorder(): { c: CanvasRenderingContext2D; points: [number, number][] } {
  const points: [number, number][] = []
  let depth = 0
  const gradient = { addColorStop: () => undefined }
  const c = new Proxy<Record<string, unknown>>(
    {},
    {
      get: (target, name) => {
        if (typeof name === 'string' && name in target) return target[name]
        return (...args: number[]) => {
          if (name === 'save') depth += 1
          if (name === 'restore') depth -= 1
          if (depth === 0 && name === 'quadraticCurveTo') points.push([args[2] ?? 0, args[3] ?? 0])
          return gradient
        }
      }
    }
  )
  return { c: c as unknown as CanvasRenderingContext2D, points }
}

function play(moment: Moment, time: number, rate = 60): void {
  while (moment.time < time) moment.advance(1 / rate)
}

const moments: [string, number, () => Moment][] = [
  ['favori', 1.5, () => favoriteMoment(open, palette)],
  ['téléchargement', 1.3, () => downloadMoment(open, palette)],
  ['onglets rangés', 1.95, () => tidyMoment(open, palette, [], false)],
  ['mue', 2.5, () => moltMoment(open, palette, recorder().c)]
]

describe('petits bonheurs', () => {
  for (const [name, lasts, create] of moments) {
    test(`${name} : se termine tout seul, à l’heure`, () => {
      const moment = create()
      play(moment, lasts - 0.05)
      assert.equal(moment.isDone, false)
      play(moment, lasts + 0.05)
      assert.equal(moment.isDone, true)
    })
  }

  test('le même mouvement sur un écran à 60 et à 240 images par seconde', () => {
    const slow = favoriteMoment(open, palette)
    const fast = favoriteMoment(open, palette)
    // Une demi-seconde, en images longues puis courtes.
    for (let i = 0; i < 30; i += 1) slow.advance(1 / 60 + 1e-9)
    for (let i = 0; i < 120; i += 1) fast.advance(1 / 240 + 1e-9)
    assert.ok(Math.abs(slow.time - fast.time) < 1e-9)
    assert.deepEqual(slow.tile, fast.tile)
  })

  test('l’icône du site attend l’étoile, puis prend toute sa place', () => {
    const moment = favoriteMoment(open, palette)
    play(moment, 0.8)
    assert.equal(moment.icon, 0)
    play(moment, 1.1)
    assert.equal(moment.icon, 1)
    play(moment, 1.5)
    for (const size of moment.tile) assert.ok(Math.abs(size - 1) < 0.02)
  })

  test('la gerbe reste dans la barre, même contre un bord ou dans une barre fine', () => {
    const places: Place[] = [
      { x: 40, y: 90, k: 0.5, area: { left: 0, top: 0, right: 240, bottom: 700 } },
      { x: 215, y: 90, k: 0.5, area: { left: 0, top: 0, right: 240, bottom: 700 } },
      { x: 300, y: 22, k: 0.35, area: { left: 0, top: 0, right: 1200, bottom: 44 } }
    ]
    for (const place of places) {
      const { c, points } = recorder()
      const moment = favoriteMoment(place, palette)
      while (!moment.isDone) {
        moment.advance(1 / 60)
        moment.draw(c)
      }
      assert.ok(points.length > 100, 'des étoiles sont dessinées')
      const { left, top, right, bottom } = place.area
      const isInside = ([x, y]: [number, number]): boolean =>
        x >= left && x <= right && y >= top && y <= bottom
      assert.deepEqual(
        points.filter((point) => !isInside(point)),
        []
      )
    }
  })
})
