// Petits bonheurs (PLU-124) : les quatre moments de la barre, dessinés dans un
// canvas avec la plume, les nuages et les souffles de l'accueil du matin
// (day-opening-*.ts, partagés). Portés de la maquette d'Alexandre du
// 23/12/2026 : leurs temps, leurs ressorts et leurs courbes sont voulus, les
// garder tels quels. Ce module ne connaît ni la barre ni le DOM : joys.ts les
// joue, chaque élément de la barre dit où et quand.
//
// x, y : le centre de l'effet ; k : son échelle (1 : la maquette en grand).
// Ce que la maquette dessinait à la place de la barre (la tuile, les onglets)
// est ici le vrai élément. Seul ajout : rester dans les limites de la barre
// (area), une vue étroite qui coupe tout ce qui dépasse.

import { Cloud, disc } from './day-opening-cloud.ts'
import { Feather } from './day-opening-feather.ts'
import { airline, drawGust, type Gust } from './day-opening-gust.ts'
import {
  bell,
  clamp,
  item,
  mix,
  noise,
  smooth,
  Spring,
  TAU,
  type Point
} from './day-opening-math.ts'
import { css, type Color } from './day-opening-palette.ts'
import type { JoyPalette } from './joy-palette.ts'

const STEP = 1 / 120

export interface Area {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Place {
  x: number
  y: number
  k: number
  area: Area
}

export interface Moment {
  // Temps écoulé, en secondes.
  readonly time: number
  readonly isDone: boolean
  advance: (seconds: number) => void
  draw: (c: CanvasRenderingContext2D) => void
}

// Une horloge à pas fixe pour chaque moment : le même mouvement à 60 ou 360 Hz.
function createMoment(
  lasts: number,
  step: (dt: number, t: number) => void,
  draw: (c: CanvasRenderingContext2D, t: number) => void
): Moment {
  let time = STEP
  let debt = 0
  step(STEP, time)
  return {
    get time() {
      return time
    },
    get isDone() {
      return time > lasts
    },
    advance: (seconds) => {
      debt += seconds
      while (debt >= STEP) {
        time += STEP
        debt -= STEP
        step(STEP, time)
      }
    },
    draw: (c) => {
      draw(c, time)
    }
  }
}

// ----- Les limites de la barre -----

// Marge gardée avec le bord de la barre, en pixels.
const EDGE = 2

// Points donnés autour de (x, y), à l'échelle k. Un côté qui sortirait de la
// barre est resserré, sans changer l'allure de la ligne ; spread : place prise
// de part et d'autre par les filets du souffle.
function around(points: readonly Point[], { x, y, k, area }: Place, spread = 0): Point[] {
  const squeeze = (reach: number, room: number): number =>
    reach <= 0 ? 1 : clamp((room - EDGE - spread * k) / (reach * k))
  const xs = points.map(([px]) => px)
  const ys = points.map(([, py]) => py)
  const left = squeeze(-Math.min(...xs), x - area.left)
  const right = squeeze(Math.max(...xs), area.right - x)
  const up = squeeze(-Math.min(...ys), y - area.top)
  const down = squeeze(Math.max(...ys), area.bottom - y)
  return points.map(([px, py]) => [
    x + px * k * (px < 0 ? left : right),
    y + py * k * (py < 0 ? up : down)
  ])
}

// ----- La gerbe -----

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
  fill: number
  turn: number
}

// Freinage de l'air, à l'horizontale et à la verticale, et vitesse de chute.
const DRAG_X = 5
const DRAG_Y = 4.6
const FALL = 30

// Gerbe d'étoiles fines : elles partent vite, freinent dans l'air, puis
// retombent. Celle qui sortirait de la barre part moins fort.
class Burst {
  readonly sparks: Spark[] = []
  private readonly fall: number

  constructor({ y, area }: Place) {
    this.fall = Math.min(FALL, Math.max(0, area.bottom - y) * 0.7)
  }

  fire({ x, y, k, area }: Place, scale = 1): void {
    const z = k * scale
    const count = 11
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * TAU + noise(i + 3) * 0.5
      const speed = (190 + noise(i + 9) * 170) * z
      const life = 0.62 + noise(i + 5) * 0.4
      const size = (4 + noise(i + 7) * 5) * z
      const vx = Math.cos(angle) * speed
      const vy = Math.sin(angle) * speed - 40 * z
      const dx = Math.cos(angle) * 12 * z
      const dy = Math.sin(angle) * 12 * z
      // Distance parcourue une fois freinée, chute comprise.
      const reachX = dx + vx / DRAG_X
      const reachY = dy + vy / DRAG_Y
      const margin = EDGE + size / 2
      const roomX = (reachX < 0 ? x - area.left : area.right - x) - margin
      const roomY = (reachY < 0 ? y - area.top : area.bottom - y - this.fall * life * 0.7) - margin
      const part = Math.min(
        1,
        Math.max(0, roomX) / Math.abs(reachX || 1),
        Math.max(0, roomY) / Math.abs(reachY || 1)
      )
      this.sparks.push({
        x: x + dx * part,
        y: y + dy * part,
        vx: vx * part,
        vy: vy * part,
        age: -noise(i) * 0.05,
        life,
        size,
        fill: i % 3,
        turn: noise(i + 1) * TAU
      })
    }
  }

  step(dt: number): void {
    for (const spark of this.sparks) {
      spark.age += dt
      if (spark.age < 0) continue
      spark.vx -= spark.vx * dt * DRAG_X
      spark.vy += (this.fall - spark.vy) * dt * DRAG_Y
      spark.x += spark.vx * dt
      spark.y += spark.vy * dt
      spark.turn += dt * 2
    }
  }

  draw(c: CanvasRenderingContext2D, colors: readonly Color[]): void {
    for (const { x, y, age, life, size, fill, turn } of this.sparks) {
      const u = age / life
      if (u <= 0 || u >= 1) continue
      const r = size * smooth(0, 0.15, u) * (1 - u * 0.5)
      const at = (angle: number, reach: number): Point => [
        x + Math.cos(angle) * reach,
        y + Math.sin(angle) * reach
      ]
      c.globalAlpha = 1 - u ** 2.4
      c.fillStyle = css(item(colors, fill))
      c.beginPath()
      for (let i = 0; i < 4; i += 1) {
        const angle = turn * 0.4 + (i * TAU) / 4
        if (i === 0) c.moveTo(...at(angle, r))
        c.quadraticCurveTo(...at(angle + TAU / 8, r * 0.16), ...at(angle + TAU / 4, r))
      }
      c.fill()
    }
    c.globalAlpha = 1
  }
}

// ----- 1. Un favori de plus -----

export interface FavoriteMoment extends Moment {
  // Taille de la tuile (largeur, hauteur) : elle arrive en débordant un peu.
  readonly tile: Point
  // Part visible de l'icône du site, de 0 à 1 : l'étoile s'y range.
  readonly icon: number
}

const BRANCHES = 5

// Une étoile dodue éclot dans la tuile, branche après branche, lance une
// gerbe, puis fond dans l'icône du site.
export function favoriteMoment(place: Place, palette: JoyPalette): FavoriteMoment {
  const { x, y, k } = place
  const tile = new Spring(0, 2.6, 0.42)
  const turn = new Spring(-0.9, 1.7, 0.42)
  const arms = Array.from({ length: BRANCHES }, (_, i) => new Spring(0, 2.5 + noise(i) * 0.7, 0.3))
  const burst = new Burst(place)
  let hasFired = false
  const iconAt = (t: number): number => smooth(0.86, 1.08, t)

  const moment = createMoment(
    1.5,
    (dt, t) => {
      tile.step(1, dt)
      turn.step(0, dt)
      arms.forEach((arm, i) => {
        arm.step(t >= 0.85 ? 0.25 : t > 0.1 + i * 0.022 ? 1 : 0, dt)
      })
      if (!hasFired && t > 0.3) {
        hasFired = true
        burst.fire(place)
      }
      burst.step(dt)
    },
    (c, t) => {
      const icon = iconAt(t)
      if (icon < 1) drawBloom(c, 1 - icon)
      burst.draw(c, palette.sparks)
    }
  )

  function drawBloom(c: CanvasRenderingContext2D, opacity: number): void {
    c.save()
    c.translate(x, y)
    c.rotate(turn.value)
    c.globalAlpha = opacity
    c.beginPath()
    arms.forEach((arm, i) => {
      const next = item(arms, (i + 1) % BRANCHES)
      const angle = -Math.PI / 2 + (i * TAU) / BRANCHES
      const tip = arm.value * 21 * k
      const hollow = ((arm.value + next.value) / 2) * 11 * k
      c.lineTo(Math.cos(angle) * tip, Math.sin(angle) * tip)
      c.lineTo(
        Math.cos(angle + TAU / (2 * BRANCHES)) * hollow,
        Math.sin(angle + TAU / (2 * BRANCHES)) * hollow
      )
    })
    c.closePath()
    const paint = c.createRadialGradient(-5 * k, -8 * k, 1, 0, 0, 30 * k)
    paint.addColorStop(0, css(palette.bloomLight))
    paint.addColorStop(0.55, css(palette.bloom))
    paint.addColorStop(1, css(palette.bloomShade))
    // Un trait épais aux angles ronds : c'est lui qui la rend dodue.
    c.lineJoin = 'round'
    c.lineWidth = Math.max(0.01, 12 * k * clamp(item(arms, 0).value))
    c.strokeStyle = paint
    c.fillStyle = paint
    c.stroke()
    c.fill()
    c.restore()
  }

  return {
    get time() {
      return moment.time
    },
    get isDone() {
      return moment.isDone
    },
    get tile(): Point {
      return [mix(1.12, 1, tile.value) * tile.value, tile.value]
    },
    get icon() {
      return iconAt(moment.time)
    },
    advance: moment.advance,
    draw: moment.draw
  }
}

// ----- 2. Bien arrivé -----

// La plume plane jusqu'au panier, qui l'amortit : elle s'y couche, derrière
// son bord de devant.
export function downloadMoment(place: Place, palette: JoyPalette): Moment {
  const { x, y, k, area } = place
  const LAND = 0.8
  const feather = new Feather(104 * k)
  const sink = new Spring(0, 1.9, 0.3)
  let hasLanded = false
  feather.angle.value = 0.3
  const gust: Gust = {
    at: 0.02,
    lasts: 0.85,
    strands: 3,
    hasCurl: true,
    power: 0.9,
    place: 'behind',
    path: airline(
      around(
        [
          [-104, -74],
          [-60, -58],
          [-10, -64],
          [34, -50]
        ],
        place,
        12
      ),
      { r: 11 * k, direction: -1 }
    )
  }
  // Barre horizontale : elle tombe de moins haut, sans sortir de la barre.
  const height = Math.min(112 * k, Math.max(0, y - 30 * k - area.top))
  const flightAt = (t: number): { x: number; y: number; tilt: number; roll: number } => {
    const left = 1 - clamp(t / LAND)
    const angle = -left * TAU * 1.15
    return {
      x: x + 3 * k + Math.sin(angle) * 46 * k * left ** 0.7,
      y: y - 14 * k - height * mix(left ** 1.3, left, 0.35) + 9 * k * Math.cos(angle * 2) * left,
      tilt: -Math.sin(angle) * 0.7 * smooth(0, 0.5, left),
      roll: Math.cos(angle) * left
    }
  }

  // Le panier s'enfonce et s'élargit un peu : le tracé, dans son cadre.
  function inBasket(c: CanvasRenderingContext2D, draw: () => void): void {
    c.save()
    c.translate(x, y + sink.value + 4 * k)
    c.scale(1 + (sink.value / (60 * k)) * 0.5, 1)
    draw()
    c.restore()
  }

  function drawBack(c: CanvasRenderingContext2D): void {
    c.fillStyle = css(palette.basketBack)
    c.beginPath()
    c.roundRect(-53 * k, -10 * k, 106 * k, 34 * k, 9 * k)
    c.fill()
  }

  function drawFront(c: CanvasRenderingContext2D): void {
    const w = 60 * k
    const paint = c.createLinearGradient(0, -6 * k, 0, 40 * k)
    paint.addColorStop(0, css(palette.basketTop))
    paint.addColorStop(1, css(palette.basketBottom))
    c.fillStyle = paint
    c.beginPath()
    c.moveTo(-w, 0)
    c.lineTo(-26 * k, 0)
    c.quadraticCurveTo(-20 * k, 0, -18 * k, 6 * k)
    c.quadraticCurveTo(-15 * k, 14 * k, -8 * k, 14 * k)
    c.lineTo(8 * k, 14 * k)
    c.quadraticCurveTo(15 * k, 14 * k, 18 * k, 6 * k)
    c.quadraticCurveTo(20 * k, 0, 26 * k, 0)
    c.lineTo(w, 0)
    c.lineTo(w, 27 * k)
    c.quadraticCurveTo(w, 42 * k, w - 15 * k, 42 * k)
    c.lineTo(-w + 15 * k, 42 * k)
    c.quadraticCurveTo(-w, 42 * k, -w, 27 * k)
    c.closePath()
    c.fill()
  }

  return createMoment(
    1.3,
    (dt, t) => {
      const spot = flightAt(t)
      if (!hasLanded && t >= LAND) {
        hasLanded = true
        sink.speed = 62 * k
      }
      sink.step(0, dt)
      feather.x = spot.x
      feather.y = spot.y + sink.value
      feather.angle.frequency = hasLanded ? 1.1 : 2.2
      feather.bend.frequency = 2
      feather.angle.step(hasLanded ? -0.3 : -0.36 + spot.tilt, dt)
      feather.bend.step(hasLanded ? 0.5 : -0.7 * Math.abs(spot.roll) - 0.1, dt)
      feather.roll.step(hasLanded ? 0.55 : 0.4 + 0.7 * spot.roll, dt)
      feather.flutter = mix(feather.flutter, hasLanded ? 0.004 : 0.07, dt * 7)
      feather.phase += dt * 9
      feather.build()
    },
    (c, t) => {
      const shown = smooth(0, 0.14, t)
      c.globalAlpha = shown
      inBasket(c, () => {
        drawBack(c)
      })
      c.globalAlpha = 1
      drawGust(c, gust, t, k * 0.8, palette.wind)
      c.globalAlpha = shown
      feather.draw(c, palette, true)
      // Le bord de devant du panier passe devant elle.
      inBasket(c, () => {
        drawFront(c)
      })
      c.globalAlpha = 1
    }
  )
}

// ----- 3. Un peu d'air -----

// Onglet rangé : son centre, sa largeur, et son dessin autour de l'origine.
export interface TidyTab {
  x: number
  y: number
  width: number
  draw: (c: CanvasRenderingContext2D) => void
}

// Courbe et rotation de chaque onglet, à tour de rôle.
const TAB_CURVES = [15, -19, 19, -13] as const
const TAB_TURNS = [0.16, -0.13, 0.12, -0.17] as const
// Écart entre deux départs, et retard du dernier au plus : au-delà de quatre
// onglets, ils partent plus serrés.
const TAB_DELAY = 0.05
const LAST_TAB_DELAY = 0.15

// Les onglets se fondent dans un nuage qui gonfle bosse par bosse, et le vent
// le penche, l'emporte et l'effiloche. isRow : barre horizontale, où les
// onglets s'incurvent vers le haut ou le bas.
export function tidyMoment(
  place: Place,
  palette: JoyPalette,
  tabs: readonly TidyTab[],
  isRow: boolean
): Moment {
  const { x, y, k } = place
  // Départ du nuage.
  const GO = 1.12
  const cloud = new Cloud(x, y + 52 * k, k * 0.74, palette.cloud, 6)
  const radii = cloud.bumps.map(({ r }) => r)
  const grow = radii.map((_, i) => new Spring(0, 1.7 + noise(i) * 0.5, 0.36))
  const wisps: { x: number; y: number; vx: number; vy: number; size: number; age: number }[] = []
  const WISP_LIFE = 0.7
  const gust: Gust = {
    at: GO - 0.32,
    lasts: 1.05,
    strands: 4,
    hasCurl: false,
    power: 1,
    place: 'front',
    path: airline(
      around(
        [
          [-118, 58],
          [-70, 48],
          [-20, 14],
          [40, 2],
          [120, -30]
        ],
        place
      )
    )
  }
  const delay = Math.min(TAB_DELAY, LAST_TAB_DELAY / Math.max(1, tabs.length - 1))
  let speed = 0
  let clock = 0

  function drawTab(c: CanvasRenderingContext2D, tab: TidyTab, i: number, t: number): void {
    const u = clamp((t - i * delay) / 0.44)
    const opacity = 1 - smooth(0.72, 1, u)
    if (opacity === 0) return
    // Il s'incurve vers le nuage, rétrécit et s'y fond.
    const e = u * u * (3 - 2 * u)
    const arc = Math.sin(e * Math.PI)
    const curve = arc * item(TAB_CURVES, i % 4) * k
    const small = Math.min(0.3, (60 * k) / tab.width)
    const scale = mix(1, small, e ** 1.4)
    c.save()
    c.globalAlpha = opacity
    c.translate(
      mix(tab.x, x, e) + (isRow ? 0 : curve),
      mix(tab.y, y + 14 * k, e) + (isRow ? curve : 0)
    )
    c.rotate(arc * item(TAB_TURNS, i % 4))
    c.scale(scale, scale * mix(1, 0.8, e))
    tab.draw(c)
    c.restore()
  }

  // La brume que le vent lui arrache.
  function stepWisps(dt: number, t: number): void {
    clock += dt * (t > GO - 0.05 ? 24 : 0)
    if (clock > 1 && t < GO + 0.6) {
      clock = 0
      const [bx, by, r] = cloud.circle(Math.floor(noise(t * 77) * 4))
      wisps.push({
        x: bx - r * 0.6,
        y: by + (noise(t * 31) - 0.5) * r,
        vx: 22 * k,
        vy: -7 * k,
        size: (4 + noise(t * 13) * 5) * k,
        age: 0
      })
    }
    for (const wisp of wisps) {
      wisp.age += dt
      wisp.vx += (46 * k - wisp.vx) * dt
      wisp.x += wisp.vx * dt
      wisp.y += wisp.vy * dt
    }
  }

  function drawWisps(c: CanvasRenderingContext2D, t: number): void {
    const { light } = palette.cloud
    const left = 1 - smooth(GO + 0.4, GO + 0.85, t)
    for (const wisp of wisps) {
      if (wisp.age >= WISP_LIFE) continue
      const u = wisp.age / WISP_LIFE
      const r = wisp.size * (1.3 + 1.8 * u)
      const mist = c.createRadialGradient(wisp.x, wisp.y, 0, wisp.x, wisp.y, r)
      mist.addColorStop(0, css(light))
      mist.addColorStop(1, css(light, 0))
      c.globalAlpha = 0.6 * (1 - u) * left
      disc(c, [wisp.x, wisp.y, r], mist)
    }
    c.globalAlpha = 1
  }

  return createMoment(
    1.95,
    (dt, t) => {
      grow.forEach((spring, i) => {
        spring.step(t > 0.16 + i * 0.05 ? 1 : 0, dt)
        item(cloud.bumps, i).r = Math.max(6, item(radii, i) * spring.value)
      })
      if (t > GO) {
        speed += (t - GO) * 1500 * k * dt
        cloud.x += speed * dt
        cloud.y -= speed * 0.24 * dt
        cloud.speed = (-speed * 0.22) / k
      }
      const wind = 2.1 * bell((t - GO - 0.12) / 0.34)
      cloud.step(dt, t, wind, { at: 118, depth: 9 * bell((t - 0.46) / 0.12) })
      stepWisps(dt, t)
    },
    (c, t) => {
      tabs.forEach((tab, i) => {
        drawTab(c, tab, i, t)
      })
      const opacity = clamp((t - 0.14) / 0.2) * (1 - smooth(GO + 0.3, GO + 0.68, t))
      if (opacity > 0.01) {
        c.globalAlpha = opacity
        cloud.draw(c, x + 300)
      }
      drawWisps(c, t)
      drawGust(c, gust, t, k * 0.85, palette.wind)
    }
  )
}

// ----- 4. La mue -----

// La plume neuve est entière : la notice peut parler.
export const MOLT_FILLED = 1.42
// Hampe de la plume, à l'échelle 1 : la notice donne la même taille à la sienne.
export const MOLT_FEATHER = 118

// L'ancienne plume, ternie, se détache et tombe ; la neuve se remplit, de la
// pointe à la hampe. layer : calque de travail, de la taille du canvas.
export function moltMoment(
  place: Place,
  palette: JoyPalette,
  layer: CanvasRenderingContext2D
): Moment {
  const { x, y, k, area } = place
  const REST = { angle: -0.89, bend: 0.1, roll: 0.3 }
  const old = new Feather(MOLT_FEATHER * k)
  const fresh = new Feather(MOLT_FEATHER * k)
  for (const feather of [old, fresh]) {
    feather.angle.value = REST.angle
    feather.bend.value = REST.bend
    feather.roll.value = REST.roll
    feather.x = x
    feather.y = y
  }
  const hop = new Spring(0, 2.1, 0.3)
  const burst = new Burst(place)
  const drop = Math.min(122 * k, Math.max(0, area.bottom - y - 10 * k))
  const fallAt = (t: number): number => clamp((t - 0.12) / 1.25)
  let hasFired = false

  // Dessinée à part, pour ternir la plume entière d'un seul filtre.
  function drawOld(c: CanvasRenderingContext2D, opacity: number): void {
    const { width, height } = c.canvas
    layer.canvas.width = width
    layer.canvas.height = height
    layer.setTransform(c.getTransform())
    old.draw(layer, palette, true)
    c.save()
    c.globalAlpha = opacity
    c.filter = 'saturate(.5) brightness(.76)'
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.drawImage(layer.canvas, 0, 0)
    c.restore()
  }

  function drawFresh(c: CanvasRenderingContext2D, fill: number, t: number): void {
    // Son contour d'abord, puis la couleur qui descend le long de la hampe.
    c.save()
    c.globalAlpha = 0.5 * smooth(0.45, 0.7, t) * (1 - fill)
    fresh.outline(c)
    c.strokeStyle = css(palette.outline, 1)
    c.lineWidth = 1.1 * k
    c.stroke()
    c.restore()

    const [tx, ty] = fresh.at(1, 0)
    const reach = fill * fresh.size * 1.12
    c.save()
    c.beginPath()
    // Le bord de la couleur ondule un peu, comme de l'encre.
    for (let i = 0; i <= 40; i += 1) {
      const angle = (i / 40) * TAU
      const r = reach + Math.sin(angle * 9 + t * 6) * 1.6 * k * (1 - fill)
      c.lineTo(tx + Math.cos(angle) * r, ty + Math.sin(angle) * r)
    }
    c.closePath()
    c.clip()
    fresh.draw(c, palette, true)
    c.restore()
  }

  return createMoment(
    2.5,
    (dt, t) => {
      const u = fallAt(t)
      const sway = Math.sin(u * TAU * 1.05)
      // Elle hésite, bascule, puis plane en tombant.
      old.x = x + (sway * 30 * smooth(0, 0.4, u) + 16 * u) * k
      old.y = y + drop * u ** 1.6
      old.angle.step(REST.angle + 0.75 * smooth(0, 0.35, u) - sway * 0.6 * u, dt)
      old.bend.step(-0.55 * smooth(0, 0.3, u), dt)
      old.roll.step(0.35 + sway * 0.7, dt)
      old.flutter = mix(old.flutter, u > 0 && u < 1 ? 0.05 : 0, dt * 6)
      old.phase += dt * 8
      old.build()

      if (!hasFired && t > MOLT_FILLED) {
        hasFired = true
        hop.speed = -3.2
        burst.fire(place, 0.9)
      }
      hop.step(0, dt)
      burst.step(dt)
      fresh.y = y + hop.value * 9 * k
      fresh.bend.step(REST.bend, dt, hasFired && t < MOLT_FILLED + 0.04 ? -30 : 0)
      fresh.flutter = 0.006
      fresh.phase += dt * 5
      fresh.build()
    },
    (c, t) => {
      const u = fallAt(t)
      const fill = smooth(0.5, MOLT_FILLED, t)
      if (u < 1) drawOld(c, smooth(0, 0.12, t) * (1 - smooth(0.6, 1, u)))
      if (fill > 0) drawFresh(c, fill, t)
      burst.draw(c, palette.sparks)
    }
  )
}
