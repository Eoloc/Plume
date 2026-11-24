// Glisser-déposer des onglets, dans la barre latérale (de haut en bas) comme
// dans la barre horizontale (de gauche à droite). Pendant le glissement, tout
// se passe dans l'interface : l'onglet saisi suit la souris et les autres
// s'écartent pour lui faire de la place. Seul `transform` bouge, ce que le GPU
// anime sans recalculer la mise en page (60 fps). Au dépôt, la nouvelle
// position part au main par la commande tab.move ; la liste n'est réordonnée
// qu'à la réception du nouvel état, comme pour tout autre changement.

import type { TabId } from '../shared/ipc'

// Direction de la liste : x pour une ligne d'onglets, y pour une colonne.
export type Axis = 'x' | 'y'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence :
// un simple clic, même un peu tremblé, ne déplace rien.
const DRAG_THRESHOLD = 4
// Vitesse maximale du défilement automatique, en fraction de la taille d'un
// onglet par image.
const MAX_SCROLL_STEP = 0.25

interface Drag {
  pointerId: number
  axis: Axis
  id: TabId
  item: HTMLElement
  // Onglets de la liste, dans l'ordre, au moment où le bouton a été enfoncé.
  items: HTMLElement[]
  // Position de départ de l'onglet saisi, puis celle où il serait déposé.
  from: number
  to: number
  // Distance entre le début de deux onglets voisins (taille + espacement).
  slot: number
  start: number
  startScroll: number
  pointer: number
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

// Direction actuelle de la liste, d'après sa mise en page (la barre peut changer de position).
export function listAxis(list: HTMLElement): Axis {
  return getComputedStyle(list).flexDirection.startsWith('row') ? 'x' : 'y'
}

// Décale un élément de `offset` pixels le long de la liste (0 : le remet en place).
export function translate(element: HTMLElement, offset: number, axis: Axis): void {
  const direction = axis === 'x' ? 'X' : 'Y'
  element.style.transform = offset === 0 ? '' : `translate${direction}(${String(offset)}px)`
}

function pointerOf(event: PointerEvent, axis: Axis): number {
  return axis === 'x' ? event.clientX : event.clientY
}

function scrollOf(list: HTMLElement, axis: Axis): number {
  return axis === 'x' ? list.scrollLeft : list.scrollTop
}

export function setupTabDrag(
  list: HTMLElement,
  onDrop: (id: TabId, index: number) => void
): TabDrag {
  let drag: Drag | null = null

  // Place l'onglet saisi sous la souris (sans sortir de la liste) et écarte
  // les onglets situés entre sa position de départ et celle visée.
  const update = (current: Drag): void => {
    const { axis, items, from, slot } = current
    const scrolled = scrollOf(list, axis) - current.startScroll
    const offset = clamp(
      current.pointer - current.start + scrolled,
      -from * slot,
      (items.length - 1 - from) * slot
    )
    translate(current.item, offset, axis)

    const to = clamp(Math.round(from + offset / slot), 0, items.length - 1)
    if (to === current.to) return
    current.to = to
    items.forEach((item, index) => {
      if (item === current.item) return
      if (from < index && index <= to) translate(item, -slot, axis)
      else if (to <= index && index < from) translate(item, slot, axis)
      else translate(item, 0, axis)
    })
  }

  // Près d'un bout de la liste, elle défile d'autant plus vite que la souris
  // s'approche du bord (ou le dépasse).
  const autoScroll = (current: Drag): void => {
    const rect = list.getBoundingClientRect()
    const [low, high] = current.axis === 'x' ? [rect.left, rect.right] : [rect.top, rect.bottom]
    const edge = current.slot
    const depth =
      current.pointer < low + edge
        ? current.pointer - (low + edge)
        : Math.max(0, current.pointer - (high - edge))
    if (depth !== 0) {
      const before = scrollOf(list, current.axis)
      const step = clamp(depth / edge, -1, 1) * edge * MAX_SCROLL_STEP
      if (current.axis === 'x') list.scrollLeft += step
      else list.scrollTop += step
      if (scrollOf(list, current.axis) !== before) update(current)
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
      for (const item of current.items) translate(item, 0, current.axis)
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

    const axis = listAxis(list)
    drag = {
      pointerId: event.pointerId,
      axis,
      id: Number(item.dataset['tabId']),
      item,
      items,
      from,
      to: from,
      slot:
        axis === 'x' ? second.offsetLeft - first.offsetLeft : second.offsetTop - first.offsetTop,
      start: pointerOf(event, axis),
      startScroll: scrollOf(list, axis),
      pointer: pointerOf(event, axis),
      isStarted: false,
      frame: null
    }
  })

  list.addEventListener('pointermove', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    // Bouton relâché sans que l'interface le voie (hors de la fenêtre…) : rien à déplacer.
    if ((event.buttons & 1) === 0) {
      finish(false)
      return
    }
    drag.pointer = pointerOf(event, drag.axis)
    if (!drag.isStarted) {
      if (Math.abs(drag.pointer - drag.start) < DRAG_THRESHOLD) return
      start(drag)
    }
    update(drag)
  })

  list.addEventListener('pointerup', (event) => {
    if (drag?.pointerId === event.pointerId) finish(true)
  })
  // Glissement interrompu par le système (perte de la souris, Alt+Tab…). La
  // perte du clavier, elle, ne l'interrompt pas : cliquer un onglet inactif
  // donne justement le clavier à sa page, au moment où le glissement commence.
  list.addEventListener('pointercancel', () => {
    finish(false)
  })
  list.addEventListener('lostpointercapture', () => {
    finish(false)
  })

  return {
    cancel: () => {
      finish(false)
    }
  }
}
