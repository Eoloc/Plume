// Le ciel d'un écran qui reste affiché (PLU-125) : l'accueil (welcome.ts), les
// pages d'erreur (error-page.ts) et Notes (notes-sky.ts, PLU-131). Ce module fait vivre leur scène dans son
// canvas : une seule boucle, qui ne tourne que si quelqu'un la regarde.
// - Écran caché, fenêtre réduite ou couverte par l'accueil du matin : arrêtée.
// - Fenêtre en arrière-plan : arrêtée aussi, une fois la plume arrivée (sinon
//   elle resterait suspendue en l'air).
// - Scène lente (entre deux brises) : 30 images par seconde.
// Autre taille ou autre thème : la scène est refaite, puis reprend où elle en
// était.

import type { WindowControlsApi, WindowState } from '../shared/ipc'
import type { TextBox } from './day-opening-cloud.ts'
import { prefersReducedMotion } from './sky.ts'

// Écran très dense : au-delà, plus de pixels ne se verraient pas.
const MAX_RATIO = 2
// Image la plus longue prise en compte : au-delà, la scène prend un peu de
// retard plutôt que de sauter.
const MAX_FRAME_S = 0.05
// Pause depuis le début d'une image, avant de demander la suivante à l'écran :
// 60 images par seconde (moins de 100 sur un écran de 360 Hz), puis 30 environ.
// Un minuteur, pas des images sautées : le navigateur se repose entre-temps.
const PAUSE_MS = 12
const QUIET_PAUSE_MS = 28

// Place d'une carte pour son décor : tout, seulement les nuages du bas (petite
// carte), ou rien.
export type CardSpace = 'full' | 'small' | 'none'

export function cardSpace(width: number, height: number): CardSpace {
  if (width < 320 || height < 320) return 'none'
  return width < 480 || height < 420 ? 'small' : 'full'
}

// Place d'un élément dans son écran, sans compter l'animation qui l'amène.
// offsetTop part de l'ancêtre positionné le plus proche, et un ancêtre en pleine
// animation en devient un : on remonte jusqu'à l'écran.
export function textBox(element: HTMLElement, screen: HTMLElement): TextBox {
  let left = 0
  let top = 0
  let current: Element | null = element
  while (current instanceof HTMLElement && current !== screen) {
    left += current.offsetLeft
    top += current.offsetTop
    current = current.offsetParent
  }
  return { left, top, right: left + element.offsetWidth, bottom: top + element.offsetHeight }
}

export interface StageScene {
  readonly time: number
  readonly isQuiet: boolean
  // Plus rien ne bouge.
  readonly isOver?: boolean
  // Un mouvement en cours, à finir même en arrière-plan.
  readonly isMoving?: boolean
  advance: (seconds: number) => void
  draw: () => void
}

// Ce que la scène doit savoir de l'écran, en plus de sa propre mise en page.
export interface StageView {
  ratio: number
  isNight: boolean
  isStill: boolean
  // Instant où reprendre, 0 pour commencer.
  time: number
}

export interface StageOptions<Layout> {
  canvas: HTMLCanvasElement
  // Éléments dont la taille change la mise en page.
  watched: readonly Element[]
  // Mise en page de l'écran, null s'il n'a pas de décor (carte trop petite).
  measure: (isNight: boolean) => Layout | null
  build: (layout: Layout, view: StageView) => StageScene
  // Tout est arrivé : instant montré en mouvements réduits, et jusqu'où la
  // scène continue dans une fenêtre en arrière-plan.
  restTime: number
  // Le texte d'abord : la scène n'est créée qu'une fois l'écran affiché.
  isTextFirst?: boolean
  // État de la fenêtre : celui de window.plume, ou d'une application (Notes),
  // qui a son propre preload.
  windowControls: Pick<WindowControlsApi, 'getState' | 'onStateChange'>
}

export interface Stage {
  // Commence la scène, depuis le début.
  play: () => void
  // Retire la scène et rend la mémoire du canvas.
  clear: () => void
  // Tout est déjà arrivé.
  settle: () => void
  // La scène vient de changer : reprend la boucle, ou redessine si elle est
  // arrêtée.
  wake: () => void
}

export function setupStage<Layout>(options: StageOptions<Layout>): Stage {
  const { canvas, watched, measure, build, restTime, isTextFirst = false } = options
  const { windowControls } = options
  const darkTheme = window.matchMedia('(prefers-color-scheme: dark)')
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  let isPlaying = false
  // Commencée, mais son écran n'est pas encore affiché.
  let isWaiting = false
  let scene: StageScene | null = null
  // Mise en page de la scène dessinée : rien n'est refait si elle n'a pas changé.
  let key = ''
  let windowState: WindowState | null = null

  // ----- La boucle -----

  let timer: ReturnType<typeof setTimeout> | null = null
  let request: number | null = null
  let last = 0

  const shouldRun = (): boolean =>
    scene !== null &&
    !scene.isOver &&
    !prefersReducedMotion() &&
    !document.hidden &&
    windowState !== null &&
    windowState.isOnScreen &&
    (windowState.isFocused || scene.time < restTime || scene.isMoving === true)

  const stop = (): void => {
    if (timer !== null) clearTimeout(timer)
    if (request !== null) cancelAnimationFrame(request)
    timer = null
    request = null
    last = 0
  }

  const tick = (now: number): void => {
    request = null
    if (!scene) return
    scene.advance(last ? Math.min(MAX_FRAME_S, (now - last) / 1000) : 0)
    last = now
    scene.draw()
    if (!shouldRun()) {
      stop()
      return
    }
    const pause = (scene.isQuiet ? QUIET_PAUSE_MS : PAUSE_MS) - (performance.now() - now)
    timer = setTimeout(
      () => {
        timer = null
        request = requestAnimationFrame(tick)
      },
      Math.max(0, pause)
    )
  }

  const run = (): void => {
    if (!shouldRun()) stop()
    else if (timer === null && request === null) request = requestAnimationFrame(tick)
  }

  // ----- La scène -----

  // Refait la scène si l'écran a changé, au même instant. Le canvas se vide en
  // changeant de taille : il est redessiné aussitôt.
  const refresh = (): void => {
    if (!isPlaying || isWaiting) return
    const isNight = darkTheme.matches
    const isStill = prefersReducedMotion()
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio)
    const layout = measure(isNight)
    const nextKey = JSON.stringify([layout, isNight, isStill, ratio])
    if (nextKey === key) return
    key = nextKey
    if (layout) {
      const time = isStill ? restTime : (scene?.time ?? 0)
      scene = build(layout, { ratio, isNight, isStill, time })
      scene.draw()
    } else {
      scene = null
      release()
    }
    run()
  }

  const release = (): void => {
    canvas.width = 0
    canvas.height = 0
  }

  // L'écran lui-même, bord compris : sa mise en page change ses marges et la
  // taille des textes, qui seraient sinon signalées après coup.
  new ResizeObserver(refresh).observe(canvas.parentElement ?? canvas, { box: 'border-box' })
  const observer = new ResizeObserver(refresh)
  for (const element of watched) observer.observe(element)
  darkTheme.addEventListener('change', refresh)
  reducedMotion.addEventListener('change', refresh)
  // Autre écran, plus ou moins dense.
  window.addEventListener('resize', refresh)
  document.addEventListener('visibilitychange', run)

  const onWindowState = (state: WindowState): void => {
    windowState = state
    run()
  }
  windowControls.onStateChange(onWindowState)
  void windowControls.getState().then(onWindowState)

  return {
    play: () => {
      isPlaying = true
      scene = null
      key = ''
      if (!isTextFirst) {
        refresh()
        return
      }
      // Chaque texte est déjà à sa place : rien ne bougera à l'arrivée du ciel.
      measure(darkTheme.matches)
      if (isWaiting) return
      isWaiting = true
      requestAnimationFrame(() => {
        setTimeout(() => {
          isWaiting = false
          refresh()
        })
      })
    },
    clear: () => {
      if (!isPlaying) return
      isPlaying = false
      scene = null
      key = ''
      stop()
      release()
    },
    settle: () => {
      if (!scene || scene.time >= restTime) return
      scene.advance(restTime - scene.time)
      scene.draw()
    },
    wake: () => {
      if (!shouldRun()) scene?.draw()
      run()
    }
  }
}
