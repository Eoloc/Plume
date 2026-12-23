// Petits bonheurs (PLU-124, docs/DA.md « Le ciel ») : joue dans la barre un
// moment de joy-moments.ts (favori, téléchargement, onglets rangés, mue). Le
// canvas naît avec le moment et disparaît avec lui ; aucune boucle ne tourne
// le reste du temps.
//
// Un seul moment à la fois : si un autre joue déjà, le nouveau est ignoré,
// jamais mis en file. Rien non plus barre masquée, fenêtre réduite, ni en
// mouvements réduits. play() répond alors faux, et l'élément garde son entrée
// habituelle. L'état réel, lui, a toujours déjà changé : le canvas laisse
// passer la souris, et rien n'attend sa fin.

import type { FrameState } from '../shared/ipc'
import type { TabPosition } from '../shared/layout'
import type { Area, Moment } from './joy-moments'
import { readJoyPalette, type JoyPalette } from './joy-palette'
import { durationToken, prefersReducedMotion } from './sky'

export type JoyKind = 'favorite' | 'download' | 'tidy' | 'molt'

// Un petit dessin supporte une plus grande finesse que l'accueil du matin.
const MAX_RATIO = 3
// Image la plus longue prise en compte, et la plus courte utile : comme pour
// l'accueil du matin (day-opening.ts).
const MAX_FRAME_S = 0.05
const MIN_FRAME_MS = 6

// Ce qui est donné à un moment pour se dessiner.
export interface JoyStage {
  // Les limites de la barre : au-delà, la vue coupe.
  area: Area
  palette: JoyPalette
  // Calque de travail, hors de la page.
  createLayer: () => CanvasRenderingContext2D
}

export interface JoyOptions<M extends Moment> {
  // Élément que le moment accompagne : il le suit s'il bouge, et s'arrête s'il
  // disparaît. null : le moment reste où il est né.
  anchor: HTMLElement | null
  // Place prise, dans la barre.
  box: Area
  create: (stage: JoyStage) => M
  // Après chaque image, la première comprise.
  onFrame?: (moment: M) => void
  // Toujours appelée, à la fin ou à l'arrêt.
  onEnd?: () => void
  // Le dessin s'efface en fondu à la fin, au lieu de laisser place d'un coup à
  // un élément identique.
  fades?: boolean
}

export interface Joys {
  // Joue le moment tout de suite ; faux s'il est ignoré.
  play: <M extends Moment>(kind: JoyKind, options: JoyOptions<M>) => boolean
  // Interrompt ce moment, s'il joue.
  stop: (kind: JoyKind) => void
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D indisponible')
  return context
}

// Milieu d'un élément, null s'il n'est pas affiché.
export function middleOf(element: HTMLElement): { x: number; y: number } | null {
  const { left, top, width, height } = element.getBoundingClientRect()
  return width > 0 && height > 0 ? { x: left + width / 2, y: top + height / 2 } : null
}

export function setupJoys(bar: HTMLElement): Joys {
  const { frame } = window.plume
  const lightTheme = window.matchMedia('(prefers-color-scheme: light)')

  let isBarShown = false
  let position: TabPosition | null = null
  let current: { kind: JoyKind; end: (fades: boolean) => void } | null = null

  const onFrameState = ({ bar: state }: FrameState): void => {
    isBarShown = state.isDocked || state.isPeeking
    const hasMoved = position !== null && position !== state.position
    position = state.position
    // Barre rangée, ou en route vers un autre bord.
    if (!isBarShown || hasMoved) current?.end(false)
  }
  frame.onStateChange(onFrameState)
  void frame.getState().then(onFrameState)

  const play = <M extends Moment>(kind: JoyKind, options: JoyOptions<M>): boolean => {
    const { anchor, create, onFrame, onEnd, fades = false } = options
    const start = anchor ? middleOf(anchor) : null
    if (current || !isBarShown || prefersReducedMotion()) return false
    if (document.visibilityState === 'hidden' || (anchor && !start)) return false

    const area = bar.getBoundingClientRect()
    const left = Math.floor(Math.max(area.left, options.box.left))
    const top = Math.floor(Math.max(area.top, options.box.top))
    const width = Math.ceil(Math.min(area.right, options.box.right)) - left
    const height = Math.ceil(Math.min(area.bottom, options.box.bottom)) - top
    if (width <= 0 || height <= 0) return false

    const canvas = document.createElement('canvas')
    canvas.className = 'joy'
    canvas.setAttribute('aria-hidden', 'true')
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio)
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    canvas.style.left = `${String(left)}px`
    canvas.style.top = `${String(top)}px`
    canvas.style.width = `${String(width)}px`
    canvas.style.height = `${String(height)}px`
    // Dans la page avant de lire ses couleurs.
    document.body.append(canvas)
    const c = context2d(canvas)
    const moment = create({
      area,
      palette: readJoyPalette(canvas, !lightTheme.matches),
      createLayer: () => context2d(document.createElement('canvas'))
    })

    const paint = (): void => {
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, canvas.width, canvas.height)
      // Le moment compte en pixels de la barre.
      c.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio)
      moment.draw(c)
      onFrame?.(moment)
    }

    let request = 0
    let last = 0
    const end = (isFading: boolean): void => {
      cancelAnimationFrame(request)
      current = null
      if (isFading) {
        const duration = durationToken('--duree-court-sortie')
        canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration, fill: 'forwards' }).onfinish =
          () => {
            canvas.remove()
          }
      } else {
        canvas.remove()
      }
      onEnd?.()
    }

    const tick = (now: number): void => {
      if (now - last >= MIN_FRAME_MS) {
        if (anchor && start) {
          const place = middleOf(anchor)
          if (!place) {
            end(false)
            return
          }
          canvas.style.transform = `translate(${String(place.x - start.x)}px, ${String(place.y - start.y)}px)`
        }
        moment.advance(last ? Math.min(MAX_FRAME_S, (now - last) / 1000) : 0)
        last = now
        paint()
        if (moment.isDone) {
          end(fades)
          return
        }
      }
      request = requestAnimationFrame(tick)
    }

    current = { kind, end }
    paint()
    request = requestAnimationFrame(tick)
    return true
  }

  return {
    play,
    stop: (kind) => {
      if (current?.kind === kind) current.end(true)
    }
  }
}
