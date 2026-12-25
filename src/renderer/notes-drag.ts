// Notes (PLU-131) : une note qu'on prend devient une feuille. Elle pend sous la
// souris et se balance ; sur un dossier, elle rapetisse et il s'ouvre ; lâchée,
// elle tombe dedans, ou retourne à sa place. Ressorts de la maquette : les
// garder.

import type { NoteFolderId, NoteId } from '../shared/notes'
import { clamp, mix, Spring } from './day-opening-math'
import { duration, pose, token } from './notes-motion'
import { prefersReducedMotion } from './sky'

// Au-delà, on prend la note ; en deçà, c'est un clic.
const GRAB_DISTANCE = 6
// Point de la feuille tenu par la souris.
const HOLD_X = 66
const HOLD_Y = 8

export interface NotesDragOptions {
  air: HTMLElement
  titleOf: (id: NoteId) => string
  // Dossier où la note peut aller, sous la souris.
  folderAt: (x: number, y: number, id: NoteId) => NoteFolderId | null
  // Dessin du dossier, où tombe la feuille.
  mouthOf: (id: NoteFolderId) => Element | null
  onHold: (id: NoteId | null) => void
  onTarget: (id: NoteFolderId | null) => void
  onDrop: (id: NoteId, folderId: NoteFolderId) => void
}

const place = (x: number, y: number, angle: number, scale: number): string =>
  `translate(${String(x - HOLD_X)}px, ${String(y - HOLD_Y)}px) rotate(${String(angle)}rad) scale(${String(scale)})`

function createSheet(row: HTMLElement, title: string): HTMLElement {
  const sheet = document.createElement('div')
  sheet.className = 'notes-flying-sheet'
  sheet.setAttribute('aria-hidden', 'true')
  const picture = row.querySelector('canvas')
  const copy = document.createElement('canvas')
  if (picture && picture.width > 0) {
    copy.width = picture.width
    copy.height = picture.height
    copy.getContext('2d')?.drawImage(picture, 0, 0)
  }
  const name = document.createElement('span')
  name.className = 'notes-flying-sheet__title'
  name.textContent = title
  const lines = Array.from({ length: 3 }, () => {
    const line = document.createElement('span')
    line.className = 'notes-flying-sheet__line'
    return line
  })
  sheet.append(copy, name, ...lines)
  return sheet
}

// Suit la souris depuis l'appui sur une ligne.
export function setupNotesDrag(options: NotesDragOptions): {
  grab: (id: NoteId, row: HTMLElement, event: PointerEvent) => void
} {
  const { air, titleOf, folderAt, mouthOf, onHold, onTarget, onDrop } = options

  const grab = (id: NoteId, row: HTMLElement, down: PointerEvent): void => {
    const start = { x: down.clientX, y: down.clientY }
    let now = start
    let sheet: HTMLElement | null = null
    let target: NoteFolderId | null = null
    let request = 0
    const x = new Spring(start.x, 5, 0.8)
    const y = new Spring(start.y, 5, 0.8)
    const angle = new Spring(0, 1.5, 0.22)
    const scale = new Spring(0.5, 2.6, 0.55)
    let last = 0

    const swing = (time: number): void => {
      if (!sheet) return
      const dt = Math.min(0.04, (time - (last || time)) / 1000) / 3
      last = time
      if (prefersReducedMotion()) {
        x.value = now.x
        y.value = now.y
        scale.value = 1
      } else {
        for (let i = 0; i < 3; i += 1) {
          x.step(now.x, dt)
          y.step(now.y, dt)
          angle.step(clamp(-x.speed * 0.0011, -0.6, 0.6), dt)
          scale.step(target === null ? 1 : 0.62, dt)
        }
      }
      sheet.style.transform = place(x.value, y.value, angle.value, scale.value)
      request = requestAnimationFrame(swing)
    }

    const aim = (id_: NoteFolderId | null): void => {
      if (target === id_) return
      target = id_
      onTarget(target)
    }

    const move = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return
      now = { x: event.clientX, y: event.clientY }
      if (!sheet) {
        if (Math.hypot(now.x - start.x, now.y - start.y) < GRAB_DISTANCE) return
        row.setPointerCapture(event.pointerId)
        sheet = createSheet(row, titleOf(id))
        air.append(sheet)
        onHold(id)
        document.body.classList.add('is-holding-note')
        request = requestAnimationFrame(swing)
      }
      aim(folderAt(now.x, now.y, id))
    }

    const land = (flying: HTMLElement, folderId: NoteFolderId | null): void => {
      cancelAnimationFrame(request)
      const mouth = folderId === null ? null : mouthOf(folderId)
      const isIn = folderId !== null && mouth !== null
      const box = (mouth ?? row).getBoundingClientRect()
      const goalX = box.left + (isIn ? box.width / 2 : 90)
      const goalY = box.top + (isIn ? 2 : 0)
      const from = { transform: place(x.value, y.value, angle.value, scale.value) }
      const frames = prefersReducedMotion()
        ? [
            { ...from, opacity: 1 },
            { ...from, opacity: 0 }
          ]
        : isIn
          ? [
              from,
              {
                transform: place(mix(x.value, goalX, 0.8), goalY - 34, angle.value * 0.3, 0.3),
                offset: 0.55
              },
              { transform: place(goalX, goalY + 6, 0, 0.12), opacity: 0.6 }
            ]
          : [from, { transform: place(goalX, goalY, 0, 0.5), opacity: 0 }]
      const flight = flying.animate(frames, {
        duration: duration(isIn ? '--duree-notes-chute' : '--duree-moyen'),
        easing: isIn ? token('--ease-notes-chute') : pose(),
        fill: 'forwards'
      })
      const end = (): void => {
        flying.remove()
        onHold(null)
        onTarget(null)
        if (isIn) onDrop(id, folderId)
      }
      flight.onfinish = end
      flight.oncancel = end
    }

    const finish = (isDropped: boolean): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape, true)
      document.body.classList.remove('is-holding-note')
      if (!sheet) return
      const flying = sheet
      sheet = null
      // Le clic qui suit le lâcher n'ouvre pas la note.
      const swallow = (event: Event): void => {
        event.stopPropagation()
        event.preventDefault()
      }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => {
        window.removeEventListener('click', swallow, true)
      }, 60)
      land(flying, isDropped ? target : null)
    }
    const up = (event: PointerEvent): void => {
      if (event.pointerId === down.pointerId) finish(true)
    }
    const cancel = (): void => {
      finish(false)
    }
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !sheet) return
      event.stopPropagation()
      finish(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
  }

  return { grab }
}
