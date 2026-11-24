// Glisser-déposer des onglets dans la barre verticale. Pendant le glissement,
// tout se passe dans l'interface : l'onglet saisi suit la souris et les autres
// s'écartent pour lui faire de la place. Seul `transform` bouge, ce que le GPU
// anime sans recalculer la mise en page (60 fps). Au dépôt, la nouvelle
// position part au main par la commande tab.move ; la liste n'est réordonnée
// qu'à la réception du nouvel état, comme pour tout autre changement.

import type { TabId } from '../shared/ipc'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence :
// un simple clic, même un peu tremblé, ne déplace rien.
const DRAG_THRESHOLD = 4
// Vitesse maximale du défilement automatique, en fraction de la hauteur d'un
// onglet par image.
const MAX_SCROLL_STEP = 0.25

interface Drag {
  pointerId: number
  id: TabId
  item: HTMLElement
  // Onglets de la liste, dans l'ordre, au moment où le bouton a été enfoncé.
  items: HTMLElement[]
  // Position de départ de l'onglet saisi, puis celle où il serait déposé.
  from: number
  to: number
  // Distance entre le haut de deux onglets voisins (hauteur + espacement).
  slot: number
  startY: number
  startScroll: number
  clientY: number
  // Faux tant que la souris n'a pas dépassé DRAG_THRESHOLD.
  isStarted: boolean
  // Boucle du défilement automatique (requestAnimationFrame).
  frame: number | null
}

export interface TabDrag {
  // Abandonne le glissement en cours : les onglets reviennent à leur place.
  cancel: () => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

// Décale verticalement un élément de `offset` pixels (0 : le remet en place).
export function translate(element: HTMLElement, offset: number): void {
  element.style.transform = offset === 0 ? '' : `translateY(${String(offset)}px)`
}

export function setupTabDrag(
  list: HTMLElement,
  onDrop: (id: TabId, index: number) => void
): TabDrag {
  let drag: Drag | null = null

  // Place l'onglet saisi sous la souris (sans sortir de la liste) et écarte
  // les onglets situés entre sa position de départ et celle visée.
  const update = (current: Drag): void => {
    const { items, from, slot } = current
    const scrolled = list.scrollTop - current.startScroll
    const offset = clamp(
      current.clientY - current.startY + scrolled,
      -from * slot,
      (items.length - 1 - from) * slot
    )
    translate(current.item, offset)

    const to = clamp(Math.round(from + offset / slot), 0, items.length - 1)
    if (to === current.to) return
    current.to = to
    items.forEach((item, index) => {
      if (item === current.item) return
      if (from < index && index <= to) translate(item, -slot)
      else if (to <= index && index < from) translate(item, slot)
      else translate(item, 0)
    })
  }

  // Près du haut ou du bas de la liste, elle défile d'autant plus vite que la
  // souris s'approche du bord (ou le dépasse).
  const autoScroll = (current: Drag): void => {
    const { top, bottom } = list.getBoundingClientRect()
    const edge = current.slot
    const depth =
      current.clientY < top + edge
        ? current.clientY - (top + edge)
        : Math.max(0, current.clientY - (bottom - edge))
    if (depth !== 0) {
      const scrollTop = list.scrollTop
      list.scrollTop += clamp(depth / edge, -1, 1) * edge * MAX_SCROLL_STEP
      if (list.scrollTop !== scrollTop) update(current)
    }
    current.frame = requestAnimationFrame(() => {
      autoScroll(current)
    })
  }

  const start = (current: Drag): void => {
    current.isStarted = true
    // La souris reste « attachée » à l'onglet même quand elle sort de la barre.
    current.item.setPointerCapture(current.pointerId)
    list.classList.add('is-dragging')
    current.item.classList.add('is-dragging')
    autoScroll(current)
  }

  // Termine le glissement. Déposé à une autre place, l'onglet y reste décalé
  // jusqu'au nouvel état du main ; sinon tout revient en place en douceur.
  const finish = (isDropped: boolean): void => {
    const current = drag
    drag = null
    if (!current?.isStarted) return
    if (current.frame !== null) cancelAnimationFrame(current.frame)
    if (current.item.hasPointerCapture(current.pointerId)) {
      current.item.releasePointerCapture(current.pointerId)
    }
    list.classList.remove('is-dragging')
    current.item.classList.remove('is-dragging')

    if (isDropped && current.to !== current.from) {
      onDrop(current.id, current.to)
    } else {
      for (const item of current.items) translate(item, 0)
    }
  }

  list.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag || !(event.target instanceof Element)) return
    // Le bouton fermer garde son clic.
    if (event.target.closest('.tab__close')) return
    const item = event.target.closest<HTMLElement>('.tab')
    const items = Array.from(list.querySelectorAll<HTMLElement>(':scope > .tab'))
    const from = item ? items.indexOf(item) : -1
    const [first, second] = items
    // Avec un seul onglet, il n'y a rien à réordonner.
    if (!item || from === -1 || !first || !second) return

    drag = {
      pointerId: event.pointerId,
      id: Number(item.dataset['tabId']),
      item,
      items,
      from,
      to: from,
      slot: second.offsetTop - first.offsetTop,
      startY: event.clientY,
      startScroll: list.scrollTop,
      clientY: event.clientY,
      isStarted: false,
      frame: null
    }
  })

  list.addEventListener('pointermove', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    drag.clientY = event.clientY
    if (!drag.isStarted) {
      if (Math.abs(drag.clientY - drag.startY) < DRAG_THRESHOLD) return
      start(drag)
    }
    update(drag)
  })

  list.addEventListener('pointerup', (event) => {
    if (drag?.pointerId === event.pointerId) finish(true)
  })
  // Glissement interrompu par le système (perte de la souris, Alt+Tab…).
  list.addEventListener('pointercancel', () => {
    finish(false)
  })
  list.addEventListener('lostpointercapture', () => {
    finish(false)
  })
  window.addEventListener('blur', () => {
    finish(false)
  })

  return {
    cancel: () => {
      finish(false)
    }
  }
}
