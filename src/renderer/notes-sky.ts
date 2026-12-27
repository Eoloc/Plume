// Le ciel d'une note (PLU-131) : celui de l'heure où elle a été créée, en bande
// au-dessus du texte (setupNoteSky) et en vignette dans la liste
// (setupThumbnails). C'est aussi celui de la journée de Tâches (setupDaySky,
// PLU-135), dont les nuages s'écartent quand tout est fait. Porté de la maquette avec les nuages et les souffles de
// l'accueil du matin (day-opening-cloud.ts, day-opening-gust.ts) ; garder ses
// réglages. Les teintes de chaque heure sont dans tokens.css (--color-notes-*).
//
// La bande vit par setupStage (sky-stage.ts) : rien ne tourne quand personne
// ne la regarde. Une vignette est dessinée une fois, quand elle devient
// visible, et ne bouge que sous la souris.

import type { NotesApi } from '../shared/notes'
import { Cloud } from './day-opening-cloud.ts'
import { airline, drawGust, type Gust } from './day-opening-gust.ts'
import { clamp, item, mix, noise, smooth, Spring, TAU } from './day-opening-math.ts'
import { colorReader, css, type Color, type Tint } from './day-opening-palette.ts'
import { setupStage, type StageScene, type StageView } from './sky-stage.ts'
import { prefersReducedMotion } from './sky.ts'

// ----- Les teintes de l'heure -----

type Triple = readonly [Color, Color, Color]

export interface Moment {
  sky: Triple
  near: Tint
  far: Tint
  // Force des étoiles, de 0 à 1.
  stars: number
}

export interface NotePalette {
  isNight: boolean
  moments: Readonly<Record<MomentName, Moment>>
  // Papier de la note : les nuages de devant en ont la couleur.
  paper: Color
  star: Color
  // Souffle dans un ciel clair, et dans un ciel de nuit.
  windDay: Color
  windNight: Color
  sun: readonly [Color, Color]
  sunHalo: Color
  moon: readonly [Color, Color]
  moonHalo: Color
  moonCrater: Color
}

type MomentName = 'night' | 'morning' | 'day' | 'evening'

// Heure où chaque teinte est pleine ; entre deux, elles se mêlent.
const HOURS: readonly (readonly [hour: number, moment: MomentName])[] = [
  [0, 'night'],
  [5, 'night'],
  [7.5, 'morning'],
  [11, 'day'],
  [16, 'day'],
  [18.5, 'evening'],
  [21, 'night'],
  [24, 'night']
]

export function blend(a: Color, b: Color, part: number): Color {
  const from = a.rgb.split(',').map(Number)
  const to = b.rgb.split(',').map(Number)
  return {
    rgb: from.map((value, i) => Math.round(mix(value, to[i] ?? value, part))).join(','),
    alpha: mix(a.alpha, b.alpha, part)
  }
}

const blendTint = (a: Tint, b: Tint, part: number): Tint => ({
  light: blend(a.light, b.light, part),
  body: blend(a.body, b.body, part),
  shade: blend(a.shade, b.shade, part)
})

// Teintes d'une heure, de 0 à 24.
export function momentAt({ moments }: NotePalette, hour: number): Moment {
  const next = Math.max(
    1,
    HOURS.findIndex(([at]) => at >= hour)
  )
  const [before, fromName] = item(HOURS, next - 1)
  const [after, toName] = item(HOURS, next)
  const from = moments[fromName]
  const to = moments[toName]
  if (from === to) return from
  const part = clamp((hour - before) / (after - before))
  return {
    sky: [
      blend(from.sky[0], to.sky[0], part),
      blend(from.sky[1], to.sky[1], part),
      blend(from.sky[2], to.sky[2], part)
    ],
    near: blendTint(from.near, to.near, part),
    far: blendTint(from.far, to.far, part),
    stars: mix(from.stars, to.stars, part)
  }
}

function readNotePalette(root: HTMLElement, isNight: boolean): NotePalette {
  const color = colorReader(root)
  const style = getComputedStyle(root)
  const tint = (name: string): Tint => ({
    light: color(`${name}-light`),
    body: color(name),
    shade: color(`${name}-shade`)
  })
  const moment = (name: MomentName): Moment => ({
    sky: [color(`notes-${name}-top`), color(`notes-${name}-middle`), color(`notes-${name}-bottom`)],
    near: tint(`notes-${name}-near`),
    far: tint(`notes-${name}-far`),
    stars: Number(style.getPropertyValue(`--opacity-notes-${name}-stars`))
  })
  return {
    isNight,
    moments: {
      night: moment('night'),
      morning: moment('morning'),
      day: moment('day'),
      evening: moment('evening')
    },
    paper: color('surface'),
    star: color('notes-star'),
    windDay: color('notes-wind-day'),
    windNight: color('notes-wind-night'),
    sun: [color('notes-sun-light'), color('notes-sun')],
    sunHalo: color('notes-sun-halo'),
    moon: [color('notes-moon-light'), color('notes-moon')],
    moonHalo: color('notes-moon-halo'),
    moonCrater: color('notes-moon-crater')
  }
}

// ----- La scène -----

// D'une note à l'autre, le ciel glisse d'une heure à l'autre en 1,2 s.
const TRAVEL_S = 1.2
const MAX_WIND = 1.5
const GUST_S = 1.7

// Ce qui reste quand la scène est refaite (autre taille, autre thème).
export interface SkyMood {
  hour: number
  from: number
  to: number
  // Secondes depuis le départ vers une autre heure.
  since: number
  wind: number
  // Nuages écartés (tout est fait), et où ils en sont, de 0 à 1.
  isParted: boolean
  open: Spring
}

export const calmMood = (hour: number): SkyMood => ({
  hour,
  from: hour,
  to: hour,
  since: TRAVEL_S,
  wind: 0,
  isParted: false,
  open: new Spring(0, 0.5, 0.9)
})

interface Star {
  x: number
  y: number
  r: number
  isFine: boolean
  pace: number
  phase: number
}

interface Drifter {
  cloud: Cloud
  home: number
  seed: number
  // Vers où il s'écarte : -1 à gauche, 1 à droite.
  side: number
}

interface Rows {
  far: Drifter[]
  near: Drifter[]
  front: Drifter[]
}

// La bande d'une note, sa vignette, ou la journée de Tâches.
export type SkyKind = 'band' | 'thumbnail' | 'day'

export interface NoteSkyOptions {
  width: number
  height: number
  ratio: number
  kind: SkyKind
  seed: number
  palette: NotePalette
  mood: SkyMood
  time?: number
}

// Course de l'astre, de son lever (0) à son coucher (1).
const sunCourse = (hour: number): number => (hour - 6) / 14
const moonCourse = (hour: number): number => ((hour < 12 ? hour + 24 : hour) - 18.8) / 11.6

export class NoteSky implements StageScene {
  time: number
  readonly #c: CanvasRenderingContext2D
  readonly #options: NoteSkyOptions
  readonly #mood: SkyMood
  readonly #stars: readonly Star[]
  readonly #rows: Rows
  #gusts: Gust[] = []
  #tinted: { hour: number; moment: Moment } | null = null

  constructor(canvas: HTMLCanvasElement, options: NoteSkyOptions) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D indisponible')
    this.#c = context
    this.#options = options
    this.#mood = options.mood
    const { width, height, ratio, kind, seed } = options
    const isThumbnail = kind === 'thumbnail'
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    this.time = options.time ?? noise(seed) * 40
    this.#stars = Array.from(
      { length: Math.round(clamp((width * height) / 2600, 7, 60)) },
      (_, i) => ({
        x: noise(i + 1 + seed) * width,
        y: noise(i + 60 + seed) * height * 0.72,
        isFine: i % 5 === 0,
        r: (i % 5 ? 0.6 + noise(i + 9) * 0.8 : 2.6 + noise(i) * 2.6) * (isThumbnail ? 0.62 : 1),
        pace: 2 + noise(i + 5) * 3,
        phase: noise(i + 2) * TAU
      })
    )
    this.#rows = isThumbnail ? this.#thumbnailRows() : this.#bandRows()
  }

  get isMoving(): boolean {
    const { since, open } = this.#mood
    return since < TRAVEL_S + 0.1 || this.#gusts.length > 0 || Math.abs(open.speed) > 0.005
  }

  get isQuiet(): boolean {
    return !this.isMoving && this.#mood.wind < 0.08
  }

  // Une rafale traverse la bande : une nouvelle note.
  gust(): void {
    const { width, height } = this.#options
    this.#gusts = [
      ...this.#gusts.slice(-2),
      {
        at: this.time + 0.05,
        lasts: GUST_S,
        path: airline(
          [
            [-30, height * 0.5],
            [width * 0.18, height * 0.36],
            [width * 0.4, height * 0.5],
            [width * 0.62, height * 0.3]
          ],
          { r: clamp(height * 0.09, 6, 17), direction: -1 }
        ),
        hasCurl: true,
        strands: 3,
        power: 1,
        place: 'over'
      }
    ]
  }

  advance(seconds: number): void {
    const mood = this.#mood
    this.time += seconds
    mood.since += seconds
    mood.wind *= Math.exp(-seconds * 1.5)
    mood.hour = mix(mood.from, mood.to, smooth(0, TRAVEL_S, mood.since))
    mood.open.step(mood.isParted ? 1 : 0, seconds)
    this.#gusts = this.#gusts.filter((gust) => this.time - gust.at < GUST_S * 1.25)
    const slow = this.time * 1.1
    const move = (row: readonly Drifter[], pull: number, apart: number, isStill = false): void => {
      for (const { cloud, home, seed, side } of row) {
        const drift = isStill ? 0 : Math.sin(slow * 0.09 + seed) * 16 * cloud.k
        cloud.x = home + drift + side * mood.open.value * apart
        const wave = 0.7 + 0.3 * Math.sin(this.time * 7 - home * 0.012)
        const air = 0.05 * Math.sin(this.time * 1.3 + seed)
        cloud.step(seconds, this.time, (mood.wind * wave + air) * (0.6 + pull), null)
      }
    }
    move(this.#rows.far, 0.5, 90)
    move(this.#rows.near, 0.8, 150)
    move(this.#rows.front, 0.45, 0, true)
  }

  draw(): void {
    const c = this.#c
    const { width, height, ratio, kind, palette } = this.#options
    const { hour } = this.#mood
    const moment = this.#momentNow()
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, width, height)
    const air = c.createLinearGradient(0, 0, 0, height)
    moment.sky.forEach((color, i) => {
      air.addColorStop(i / 2, css(color))
    })
    c.fillStyle = air
    c.fillRect(0, 0, width, height)
    if (moment.stars > 0.02) this.#drawStars(moment.stars)

    const sunX = this.#drawOrb(sunCourse(hour), false) ?? width
    const moonX = this.#drawOrb(moonCourse(hour), true) ?? sunX
    const lightX = moment.stars > 0.5 ? moonX : sunX
    for (const { cloud } of this.#rows.far) cloud.draw(c, lightX)
    const wind = !palette.isNight && moment.stars < 0.5 ? palette.windDay : palette.windNight
    for (const gust of this.#gusts) drawGust(c, gust, this.time, 0.77, wind)
    for (const { cloud } of this.#rows.near) cloud.draw(c, lightX)
    if (kind !== 'band') return
    for (const { cloud } of this.#rows.front) cloud.draw(c, lightX)
    // Le bas de la bande est déjà la page.
    const edge = c.createLinearGradient(0, height - 14, 0, height)
    edge.addColorStop(0, css(palette.paper, 0))
    edge.addColorStop(0.85, css(palette.paper))
    c.fillStyle = edge
    c.fillRect(0, height - 14, width, 14)
  }

  #drifter(x: number, y: number, k: number, seed: number): Drifter {
    // La teinte de l'heure est posée avant chaque dessin (#momentNow).
    const { near } = this.#options.palette.moments.night
    const side = x < this.#options.width / 2 ? -1 : 1
    return { cloud: new Cloud(x, y, k, near, seed), home: x, seed, side }
  }

  #thumbnailRows(): Rows {
    const { width, height, seed } = this.#options
    const k = width / 190
    const farX = width * (0.9 - noise(seed) * 0.7)
    const nearX = width * (0.2 + noise(seed + 2) * 0.6)
    return {
      far: [this.#drifter(farX, height * 0.72, k * 0.75, seed + 3)],
      near: [this.#drifter(nearX, height * 1.08, k * 1.15, seed + 5)],
      front: []
    }
  }

  #bandRows(): Rows {
    const { width, height, kind } = this.#options
    const isDay = kind === 'day'
    const k = isDay ? 0.86 : clamp(height / 190, 0.5, 1.05)
    const count = Math.ceil(width / (330 * k)) + 1
    const row = (length: number, place: (i: number) => Drifter): Drifter[] =>
      Array.from({ length }, (_, i) => place(i))
    return {
      far: row(count, (i) =>
        this.#drifter(
          (i + 0.2 + noise(i + 4) * 0.5) * 330 * k,
          height * (0.62 + noise(i + 8) * 0.14),
          k * (0.55 + noise(i) * 0.25),
          20 + i * 5
        )
      ),
      near: row(count, (i) =>
        this.#drifter(
          (i - 0.15 + noise(i + 14) * 0.5) * 330 * k,
          height * (0.88 + noise(i + 3) * 0.06),
          k * (0.8 + noise(i + 6) * 0.3),
          50 + i * 5
        )
      ),
      // La journée s'efface en bas dans la page : pas de premier rang.
      front: row(isDay ? 0 : Math.ceil(width / (165 * k)) + 1, (i) =>
        this.#drifter(
          i * 165 * k + noise(i + 30) * 30 * k,
          height + 7 * k,
          k * (0.62 + noise(i + 21) * 0.26),
          80 + i * 5
        )
      )
    }
  }

  // Teintes de l'instant : recalculées seulement si l'heure a changé.
  #momentNow(): Moment {
    const { hour } = this.#mood
    if (this.#tinted?.hour === hour) return this.#tinted.moment
    const { palette } = this.#options
    const moment = momentAt(palette, hour)
    this.#tinted = { hour, moment }
    // Au premier rang, les nuages ont la couleur du papier : la page sort des
    // nuages.
    const { near, sky } = moment
    const front: Tint = palette.isNight
      ? {
          light: blend(near.shade, sky[2], 0.3),
          body: blend(near.shade, palette.paper, 0.5),
          shade: palette.paper
        }
      : {
          light: blend(near.light, palette.paper, 0.3),
          body: blend(near.body, palette.paper, 0.5),
          shade: palette.paper
        }
    for (const { cloud } of this.#rows.far) cloud.tint = moment.far
    for (const { cloud } of this.#rows.near) cloud.tint = near
    for (const { cloud } of this.#rows.front) cloud.tint = front
    return moment
  }

  #drawStars(strength: number): void {
    const c = this.#c
    for (const { x, y, r, isFine, pace, phase } of this.#stars) {
      const shine = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin((this.time * TAU) / pace + phase))
      c.fillStyle = css(this.#options.palette.star, strength * shine)
      c.beginPath()
      if (isFine) {
        c.moveTo(x, y - r)
        for (let i = 1; i <= 4; i += 1) {
          const end = (i * TAU) / 4 - TAU / 4
          const middle = end - TAU / 8
          c.quadraticCurveTo(
            x + Math.cos(middle) * r * 0.16,
            y + Math.sin(middle) * r * 0.16,
            x + Math.cos(end) * r,
            y + Math.sin(end) * r
          )
        }
      } else c.arc(x, y, r, 0, TAU)
      c.fill()
    }
  }

  // Le soleil et la lune suivent l'heure : ils montent, passent et se
  // couchent. Renvoie leur place, null s'ils sont couchés.
  #drawOrb(course: number, isMoon: boolean): number | null {
    const c = this.#c
    const { width, height, kind, palette } = this.#options
    const isThumbnail = kind === 'thumbnail'
    const seen = smooth(-0.03, 0.05, course) * (1 - smooth(0.95, 1.03, course))
    if (seen === 0) return null
    const r = isThumbnail ? width * 0.17 : clamp(height * 0.12, 9, 24)
    const x = width * (isThumbnail ? mix(0.3, 0.72, clamp(course)) : mix(0.4, 0.88, course))
    const y = height * (0.74 - 0.5 * Math.sin(Math.PI * clamp(course, -0.12, 1.12)))
    c.save()
    c.globalAlpha = seen
    const halo = c.createRadialGradient(x, y, r * 0.6, x, y, r * 4.4)
    const haloColor = isMoon ? palette.moonHalo : palette.sunHalo
    halo.addColorStop(0, css(haloColor))
    halo.addColorStop(1, css(haloColor, 0))
    c.fillStyle = halo
    c.fillRect(0, 0, width, height)
    const [light, body] = isMoon ? palette.moon : palette.sun
    const disc = c.createLinearGradient(x - r, y - r, x + r, y + r)
    disc.addColorStop(0, css(light))
    disc.addColorStop(1, css(body))
    c.fillStyle = disc
    c.beginPath()
    c.arc(x, y, r, 0, TAU)
    c.fill()
    if (isMoon) {
      c.clip()
      c.fillStyle = css(palette.moonCrater)
      for (const [dx, dy, size] of MOON_SPOTS) {
        c.beginPath()
        c.arc(x + dx * r, y + dy * r, size * r, 0, TAU)
        c.fill()
      }
    }
    c.restore()
    return x
  }
}

const MOON_SPOTS = [
  [-0.3, -0.2, 0.24],
  [0.32, 0.18, 0.17],
  [-0.05, 0.48, 0.13]
] as const

// ----- La bande, au-dessus d'une note -----

const BAND_SEED = 9

export interface NoteSkyBand {
  // Heure du ciel. Il y glisse, sauf à sa première apparition.
  show: (hour: number) => void
  hide: () => void
  // Un peu de vent : on écrit, on coche.
  breeze: (power: number) => void
  gust: () => void
}

export function setupNoteSky(
  canvas: HTMLCanvasElement,
  windowControls: NotesApi['windowControls']
): NoteSkyBand {
  const mood = calmMood(12)
  let scene: NoteSky | null = null
  let isShown = false
  const stage = setupStage({
    canvas,
    watched: [],
    restTime: 0,
    windowControls,
    measure: () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      return width > 0 && height > 0 ? { width, height } : null
    },
    build: (layout, { ratio, isNight, time }: StageView) => {
      const palette = readNotePalette(document.documentElement, isNight)
      scene = new NoteSky(canvas, {
        ...layout,
        ratio,
        kind: 'band',
        seed: BAND_SEED,
        palette,
        mood,
        ...(time > 0 && { time })
      })
      scene.advance(0)
      return scene
    }
  })
  const breeze = (power: number): void => {
    if (prefersReducedMotion()) return
    mood.wind = Math.min(MAX_WIND, mood.wind + power)
  }
  return {
    show: (hour) => {
      if (!isShown) {
        isShown = true
        Object.assign(mood, calmMood(hour))
        stage.play()
        return
      }
      if (hour === mood.to) return
      if (prefersReducedMotion()) {
        Object.assign(mood, calmMood(hour))
        canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 })
      } else {
        Object.assign(mood, { from: mood.hour, to: hour, since: 0 })
        breeze(0.9)
      }
      stage.wake()
    },
    hide: () => {
      isShown = false
      scene = null
      stage.clear()
    },
    breeze,
    gust: () => {
      if (prefersReducedMotion() || !scene) return
      breeze(0.9)
      scene.gust()
      stage.wake()
    }
  }
}

// ----- La journée de Tâches (PLU-135) -----

const DAY_SEED = 4
// Un matin dans le thème clair, un début de nuit dans le thème sombre.
const DAY_HOUR = { light: 8.2, dark: 21.2 } as const

export interface DaySky {
  show: () => void
  hide: () => void
  // Tout est fait : les nuages s'écartent, ou se referment.
  part: (isParted: boolean) => void
  breeze: (power: number) => void
  gust: () => void
}

export function setupDaySky(
  canvas: HTMLCanvasElement,
  windowControls: NotesApi['windowControls']
): DaySky {
  const mood = calmMood(DAY_HOUR.light)
  let scene: NoteSky | null = null
  let isShown = false
  const stage = setupStage({
    canvas,
    watched: [],
    restTime: 0,
    windowControls,
    measure: () => {
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      return width > 0 && height > 0 ? { width, height } : null
    },
    build: (layout, { ratio, isNight, time }: StageView) => {
      const hour = isNight ? DAY_HOUR.dark : DAY_HOUR.light
      Object.assign(mood, { hour, from: hour, to: hour })
      scene = new NoteSky(canvas, {
        ...layout,
        ratio,
        kind: 'day',
        seed: DAY_SEED,
        palette: readNotePalette(document.documentElement, isNight),
        mood,
        ...(time > 0 && { time })
      })
      scene.advance(0)
      return scene
    }
  })
  const breeze = (power: number): void => {
    if (!prefersReducedMotion()) mood.wind = Math.min(MAX_WIND, mood.wind + power)
  }
  return {
    show: () => {
      if (isShown) return
      isShown = true
      stage.play()
    },
    hide: () => {
      isShown = false
      scene = null
      stage.clear()
    },
    part: (isParted) => {
      if (isParted === mood.isParted) return
      mood.isParted = isParted
      const isStill = prefersReducedMotion()
      if (!isShown || isStill) Object.assign(mood.open, { value: isParted ? 1 : 0, speed: 0 })
      if (!isShown || !scene) return
      if (isStill) {
        scene.advance(0)
        canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100 })
      } else breeze(0.9)
      stage.wake()
    },
    breeze,
    gust: () => {
      if (prefersReducedMotion() || !scene) return
      breeze(0.9)
      scene.gust()
      stage.wake()
    }
  }
}

// ----- Les vignettes de la liste -----

// Graine d'une note : son petit ciel est toujours le même.
export function seedOf(id: string): number {
  let seed = 7
  for (let i = 0; i < id.length; i += 1) seed = (seed * 31 + id.charCodeAt(i)) % 997
  return seed
}

export interface NoteThumbnails {
  // Dessine le ciel dans ce canvas dès qu'il devient visible. host : ce dont
  // le survol l'anime.
  add: (canvas: HTMLCanvasElement, host: HTMLElement, hour: number, seed: number) => void
  remove: (canvas: HTMLCanvasElement) => void
}

interface Thumbnail {
  hour: number
  seed: number
  scene: NoteSky | null
  isVisible: boolean
}

export function setupThumbnails(root: HTMLElement): NoteThumbnails {
  const darkTheme = window.matchMedia('(prefers-color-scheme: dark)')
  const thumbnails = new Map<HTMLCanvasElement, Thumbnail>()
  let palette: NotePalette | null = null
  let hovered: HTMLCanvasElement | null = null

  const draw = (canvas: HTMLCanvasElement, thumbnail: Thumbnail): void => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    palette ??= readNotePalette(document.documentElement, darkTheme.matches)
    const scene = new NoteSky(canvas, {
      width,
      height,
      ratio: Math.min(2, window.devicePixelRatio),
      kind: 'thumbnail',
      seed: thumbnail.seed,
      palette,
      mood: calmMood(thumbnail.hour)
    })
    scene.advance(0)
    scene.draw()
    thumbnail.scene = scene
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const canvas = target as HTMLCanvasElement
        const thumbnail = thumbnails.get(canvas)
        if (!thumbnail) continue
        thumbnail.isVisible = isIntersecting
        if (isIntersecting && !thumbnail.scene) draw(canvas, thumbnail)
      }
    },
    { root, rootMargin: '200px' }
  )

  darkTheme.addEventListener('change', () => {
    palette = null
    for (const [canvas, thumbnail] of thumbnails) {
      thumbnail.scene = null
      if (thumbnail.isVisible) draw(canvas, thumbnail)
    }
  })

  const animate = (canvas: HTMLCanvasElement): void => {
    let last = performance.now()
    const tick = (now: number): void => {
      const scene = thumbnails.get(canvas)?.scene
      if (hovered !== canvas || !scene || document.hidden) return
      scene.advance(clamp((now - last) / 1000, 0, 0.05))
      last = now
      scene.draw()
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  return {
    add: (canvas, host, hour, seed) => {
      thumbnails.set(canvas, { hour, seed, scene: null, isVisible: false })
      observer.observe(canvas)
      host.addEventListener('pointerenter', () => {
        if (prefersReducedMotion() || !thumbnails.has(canvas)) return
        hovered = canvas
        animate(canvas)
      })
      host.addEventListener('pointerleave', () => {
        if (hovered === canvas) hovered = null
      })
    },
    remove: (canvas) => {
      observer.unobserve(canvas)
      thumbnails.delete(canvas)
    }
  }
}
