// Note rapide (PLU-133) : ses mouvements, image par image. La carte vit dans
// sa propre vue : c'est la vue qui change de place, et la page qui la penche,
// la plie et la rétrécit. Temps, courbes et étapes viennent de la maquette
// validée par Alexandre : ils sont voulus. Testé par quick-note-motion.test.ts.

import type { Point } from './motion-origin.ts'
import { cubicBezier, DUREE_LONG, EASE_POSE } from './motion.ts'
import { quickNoteView, type QuickNoteBox, type Size } from './quick-note.ts'

// Durée de l'ouverture, depuis le coin puis depuis le bouton Apps ; du pli ;
// du vol entier ; instant où la note arrive dans le bouton.
export const QUICK_OPEN_MS = 300
export const QUICK_OPEN_FAR_MS = 380
export const QUICK_FOLD_MS = 250
export const QUICK_FLIGHT_MS = 640
export const QUICK_LANDING_MS = 560
export const QUICK_FADE_MS = 100
// D'une carte qui flotte à la moitié de la page, et retour (PLU-134).
export const QUICK_MORPH_MS = DUREE_LONG

export interface QuickPose {
  // Déplacement depuis la place de départ.
  x: number
  y: number
  scaleX: number
  scaleY: number
  // En degrés.
  angle: number
  opacity: number
}

const RESTING: QuickPose = { x: 0, y: 0, scaleX: 1, scaleY: 1, angle: 0, opacity: 1 }

const mix = (from: number, to: number, part: number): number => from + (to - from) * part

function mixPose(from: QuickPose, to: QuickPose, part: number): QuickPose {
  return {
    x: mix(from.x, to.x, part),
    y: mix(from.y, to.y, part),
    scaleX: mix(from.scaleX, to.scaleX, part),
    scaleY: mix(from.scaleY, to.scaleY, part),
    angle: mix(from.angle, to.angle, part),
    opacity: mix(from.opacity, to.opacity, part)
  }
}

interface Step {
  at: number
  pose: QuickPose
  // Courbe jusqu'à l'étape suivante.
  ease: (part: number) => number
}

function sample(steps: readonly Step[], part: number): QuickPose {
  const index = steps.findLastIndex(({ at }) => at <= part)
  const from = steps[Math.max(0, index)]
  const to = steps[index + 1]
  if (!from) return RESTING
  if (!to) return from.pose
  return mixPose(from.pose, to.pose, from.ease((part - from.at) / (to.at - from.at)))
}

const linear = (part: number): number => part
const pose = cubicBezier(EASE_POSE)
const takeOff = cubicBezier([0.5, 0, 0.8, 0.6])
const land = cubicBezier([0.2, 0.4, 0.6, 1])
export const easeFold = cubicBezier([0.5, 0, 0.35, 1])

// La courbe d'ouverture : linear(0, .2 7%, .58 17%, .88 29%, 1.02 42%,
// 1.025 52%, 1.005 68%, 1).
const OPENING = [
  [0, 0],
  [0.07, 0.2],
  [0.17, 0.58],
  [0.29, 0.88],
  [0.42, 1.02],
  [0.52, 1.025],
  [0.68, 1.005],
  [1, 1]
] as const

export function easeOpening(part: number): number {
  if (part <= 0) return 0
  if (part >= 1) return 1
  const next = OPENING.findIndex(([at]) => at > part)
  const [startAt, start] = OPENING[next - 1] ?? [0, 0]
  const [endAt, end] = OPENING[next] ?? [1, 1]
  return mix(start, end, (part - startAt) / (endAt - startAt))
}

// La carte qui s'ouvre. from : le milieu du bouton d'où elle sort, depuis son
// coin en bas à droite ; null : elle sort de ce coin.
export function openingPose(part: number, from: Point | null): QuickPose {
  const progress = easeOpening(part)
  const start = from ?? { x: 0, y: 0 }
  const scale = mix(0.06, 1, progress)
  return {
    x: mix(start.x, 0, progress),
    y: mix(start.y, 0, progress),
    scaleX: scale,
    scaleY: scale,
    angle: from ? mix(-8, 0, progress) : 0,
    opacity: mix(0.4, 1, Math.min(1, part / 0.3))
  }
}

// ----- À côté de la page (PLU-134) -----

export const easeMorph = pose

// Entre deux places : la carte change vraiment de taille, son texte ne s'étire
// pas.
export function mixBox(from: QuickNoteBox, to: QuickNoteBox, part: number): QuickNoteBox {
  return {
    x: mix(from.x, to.x, part),
    y: mix(from.y, to.y, part),
    width: mix(from.width, to.width, part),
    height: mix(from.height, to.height, part),
    docked: mix(from.docked, to.docked, part)
  }
}

// Où en est la carte, d'après la taille de sa vue : celle-ci change côté main,
// un peu après que la page l'a demandé. La page s'y règle, pour que ses marges
// et sa taille aillent toujours ensemble. null : les deux places ont presque la
// même taille.
export function partAtSize(from: QuickNoteBox, to: QuickNoteBox, size: Size): number | null {
  const first = quickNoteView(from, from.docked)
  const last = quickNoteView(to, to.docked)
  const isWide = Math.abs(last.width - first.width) >= Math.abs(last.height - first.height)
  const [start, end, now] = isWide
    ? [first.width, last.width, size.width]
    : [first.height, last.height, size.height]
  if (Math.abs(end - start) < 8) return null
  return Math.min(1, Math.max(0, (now - start) / (end - start)))
}

// Une note à côté de la page est plus grande que la carte : pliée, elle
// rétrécit d'abord jusqu'à la taille de celle-ci.
export function foldedScale({ width, height }: Size, part: number): number {
  return mix(1, Math.min(1, 380 / width, 350 / height), Math.min(1, part / 0.36))
}

// La note pliée en deux file vers son but. goal : du milieu de la note pliée
// au milieu du bouton.
export function flightPose(part: number, goal: Point): QuickPose {
  return sample(
    [
      { at: 0, pose: RESTING, ease: pose },
      {
        at: 0.36,
        pose: {
          ...RESTING,
          x: goal.x * 0.02,
          y: goal.y * 0.02 - 6,
          scaleX: 0.94,
          scaleY: 0.94
        },
        ease: takeOff
      },
      {
        at: 0.72,
        pose: {
          x: goal.x * 0.42,
          y: goal.y * 0.72 - 30,
          scaleX: 0.46,
          scaleY: 0.4,
          angle: -13,
          opacity: 1
        },
        ease: land
      },
      {
        at: 0.98,
        pose: { ...goal, scaleX: 0.05, scaleY: 0.05, angle: -24, opacity: 1 },
        ease: linear
      },
      {
        at: 1,
        pose: { ...goal, scaleX: 0.04, scaleY: 0.04, angle: -24, opacity: 0 },
        ease: linear
      }
    ],
    part
  )
}

// Par-dessus un autre logiciel : elle se plie, puis s'efface sur place.
export function foldedPose(part: number): QuickPose {
  return sample(
    [
      { at: 0, pose: RESTING, ease: pose },
      { at: 0.36, pose: { ...RESTING, y: -6, scaleX: 0.94, scaleY: 0.94 }, ease: takeOff },
      { at: 0.66, pose: { ...RESTING, scaleX: 0.7, scaleY: 0.7, opacity: 0 }, ease: linear }
    ],
    part
  )
}
