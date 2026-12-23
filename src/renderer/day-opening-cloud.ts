// Accueil du matin (PLU-123) : un nuage mou, aux formes de celui de sky.ts.
// Chaque bosse est tenue par un ressort et pousse ses voisines : il respire,
// penche avec le vent, se creuse sous la plume et gonfle sur les côtés. Porté
// de la maquette : garder ses réglages.

import { bell, clamp, item, noise, Spring, TAU, type Point } from './day-opening-math.ts'
import { css, type Tint } from './day-opening-palette.ts'
import { CLOUD_BUMPS, CLOUD_LIGHTS } from './sky.ts'

// Un reflet par bosse : ceux de sky.ts, et un sur la dernière.
const LIGHTS = [...CLOUD_LIGHTS, { x: 190, y: 66, r: 17 }]

// Cadre du dessin (240 × 104) : le milieu du bas du nuage.
const FOOT: Point = [121, 102]

interface Bump {
  x: number
  y: number
  r: number
  // Écart à sa place, et rayon gagné.
  dx: Spring
  dy: Spring
  grow: Spring
  // Respiration : durée (s) et départ.
  pace: number
  phase: number
}

// Ce qui appuie sur le nuage : où (dans son cadre), et de combien.
export interface Press {
  at: number
  depth: number
}

export type Circle = readonly [x: number, y: number, r: number]

export class Cloud {
  // Milieu du bas du nuage, à l'écran.
  x: number
  y: number
  // Échelle : 1 pour 240 × 104.
  readonly k: number
  readonly tint: Tint
  readonly bumps: readonly Bump[]
  // Vitesse à laquelle il s'écarte, au départ : ses bosses traînent derrière.
  speed = 0

  constructor(x: number, y: number, k: number, tint: Tint, seed: number) {
    this.x = x
    this.y = y
    this.k = k
    this.tint = tint
    this.bumps = CLOUD_BUMPS.map((bump, i) => ({
      ...bump,
      dx: new Spring(0, 0.62 + noise(seed + i) * 0.25, 0.3),
      dy: new Spring(0, 0.95 + noise(seed + i * 3) * 0.2, 0.32),
      grow: new Spring(0, 1.05, 0.35),
      pace: 2.4 + noise(seed * 2 + i) * 1.4,
      phase: noise(seed + i * 7) * TAU
    }))
  }

  // wind : force du vent ici.
  step(dt: number, t: number, wind: number, press: Press | null): void {
    this.bumps.forEach((bump, i) => {
      const tall = clamp((104 - bump.y) / 60)
      const breath = Math.sin((t * TAU) / bump.pace + bump.phase)
      let dx = wind * 13 * tall - this.speed * 0.028 * tall
      let dy = -breath * 1.4
      let grow = breath * 1.5
      if (press && press.depth !== 0) {
        const far = (bump.x - press.at) / 46
        const under = bell(far)
        // Ce qui s'enfonce au milieu gonfle sur les côtés.
        dy += press.depth * (under * 1.05 - 0.34 * bell(Math.abs(far) - 1.55))
        dx += press.depth * 0.42 * Math.sign(far) * bell(Math.abs(far) - 1.1)
        grow += press.depth * (-0.12 * under + 0.2 * bell(Math.abs(far) - 1.5))
      }
      // Chaque bosse entraîne sa voisine : l'onde se propage.
      let pull = 0
      for (const near of [this.bumps[i - 1], this.bumps[i + 1]]) {
        if (near) pull += (near.dy.value - bump.dy.value) * 9
      }
      bump.dx.step(dx, dt)
      bump.dy.step(dy, dt, pull)
      bump.grow.step(grow, dt)
    })
  }

  // Dessine le nuage un peu plus loin : il monte, ou s'écarte.
  shifted(dx: number, dy: number, draw: () => void): void {
    const { x, y } = this
    this.x += dx
    this.y += dy
    draw()
    this.x = x
    this.y = y
  }

  // Du cadre du dessin à l'écran.
  toScreen(x: number, y: number): Point {
    return [this.x + (x - FOOT[0]) * this.k, this.y + (y - FOOT[1]) * this.k]
  }

  circle(index: number): Circle {
    const bump = item(this.bumps, index)
    const [x, y] = this.toScreen(bump.x + bump.dx.value, bump.y + bump.dy.value)
    return [x, y, (bump.r + bump.grow.value) * this.k]
  }

  path(c: CanvasRenderingContext2D): void {
    c.beginPath()
    this.bumps.forEach((_, i) => {
      const [x, y, r] = this.circle(i)
      c.moveTo(x + r, y)
      c.arc(x, y, r, 0, TAU)
    })
    const [left, top] = this.toScreen(29 + item(this.bumps, 0).dx.value * 0.5, 62)
    const [right, bottom] = this.toScreen(218 + item(this.bumps, 3).dx.value * 0.5, 102)
    c.roundRect(left, top, right - left, bottom - top, 20 * this.k)
  }

  paint(c: CanvasRenderingContext2D): CanvasGradient {
    const body = c.createLinearGradient(0, this.toScreen(0, 2)[1], 0, this.toScreen(0, 102)[1])
    body.addColorStop(0, css(this.tint.light))
    body.addColorStop(0.45, css(this.tint.body))
    body.addColorStop(1, css(this.tint.shade))
    return body
  }

  // lightX : où est le soleil ou la lune, vers qui se tournent les reflets.
  draw(c: CanvasRenderingContext2D, lightX: number): void {
    const { k } = this
    const { light, shade } = this.tint
    c.save()
    this.path(c)
    c.fillStyle = this.paint(c)
    c.fill()
    c.clip()
    LIGHTS.forEach((spot, i) => {
      const bump = item(this.bumps, i)
      const [x, y, r] = this.circle(i)
      const side = Math.sign(lightX - x) || 1
      // Le creux au pied de la bosse, à peine teinté.
      const fold = c.createRadialGradient(x, y, r * 0.8, x, y, r * 1.05)
      fold.addColorStop(0, css(shade, 0))
      fold.addColorStop(0.75, css(shade, 0.188))
      fold.addColorStop(1, css(shade, 0))
      disc(c, [x, y, r * 1.05], fold)
      // Puis son reflet.
      const [hx, hy] = this.toScreen(
        spot.x + bump.dx.value * 1.15 + side * 2,
        spot.y + bump.dy.value * 1.1 - 1
      )
      const hr = (spot.r + bump.grow.value) * k
      const glow = c.createRadialGradient(
        hx + side * hr * 0.2,
        hy - hr * 0.25,
        hr * 0.1,
        hx,
        hy,
        hr * 1.25
      )
      glow.addColorStop(0, css(light))
      glow.addColorStop(0.6, css(light, 0.816))
      glow.addColorStop(1, css(light, 0))
      disc(c, [hx, hy, hr * 1.25], glow)
    })
    c.restore()
  }
}

export function disc(
  c: CanvasRenderingContext2D,
  [x, y, r]: Circle,
  fill: string | CanvasGradient
): void {
  c.fillStyle = fill
  c.beginPath()
  c.arc(x, y, r, 0, TAU)
  c.fill()
}
