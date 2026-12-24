// Accueil du matin (PLU-123) : la scène, dessinée image par image dans un
// canvas. Portée de la maquette que l'accueil doit reproduire, validée par
// Alexandre le 23/12/2026 : ses temps, ses ressorts et ses courbes sont voulus,
// ne pas les « simplifier ».
//
// Rien n'est une image qu'on déplace. Un même vent traverse tout : il porte la
// plume (day-opening-feather.ts), étire les souffles (day-opening-gust.ts),
// penche les nuages (day-opening-cloud.ts) et leur arrache un peu de brume.
//
// La simulation avance par pas fixes, avec un hasard toujours égal : le
// résultat est le même à 60, 120 ou 360 Hz, et une scène refaite à une autre
// taille puis avancée au même instant continue la première.
//
// L'écran d'accueil (PLU-125, welcome.ts) montre la même scène, mais elle reste :
// pas de départ, une brise de temps en temps (option `home`).

import { DUREE_ACCUEIL, DUREE_ACCUEIL_SORTIE } from '../shared/day-opening.ts'
import { Cloud, disc, type Circle, type TextBox } from './day-opening-cloud.ts'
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
import { css, type Palette } from './day-opening-palette.ts'
import { DOWN_PATH, MOON_CRATERS, MOON_DISC, STAR_PATH } from './sky.ts'

const STEP = 1 / 120

// Temps forts, en secondes : la plume tombe, se pose, les mots viennent, tout
// s'en va, et la durée de ce départ.
export const TIMES = {
  fall: 0.15,
  land: 2.75,
  words: 2.35,
  leave: DUREE_ACCUEIL / 1000,
  out: DUREE_ACCUEIL_SORTIE / 1000
} as const

export interface SceneOptions {
  palette: Palette
  width: number
  height: number
  // Pixels de l'écran par pixel de la page.
  ratio: number
  // Départ, si on le connaît déjà (scène refaite à une autre taille).
  leaveAt?: number
  // Mouvements réduits : une image fixe, sans souffle ni brume.
  isStill?: boolean
  // Écran d'accueil : la scène reste. texts : la salutation et le raccourci,
  // derrière lesquels rien ne passe.
  home?: { texts: readonly TextBox[] }
}

export interface OpeningScene {
  // Échelle des dessins, et hauteur du bas du nuage où la plume se pose : les
  // mots s'écrivent dessous.
  readonly k: number
  readonly nestY: number
  readonly time: number
  readonly leaveAt: number
  // Temps écoulé depuis le départ, 0 avant.
  readonly leaving: number
  readonly isDone: boolean
  // Accueil, entre deux brises : tout est lent.
  readonly isQuiet: boolean
  // La plume, pour les tests.
  readonly feather: Pick<Feather, 'x' | 'y'>
  windAt: (x: number, t: number) => number
  advance: (seconds: number) => void
  leave: () => void
  draw: () => void
}

// Échelle des dessins et bas du nuage de la plume, pour une taille donnée :
// l'écran d'accueil place ses textes avant de créer la scène.
export function sceneFrame(
  width: number,
  height: number,
  isHome = false
): { k: number; nestY: number } {
  return {
    k: clamp(Math.min(width / 760, height / 640), 0.46, 1.7),
    nestY: height * (isHome ? 0.51 : 0.565)
  }
}

// Banc de nuages, du fond vers l'avant : milieu (part de la largeur), hauteur
// et taille. Chacun part du côté où il est.
const BANK = [
  { x: 0.2, y: 0.1, size: 1.1, isFar: true },
  { x: 0.8, y: 0.07, size: 1.2, isFar: true },
  { x: 0.52, y: 0.03, size: 1, isFar: true },
  { x: 0.03, y: 0.05, size: 1.05, isFar: false },
  { x: 0.34, y: -0.05, size: 0.95, isFar: false },
  { x: 0.68, y: -0.04, size: 1, isFar: false },
  { x: 0.98, y: 0.03, size: 1.05, isFar: false }
] as const

// De combien la plume s'enfonce, une fois posée.
const SINK = 8.5

interface BankCloud {
  cloud: Cloud
  side: number
  delay: number
  rise: number
  gone: number
}

// Volute de brume, puis ce que sème la plume : une étoile fine, un brin de duvet.
interface Wisp {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  age: number
  seed: number
}
interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  age: number
  spin: number
  isDown: boolean
  isJoy: boolean
}

export function createScene(canvas: HTMLCanvasElement, options: SceneOptions): OpeningScene {
  const { palette, width, height, ratio, isStill = false, home } = options
  const texts = home?.texts ?? []
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  const c = context
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)

  const { k, nestY } = sceneFrame(width, height, home !== undefined)
  const cx = width / 2
  const orb: Circle = [
    width * 0.835,
    height * (palette.isNight ? 0.2 : 0.22),
    clamp(Math.min(width, height) * 0.085, 30, 84)
  ]

  function isBehindText(x: number, y: number, margin: number): boolean {
    return texts.some(
      ({ left, top, right, bottom }) =>
        x > left - margin && x < right + margin && y > top - margin && y < bottom + margin
    )
  }

  // ----- Les personnages -----

  // Le nuage où la plume se pose.
  const nest = new Cloud(cx, nestY, 1.52 * k, palette.cloud, 3)
  let nestRise = 1

  const wide = Math.min(width * 0.42, height * 0.78) / 240
  const bank = BANK.map(({ x, y, size, isFar }, i): BankCloud => {
    const tint = isFar ? palette.farCloud : palette.cloud
    return {
      cloud: new Cloud(width * x, height * (1.03 - y * 0.6), wide * size, tint, 11 + i * 5),
      side: x < 0.5 ? -1 : 1,
      delay: i * 0.07,
      rise: 1,
      gone: 0
    }
  })
  for (const { cloud } of bank) cloud.keepBelow(texts)
  const farBank = bank.slice(0, 3)
  const frontBank = bank.slice(3)

  const stars = Array.from({ length: palette.isNight ? 46 : 0 }, (_, i) => {
    const isFine = i % 6 === 0
    return {
      x: noise(i + 1) * width,
      y: noise(i + 60) * height * 0.66,
      r: (isFine ? 4.5 + noise(i) * 3 : 0.8 + noise(i + 9)) * Math.sqrt(k),
      isFine,
      pace: 2 + noise(i + 5) * 3,
      phase: noise(i + 2) * TAU
    }
  }).filter(({ x, y }) => !isBehindText(x, y, 14))
  const starShape = new Path2D(STAR_PATH)
  const downShape = new Path2D(DOWN_PATH)

  const feather = new Feather(204 * k)
  const rest = { x: cx + 4 * k, y: nest.toScreen(0, 12)[1], angle: -0.3, bend: 0.5, roll: 0.62 }
  // De combien la plume et le nuage s'enfoncent.
  const down = new Spring(0, 0.8, 0.36)
  const flight = { vx: 0, vy: 0, x: 0, y: 0 }
  let wisps: Wisp[] = []
  let wispCount = 0
  const bits: Bit[] = []

  // ----- Le vent -----

  // Des vagues qui traversent la fenêtre de gauche à droite.
  const waves = [
    { at: 0.1, lasts: 0.75, power: 0.55 },
    { at: 2.45, lasts: 0.6, power: 0.75 },
    { at: 3.95, lasts: 0.55, power: 0.4 }
  ]
  function windAt(x: number, t: number): number {
    let sum = 0.06 * Math.sin(t * 1.7 + x * 0.004)
    for (const { at, lasts, power } of waves) {
      sum += power * bell((t - at - (x / width) * 0.55 - lasts) / lasts)
    }
    return sum
  }

  // Points d'une ligne d'air, autour du nuage de la plume.
  const around = (points: readonly Point[]): Point[] =>
    points.map(([x, y]) => [cx + x * k, nestY + y * k])

  const gusts: Gust[] = [
    // Celui qui amène la plume.
    {
      at: 0.25,
      lasts: 1.9,
      place: 'behind',
      strands: 4,
      power: 1,
      hasCurl: true,
      path: airline(
        around([
          [-520, -250],
          [-380, -205],
          [-235, -228],
          [-90, -262],
          [70, -236]
        ]),
        { r: 34 * k, direction: -1 }
      )
    },
    // Celui qui passe sur la crête du nuage quand elle se pose, et fait lever
    // les lettres.
    {
      at: 2.5,
      lasts: 1.75,
      place: 'over',
      strands: 4,
      power: 1,
      hasCurl: true,
      path: airline(
        around([
          [-470, 34],
          [-330, 6],
          [-215, -34],
          [-120, -118],
          [10, -172],
          [150, -150],
          [262, -104]
        ]),
        { r: 27 * k, direction: -1 }
      )
    },
    {
      at: 3.35,
      lasts: 1.6,
      place: 'behind',
      strands: 3,
      power: 0.85,
      hasCurl: false,
      path: airline(
        around([
          [90, 196],
          [210, 178],
          [330, 204],
          [470, 178]
        ])
      )
    },
    {
      at: 3.95,
      lasts: 1.5,
      place: 'behind',
      strands: 3,
      power: 0.8,
      hasCurl: true,
      path: airline(
        around([
          [-450, 176],
          [-350, 160],
          [-250, 186],
          [-190, 182]
        ]),
        { r: 17 * k, direction: -1 }
      )
    }
  ]

  // Salutation très longue (prénom composé…) : le souffle qui passerait
  // derrière elle ne se montre pas.
  const hiddenPaths = new Set(
    gusts
      .map(({ path }) => path)
      .filter((path) => path.some(([x, y]) => isBehindText(x, y, 20 * k)))
  )

  // Accueil : une brise passe toutes les 7 à 12 secondes, jamais deux de suite
  // au même endroit. Elle reprend un des souffles de l'arrivée.
  let nextBreeze = home ? 6.5 : Infinity
  let lastBreeze = -Infinity
  function stepBreeze(): void {
    if (time <= nextBreeze) return
    const isOver = Math.round(nextBreeze) % 2 === 0
    waves.push({ at: nextBreeze, lasts: 0.8, power: isOver ? 0.6 : 0.4 })
    if (waves.length > 5) waves.shift()
    const model = item(gusts, isOver ? 1 : 2 + (Math.floor(nextBreeze) % 2))
    gusts.push({ ...model, at: nextBreeze + 0.35 })
    if (gusts.length > 7) gusts.splice(4, 1)
    lastBreeze = nextBreeze
    nextBreeze += 7 + noise(nextBreeze) * 5
  }

  // La bourrasque du départ.
  function blowAway(): void {
    waves.push({ at: leaveAt - 0.35, lasts: 0.42, power: 2.1 })
    gusts.push(
      {
        at: leaveAt - 0.02,
        lasts: 1,
        place: 'front',
        strands: 4,
        power: 1.2,
        hasCurl: false,
        path: airline(
          around([
            [-520, 40],
            [-300, 20],
            [-120, -60],
            [60, -150],
            [260, -240],
            [520, -420]
          ])
        )
      },
      {
        at: leaveAt + 0.1,
        lasts: 0.95,
        place: 'behind',
        strands: 3,
        power: 1,
        hasCurl: false,
        path: airline(
          around([
            [-480, 190],
            [-200, 150],
            [120, 170],
            [420, 90],
            [640, 60]
          ])
        )
      }
    )
  }

  // ----- La simulation -----

  let time = 0
  let hasLanded = false
  let hasLeft = false
  let leaveAt = options.leaveAt ?? (home ? Infinity : TIMES.leave)
  let nextBit = 0.35
  let wispClock = 0

  // Chute en feuille morte : elle glisse d'un côté, remonte un peu au bout, repart.
  function fallAt(t: number): { x: number; y: number; tilt: number; turn: number } {
    const left = 1 - clamp((t - TIMES.fall) / (TIMES.land - TIMES.fall))
    const phase = 2.1 * TAU * -left
    const swing = left ** 0.8
    return {
      x: rest.x + 178 * k * swing * Math.sin(phase),
      y:
        rest.y -
        (rest.y + 64 * k) * mix(left ** 1.3, left, 0.3) +
        24 * k * Math.cos(phase * 2) * swing * smooth(0, 0.35, left),
      tilt: -Math.sin(phase) * 0.62 * smooth(0, 0.6, left),
      turn: Math.cos(phase) * smooth(0, 0.5, left)
    }
  }

  function puffOut(x: number, y: number, vx: number, vy: number, size: number, life: number): void {
    wisps.push({ x, y, vx, vy, size, life, age: 0, seed: noise(wispCount + x) })
    wispCount += 1
  }

  function stepFall(dt: number, wind: number): void {
    const now = fallAt(time)
    const before = fallAt(time - dt)
    const vx = (now.x - before.x) / dt
    const vy = (now.y - before.y) / dt
    const air = Math.hypot(vx, vy) / (320 * k)
    feather.x = now.x
    feather.y = now.y
    // L'air la retient : ses deux bouts se relèvent, elle roule d'un bord sur l'autre.
    const soon = smooth(TIMES.land - 0.75, TIMES.land, time)
    feather.angle.step(rest.angle - 0.24 * soon + now.tilt, dt, wind * 1.4)
    feather.bend.step(mix(-0.3 - 0.5 * Math.min(1.2, air) * Math.abs(now.turn), 0.05, soon), dt)
    feather.roll.step(0.35 + 0.75 * now.turn, dt)
    feather.flutter = mix(feather.flutter, 0.03 + 0.09 * Math.min(1.3, air), dt * 5)
    if (time < TIMES.land) return
    hasLanded = true
    down.speed = vy * 0.75
    // Un peu de brume s'échappe sous elle, de chaque côté.
    for (let i = 0; i < 10; i += 1) {
      const side = i % 2 ? 1 : -1
      const [x, y] = nest.toScreen(121 + side * (34 + noise(i) * 44), 26 + noise(i + 3) * 26)
      puffOut(
        x,
        y,
        side * (46 + noise(i + 8) * 70) * k,
        -(14 + noise(i + 5) * 34) * k,
        (6 + noise(i + 1) * 8) * k,
        1 + noise(i + 2) * 0.7
      )
    }
  }

  // Posée : elle s'enfonce, le nuage la remonte, sa pointe retombe en dernier.
  function stepRest(dt: number, wind: number): void {
    down.step(SINK * k, dt)
    feather.x = rest.x + wind * 3 * k * smooth(0, 1, time - TIMES.land)
    feather.y = rest.y + down.value
    feather.angle.frequency = 0.62
    feather.angle.damping = 0.34
    feather.bend.frequency = 0.95
    feather.bend.damping = 0.2
    feather.roll.frequency = 0.6
    feather.angle.step(rest.angle - wind * 0.07, dt)
    feather.bend.step(rest.bend - wind * 0.42, dt)
    feather.roll.step(rest.roll - wind * 0.3, dt)
    feather.flutter = mix(feather.flutter, 0.006 + wind * 0.085, dt * 4)
  }

  // Le vent se glisse dessous : la pointe se lève d'abord, puis elle part.
  function stepFlight(dt: number, leaving: number): void {
    const away = clamp(leaving / TIMES.out)
    const pull = smooth(0.1, 0.5, leaving)
    flight.vx += (900 * pull + 700 * away) * k * dt
    flight.vy -= (640 * pull + 1700 * away) * k * dt
    flight.x += flight.vx * dt
    flight.y += flight.vy * dt
    feather.x = flight.x + Math.sin(leaving * 7) * 7 * k * pull
    feather.y = flight.y
    feather.angle.frequency = 1.1
    feather.bend.frequency = 1.6
    feather.bend.damping = 0.3
    feather.angle.step(
      rest.angle - 0.62 * smooth(0, 0.3, leaving) + 0.3 * Math.sin(leaving * 6.5) * pull,
      dt
    )
    feather.bend.step(
      mix(rest.bend, -0.75, smooth(0, 0.22, leaving)) + 0.4 * Math.sin(leaving * 9) * pull,
      dt
    )
    feather.roll.step(0.2 + 0.7 * Math.sin(leaving * 6), dt)
    feather.flutter = mix(feather.flutter, 0.13, dt * 6)
    down.step(0, dt)
  }

  // Les nuages : ils montent, respirent, penchent, s'écartent.
  function stepClouds(dt: number, leaving: number): void {
    const settle = hasLanded ? down.value / nest.k : 0
    // Le coussin d'air, juste avant le contact.
    const air = hasLanded ? 0 : 3.2 * bell((time - TIMES.land) / 0.28)
    nestRise = 1 - (1 - clamp((time - 0.1) / 1.5)) ** 4
    nest.step(dt, time, windAt(nest.x, time), { at: 126, depth: settle + air })
    for (const member of bank) {
      const { cloud, side, delay } = member
      member.rise = 1 - (1 - clamp((time - delay) / 1.7)) ** 4
      if (leaving > 0) {
        cloud.speed = side * 1500 * Math.max(0, leaving - 0.12)
        member.gone += (cloud.speed * dt * width) / 1000
      }
      cloud.step(dt, time, windAt(cloud.x, time), null)
    }
  }

  // La brume que le vent arrache à la crête du nuage.
  function stepWisps(dt: number): void {
    const t = time
    wispClock += dt * clamp((windAt(nest.x, t) - 0.25) * 9, 0, 9)
    if (wispClock > 1) {
      wispClock = 0
      const [x, y, r] = nest.circle(Math.floor(noise(t * 91) * 4))
      const angle = -0.35 - noise(t * 17) * 1.2
      puffOut(
        x + Math.cos(angle) * r * 0.9,
        y + Math.sin(angle) * r * 0.9,
        (30 + 60 * noise(t * 5)) * k,
        -(6 + 16 * noise(t * 7)) * k,
        (4 + noise(t * 3) * 6) * k,
        1 + noise(t) * 0.6
      )
    }
    // L'accueil reste des heures : la brume dissipée est oubliée.
    if (wisps.length > 40) wisps = wisps.filter(({ age, life }) => age < life)
    for (const wisp of wisps) {
      wisp.age += dt
      const push = windAt(wisp.x, t) * 150 * k
      wisp.vx += (push - wisp.vx * 1.1) * dt * 1.4
      wisp.vy += (-9 * k - wisp.vy * 1.6) * dt
      wisp.x += wisp.vx * dt
      wisp.y += wisp.vy * dt
    }
  }

  // Ce que la plume sème.
  function stepBits(dt: number): void {
    const t = time
    if (t > nextBit && !hasLanded && t < TIMES.land - 0.25) {
      nextBit = t + 0.13 + noise(t * 31) * 0.1
      const [x, y] = feather.at(0.1 + noise(t * 13) * 0.5, (noise(t * 23) - 0.5) * 0.12)
      bits.push({
        x,
        y,
        vx: 0,
        vy: 0,
        age: 0,
        life: 1 + noise(t * 3) * 0.8,
        size: (5 + noise(t * 11) * 5) * k,
        isDown: bits.length % 3 === 2,
        isJoy: bits.length % 2 === 0,
        spin: noise(t * 41) * TAU
      })
    }
    for (const bit of bits) {
      bit.age += dt
      const drift = windAt(bit.x, t) * 90 * k + Math.sin(bit.age * 5 + bit.spin) * 26 * k
      bit.vx += (drift - bit.vx) * dt * 2.4
      bit.vy += (26 * k - bit.vy) * dt * 1.8
      bit.x += bit.vx * dt
      bit.y += bit.vy * dt
    }
  }

  function step(dt: number): void {
    time += dt
    const leaving = time - leaveAt
    if (leaving > 0 && !hasLeft) {
      hasLeft = true
      blowAway()
    }
    stepBreeze()
    const wind = windAt(feather.x, time)
    if (leaving > 0) {
      stepFlight(dt, leaving)
    } else {
      if (hasLanded) stepRest(dt, wind)
      else stepFall(dt, wind)
      flight.x = feather.x
      flight.y = feather.y
    }
    feather.sunk = hasLanded
      ? 0.14 * smooth(0.12, 0.4, time - TIMES.land) * (1 - smooth(0.02, 0.16, leaving))
      : 0
    feather.phase += dt * (5 + 60 * feather.flutter)
    feather.build()
    stepClouds(dt, leaving)
    stepWisps(dt)
    stepBits(dt)
  }

  // ----- Le dessin -----

  function drawStar(x: number, y: number, r: number, turn = 0): void {
    c.save()
    c.translate(x, y)
    c.rotate(turn)
    c.scale(r / 10, r / 10)
    c.fill(starShape)
    c.restore()
  }

  function drawStars(opacity: number): void {
    c.fillStyle = css(palette.skyStar)
    for (const { x, y, r, isFine, pace, phase } of stars) {
      const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin((time * TAU) / pace + phase))
      c.globalAlpha = smooth(0.1, 1.2, time) * opacity * twinkle
      if (isFine) {
        drawStar(x, y, r)
        continue
      }
      c.beginPath()
      c.arc(x, y, r * 0.6, 0, TAU)
      c.fill()
    }
    c.globalAlpha = 1
  }

  // Le soleil ou la lune ; rise : de 0 (pas levé) à 1.
  function drawOrb(rise: number): void {
    const [x, top, r] = orb
    const y = top + (1 - rise) * height * 0.4
    const halo = c.createRadialGradient(x, y, r * 0.7, x, y, r * 4.2)
    halo.addColorStop(0, css(palette.glow, 0.5))
    halo.addColorStop(0.35, css(palette.glow, 0.16))
    halo.addColorStop(1, css(palette.glow, 0))
    c.globalAlpha = rise
    disc(c, [x, y, r * 4.2], halo)
    if (palette.isNight) drawMoon(x, y, r)
    else drawSun(x, y, r)
    c.globalAlpha = 1
  }

  function drawSun(x: number, y: number, r: number): void {
    disc(c, [x, y, r * (1.32 + 0.03 * Math.sin(time * 1.6))], css(palette.sunHalo))
    disc(c, [x, y, r], css(palette.sun))
    const light = c.createRadialGradient(x - r * 0.25, y - r * 0.3, 0, x, y, r)
    light.addColorStop(0, css(palette.sunLight))
    light.addColorStop(1, css(palette.sunLightEdge, 0))
    disc(c, [x, y, r], light)
  }

  function drawMoon(x: number, y: number, r: number): void {
    disc(c, [x, y, r], css(palette.moon))
    c.save()
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.clip()
    const scale = r / MOON_DISC.r
    for (const crater of MOON_CRATERS) {
      const dx = (crater.x - MOON_DISC.x) * scale
      const dy = (crater.y - MOON_DISC.y) * scale
      disc(c, [x + dx, y + dy, crater.r * scale], css(palette.moonCrater))
      disc(
        c,
        [x + dx + 0.025 * r, y + dy + 0.03 * r, crater.r * scale * 0.82],
        css(palette.moonCraterLight)
      )
    }
    const shade = c.createRadialGradient(
      x - r * 0.5,
      y - r * 0.35,
      r * 0.7,
      x - r * 0.35,
      y - r * 0.2,
      r * 1.6
    )
    shade.addColorStop(0, css(palette.moonShadeEdge, 0))
    shade.addColorStop(1, css(palette.moonShade))
    c.fillStyle = shade
    c.fillRect(x - r, y - r, r * 2, r * 2)
    c.restore()
  }

  function drawSky(opacity: number): void {
    const [top, middle, bottom] = palette.sky
    const gradient = c.createLinearGradient(0, 0, 0, height)
    gradient.addColorStop(0, css(top))
    gradient.addColorStop(0.56, css(middle))
    gradient.addColorStop(1, css(bottom))
    c.globalAlpha = opacity
    c.fillStyle = gradient
    c.fillRect(0, 0, width, height)
    c.globalAlpha = 1
  }

  function drawBank(clouds: readonly BankCloud[]): void {
    for (const { cloud, gone, rise } of clouds) {
      cloud.shifted(gone, (1 - rise) * height * 0.5, () => {
        cloud.draw(c, orb[0])
      })
    }
  }

  // Une brume légère entre les deux rangs : elle met les lointains à distance.
  function drawHaze(opacity: number): void {
    const [, , bottom] = palette.sky
    const haze = c.createLinearGradient(0, height * 0.72, 0, height)
    haze.addColorStop(0, css(bottom, 0))
    haze.addColorStop(1, css(bottom, 0.6))
    c.globalAlpha = opacity
    c.fillStyle = haze
    c.fillRect(0, height * 0.72, width, height * 0.28)
    c.globalAlpha = 1
  }

  function drawGusts(place: Gust['place']): void {
    if (isStill) return
    for (const gust of gusts) {
      if (gust.place === place && !hiddenPaths.has(gust.path))
        drawGust(c, gust, time, k, palette.wind)
    }
  }

  // L'ombre de la plume sur le nuage.
  function drawShadow(): void {
    const gap = Math.max(0, rest.y - feather.y) / k
    if (bell(gap / 62) < 0.02 || time > leaveAt + 0.5) return
    c.save()
    nest.path(c)
    c.clip()
    feather.drawShadow(c, palette, { gap, k, opacity: 1 - clamp((time - leaveAt) / 0.4) })
    c.restore()
  }

  function drawWisps(): void {
    const left = isStill ? 0 : 1 - smooth(0.05, 0.5, time - leaveAt)
    if (left === 0) return
    const { light } = palette.cloud
    for (const wisp of wisps) {
      if (wisp.age >= wisp.life) continue
      const u = wisp.age / wisp.life
      const r = wisp.size * (0.7 + 1.5 * Math.sqrt(u))
      c.globalAlpha = 0.42 * left * (1 - u) ** 1.4 * smooth(0, 0.1, u)
      for (let i = 0; i < 3; i += 1) {
        // Trois volutes qui s'étirent dans le sens du vent.
        const x = wisp.x + (i - 1) * r * (0.8 + u * 0.6)
        const y = wisp.y + Math.sin(wisp.seed * 9 + i * 1.3 + u * 2) * r * 0.2
        const reach = r * (i === 1 ? 1.9 : 1.45)
        const mist = c.createRadialGradient(x, y, 0, x, y, reach)
        mist.addColorStop(0, css(light))
        mist.addColorStop(0.45, css(light, 0.69))
        mist.addColorStop(1, css(light, 0))
        disc(c, [x, y, reach], mist)
      }
    }
    c.globalAlpha = 1
  }

  function drawBits(): void {
    for (const bit of bits) {
      if (bit.age >= bit.life) continue
      const u = bit.age / bit.life
      const turn = bit.spin + Math.sin(bit.age * 3 + bit.spin) * 0.8
      c.globalAlpha = smooth(0, 0.12, u) * (1 - u) ** 0.9
      if (!bit.isDown) {
        c.fillStyle = css(bit.isJoy ? palette.starJoy : palette.star)
        drawStar(bit.x, bit.y, bit.size * (1 - u * 0.5), turn * 0.3)
        continue
      }
      const scale = bit.size / 13
      c.save()
      c.translate(bit.x, bit.y)
      c.rotate(turn + Math.sin(bit.age * 4) * 0.5)
      c.scale(scale * (0.55 + 0.45 * Math.abs(Math.cos(bit.age * 2.2 + bit.spin))), scale)
      // Le duvet tourne autour de son milieu, pas de sa racine.
      c.translate(0, 12)
      c.fillStyle = css(bit.isJoy ? palette.featherTip : palette.down)
      c.fill(downShape)
      c.restore()
    }
    c.globalAlpha = 1
  }

  function draw(): void {
    const leaving = time - leaveAt
    // Le ciel s'efface d'abord, puis le nuage de la plume ; les autres s'écartent.
    const fade = smooth(0.2, 0.66, leaving)
    const vanish = 1 - smooth(0.1, 0.62, leaving)
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, width, height)
    if (fade < 1) drawSky(1 - fade)
    if (fade < 0.6) {
      drawStars(1 - fade / 0.6)
      drawOrb((1 - (1 - clamp(time / 1.6)) ** 3) * (1 - fade / 0.6))
    }
    drawBank(farBank)
    if (fade < 1) drawHaze((1 - fade) * item(farBank, 0).rise)
    drawGusts('behind')
    nest.shifted(0, (1 - nestRise) * height * 0.62, () => {
      if (vanish > 0) {
        c.globalAlpha = vanish
        nest.draw(c, orb[0])
        c.globalAlpha = 1
        drawShadow()
      }
      // Il glisse sur la crête, derrière la plume.
      drawGusts('over')
      feather.draw(c, palette)
      if (vanish > 0) {
        c.globalAlpha = vanish
        nest.drawFront(c, hasLanded ? clamp(down.value / (SINK * k), 0, 1.6) : 0)
        c.globalAlpha = 1
      }
    })
    drawWisps()
    drawBits()
    drawGusts('front')
    drawBank(frontBank)
  }

  let debt = 0
  feather.angle.value = rest.angle + fallAt(0).tilt
  step(STEP)

  return {
    k,
    nestY,
    feather,
    windAt,
    draw,
    get time() {
      return time
    },
    get leaveAt() {
      return leaveAt
    },
    get leaving() {
      return Math.max(0, time - leaveAt)
    },
    get isDone() {
      return time > leaveAt + TIMES.out
    },
    get isQuiet() {
      return time > 6 && time - lastBreeze > 4.5
    },
    advance: (seconds) => {
      debt += seconds
      while (debt >= STEP) {
        step(STEP)
        debt -= STEP
      }
    },
    leave: () => {
      if (time < leaveAt) leaveAt = time
    }
  }
}
