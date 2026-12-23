// Accueil du matin (PLU-123) : la page du ciel qui couvre la fenêtre à la
// première ouverture du jour. La scène est dessinée dans un canvas
// (day-opening-scene.ts) ; la salutation et la phrase restent du texte, posé
// dessus et porté par le même vent. Le main (src/main/day-opening.ts) pose
// cette page au-dessus de la fenêtre, dit quand commencer, et la détruit à la
// fin.
//
// Un clic ou la molette sur le ciel terminent la scène ; une touche aussi,
// mais elle arrive à la page ou à la palette, dessous : c'est le main qui le dit.

import type { DayOpeningScene } from '../shared/day-opening'
import type { FrameState } from '../shared/ipc'
import { isVertical } from '../shared/layout'
import { clamp } from './day-opening-math'
import { readPalette } from './day-opening-palette'
import { createScene, TIMES, type OpeningScene } from './day-opening-scene'
import { durationToken, prefersReducedMotion } from './sky'
import { setupWindowControls } from './window-controls'

// Écran très dense : au-delà, plus de pixels ne se verraient pas.
const MAX_RATIO = 2
// Image la plus longue prise en compte (ordinateur chargé un instant) : au-delà,
// la scène prend un peu de retard plutôt que de sauter. Terminée par un clic ou
// une touche, elle part à l'heure, quitte à sauter.
const MAX_FRAME_S = 0.05
const MAX_QUICK_FRAME_S = 0.3
// Écran très rapide (240 Hz et plus) : une image sur deux ou trois suffit. La
// scène avance 120 fois par seconde : dessiner plus souvent répéterait la même
// image, pendant que les onglets se chargent dessous.
const MIN_FRAME_MS = 6
// Mouvements réduits : l'instant montré, tout est posé.
const STILL_TIME_S = 4.6

function find(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector)
  if (!element) throw new Error(`Élément ${selector} introuvable`)
  return element
}

// Écrit la salutation, une lettre par élément. index : rang de la lettre, les
// espaces comptées. Un lecteur d'écran lit la phrase, pas des lettres.
function writeGreeting(
  greeting: HTMLElement,
  text: string
): { element: HTMLElement; index: number }[] {
  greeting.setAttribute('aria-label', text)
  const letters: { element: HTMLElement; index: number }[] = []
  let index = 0
  text.split(' ').forEach((word, rank) => {
    if (rank > 0) {
      greeting.append(' ')
      index += 1
    }
    const group = document.createElement('span')
    group.className = 'opening__word'
    group.setAttribute('aria-hidden', 'true')
    for (const letter of word) {
      const element = document.createElement('span')
      element.className = 'opening__letter'
      element.textContent = letter
      group.append(element)
      letters.push({ element, index })
      index += 1
    }
    greeting.append(group)
  })
  return letters
}

function setupDayOpening(root: HTMLElement, { mood, greeting, phrase }: DayOpeningScene): void {
  const { dayOpening } = window.plume
  const canvas = root.querySelector<HTMLCanvasElement>('.opening__canvas')
  if (!canvas) throw new Error('Canvas de la scène introuvable')
  const phraseText = find(root, '.opening__phrase')
  const letters = writeGreeting(find(root, '.opening__greeting'), greeting)
  const letterCount = Array.from(greeting).length
  phraseText.textContent = phrase

  root.dataset['ciel'] = mood
  const palette = readPalette(root, mood === 'nuit')
  const isStill = prefersReducedMotion()

  const build = (leaveAt?: number): OpeningScene => {
    const { clientWidth: width, clientHeight: height } = root
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio)
    const scene = createScene(canvas, { palette, width, height, ratio, leaveAt, isStill })
    root.style.setProperty('--echelle', scene.k.toFixed(4))
    root.style.setProperty('--nid', `${scene.nestY.toFixed(1)}px`)
    return scene
  }

  // Les lettres sont portées par le même vent : chacune arrive quand il passe
  // sur elle, et la bourrasque du départ les emporte l'une après l'autre.
  const paint = (): void => {
    scene.draw()
    const { time, leaving } = scene
    for (const { element, index } of letters) {
      const rank = index / letterCount
      const age = time - TIMES.words - 0.62 * rank
      const left = (1 - clamp(age / 0.85)) ** 3
      const swing = Math.exp(-3.6 * Math.max(0, age)) * Math.sin(Math.max(0, age) * 8.5)
      const lift = scene.windAt(root.clientWidth * (0.3 + 0.4 * rank), time) * -2.2
      const gone = clamp((leaving - 0.012 * index) / 0.42) ** 2
      const x = -26 * left + 90 * gone
      const y = 16 * left - 7 * swing + lift * (1 - left) - 46 * gone
      const angle = -13 * left + 5 * swing + 14 * gone
      element.style.opacity = (clamp(age / 0.34) * (1 - gone)).toFixed(3)
      element.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${angle.toFixed(2)}deg)`
    }
    const shown = clamp((time - TIMES.words - 0.75) / 0.8)
    phraseText.style.opacity = (shown * (1 - clamp(leaving / 0.3))).toFixed(3)
    phraseText.style.transform = `translateY(${(10 * (1 - shown) ** 3).toFixed(2)}px)`
  }

  let scene = build()
  if (isStill) scene.advance(STILL_TIME_S)
  // Première image avant l'affichage : la scène commence sans attendre.
  paint()

  // Fenêtre redimensionnée : la scène est refaite à la nouvelle taille et
  // rejointe au même instant, sans recommencer. Le canvas se vide en changeant
  // de taille : il est redessiné aussitôt.
  let size = `${String(canvas.width)} ${String(canvas.height)}`
  new ResizeObserver(() => {
    const { time, leaveAt } = scene
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio)
    const next = [root.clientWidth, root.clientHeight].map((side) => Math.round(side * ratio))
    if (next.join(' ') === size || next.includes(0)) return
    size = next.join(' ')
    scene = build(leaveAt)
    scene.advance(time - scene.time)
    paint()
  }).observe(root)

  // ----- Le déroulé -----

  let state: 'waiting' | 'playing' | 'leaving' = 'waiting'
  let isQuick = false
  // Vitesse de la scène : elle accélère quand on la termine.
  let pace = 1
  let last = 0
  // Mouvements réduits : pas de boucle, deux fondus (styles/day-opening.css).
  let timer: ReturnType<typeof setTimeout> | null = null

  // Seule boucle de la page : elle s'arrête avec la scène. Fenêtre réduite, le
  // main détruit la page.
  const tick = (now: number): void => {
    if (now - last < MIN_FRAME_MS) {
      requestAnimationFrame(tick)
      return
    }
    const elapsed = last
      ? Math.min(isQuick ? MAX_QUICK_FRAME_S : MAX_FRAME_S, (now - last) / 1000)
      : 0
    last = now
    scene.advance(elapsed * pace)
    paint()
    if (state === 'playing' && scene.leaving > 0) leave(false)
    if (scene.isDone) dayOpening.done()
    else requestAnimationFrame(tick)
  }

  const after = (delay: number, action: () => void): void => {
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(action, delay)
  }

  const start = (isLate: boolean): void => {
    if (state !== 'waiting') return
    state = 'playing'
    root.classList.toggle('is-late', isLate)
    root.classList.add('is-playing')
    if (!isStill) {
      requestAnimationFrame(tick)
      return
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
    state = 'leaving'
    isQuick = quick
    root.classList.toggle('is-quick', quick)
    root.classList.add('is-leaving')
    if (isStill) {
      after(quick ? fast : slow, dayOpening.done)
    } else {
      scene.leave()
      if (quick) pace = slow / fast
    }
    dayOpening.leaving(quick)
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
  const root = find(document, '#opening')
  setupWindowControls(root)
  frame.onStateChange(applyFrame)
  const [scene, state] = await Promise.all([dayOpening.getScene(), frame.getState()])
  applyFrame(state)
  // Prête avant même sa première image : le fond de la vue a déjà la couleur du
  // ciel, et ce qui suit se fait d'une traite, avant que le main ne réponde.
  // Mouvements réduits : tout se voit d'emblée, la police des titres d'abord.
  const isStill = prefersReducedMotion()
  if (!isStill) dayOpening.ready()
  setupDayOpening(root, scene)
  const { fontSize, fontFamily } = getComputedStyle(find(root, '.opening__greeting'))
  await document.fonts.load(`${fontSize} ${fontFamily}`, scene.greeting)
  if (isStill) dayOpening.ready()
}

void prepare()
