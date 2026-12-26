// Les listes de Tâches (PLU-135) : chaque ligne garde son élément d'un état à
// l'autre. Une ligne qui change de place y glisse, une neuve descend, une qui
// part s'efface là où elle était. Durées et courbes de tokens.css ; en
// mouvements réduits, des fondus seuls.

import { duration, pose, token } from './notes-motion'
import { prefersReducedMotion } from './sky'

export interface Row<Item> {
  element: HTMLElement
  update: (item: Item) => void
}

export interface Rows<Item> {
  // isStill : tout est à sa place, sans mouvement (une autre vue).
  sync: (items: readonly Item[], isStill?: boolean) => void
}

const GLIDE = 'glisse'

export function setupRows<Item extends { id: string }>(
  list: HTMLElement,
  create: (item: Item) => Row<Item>,
  // Ce qui suit la liste, et glisse avec elle.
  followers: readonly HTMLElement[] = []
): Rows<Item> {
  const rows = new Map<string, Row<Item>>()

  const placed = (): Map<HTMLElement, number> => {
    const tops = new Map<HTMLElement, number>()
    for (const element of [...[...rows.values()].map((row) => row.element), ...followers]) {
      if (element.offsetParent !== null) tops.set(element, element.getBoundingClientRect().top)
    }
    return tops
  }

  const leave = (element: HTMLElement): void => {
    const { offsetTop, offsetLeft, offsetWidth } = element
    element.classList.add('is-leaving')
    element.inert = true
    Object.assign(element.style, {
      position: 'absolute',
      top: `${String(offsetTop)}px`,
      left: `${String(offsetLeft)}px`,
      width: `${String(offsetWidth)}px`,
      margin: '0'
    })
    element.animate([{ opacity: 0 }], {
      duration: duration('--duree-moyen-sortie'),
      easing: token('--ease-envol'),
      fill: 'forwards'
    }).onfinish = () => {
      element.remove()
    }
  }

  const sync = (items: readonly Item[], isStill = false): void => {
    const before = isStill ? null : placed()
    const focused = document.activeElement
    const focusedRow = [...rows].find(([, { element }]) => element.contains(focused))
    const focusedIndex = focusedRow ? [...list.children].indexOf(focusedRow[1].element) : -1

    const wanted = new Set(items.map(({ id }) => id))
    const gone: HTMLElement[] = []
    for (const [id, { element }] of rows) {
      if (wanted.has(id)) continue
      rows.delete(id)
      if (isStill) element.remove()
      else gone.push(element)
    }
    if (isStill) for (const element of list.querySelectorAll('.is-leaving')) element.remove()

    const fresh: HTMLElement[] = []
    let place: Element | null = null
    for (const item of items) {
      let row = rows.get(item.id)
      if (!row) {
        row = create(item)
        rows.set(item.id, row)
        fresh.push(row.element)
      }
      row.update(item)
      const next: Element | null =
        place === null ? list.firstElementChild : place.nextElementSibling
      if (row.element !== next) {
        // moveBefore garde le clavier et ce qu'on y tape.
        if (row.element.isConnected) list.moveBefore(row.element, next)
        else list.insertBefore(row.element, next)
      }
      place = row.element
    }
    for (const element of gone) leave(element)

    // Le clavier était sur une ligne qui part : il va à celle qui la suit.
    if (gone.some((element) => element.contains(focused))) {
      const rest = [...rows.values()].map(({ element }) => element)
      const next = [...list.children]
        .slice(Math.max(0, focusedIndex))
        .find((element) => rest.includes(element as HTMLElement))
      const target =
        next ?? rest.at(-1) ?? followers.find(({ offsetParent }) => offsetParent !== null)
      target?.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true })
    }
    if (before) animate(before, fresh)
  }

  const animate = (before: Map<HTMLElement, number>, fresh: readonly HTMLElement[]): void => {
    const isReduced = prefersReducedMotion()
    for (const element of fresh) {
      element.animate(
        [
          {
            opacity: 0,
            ...(!isReduced && { transform: `translateY(${token('--tasks-line-drop-offset')})` })
          },
          { opacity: 1 }
        ],
        { duration: duration('--duree-moyen'), easing: pose() }
      )
    }
    if (isReduced) return
    for (const [element, top] of before) {
      if (element.classList.contains('is-leaving') || element.offsetParent === null) continue
      for (const animation of element.getAnimations()) {
        if (animation.id === GLIDE) animation.cancel()
      }
      const shift = top - element.getBoundingClientRect().top
      if (Math.abs(shift) < 1) continue
      element.animate([{ transform: `translateY(${String(shift)}px)` }, { transform: 'none' }], {
        id: GLIDE,
        duration: duration('--duree-long'),
        easing: pose()
      })
    }
  }

  return { sync }
}
