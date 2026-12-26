// Note rapide (PLU-133) : point d'entrée de quick-note.html. Une petite carte
// où l'on écrit dès qu'elle s'ouvre, et que rien n'oblige à enregistrer. La
// même page sert dans la fenêtre de Plume (sa propre vue) et par-dessus les
// autres logiciels (sa propre fenêtre).
//
// La carte ne bouge pas dans sa page : c'est la vue qui change de place, image
// par image (`move`), pour rester petite et laisser le reste de Plume
// cliquable. Ici, on calcule ces places, et on penche, plie et rétrécit la
// carte. Refermée, une copie en papier se plie et s'envole ; la vraie carte est
// déjà vide, le clavier sur sa première ligne.

import type { Bounds } from '../shared/layout'
import type { Point } from '../shared/motion-origin'
import { serializeNote, parseNote } from '../shared/notes-markdown'
import { clampQuickNote, isBlankNote, type QuickNoteRequest } from '../shared/quick-note'
import {
  easeFold,
  flightPose,
  foldedPose,
  openingPose,
  QUICK_FADE_MS,
  QUICK_FLIGHT_MS,
  QUICK_FOLD_MS,
  QUICK_LANDING_MS,
  QUICK_OPEN_FAR_MS,
  QUICK_OPEN_MS,
  type QuickPose
} from '../shared/quick-note-motion'
import { clamp, Spring } from './day-opening-math'
import { setupNoteEditor } from './notes-editor'
import { puff } from './notes-motion'
import { setupNoteSky } from './notes-sky'
import { passMouseAround } from './pass-mouse'
import { createFold, type Fold } from './quick-note-fold'
import { prefersReducedMotion } from './sky'

// Le vent se lève juste après l'ouverture.
const GUST_DELAY_MS = 160
// Une carte vide s'efface sans s'envoler.
const SHRINK_MS = 170
const SHRINK_SCALE = 0.7
// Tenue par son ciel : elle suit en retard, et penche avec la vitesse.
const SWING_ORIGIN = '50% 26px'
const MAX_ANGLE = 4.5
const ANGLE_PER_SPEED = 0.0022
const HELD_ZOOM = 1.015
const WINDY_SPEED = 300
const MAX_STEP_S = 0.04
const SUB_STEPS = 3
const STILL = 0.6

const quickNote = window.plume.quickNote

function find<Type extends HTMLElement>(type: new () => Type, name: string): Type {
  const element = document.querySelector(`[data-${name}]`)
  if (!(element instanceof type)) throw new Error(`Élément data-${name} introuvable`)
  return element
}

const card = find(HTMLElement, 'card')
const skyHandle = find(HTMLElement, 'sky')
const scroll = find(HTMLElement, 'scroll')
const page = find(HTMLElement, 'page')
const titleField = find(HTMLTextAreaElement, 'title')
const bodyField = find(HTMLElement, 'body')
const stateText = find(HTMLElement, 'state')
const keysText = find(HTMLElement, 'keys')
const air = find(HTMLElement, 'air')
const closeButtons = document.querySelectorAll<HTMLButtonElement>('[data-close]')

let isOpen = false
let openId = 0
let isAlone = false
// La souris est à côté de la carte : elle est pour l'autre logiciel.
let isThrough = false
let area: Bounds = { x: 0, y: 0, width: 0, height: 0 }
// Là où la carte se pose ; en mouvement, elle y va.
let rest: Point = { x: 0, y: 0 }
let bodyText = ''

// ----- Le texte -----

const sky = setupNoteSky(find(HTMLCanvasElement, 'sky-canvas'), window.plume.windowControls)

const editor = setupNoteEditor({
  root: bodyField,
  frame: page,
  onChange: (text) => {
    bodyText = text
    onWritten()
  },
  onType: () => {
    sky.breeze(0.13)
  },
  onCheck: (check) => {
    sky.breeze(0.8)
    puff(air, check, 'var(--color-accent)', 7)
  },
  onLeaveTop: () => {
    titleField.focus()
  },
  openLink: quickNote.openLink
})

const written = (): { title: string; body: string } => ({
  title: titleField.value,
  body: bodyText
})

function onWritten(): void {
  if (!isOpen) return
  renderState()
  quickNote.draft({ openId, ...written() })
}

function renderState(): void {
  stateText.textContent = isBlankNote(written()) ? 'Écris, c’est tout' : 'Gardé au fur et à mesure'
}

titleField.addEventListener('input', () => {
  // Un titre tient sur une ligne, même collé.
  const title = titleField.value.replace(/\s*[\r\n]+\s*/g, ' ')
  if (title !== titleField.value) titleField.value = title
  sky.breeze(0.13)
  onWritten()
})
titleField.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  const isEnd = titleField.selectionStart === titleField.value.length
  if (event.key !== 'Enter' && !(event.key === 'ArrowDown' && isEnd)) return
  event.preventDefault()
  editor.focus('start')
})
// Sous la dernière ligne, un clic continue la note.
scroll.addEventListener('mousedown', (event) => {
  if (event.target !== scroll && event.target !== page) return
  event.preventDefault()
  editor.focus('end')
})
for (const type of ['dragover', 'drop']) {
  window.addEventListener(type, (event) => {
    if (!event.defaultPrevented && !card.contains(event.target as Node)) event.preventDefault()
  })
}

// Un passage gardé de la page vient à la fin de ce qui est déjà écrit.
function addPassage(passage: string): void {
  const before = parseNote(bodyText)
  const isEmpty = bodyText.trim() === ''
  bodyText = isEmpty
    ? passage
    : serializeNote({ ...before, blocks: [...before.blocks, ...parseNote(passage).blocks] })
  if (isEmpty) editor.open(bodyText)
  else editor.reload(bodyText)
}

// Vide, prête pour la note suivante : le clavier est déjà sur sa première
// ligne, pour ne perdre aucune lettre tapée juste après le raccourci.
function reset(): void {
  titleField.value = ''
  bodyText = ''
  editor.open('')
  scroll.scrollTop = 0
  air.replaceChildren()
  renderState()
  titleField.focus()
}

// ----- Les mouvements -----

// Une seule animation à la fois. Renvoie de quoi l'arrêter net.
function animate(ms: number, draw: (part: number) => void, onEnd: () => void): () => void {
  const start = performance.now()
  let frame = 0
  const tick = (): void => {
    const part = Math.min(1, (performance.now() - start) / ms)
    draw(part)
    if (part < 1) frame = requestAnimationFrame(tick)
    else onEnd()
  }
  frame = requestAnimationFrame(tick)
  draw(0)
  return () => {
    cancelAnimationFrame(frame)
  }
}

// La vue suit le déplacement ; la page dessine le reste de la pose.
function drawPose(element: HTMLElement, from: Point, pose: QuickPose): void {
  quickNote.move({ x: from.x + pose.x, y: from.y + pose.y }, rest)
  element.style.transform = `rotate(${String(pose.angle)}deg) scale(${String(pose.scaleX)}, ${String(pose.scaleY)})`
  element.style.opacity = String(pose.opacity)
}

function settle(): void {
  card.style.transform = ''
  card.style.opacity = ''
}

// Ouverture en cours : la finir d'un coup.
let stopOpening: (() => void) | null = null

function finishOpening(): void {
  stopOpening?.()
  stopOpening = null
  settle()
}

function playOpening(origin: 'corner' | Point, size: Bounds): void {
  if (prefersReducedMotion()) {
    quickNote.move(rest, rest)
    stopOpening = animate(
      QUICK_FADE_MS,
      (part) => {
        card.style.opacity = String(part)
      },
      finishOpening
    )
    return
  }
  const from =
    origin === 'corner'
      ? null
      : { x: origin.x - (size.x + size.width), y: origin.y - (size.y + size.height) }
  card.style.transformOrigin = '100% 100%'
  stopOpening = animate(
    from ? QUICK_OPEN_FAR_MS : QUICK_OPEN_MS,
    (part) => {
      drawPose(card, rest, openingPose(part, from))
    },
    finishOpening
  )
}

// ----- La déplacer, par son ciel -----

const springs = {
  x: new Spring(0, 5.2, 0.86),
  y: new Spring(0, 5.2, 0.86),
  angle: new Spring(0, 2.2, 0.32),
  zoom: new Spring(1, 3.4, 0.6)
}
// Où la souris tient la carte ; null quand personne ne la tient.
let grip: Point | null = null
let floatFrame = 0
let floatedAt = 0

function stopFloating(): void {
  cancelAnimationFrame(floatFrame)
  floatFrame = 0
  grip = null
  Object.assign(springs.angle, { value: 0, speed: 0 })
  Object.assign(springs.zoom, { value: 1, speed: 0 })
}

function float(now: number): void {
  const { x, y, angle, zoom } = springs
  const seconds = Math.min(MAX_STEP_S, (now - floatedAt) / 1000)
  floatedAt = now
  for (let i = 0; i < SUB_STEPS; i += 1) {
    const step = seconds / SUB_STEPS
    x.step(rest.x, step)
    y.step(rest.y, step)
    angle.step(clamp(x.speed * ANGLE_PER_SPEED, -MAX_ANGLE, MAX_ANGLE), step)
    zoom.step(grip ? HELD_ZOOM : 1, step)
  }
  if (Math.abs(x.speed) > WINDY_SPEED) sky.breeze(Math.abs(x.speed) / 60_000)
  const speed =
    Math.abs(x.speed) + Math.abs(y.speed) + Math.abs(angle.speed) + Math.abs(zoom.speed) * 50
  const isStill =
    !grip && speed < STILL && Math.abs(x.value - rest.x) + Math.abs(y.value - rest.y) < STILL
  if (isStill) {
    stopFloating()
    settle()
    quickNote.move(rest, rest)
    return
  }
  quickNote.move({ x: x.value, y: y.value }, rest)
  card.style.transform = `rotate(${String(angle.value)}deg) scale(${String(zoom.value)})`
  floatFrame = requestAnimationFrame(float)
}

function startFloating(): void {
  if (floatFrame !== 0) return
  Object.assign(springs.x, { value: rest.x, speed: 0 })
  Object.assign(springs.y, { value: rest.y, speed: 0 })
  card.style.transformOrigin = SWING_ORIGIN
  floatedAt = performance.now()
  floatFrame = requestAnimationFrame(float)
}

skyHandle.addEventListener('pointerdown', (event) => {
  if (!isOpen || event.button !== 0) return
  if (event.target instanceof Element && event.target.closest('button')) return
  finishOpening()
  skyHandle.setPointerCapture(event.pointerId)
  if (!prefersReducedMotion()) startFloating()
  grip = { x: event.screenX - rest.x, y: event.screenY - rest.y }
})
// Le clavier reste où il était, dans le texte.
skyHandle.addEventListener('mousedown', (event) => {
  event.preventDefault()
})
skyHandle.addEventListener('pointermove', (event) => {
  if (!grip) return
  rest = clampQuickNote({ x: event.screenX - grip.x, y: event.screenY - grip.y }, area)
  if (floatFrame === 0) quickNote.move(rest, rest)
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  skyHandle.addEventListener(type, () => {
    grip = null
  })
}

// ----- La refermer -----

// Note qui se plie ou s'efface : de quoi l'arrêter net.
let stopLeaving: (() => void) | null = null

function abortLeaving(): void {
  stopLeaving?.()
  stopLeaving = null
}

// Après une image sans rien : la vue ne remontrera pas la dernière.
function hideSoon(id: number): void {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!isOpen && openId === id) quickNote.hidden(id)
    })
  })
}

function close(goal: Point | null): void {
  if (!isOpen) return
  finishOpening()
  const id = openId
  const from = floatFrame === 0 ? rest : { x: springs.x.value, y: springs.y.value }
  stopFloating()
  settle()
  const text = written()
  const isBlank = isBlankNote(text)
  isOpen = false
  quickNote.closing({ openId: id, ...text })

  const isStill = prefersReducedMotion()
  // Une copie s'en va ; la vraie carte est aussitôt vidée.
  const fold = createFold(card)
  document.body.append(fold.element)
  card.classList.remove('is-open')
  sky.hide()
  reset()

  const end = (): void => {
    fold.element.remove()
    stopLeaving = null
    hideSoon(id)
  }
  const stop = isBlank || isStill ? fade(fold, isStill) : fly(fold, from, goal, id)
  stopLeaving = () => {
    stop()
    fold.element.remove()
  }

  function fade({ element }: Fold, isQuiet: boolean): () => void {
    if (isQuiet && !isBlank) quickNote.landed(id)
    return animate(
      isQuiet ? QUICK_FADE_MS : SHRINK_MS,
      (part) => {
        element.style.opacity = String(1 - part)
        if (!isQuiet) {
          element.style.transform = `scale(${String(1 - (1 - SHRINK_SCALE) * easeFold(part))})`
        }
      },
      end
    )
  }

  function fly(paper: Fold, start: Point, to: Point | null, flightId: number): () => void {
    // Du milieu de la note pliée (sa moitié du haut) au milieu du bouton.
    const way = to && {
      x: to.x - (start.x + card.offsetWidth / 2),
      y: to.y - (start.y + card.offsetHeight / 4)
    }
    let hasLanded = false
    return animate(
      QUICK_FLIGHT_MS,
      (part) => {
        const ms = part * QUICK_FLIGHT_MS
        paper.turn(easeFold(Math.min(1, ms / QUICK_FOLD_MS)))
        drawPose(paper.element, start, way ? flightPose(part, way) : foldedPose(part))
        if (hasLanded || ms < QUICK_LANDING_MS) return
        hasLanded = true
        quickNote.landed(flightId)
      },
      end
    )
  }
}

for (const button of closeButtons) button.addEventListener('click', quickNote.close)
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !isOpen) return
  event.preventDefault()
  quickNote.close()
})

// ----- L'ouvrir -----

const hourNow = (): number => {
  const now = new Date()
  return now.getHours() + now.getMinutes() / 60
}

function open(request: Extract<QuickNoteRequest, { type: 'open' }>): void {
  abortLeaving()
  finishOpening()
  stopFloating()
  openId = request.openId
  isOpen = true
  isAlone = request.isAlone
  isThrough = false
  area = request.area
  rest = { x: request.card.x, y: request.card.y }
  keysText.textContent = request.keys
  const hint = request.keys === '' ? 'Échap' : `${request.keys} ou Échap`
  for (const button of closeButtons) button.title = `Fermer et garder (${hint})`
  card.classList.add('is-open')
  // Tapé très vite, on est peut-être déjà à la ligne suivante.
  if (!page.contains(document.activeElement)) titleField.focus()
  if (request.passage !== '') addPassage(request.passage)
  sky.show(hourNow())
  // Déjà des lettres : tapées entre le raccourci et cette demande.
  renderState()
  if (!isBlankNote(written())) onWritten()
  playOpening(request.origin, request.card)
  const id = openId
  setTimeout(() => {
    if (isOpen && openId === id) sky.gust()
  }, GUST_DELAY_MS)
}

quickNote.onRequest((request) => {
  if (request.type === 'open') open(request)
  else if (request.type === 'close') close(request.goal)
  else if (!isOpen) return
  else if (request.type === 'add') {
    addPassage(request.passage)
    onWritten()
  } else {
    // La page a changé de taille : la carte suit son coin, sans flotter.
    area = request.area
    rest = { x: request.card.x, y: request.card.y }
    finishOpening()
    stopFloating()
    settle()
  }
})

// ----- Ce qui tombe à côté est pour ce qu'il y a dessous -----

const isOutside = (target: EventTarget | null): boolean =>
  !isOpen || !(target instanceof Node) || !card.contains(target)

passMouseAround(({ target }) => isOutside(target), quickNote.mouse)
document.addEventListener('contextmenu', (event) => {
  if (isOutside(event.target)) event.preventDefault()
})
// Par-dessus un autre logiciel, le système peut le faire lui-même : la fenêtre
// ne prend plus la souris tant qu'elle est à côté de la carte.
document.addEventListener('mousemove', (event) => {
  if (!isAlone || !isOpen || event.buttons !== 0) return
  const isAside = isOutside(event.target)
  if (isAside === isThrough) return
  isThrough = isAside
  quickNote.mouseThrough(isThrough)
})

reset()
// Dessiné une première fois, le ciel s'affiche ensuite tout de suite.
sky.show(hourNow())
requestAnimationFrame(() => {
  if (!isOpen) sky.hide()
  quickNote.ready()
})
