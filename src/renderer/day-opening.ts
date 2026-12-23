// Scène de l'accueil du matin (PLU-123) : un ciel, des nuages qui montent, une
// plume qui se pose sur l'un d'eux en semant des étoiles, la salutation lettre
// par lettre, puis tout s'écarte (dessins de sky.ts, place et mouvement dans
// styles/day-opening.css). Le main (src/main/day-opening.ts) pose cette page
// au-dessus de la fenêtre, dit quand commencer, et la détruit à la fin.
//
// Un clic ou la molette sur le ciel terminent la scène ; une touche aussi,
// mais elle arrive à la page ou à la palette, dessous : c'est le main qui le dit.

import type { DayOpeningScene } from '../shared/day-opening'
import type { FrameState } from '../shared/ipc'
import { isVertical } from '../shared/layout'
import {
  createCloud,
  createGust,
  createLogoFeather,
  createMoon,
  createStar,
  createSun,
  durationToken,
  prefersReducedMotion,
  setRhythm
} from './sky'
import { setupWindowControls } from './window-controls'

// Banc de nuages, du fond vers l'avant : milieu (part de la largeur), hauteur
// et taille (styles/day-opening.css). Chacun part du côté où il est.
const CLOUDS = [
  { x: 0.2, y: 1, size: 1.1, isFar: true },
  { x: 0.8, y: 0.8, size: 1.2, isFar: true },
  { x: 0.52, y: 0.5, size: 1, isFar: true },
  { x: 0.03, y: 0.7, size: 1.05, isFar: false },
  { x: 0.34, y: 0, size: 0.95, isFar: false },
  { x: 0.68, y: 0.1, size: 1, isFar: false },
  { x: 0.98, y: 0.6, size: 1.05, isFar: false }
] as const

// Étoiles de la nuit : autour du centre, où se lisent les mots.
const STARS = [
  [0.05, 0.3, 0.9],
  [0.1, 0.13, 0.6],
  [0.16, 0.46, 0.7],
  [0.21, 0.22, 1.1],
  [0.28, 0.08, 0.7],
  [0.3, 0.36, 0.5],
  [0.37, 0.17, 0.8],
  [0.45, 0.06, 0.6],
  [0.58, 0.1, 0.9],
  [0.66, 0.24, 0.6],
  [0.71, 0.4, 0.8],
  [0.73, 0.07, 0.6],
  [0.8, 0.46, 0.6],
  [0.9, 0.36, 1],
  [0.95, 0.12, 0.7],
  [0.96, 0.5, 0.6]
] as const

// Souffles : place, forme, et départ (en part de la durée d'un souffle).
const GUSTS = [
  { x: 0.14, y: 0.3, kind: 'curl', delay: 0 },
  { x: 0.76, y: 0.6, kind: 'plain', delay: 0.35 },
  { x: 0.2, y: 0.68, kind: 'curl', delay: 0.7 }
] as const

// Chute de la plume : balancements d'un côté à l'autre, de moins en moins
// larges, et images clés de la courbe.
const SWINGS = 1.75
const SWING_WIDTH = 0.9
const SWING_ANGLE = 26
const FALL_STEPS = 24
const TRAIL_STARS = 9

function box(className: string, ...children: Element[]): HTMLDivElement {
  const element = document.createElement('div')
  element.className = className
  element.append(...children)
  return element
}

function setVariables(element: HTMLElement, variables: Readonly<Record<string, number>>): void {
  for (const [name, value] of Object.entries(variables)) {
    element.style.setProperty(`--${name}`, String(value))
  }
}

function find(root: HTMLElement, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector)
  if (!element) throw new Error(`Élément ${selector} introuvable`)
  return element
}

// Où en est la plume pendant sa chute (progress de 0 à 1), par rapport à sa
// place sur le nuage : height, la hauteur d'où elle tombe, width, l'ampleur
// du balancement. Elle ralentit en arrivant, bien droite sur sa place.
function fallAt(
  progress: number,
  height: number,
  width: number
): { x: number; y: number; angle: number } {
  const left = 1 - progress
  const swing = progress * SWINGS * Math.PI * 2
  return {
    x: Math.sin(swing) * width * left,
    y: -height * left ** 1.35,
    angle: Math.cos(swing) * SWING_ANGLE * left
  }
}

function setupDayOpening(root: HTMLElement, scene: DayOpeningScene): void {
  const { dayOpening } = window.plume
  const sky = find(root, '.opening__sky')
  const clouds = find(root, '.opening__clouds')
  const landing = find(root, '.opening__landing')
  const greeting = find(root, '.opening__greeting')
  const phrase = find(root, '.opening__phrase')
  const effects = find(root, '.opening__effects')

  root.dataset['ciel'] = scene.mood

  // ----- Les dessins -----

  if (scene.mood === 'nuit') {
    const stars = STARS.map(([x, y, size], index) => {
      const star = createStar('is-twinkling')
      setRhythm(star, 0.8 + (index % 5) * 0.12, (index * 0.37) % 1)
      const place = box('opening__star', box('opening__star-enter', star))
      setVariables(place, { x, y, taille: size, retard: (index * 0.29) % 1 })
      return place
    })
    sky.append(box('opening__stars', ...stars))
  }
  sky.append(box('opening__orb', scene.mood === 'nuit' ? createMoon() : createSun()))

  clouds.append(
    ...CLOUDS.map(({ x, y, size, isFar }, index) => {
      const cloud = box(
        `opening__cloud ${isFar ? 'is-far' : ''}`,
        box('opening__cloud-leave', box('opening__cloud-rise', createCloud()))
      )
      setVariables(cloud, {
        x,
        y,
        taille: size,
        cote: x < 0.5 ? -1 : 1,
        retard: (index * 0.43) % 1
      })
      return cloud
    })
  )

  // Au départ, la plume quitte son nuage : elle est à côté de lui, pas dedans.
  const fall = box('opening__feather-fall', box('opening__feather-body', createLogoFeather().svg))
  const feather = box(
    'opening__feather',
    box('opening__feather-leave', box('opening__feather-fade', fall))
  )
  landing.append(
    box(
      'opening__landing-sink',
      box('opening__landing-leave', box('opening__landing-cloud', createCloud())),
      feather
    )
  )

  // Un lecteur d'écran lit la phrase, pas des lettres.
  greeting.setAttribute('aria-label', scene.greeting)
  const words = scene.greeting.split(' ')
  const letterCount = Math.max(1, scene.greeting.length - 1)
  let rank = 0
  words.forEach((word, index) => {
    if (index > 0) {
      greeting.append(' ')
      rank += 1
    }
    const letters = Array.from(word, (letter) => {
      const span = document.createElement('span')
      span.className = 'opening__letter'
      span.textContent = letter
      span.style.setProperty('--rang', (rank / letterCount).toFixed(3))
      rank += 1
      return span
    })
    const group = document.createElement('span')
    group.className = 'opening__word'
    group.setAttribute('aria-hidden', 'true')
    group.append(...letters)
    greeting.append(group)
  })
  phrase.textContent = scene.phrase

  // ----- La scène -----

  let state: 'waiting' | 'playing' | 'leaving' = 'waiting'
  let isQuick = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const after = (delay: number, action: () => void): void => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(action, delay)
  }

  // La plume tombe du haut de la fenêtre. Les étoiles qu'elle sème sont sur
  // son chemin, et s'allument à son passage.
  const dropFeather = (): void => {
    const rest = feather.getBoundingClientRect()
    const height = rest.bottom + rest.height * 0.3
    const width = rest.width * SWING_WIDTH
    const duration = durationToken('--duree-accueil-chute')
    fall.animate(
      Array.from({ length: FALL_STEPS + 1 }, (_, step) => {
        const { x, y, angle } = fallAt(step / FALL_STEPS, height, width)
        return {
          transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${angle.toFixed(1)}deg)`
        }
      }),
      { duration, fill: 'backwards' }
    )
    for (let index = 0; index < TRAIL_STARS; index += 1) {
      const progress = 0.18 + (index / TRAIL_STARS) * 0.74
      const { x, y } = fallAt(progress, height, width)
      const star = createStar(`opening__trail-star ${index % 2 === 0 ? 'is-accent' : 'is-joy'}`)
      star.style.setProperty('--taille', String(0.6 + ((index * 3) % 4) * 0.2))
      star.style.left = `${String(rest.left + rest.width / 2 + x + ((index % 3) - 1) * 14)}px`
      star.style.top = `${String(rest.top + rest.height / 2 + y)}px`
      effects.append(star)
      star.animate(
        [
          { opacity: 0, transform: 'scale(0.2)' },
          { opacity: 1, transform: 'scale(1) rotate(20deg)', offset: 0.3 },
          { opacity: 0, transform: 'translateY(16px) scale(0.3) rotate(60deg)' }
        ],
        { duration: durationToken('--duree-etoile'), delay: progress * duration }
      )
    }
  }

  const start = (isLate: boolean): void => {
    if (state !== 'waiting') return
    state = 'playing'
    root.classList.toggle('is-late', isLate)
    root.classList.add('is-playing')
    if (!prefersReducedMotion()) {
      effects.append(
        ...GUSTS.map(({ x, y, kind, delay }) => {
          const gust = box('opening__gust', createGust(kind))
          setVariables(gust, { x, y, retard: delay })
          return gust
        })
      )
      dropFeather()
    }
    after(durationToken('--duree-accueil'), () => {
      leave(false)
    })
  }

  // quick : un clic, la molette ou une touche. Déjà en train de partir, la
  // scène accélère d'où elle en est.
  const leave = (quick: boolean): void => {
    if (state === 'waiting' || (state === 'leaving' && (isQuick || !quick))) return
    const slow = durationToken('--duree-accueil-sortie')
    const fast = durationToken('--duree-long-sortie')
    if (state === 'playing') {
      root.classList.toggle('is-quick', quick)
      root.classList.add('is-leaving')
    } else {
      for (const animation of root.getAnimations({ subtree: true })) {
        animation.updatePlaybackRate(slow / fast)
      }
    }
    state = 'leaving'
    isQuick = quick
    dayOpening.leaving(quick)
    after(quick ? fast : slow, dayOpening.done)
  }

  dayOpening.onRequest((request) => {
    if (request.type === 'start') start(request.isLate)
    else leave(true)
  })
  root.addEventListener('pointerdown', (event) => {
    const isControl = event.target instanceof Element && event.target.closest('.window-controls')
    if (!isControl) leave(true)
  })
  root.addEventListener('wheel', () => {
    leave(true)
  })
}

// Les contrôles de la fenêtre sont là où la barre les a (styles de
// window-controls.css, attributs de bar-layout.ts).
function applyFrame({ bar }: FrameState): void {
  const { dataset } = document.documentElement
  dataset['position'] = bar.position
  dataset['orientation'] = isVertical(bar.position) ? 'vertical' : 'horizontal'
  document.documentElement.toggleAttribute('data-docked', bar.isDocked)
}

async function prepare(): Promise<void> {
  const { dayOpening, frame } = window.plume
  const root = document.querySelector<HTMLElement>('#opening')
  if (!root) throw new Error('Élément #opening introuvable')
  setupWindowControls(root)
  frame.onStateChange(applyFrame)
  const [scene, state] = await Promise.all([dayOpening.getScene(), frame.getState()])
  applyFrame(state)
  setupDayOpening(root, scene)
  // La police des titres et la mise en page d'abord : rien ne bouge une fois
  // la scène commencée.
  const { fontSize, fontFamily } = getComputedStyle(find(root, '.opening__greeting'))
  await document.fonts.load(`${fontSize} ${fontFamily}`, scene.greeting)
  root.getBoundingClientRect()
  dayOpening.ready()
}

void prepare()
