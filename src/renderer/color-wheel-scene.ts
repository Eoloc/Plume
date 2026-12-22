// Cercle de couleurs (PLU-118), partie dessin : le disque, les couleurs prêtes
// qui flottent dessus, la pastille qu'on déplace, leurs yeux et les étoiles.
//
// Deux canvas superposés. Le disque est dessiné une fois, puis gardé (il ne
// change qu'avec le thème et la taille). Tout ce qui bouge est redessiné à
// chaque image sur le second, transparent : rien ne passe par la mise en page
// de la fenêtre, et une image coûte moins d'une milliseconde. La boucle ne
// tourne que cercle ouvert.
//
// Mouvements réduits (prefers-reduced-motion) : pas de boucle. Les pastilles
// et leurs yeux sont fixes, sans étoiles ; une image est dessinée à chaque
// changement de couleur.

import {
  tintOf,
  wheelPlace,
  wheelRgb,
  type CustomColor,
  type TintColor
} from '../shared/custom-color'
import type { Point } from '../shared/motion-origin'
import { SPACE_COLOR_IDS } from '../shared/space-colors'
import {
  clampToDisc,
  colorToPoint,
  freeSide,
  HANDLE_RADIUS,
  PELLET_RADIUS,
  pointToColor,
  snapIndex,
  spreadPoints,
  stepAside,
  stepSpring,
  WHEEL_RADIUS,
  type Spring,
  type SpringShape
} from './color-wheel-math'

// Le canvas du dessus dépasse du disque : la pastille et les étoiles peuvent
// en déborder. Même marge que --wheel-overflow (tokens.css), pour un disque
// de rayon WHEEL_RADIUS.
const OVERFLOW = 32

// Ressorts : la pastille suit le pointeur sans saccade ni rebond, les autres
// s'écartent plus mollement ; la taille rebondit quand on la lâche.
const FOLLOW: SpringShape = { stiffness: 620, damping: 44 }
const DRIFT: SpringShape = { stiffness: 170, damping: 19 }
const BOUNCE: SpringShape = { stiffness: 420, damping: 15 }
const GRABBED_SCALE = 1.16

// Flottement au repos : amplitude (dans le repère du disque), respiration.
const FLOAT = 1.7
const BREATH = 0.035

// Yeux : part du rayon de la pastille.
const EYE_GAP = 0.36
const EYE_RADIUS = 0.3
const PUPIL = 0.58
// Un clignement toutes les 3 à 7 s, chacune à son rythme.
const BLINK_MIN_MS = 3000
const BLINK_SPREAD_MS = 4000

// Étoiles : une tous les STAR_STEP parcourus, jamais plus de MAX_STARS.
const MAX_STARS = 60
const STAR_STEP = 6
const BURST_STARS = 16

// Image la plus longue prise en compte (fenêtre figée un instant) : 50 ms.
const MAX_FRAME_S = 0.05

type Rgb = readonly [number, number, number]

interface Character {
  // Place au repos ; x et y y ramènent. side : de quel côté s'écarter.
  home: Point
  side: Point
  x: Spring
  y: Spring
  scale: Spring
  color: string
  // Pastille foncée : ses yeux rieurs sont clairs.
  isDeep: boolean
  // Direction du regard, de -1 à 1.
  gaze: Point
  // Yeux écarquillés (0 à 1) ou plissés de plaisir (0 à 1).
  wide: number
  squint: number
  // Yeux rieurs jusqu'à cet instant.
  happyUntil: number
  blinkAt: number
  // Décalage de son flottement.
  phase: number
}

interface Star {
  x: number
  y: number
  speedX: number
  speedY: number
  angle: number
  spin: number
  size: number
  age: number
  life: number
  color: Rgb
}

// Jetons lus à l'ouverture et au changement de thème.
interface Style {
  eye: string
  eyeEdge: string
  pupil: string
  ring: string
  ringShadow: string
  starLife: number
  blink: number
  joy: number
  dim: number
}

function readStyle(): Style {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string): string => style.getPropertyValue(name).trim()
  const number = (name: string): number => parseFloat(value(name)) || 0
  return {
    eye: value('--color-wheel-eye'),
    eyeEdge: value('--color-wheel-eye-edge'),
    pupil: value('--color-wheel-pupil'),
    ring: value('--color-wheel-ring'),
    ringShadow: value('--color-wheel-ring-shadow'),
    starLife: number('--duree-etoile'),
    blink: number('--duree-court'),
    joy: number('--duree-joie'),
    dim: number('--wheel-dim')
  }
}

function css([red, green, blue]: Rgb, alpha = 1): string {
  const channel = (value: number): string => String(Math.round(value * 255))
  return `rgb(${channel(red)} ${channel(green)} ${channel(blue)} / ${String(alpha)})`
}

function mix(from: Rgb, to: number, part: number): Rgb {
  const channel = (value: number): number => value + (to - value) * part
  return [channel(from[0]), channel(from[1]), channel(from[2])]
}

function isDeepColor(hex: string): boolean {
  const channel = (start: number): number => parseInt(hex.slice(start, start + 2), 16)
  return 0.299 * channel(1) + 0.587 * channel(3) + 0.114 * channel(5) < 130
}

function createCharacter(home: Point, color: string, now: number): Character {
  return {
    home,
    side: { x: 0, y: 1 },
    x: { value: home.x, velocity: 0 },
    y: { value: home.y, velocity: 0 },
    scale: { value: 1, velocity: 0 },
    color,
    isDeep: isDeepColor(color),
    gaze: { x: 0, y: 0 },
    wide: 0,
    squint: 0,
    happyUntil: 0,
    blinkAt: now + BLINK_MIN_MS * Math.random() + BLINK_SPREAD_MS * Math.random(),
    phase: Math.random() * Math.PI * 2
  }
}

export interface WheelScene {
  // Le cercle s'ouvre sur cette couleur, et la boucle démarre ; il se ferme.
  open: (color: TintColor) => void
  close: () => void
  // Prend la pastille (le point est mesuré depuis le centre du disque, en
  // pixels de la page), la déplace, la lâche. Renvoient sa couleur ; lâchée
  // tout près d'une couleur prête, c'est celle-ci.
  drag: (point: Point) => CustomColor
  release: () => TintColor
  // La pastille va d'elle-même sur cette couleur (clavier, couleur récente).
  moveTo: (color: TintColor) => void
  // Le pointeur est là : les pastilles le regardent. null : il est parti.
  lookAt: (point: Point | null) => void
}

export function createWheelScene(disc: HTMLCanvasElement, live: HTMLCanvasElement): WheelScene {
  const context = live.getContext('2d')
  const discContext = disc.getContext('2d')
  if (!context || !discContext) throw new Error('Canvas du cercle de couleurs indisponible')

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const homes = spreadPoints(SPACE_COLOR_IDS.map((id) => colorToPoint(wheelPlace(id))))
  const pellets = homes.map((home, index) => {
    const id = SPACE_COLOR_IDS[index]
    const swatch = id ? tintOf(id).swatch : ''
    return { ...createCharacter(home, swatch, performance.now()), side: freeSide(home, homes) }
  })
  const handle = createCharacter({ x: 0, y: 0 }, '#ffffff', performance.now())
  let color: TintColor = 'gray'
  let style = readStyle()
  let stars: Star[] = []
  let isOpen = false
  let isDragging = false
  let pointer: Point | null = null
  // Distance parcourue depuis la dernière étoile.
  let travelled = 0
  let frame = 0
  let lastTime = 0
  // Ce que montre le disque dessiné : taille et thème.
  let discKey = ''

  // Pixels de la page pour une unité du repère du disque.
  const zoom = (): number => disc.clientWidth / (2 * WHEEL_RADIUS)

  // Le disque, pixel par pixel : l'angle donne la teinte, la distance au
  // centre l'intensité. Son bord est adouci sur un pixel.
  const drawDisc = (): void => {
    const size = Math.round(disc.clientWidth * devicePixelRatio)
    const key = `${String(size)}/${String(style.dim)}`
    if (size === 0 || key === discKey) return
    discKey = key
    disc.width = size
    disc.height = size
    const image = discContext.createImageData(size, size)
    const radius = size / 2
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - radius
        const dy = y + 0.5 - radius
        const distance = Math.sqrt(dx * dx + dy * dy)
        const coverage = Math.min(1, radius - distance + 0.5)
        if (coverage <= 0) continue
        const hue = (Math.atan2(dx, -dy) * 180) / Math.PI
        const [red, green, blue] = wheelRgb(hue, Math.min(1, distance / radius), style.dim)
        const offset = (y * size + x) * 4
        image.data[offset] = red * 255
        image.data[offset + 1] = green * 255
        image.data[offset + 2] = blue * 255
        image.data[offset + 3] = coverage * 255
      }
    }
    discContext.putImageData(image, 0, 0)
  }

  // ——— Étoiles

  const addStar = (x: number, y: number, speed: number, direction: number): void => {
    if (stars.length >= MAX_STARS) stars.shift()
    const { hue, intensity } = pointToColor({ x, y })
    stars.push({
      x,
      y,
      speedX: Math.cos(direction) * speed,
      speedY: Math.sin(direction) * speed,
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 5,
      size: 4.5 + Math.random() * 6,
      age: 0,
      life: style.starLife * (0.6 + Math.random() * 0.4),
      color: wheelRgb(hue, intensity)
    })
  }

  // Traînée : une étoile s'échappe du bord de la pastille à chaque pas.
  const leaveTrail = (distance: number): void => {
    travelled += distance
    while (travelled >= STAR_STEP) {
      travelled -= STAR_STEP
      const angle = Math.random() * Math.PI * 2
      const reach = HANDLE_RADIUS * (0.7 + Math.random() * 0.5)
      addStar(
        handle.x.value + Math.cos(angle) * reach,
        handle.y.value + Math.sin(angle) * reach,
        10 + Math.random() * 24,
        angle
      )
    }
  }

  const burst = ({ x, y }: Point): void => {
    for (let index = 0; index < BURST_STARS; index++) {
      const angle = ((index + Math.random() * 0.6) / BURST_STARS) * Math.PI * 2
      addStar(
        x + Math.cos(angle) * HANDLE_RADIUS,
        y + Math.sin(angle) * HANDLE_RADIUS,
        55 + Math.random() * 55,
        angle
      )
    }
  }

  const drawStar = (star: Star): void => {
    const progress = star.age / star.life
    // Elle éclot vite, scintille, puis s'éteint.
    const twinkle = 0.82 + 0.18 * Math.sin(star.age / 45 + star.angle)
    const size = star.size * Math.min(1, progress * 6) * (1 - progress ** 3) * twinkle
    if (size <= 0) return
    context.save()
    context.translate(star.x, star.y)
    context.rotate(star.angle)
    context.beginPath()
    for (let branch = 0; branch < 4; branch++) {
      const angle = (branch * Math.PI) / 2
      const next = angle + Math.PI / 2
      if (branch === 0) context.moveTo(size, 0)
      context.quadraticCurveTo(0, 0, Math.cos(next) * size, Math.sin(next) * size)
    }
    context.closePath()
    // Claire, cernée d'un ton plus soutenu de la couleur survolée : elle se
    // détache du disque, qui a cette même couleur.
    context.globalAlpha = 1 - progress ** 2
    context.lineWidth = 2
    context.lineJoin = 'round'
    context.strokeStyle = css(mix(star.color, 0, 0.38), 0.75)
    context.stroke()
    context.fillStyle = css(mix(star.color, 1, 0.88))
    context.fill()
    context.restore()
  }

  // ——— Pastilles

  const isBlinking = (character: Character, now: number): number => {
    const elapsed = now - character.blinkAt
    if (elapsed < 0) return 0
    if (elapsed >= style.blink) {
      character.blinkAt = now + BLINK_MIN_MS + Math.random() * BLINK_SPREAD_MS
      return 0
    }
    return Math.sin((elapsed / style.blink) * Math.PI)
  }

  const drawEyes = (character: Character, radius: number, now: number): void => {
    const { gaze, wide, squint } = character
    const eye = radius * EYE_RADIUS * (1 + 0.22 * wide)
    const y = -radius * 0.06
    if (now < character.happyUntil) {
      // Yeux rieurs : ^ ^
      context.lineWidth = Math.max(1.1, radius * 0.13)
      context.lineCap = 'round'
      context.strokeStyle = character.isDeep ? style.eye : style.pupil
      for (const side of [-1, 1]) {
        context.beginPath()
        context.arc(
          side * radius * EYE_GAP,
          y + eye * 0.5,
          eye * 0.82,
          Math.PI * 1.12,
          Math.PI * 1.88
        )
        context.stroke()
      }
      return
    }
    const blink = reducedMotion.matches ? 0 : isBlinking(character, now)
    const open = Math.max(0.08, (1 - 0.5 * squint) * (1 - blink))
    for (const side of [-1, 1]) {
      const x = side * radius * EYE_GAP
      context.save()
      context.beginPath()
      context.ellipse(x, y, eye, eye * open, 0, 0, Math.PI * 2)
      context.lineWidth = 0.9
      context.strokeStyle = style.eyeEdge
      context.stroke()
      context.fillStyle = style.eye
      context.fill()
      context.clip()
      // La pupille reste dans l'œil, tournée vers ce qu'il regarde.
      const pupil = eye * PUPIL * (1 - 0.15 * wide)
      const reach = eye - pupil
      const pupilX = x + gaze.x * reach
      const pupilY = y + gaze.y * reach * open
      context.beginPath()
      context.arc(pupilX, pupilY, pupil, 0, Math.PI * 2)
      context.fillStyle = style.pupil
      context.fill()
      // Un reflet : le regard s'éclaire.
      context.beginPath()
      context.arc(pupilX - pupil * 0.3, pupilY - pupil * 0.35, pupil * 0.32, 0, Math.PI * 2)
      context.fillStyle = style.eye
      context.fill()
      context.restore()
    }
  }

  const drawPellet = (pellet: Character, now: number): void => {
    const still = reducedMotion.matches
    const time = now / 1000
    const breath = still ? 0 : Math.sin(time * 1.6 + pellet.phase) * BREATH
    const radius = PELLET_RADIUS * (pellet.scale.value + breath)
    const x = pellet.x.value + (still ? 0 : Math.sin(time * 0.7 + pellet.phase) * FLOAT)
    const y = pellet.y.value + (still ? 0 : Math.cos(time * 0.9 + pellet.phase * 2) * FLOAT)
    context.save()
    context.translate(x, y)
    context.beginPath()
    context.arc(0, 1.2, radius + 1.4, 0, Math.PI * 2)
    context.fillStyle = style.ringShadow
    context.fill()
    context.beginPath()
    context.arc(0, 0, radius, 0, Math.PI * 2)
    context.fillStyle = pellet.color
    context.fill()
    context.lineWidth = 1.2
    context.strokeStyle = style.ring
    context.stroke()
    drawEyes(pellet, radius, now)
    context.restore()
  }

  const drawHandle = (now: number): void => {
    const radius = HANDLE_RADIUS * handle.scale.value
    context.save()
    context.translate(handle.x.value, handle.y.value)
    // Ombre douce, plus basse quand on la soulève.
    const lift = 2 + (handle.scale.value - 1) * 18
    const shadow = context.createRadialGradient(0, lift, radius * 0.7, 0, lift, radius * 1.45)
    shadow.addColorStop(0, style.ringShadow)
    shadow.addColorStop(1, 'transparent')
    context.fillStyle = shadow
    context.beginPath()
    context.arc(0, lift, radius * 1.45, 0, Math.PI * 2)
    context.fill()
    // Le corps s'étire un peu dans le sens de sa course ; pas les yeux.
    const speed = Math.hypot(handle.x.velocity, handle.y.velocity)
    const stretch = reducedMotion.matches ? 0 : Math.min(0.1, speed / 9000)
    context.save()
    context.rotate(Math.atan2(handle.y.velocity, handle.x.velocity))
    context.scale(1 + stretch, 1 - stretch)
    context.beginPath()
    context.arc(0, 0, radius, 0, Math.PI * 2)
    context.fillStyle = style.ring
    context.fill()
    context.beginPath()
    context.arc(0, 0, radius - 3, 0, Math.PI * 2)
    context.fillStyle = handle.color
    context.fill()
    context.restore()
    drawEyes(handle, radius - 2, now)
    context.restore()
  }

  // Le regard va doucement vers un point ; tout près, les yeux sont au centre.
  const turnGaze = (character: Character, target: Point, part: number): void => {
    const x = target.x - character.x.value
    const y = target.y - character.y.value
    const reach = Math.max(HANDLE_RADIUS, Math.hypot(x, y))
    character.gaze.x += (x / reach - character.gaze.x) * part
    character.gaze.y += (y / reach - character.gaze.y) * part
  }

  const ease = (value: number, target: number, part: number): number =>
    value + (target - value) * part

  const advance = (now: number, seconds: number): void => {
    const beforeX = handle.x.value
    const beforeY = handle.y.value
    stepSpring(handle.x, handle.home.x, FOLLOW, seconds)
    stepSpring(handle.y, handle.home.y, FOLLOW, seconds)
    stepSpring(handle.scale, isDragging ? GRABBED_SCALE : 1, BOUNCE, seconds)
    if (isDragging) leaveTrail(Math.hypot(handle.x.value - beforeX, handle.y.value - beforeY))

    // Même douceur à 60 ou à 144 images par seconde.
    const quick = 1 - Math.exp(-14 * seconds)
    const place = { x: handle.x.value, y: handle.y.value }
    const looked = isDragging ? place : (pointer ?? place)
    handle.squint = ease(handle.squint, isDragging ? 1 : 0, quick)
    turnGaze(handle, isDragging ? handle.home : (pointer ?? place), quick)
    pellets.forEach((pellet) => {
      const aside = stepAside(pellet.home, place, pellet.side)
      const isPushed = aside !== pellet.home
      stepSpring(pellet.x, aside.x, DRIFT, seconds)
      stepSpring(pellet.y, aside.y, DRIFT, seconds)
      pellet.wide = ease(pellet.wide, isPushed && isDragging ? 1 : 0, quick)
      turnGaze(pellet, looked, quick)
    })

    for (const star of stars) {
      star.age += seconds * 1000
      star.x += star.speedX * seconds
      star.y += star.speedY * seconds
      star.speedX *= 1 - 2.2 * seconds
      star.speedY *= 1 - 2.2 * seconds
      star.angle += star.spin * seconds
    }
    stars = stars.filter((star) => star.age < star.life)
    lastTime = now
  }

  const draw = (now: number): void => {
    const scale = zoom()
    const extent = WHEEL_RADIUS + OVERFLOW
    const size = Math.round(2 * extent * scale * devicePixelRatio)
    if (live.width !== size) {
      live.width = size
      live.height = size
    }
    const pixels = size / (2 * extent)
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, size, size)
    context.setTransform(pixels, 0, 0, pixels, size / 2, size / 2)
    for (const pellet of pellets) drawPellet(pellet, now)
    for (const star of stars) drawStar(star)
    drawHandle(now)
  }

  // Sans boucle (mouvements réduits) : tout est aussitôt à sa place. Les
  // couleurs prêtes ne bougent pas ; la pastille passe par-dessus.
  const settle = (): void => {
    stars = []
    for (const character of [handle, ...pellets]) {
      character.x = { value: character.home.x, velocity: 0 }
      character.y = { value: character.home.y, velocity: 0 }
      character.scale = { value: 1, velocity: 0 }
      character.gaze = { x: 0, y: 0 }
      character.wide = 0
      character.squint = 0
      character.happyUntil = 0
    }
  }

  const loop = (now: number): void => {
    frame = requestAnimationFrame(loop)
    advance(now, Math.min(MAX_FRAME_S, Math.max(0, now - lastTime) / 1000))
    draw(now)
  }

  // Après un changement : une image tout de suite en mouvements réduits ;
  // sinon, la boucle s'en charge.
  const refresh = (): void => {
    if (!isOpen) return
    if (!reducedMotion.matches) {
      if (frame !== 0) return
      lastTime = performance.now()
      frame = requestAnimationFrame(loop)
      return
    }
    cancelAnimationFrame(frame)
    frame = 0
    settle()
    draw(performance.now())
  }

  // La pastille prend cette couleur et va à sa place.
  const paint = (next: TintColor, home: Point): void => {
    color = next
    handle.home = home
    handle.color = tintOf(next).swatch
    handle.isDeep = isDeepColor(handle.color)
    refresh()
  }

  const homeOf = (next: TintColor): Point => {
    const home = typeof next === 'string' ? homes[SPACE_COLOR_IDS.indexOf(next)] : undefined
    return home ?? colorToPoint(wheelPlace(next))
  }

  // Thème, taille ou réglage de Windows changés, cercle ouvert.
  const onEnvironmentChange = (): void => {
    if (!isOpen) return
    style = readStyle()
    drawDisc()
    refresh()
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onEnvironmentChange)
  reducedMotion.addEventListener('change', onEnvironmentChange)
  new ResizeObserver(onEnvironmentChange).observe(disc)

  return {
    open: (next) => {
      isOpen = true
      isDragging = false
      pointer = null
      style = readStyle()
      drawDisc()
      handle.home = homeOf(next)
      settle()
      // Les voisines de la pastille se sont déjà écartées.
      if (!reducedMotion.matches) {
        for (const pellet of pellets) {
          const aside = stepAside(pellet.home, handle.home, pellet.side)
          pellet.x.value = aside.x
          pellet.y.value = aside.y
        }
      }
      paint(next, handle.home)
    },
    close: () => {
      isOpen = false
      cancelAnimationFrame(frame)
      frame = 0
    },
    drag: (point) => {
      const scale = zoom() || 1
      const place = clampToDisc({ x: point.x / scale, y: point.y / scale })
      if (!isDragging) {
        travelled = 0
        handle.happyUntil = 0
      }
      isDragging = true
      const next = pointToColor(place)
      paint(next, place)
      return next
    },
    release: () => {
      if (!isDragging) return color
      isDragging = false
      const index = snapIndex(handle.home, homes)
      const id = SPACE_COLOR_IDS[index]
      const home = homes[index]
      const pellet = pellets[index]
      if (!id || !home || !pellet) {
        refresh()
        return color
      }
      if (!reducedMotion.matches) {
        const until = performance.now() + style.joy
        handle.happyUntil = until
        pellet.happyUntil = until
        burst(home)
      }
      paint(id, home)
      return id
    },
    moveTo: (next) => {
      paint(next, homeOf(next))
    },
    lookAt: (point) => {
      const scale = zoom() || 1
      pointer = point && { x: point.x / scale, y: point.y / scale }
    }
  }
}
