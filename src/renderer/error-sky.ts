// Pages d'erreur (PLU-125) : une petite scène au-dessus du titre, où la plume
// joue ce qui est arrivé à la page, et des nuages en bas. Portée de la maquette
// validée par Alexandre : ses temps, ses ressorts et ses courbes sont voulus,
// ne pas les « simplifier ». La plume, les nuages et les souffles sont ceux de
// l'accueil du matin (day-opening-*.ts) ; ici, seulement ce que fait la plume.
//
// Alertes de sécurité (certificat, page bloquée) : un décor plus doux. Trois
// nuages pâles qui respirent très lentement, quelques étoiles fixes : ni vent,
// ni plume. L'icône rouge et le message se voient d'abord.

import type { PageErrorKind } from '../shared/page-errors.ts'
import { Cloud, disc, type TextBox } from './day-opening-cloud.ts'
import { Feather } from './day-opening-feather.ts'
import { airline, drawGust, type Gust } from './day-opening-gust.ts'
import { bell, clamp, mix, noise, smooth, TAU, type Point } from './day-opening-math.ts'
import { css, type Palette } from './day-opening-palette.ts'
import { STAR_PATH } from './sky.ts'

const STEP = 1 / 120

// La petite scène : son échelle, et où elle est posée depuis le bord gauche et
// le bas de la place que lui laisse la page (styles/error-page.css).
export const SPOT = { k: 0.86, x: 158 * 0.86, y: 12 * 0.86 } as const

// Hors ligne, tout s'arrête après ce temps ; en mouvements réduits, c'est
// l'instant montré.
export const ERROR_REST_S = 3
// Scène refaite en cours de route (autre taille, autre thème) : ce qu'il faut
// simuler avant l'instant voulu pour que ressorts et souffles y soient.
const LEAD_S = 5.5

export interface ErrorSkyOptions {
  kind: PageErrorKind
  palette: Palette
  width: number
  height: number
  // Pixels de l'écran par pixel de la page.
  ratio: number
  // Petite carte : seulement les nuages du bas.
  isSmall: boolean
  // Milieu du bas de la petite scène.
  spot: Point
  // Textes, icône et boutons : rien ne passe derrière.
  texts: readonly TextBox[]
  // Mouvements réduits : une image fixe, sans souffle.
  isStill: boolean
  // Instant d'où la scène continue, 0 pour la commencer.
  time: number
}

export interface ErrorSky {
  readonly time: number
  // Mouvements lents : 30 images par seconde suffisent.
  readonly isQuiet: boolean
  // Plus rien ne bouge (hors ligne) : la boucle peut s'arrêter.
  readonly isOver: boolean
  // La plume, pour les tests ; null sans scène.
  readonly feather: Pick<Feather, 'x' | 'y'> | null
  advance: (seconds: number) => void
  draw: () => void
}

// Ce que fait la plume à un instant : où elle va, comment elle se tient.
interface Pose {
  x: number
  y: number
  angle: number
  bend: number
  roll: number
  flutter: number
  // Posée dans le nuage (1), ou pas (0).
  sink?: number
  // Coussin d'air, quand elle s'approche du nuage.
  air?: number
  // Nuage dégonflé.
  flat?: number
  isFast?: boolean
}

interface Puff {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  age: number
  life: number
}

// Nuages du bas : milieu (part de la largeur), hauteur, taille.
const BANK = [
  { x: 0.22, y: 0.04, size: 1.05, isFar: true },
  { x: 0.76, y: 0.03, size: 1.15, isFar: true },
  { x: 0.02, y: 0, size: 1, isFar: false },
  { x: 0.47, y: -0.09, size: 0.9, isFar: false },
  { x: 0.98, y: 0, size: 1.05, isFar: false }
] as const
const CALM_BANK = [
  { x: 0.1, y: 0, size: 1, isFar: true },
  { x: 0.5, y: -0.05, size: 0.9, isFar: true },
  { x: 0.92, y: 0.01, size: 1.1, isFar: true }
] as const

// Vrai pour une alerte de sécurité : le décor doux.
const isCalmError = (kind: PageErrorKind): boolean => kind === 'certificate' || kind === 'blocked'

// Vrai si la plume joue une scène pour cette erreur ; sinon son icône reste.
export const hasErrorScene = (kind: PageErrorKind): boolean =>
  !isCalmError(kind) && kind !== 'other'

export function createErrorSky(canvas: HTMLCanvasElement, options: ErrorSkyOptions): ErrorSky {
  const { kind, palette, width, height, ratio, isSmall, spot, texts, isStill } = options
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  const c = context
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)

  const { k } = SPOT
  const [X, Y] = spot
  const isCalm = isCalmError(kind)
  const isOffline = kind === 'offline'
  const hasScene = !isSmall && hasErrorScene(kind)
  const isSearching = kind === 'notFound' || kind === 'unreachable'
  // La lumière vient de la droite.
  const lightX = X + 400

  // ----- Les personnages -----

  const wide = Math.min(width * 0.34, height * 0.5) / 240
  const bank = (isCalm ? CALM_BANK : BANK).map(({ x, y, size, isFar }, i) => {
    const tint = isFar ? palette.farCloud : palette.cloud
    const cloud = new Cloud(width * x, height * (1.045 - y * 0.5), wide * size, tint, 23 + i * 5)
    cloud.keepBelow(texts)
    return cloud
  })

  // Jamais dans la colonne du titre, du message et des boutons.
  const left = Math.min(...texts.map((text) => text.left)) - 14
  const right = Math.max(...texts.map((text) => text.right)) + 14
  const starCount = !palette.isNight || isSmall ? 0 : isCalm ? 9 : 22
  const stars = Array.from({ length: starCount }, (_, i) => ({
    x: noise(i + 3) * width,
    y: noise(i + 71) * height * 0.8,
    r: i % 4 ? 0.9 : 4.6,
    pace: 2.4 + noise(i) * 3,
    phase: noise(i + 4) * TAU
  })).filter(({ x }) => x < left || x > right)
  const starShape = new Path2D(STAR_PATH)

  // Le nuage de la plume, et le deuxième où elle cherche.
  const main = new Cloud(
    isSearching ? X - 72 * k : X,
    Y,
    isSearching ? k * 0.74 : k * 0.98,
    palette.cloud,
    3
  )
  const second = new Cloud(X + 98 * k, Y - 26 * k, k * 0.62, palette.farCloud, 8)
  const feather = new Feather(134 * k)
  const rest = {
    x: X + 3 * k,
    y: main.toScreen(0, 12)[1],
    angle: -0.3,
    bend: 0.5,
    roll: 0.62
  }

  // ----- Le vent -----

  const waves: { at: number; lasts: number; power: number }[] = []
  const gusts: Gust[] = []
  let puffs: Puff[] = []
  let time = Math.max(0, options.time - LEAD_S)
  let isFirstStep = true
  // Tour en cours d'une scène qui se répète : à chacun, un souffle part.
  let turn = -1
  let pose: Pose | null = null

  function windAt(x: number, t: number): number {
    let sum = isCalm || isOffline ? 0 : 0.05 * Math.sin(t * 1.7 + x * 0.006)
    for (const { at, lasts, power } of waves) sum += power * bell((t - at) / lasts)
    return sum
  }

  // Un souffle part, par ces points autour de la scène ; curl : rayon de sa boucle.
  function blow(points: readonly Point[], curl = 0, options: Partial<Gust> = {}): void {
    const path = airline(
      points.map(([x, y]): Point => [X + x * k, Y + y * k]),
      curl > 0 ? { r: curl * k, direction: -1 } : null
    )
    gusts.push({
      at: time,
      lasts: 1.6,
      strands: 3,
      power: 0.85,
      hasCurl: curl > 0,
      place: 'over',
      path,
      ...options
    })
    if (gusts.length > 4) gusts.shift()
  }

  function wave(delay: number, lasts: number, power: number): void {
    waves.push({ at: time + delay, lasts, power })
    if (waves.length > 4) waves.shift()
  }

  // ----- Ce que fait la plume -----

  // Le vent est tombé : un dernier souffle s'éteint, elle ne bouge plus.
  function rests(t: number): Pose {
    if (turn < 0) {
      turn = 0
      blow(
        [
          [-190, -52],
          [-120, -64],
          [-60, -58],
          [-20, -62]
        ],
        0,
        { lasts: 2, strands: 2, power: 0.7 }
      )
      wave(0.5 - time, 0.5, 0.35)
    }
    const w = windAt(X, t)
    return {
      x: rest.x,
      y: rest.y + 6 * k,
      angle: -0.2 - w * 0.1,
      bend: 0.72 - w * 0.5,
      roll: 0.78,
      flutter: w * 0.1,
      sink: 1.2
    }
  }

  // Elle cherche : elle se penche sur un nuage, repart, se penche sur l'autre.
  function searches(t: number): Pose {
    const period = 5.2
    const u = (t % period) / period
    const n = Math.floor((t / period) * 2)
    const isGoing = u < 0.5
    const side = isGoing ? smooth(0.12, 0.42, u) : 1 - smooth(0.62, 0.92, u)
    const move = bell((u - (isGoing ? 0.27 : 0.77)) / 0.1)
    if (n !== turn && u % 0.5 > 0.1) {
      turn = n
      wave(0.5, 0.45, 0.5)
      if (isGoing) {
        blow(
          [
            [-150, -58],
            [-80, -44],
            [0, -62],
            [70, -92],
            [130, -88]
          ],
          13
        )
      } else {
        blow(
          [
            [-130, -128],
            [-60, -142],
            [10, -130],
            [80, -138]
          ],
          0,
          { strands: 2, power: 0.7 }
        )
      }
    }
    const look = 1 - move
    return {
      x: X + mix(-62, 88, side) * k,
      y: Y + (mix(-98, -96, side) - 30 * move) * k + Math.sin(t * 2.1) * 3 * k,
      angle: mix(0.42, 0.5, side) * look - 0.5 * move + (isGoing ? 0 : 0.5 * move),
      bend: mix(-0.25, -0.75, move) + 0.35 * look,
      roll: 0.45 + 0.5 * move * (isGoing ? 1 : -1),
      flutter: 0.02 + 0.08 * move
    }
  }

  // Elle descend, et un souffle la reprend juste avant qu'elle se pose.
  function hovers(t: number): Pose {
    const period = 3.9
    const u = (t % period) / period
    const n = Math.floor(t / period)
    if (n !== turn && u > 0.6) {
      turn = n
      wave(0.35, 0.35, 0.7)
      blow(
        [
          [-170, -18],
          [-110, -30],
          [-62, -74],
          [0, -106],
          [70, -102],
          [120, -78]
        ],
        12
      )
    }
    const low = u < 0.68 ? smooth(0, 0.68, u) : 1 - smooth(0.68, 1, u)
    const up = bell((u - 0.82) / 0.1)
    const swing = Math.sin(u * TAU * 2)
    return {
      x: X + (swing * 20 * (1 - low) + 4) * k,
      y: rest.y - (54 * (1 - low) + 9) * k,
      angle: -0.3 - swing * 0.32 * (1 - low * 0.7) - up * 0.35,
      bend: -0.25 - 0.55 * up - 0.2 * (1 - low),
      roll: 0.45 + 0.4 * swing,
      flutter: 0.02 + 0.09 * up,
      air: low
    }
  }

  // Le souffle la prend, lui fait faire un tour, et la repose au même endroit.
  function circles(t: number): Pose {
    const period = 5
    const u = (t % period) / period
    const n = Math.floor(t / period)
    const go = smooth(0.14, 0.8, u)
    const a = go * TAU
    if (n !== turn && u > 0.08) {
      turn = n
      wave(0.4, 0.5, 0.5)
      const ring = Array.from({ length: 13 }, (_, i): Point => {
        const q = (i / 12) * TAU * 1.12
        const s = 1 - i * 0.018
        return [4 + Math.sin(q) * 74 * s, -128 + Math.cos(q) * 47 * s]
      })
      blow([[-150, -58], [-80, -70], ...ring], 0, { at: time + 0.15, lasts: 2.7 })
    }
    const isOn = u < 0.13 || u > 0.83
    const fly = Math.sin(go * Math.PI)
    // Tours déjà faits : son angle ne revient jamais en arrière.
    const turned = isOn ? (n + (u > 0.83 ? 1 : 0)) * TAU : n * TAU + a
    return {
      x: rest.x + Math.sin(a) * 62 * k,
      y: rest.y - (1 - Math.cos(a)) * 38 * k,
      angle: rest.angle - turned,
      bend: isOn ? rest.bend : -0.55 * fly,
      roll: 0.62 - 0.2 * fly,
      flutter: isOn ? 0.008 : 0.05,
      sink: isOn ? 1 : 0,
      isFast: true
    }
  }

  // Elle s'est plantée tout droit dans un nuage dégonflé, qui fuit un peu.
  function crashes(t: number): Pose {
    const n = Math.floor((t + 1.4) / 3.4)
    const hit = bell((t - 0.32) / 0.16)
    if (n !== turn) {
      turn = n
      const [x, y] = main.toScreen(206, 74)
      for (let i = 0; i < 4; i += 1) {
        puffs.push({
          x,
          y,
          vx: (34 + i * 13) * k,
          vy: -(9 + i * 7) * k,
          size: (4 + i) * k,
          age: 0,
          life: 1.3 + noise(x) * 0.5
        })
      }
    }
    const fall = clamp(t / 0.34) ** 2
    return {
      x: X + (-6 + 60 * (1 - fall)) * k,
      y: main.toScreen(0, 14)[1] - 130 * (1 - fall) * k,
      angle: -1.95 + 0.16 * Math.sin(t * 1.1) * bell((t - 1) / 3),
      bend: 0.45 - hit * 0.6,
      roll: 0.5,
      flutter: 0.006 + hit * 0.08,
      sink: fall,
      flat: fall
    }
  }

  function poseAt(t: number): Pose | null {
    if (!hasScene) return null
    switch (kind) {
      case 'offline':
        return rests(t)
      case 'notFound':
      case 'unreachable':
        return searches(t)
      case 'timeout':
        return hovers(t)
      case 'redirects':
        return circles(t)
      case 'crashed':
      case 'oom':
        return crashes(t)
      default:
        return null
    }
  }

  // ----- La simulation -----

  function stepFeather(dt: number, next: Pose): void {
    const t = time
    const { angle, bend, roll } = feather
    const isFast = next.isFast ?? false
    const wind = windAt(feather.x, t)
    if (isFirstStep) {
      angle.value = next.angle
      bend.value = next.bend
      roll.value = next.roll
    }
    angle.frequency = isFast ? 2.3 : 1.15
    angle.damping = isFast ? 0.8 : 0.5
    bend.frequency = 1.2
    bend.damping = 0.3
    feather.x = next.x
    feather.y = next.y
    angle.step(next.angle, dt, wind * 0.8)
    bend.step(next.bend - wind * 0.15, dt)
    roll.step(next.roll, dt)
    feather.flutter = mix(feather.flutter, next.flutter + wind * 0.03, Math.min(1, dt * 5))
    if (!isOffline || t <= 2.4) feather.phase += dt * (5 + 60 * feather.flutter)
    feather.sunk = 0.13 * clamp(next.sink ?? 0)
    feather.build()
    // Hors ligne, les nuages s'immobilisent peu à peu.
    const slow = isOffline ? Math.max(0, 1 - t / 2.4) : 1
    if (slow === 0) return
    const press = next.flat
      ? { at: 118, depth: 24 * next.flat }
      : { at: 126, depth: 6 * (next.sink ?? 0) + 3.4 * (next.air ?? 0) }
    main.step(dt * slow, t, windAt(main.x, t), press)
    second.step(dt, t, windAt(second.x, t), null)
  }

  function step(dt: number): void {
    time += dt
    const t = time
    pose = poseAt(t)
    if (pose) stepFeather(dt, pose)
    isFirstStep = false
    // Les nuages du bas : arrêtés sans réseau, presque arrêtés pour une alerte.
    const pace = isOffline ? 0 : isCalm ? 0.3 : 1
    if (pace > 0) {
      for (const cloud of bank) {
        cloud.step(dt * pace, t * pace, isCalm ? 0 : windAt(cloud.x, t) * 0.7, null)
      }
    }
    if (puffs.length > 0) puffs = puffs.filter(({ age, life }) => age < life)
    for (const puff of puffs) {
      puff.age += dt
      puff.vx *= 1 - dt * 1.1
      puff.vy = puff.vy * (1 - dt) - 5 * k * dt
      puff.x += puff.vx * dt
      puff.y += puff.vy * dt
    }
  }

  // ----- Le dessin -----

  function drawStars(enter: number): void {
    c.fillStyle = css(palette.skyStar)
    for (const { x, y, r, pace, phase } of stars) {
      const twinkle = 0.5 + 0.5 * Math.sin((time * TAU) / pace + phase)
      c.globalAlpha = enter * (isCalm || isOffline ? 0.55 : 0.3 + 0.55 * twinkle)
      if (r < 2) {
        c.beginPath()
        c.arc(x, y, r, 0, TAU)
        c.fill()
        continue
      }
      c.save()
      c.translate(x, y)
      c.scale(r / 10, r / 10)
      c.fill(starShape)
      c.restore()
    }
  }

  // Ombre de la plume sur un nuage ; gap : de combien elle est au-dessus.
  function drawShadow(cloud: Cloud, gap: number): void {
    const near = bell(gap / (62 * k))
    if (near < 0.03) return
    c.save()
    cloud.path(c)
    c.clip()
    c.filter = `blur(${(3.5 * k + gap * 0.12).toFixed(1)}px)`
    c.globalAlpha = near * 0.42
    c.translate(-6 * k, 13 * k + gap * 0.6)
    feather.outline(c)
    c.fillStyle = css(palette.shadow)
    c.fill()
    c.restore()
  }

  // L'air qui s'échappe du nuage crevé.
  function drawPuffs(): void {
    const { light } = palette.cloud
    for (const { x, y, size, age, life } of puffs) {
      if (age >= life) continue
      const u = age / life
      const r = size * (1.4 + 2.2 * Math.sqrt(u))
      const mist = c.createRadialGradient(x, y, 0, x, y, r)
      mist.addColorStop(0, css(light))
      mist.addColorStop(1, css(light, 0))
      c.globalAlpha = 0.6 * (1 - u) ** 1.4
      disc(c, [x, y, r], mist)
    }
  }

  function drawScene(enter: number, { sink = 0, flat }: Pose): void {
    c.globalAlpha = enter * (isOffline ? 0.86 : 1)
    if (isSearching) second.draw(c, lightX)
    main.draw(c, lightX)
    c.globalAlpha = 1
    drawShadow(main, Math.max(0, rest.y - feather.y))
    if (isSearching) drawShadow(second, 26 * k)
    if (!isStill) {
      for (const gust of gusts) drawGust(c, gust, time, Math.max(0.62, k * 0.86), palette.wind)
    }
    c.globalAlpha = enter
    feather.draw(c, palette)
    if (sink > 0) {
      c.globalAlpha = enter * clamp(sink)
      main.drawFront(c, flat ? 0 : clamp(sink))
    }
    if (!isStill) drawPuffs()
  }

  function draw(): void {
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, width, height)
    const enter = smooth(0, 0.42, time)
    c.save()
    drawStars(enter)
    c.globalAlpha = enter * (isCalm ? 0.5 : isOffline ? 0.62 : 0.9)
    for (const cloud of bank) cloud.draw(c, lightX)
    if (pose) drawScene(enter, pose)
    c.restore()
  }

  let debt = 0
  function advance(seconds: number): void {
    debt += seconds
    while (debt >= STEP) {
      step(STEP)
      debt -= STEP
    }
  }
  step(STEP)
  if (options.time > time) advance(options.time - time)

  return {
    feather: hasScene ? feather : null,
    advance,
    draw,
    get time() {
      return time
    },
    get isQuiet() {
      // Plantée, la plume ne bouge presque plus.
      return !hasScene || (pose?.flat !== undefined && time > 5)
    },
    get isOver() {
      return isOffline && time > ERROR_REST_S
    }
  }
}
