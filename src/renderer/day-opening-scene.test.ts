// Tests de la scène de l'accueil du matin (PLU-123), lancés par npm test. Node
// n'a pas de canvas : on ne vérifie que la simulation, pas le dessin.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { samplePath } from './day-opening-math.ts'
import type { Color, Palette } from './day-opening-palette.ts'
import type { OpeningScene, SceneOptions } from './day-opening-scene.ts'
import { FEATHER_PATHS } from './feather.ts'

// Ce que le navigateur fournit au chargement et à la création de la scène.
Object.assign(globalThis, {
  window: { matchMedia: () => ({ matches: false }) },
  Path2D: function Path2D() {
    // Aucun tracé : rien n'est dessiné.
  }
})
const { createScene, TIMES } = await import('./day-opening-scene.ts')
const { Cloud } = await import('./day-opening-cloud.ts')

const color: Color = { rgb: '0,0,0', alpha: 1 }
// Aucune teinte ne compte ici : toutes les mêmes.
const palette = new Proxy({} as Palette, {
  get: (_, name) => {
    if (name === 'isNight') return false
    if (name === 'cloud' || name === 'farCloud') return { light: color, body: color, shade: color }
    return name === 'sky' ? [color, color, color] : color
  }
})

function scene(options: Partial<SceneOptions> = {}): OpeningScene {
  const canvas = { width: 0, height: 0, getContext: () => ({}) } as unknown as HTMLCanvasElement
  return createScene(canvas, { palette, width: 1200, height: 800, ratio: 1, ...options })
}

// Avance jusqu'à `time`, à `rate` images par seconde.
function play(target: OpeningScene, time: number, rate = 60): void {
  while (target.time < time - 1e-6) target.advance(Math.min(1 / rate, time - target.time + 1e-9))
}

const near = (value: number, expected: number, margin: number): void => {
  assert.ok(Math.abs(value - expected) <= margin, `${String(value)} loin de ${String(expected)}`)
}

describe('scène de l’accueil du matin', () => {
  test('la plume tombe du haut de la fenêtre et se pose au-dessus de son nuage', () => {
    const opening = scene()
    assert.ok(opening.feather.y < 0)
    play(opening, TIMES.leave)
    near(opening.feather.x, 600, 20)
    assert.ok(opening.feather.y < opening.nestY && opening.feather.y > opening.nestY - 300)
  })

  test('même scène à 60, 144 et 360 images par seconde', () => {
    const [reference, ...others] = [60, 144, 360].map((rate) => {
      const opening = scene()
      play(opening, 3, rate)
      return opening
    })
    assert.ok(reference)
    for (const { feather } of others) {
      // Un pas de simulation (8 ms) d'écart, au plus.
      near(feather.x, reference.feather.x, 1)
      near(feather.y, reference.feather.y, 1)
    }
  })

  test('part à son heure, puis se termine', () => {
    const opening = scene()
    play(opening, TIMES.leave - 0.05)
    assert.equal(opening.leaving, 0)
    play(opening, TIMES.leave + TIMES.out + 0.02)
    assert.ok(opening.isDone)
    assert.ok(opening.feather.y < 0, 'la plume est sortie par le haut')
  })

  test('terminée plus tôt, elle part tout de suite, même avant le contact', () => {
    for (const time of [0.4, 2, 3.5]) {
      const opening = scene()
      play(opening, time)
      opening.leave()
      play(opening, time + 0.1)
      assert.ok(opening.leaving > 0)
      assert.ok(!opening.isDone)
      play(opening, time + TIMES.out + 0.02)
      assert.ok(opening.isDone)
    }
  })

  test('refaite à une autre taille, elle continue au même instant', () => {
    const before = scene()
    play(before, 1.4)
    before.leave()
    play(before, 1.6)
    const after = scene({ width: 2400, height: 1600, leaveAt: before.leaveAt })
    after.advance(before.time - after.time)
    near(after.time, before.time, 0.01)
    near(after.leaving, before.leaving, 0.01)
    // Même place dans la fenêtre, deux fois plus grande (échelle plafonnée).
    near(after.feather.x / 2400, before.feather.x / 1200, 0.03)
  })
})

describe('le même ciel sur l’écran d’accueil (PLU-125)', () => {
  const home = { texts: [{ left: 400, top: 460, right: 800, bottom: 560 }] }

  test('la plume se pose et reste : la scène ne finit jamais', () => {
    const sky = scene({ home })
    play(sky, 5)
    const { x, y } = sky.feather
    near(x, 600, 20)
    assert.ok(y < sky.nestY && y > sky.nestY - 300)
    play(sky, 60)
    assert.equal(sky.leaving, 0)
    assert.ok(!sky.isDone)
    // Une brise la soulève à peine : elle est toujours sur son nuage.
    near(sky.feather.x, x, 40)
    near(sky.feather.y, y, 60)
  })

  test('une brise toutes les 7 à 12 s, et le calme entre deux', () => {
    const sky = scene({ home })
    const starts: number[] = []
    let wasQuiet = false
    while (sky.time < 90) {
      sky.advance(1 / 60)
      if (wasQuiet && !sky.isQuiet) starts.push(sky.time)
      wasQuiet = sky.isQuiet
    }
    assert.ok(starts.length >= 6, `${String(starts.length)} brises`)
    starts.slice(1).forEach((start, i) => {
      const gap = start - (starts[i] ?? 0)
      assert.ok(gap > 6.9 && gap < 12.1, `${gap.toFixed(2)} s entre deux brises`)
    })
  })
})

test('le tracé de la plume est bien suivi, morceau par morceau', () => {
  const points = samplePath(FEATHER_PATHS.vane, [22, 14, 4, 4, 16, 4, 6, 20])
  assert.equal(points.length, 91)
  assert.deepEqual(points[0], [378, 112])
  assert.deepEqual(points[36], [196, 334])
  assert.deepEqual(points[40], [214, 318])
  assert.deepEqual(points.at(-1), [378, 112])
})

test('un nuage ne passe jamais derrière un texte : il s’abaisse', () => {
  const tint = { light: color, body: color, shade: color }
  const text = { left: 300, top: 400, right: 700, bottom: 520 }
  const cloud = new Cloud(500, 640, 2, tint, 5)
  cloud.keepBelow([text])
  cloud.bumps.forEach((_, i) => {
    const [x, y, r] = cloud.circle(i)
    if (x > text.left && x < text.right) assert.ok(y - r > text.bottom)
  })
  // Loin du texte, il ne bouge pas.
  const far = new Cloud(1200, 640, 2, tint, 5)
  const before = far.circle(0)
  far.keepBelow([text])
  assert.deepEqual(far.circle(0), before)
})
