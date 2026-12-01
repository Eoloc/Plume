// Favoris de la barre, comme dans Arc : une grille d'icônes en haut de la
// barre latérale, une rangée d'icônes dans la barre horizontale. Elle ne
// montre que les favoris qu'on y met soi-même ; les dossiers (favoris
// importés, rangés) sont dans le panneau Favoris (src/renderer/bookmarks.ts). Un clic ouvre
// le favori (son onglet s'il est déjà ouvert), le clic du milieu l'ouvre dans
// un nouvel onglet, le clic droit affiche son menu (renommer, changer
// l'adresse, retirer). On réordonne les favoris en les glissant, et un onglet
// glissé dans la grille devient un favori.
//
// Comme pour les onglets, le main reste la seule source de vérité : chaque
// geste devient une commande du registre, et la grille attend la nouvelle
// liste pour se mettre à jour. Les déplacements sont animés par `transform`
// seulement (technique FLIP, comme dans tab-bar.ts).

import { formatAddress } from '../shared/address'
import {
  bookmarkName,
  type Bookmark,
  type BookmarkId,
  type BookmarksState
} from '../shared/bookmarks'
import type { TabId, TabsState } from '../shared/ipc'
import { pinnedZoneStart } from './tab-bar'
import { listAxis, type TabDropTarget } from './tab-drag'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence :
// un simple clic, même un peu tremblé, ne déplace rien.
const DRAG_THRESHOLD = 4

// Éléments de la barre placés après la grille : quand elle gagne ou perd une
// ligne, ils glissent à leur nouvelle place au lieu de sauter.
const FOLLOWING_ELEMENTS = '.bar__pinned, .bar__separator, .tab-list, .bar__new-tab'

interface FavoriteItem {
  root: HTMLElement
  favicon: HTMLImageElement
  faviconUrl: string | null
}

interface Point {
  x: number
  y: number
}

interface FavoriteDrag {
  pointerId: number
  id: BookmarkId
  item: HTMLElement
  // Favoris de la grille, dans l'ordre, au moment où le bouton a été enfoncé.
  items: HTMLElement[]
  // Centre de chaque emplacement de la grille, au départ.
  slots: Point[]
  // Position de départ du favori saisi, puis celle où il serait déposé.
  from: number
  to: number
  start: Point
  // Faux tant que la souris n'a pas dépassé DRAG_THRESHOLD.
  isStarted: boolean
}

function createFavoriteItem(id: BookmarkId): FavoriteItem {
  const root = document.createElement('div')
  root.className = 'favorite'
  root.setAttribute('role', 'link')
  root.dataset['bookmarkId'] = String(id)

  const favicon = document.createElement('img')
  favicon.className = 'favorite__favicon'
  favicon.alt = ''
  favicon.draggable = false
  // Le site ne voit pas d'où vient la demande de son icône.
  favicon.referrerPolicy = 'no-referrer'
  root.append(favicon)

  // Comme pour les onglets : l'icône du site n'apparaît qu'une fois chargée,
  // l'icône par défaut reste affichée en cas d'erreur.
  favicon.addEventListener('load', () => {
    root.classList.add('has-favicon')
  })
  return { root, favicon, faviconUrl: null }
}

function updateFavoriteItem(item: FavoriteItem, bookmark: Bookmark, isActive: boolean): void {
  const { root } = item
  const name = bookmarkName(bookmark)
  root.classList.toggle('is-active', isActive)
  root.setAttribute('aria-label', name)
  root.title = `${name}\n${formatAddress(bookmark.url)}`
  if (bookmark.favicon !== item.faviconUrl) {
    item.faviconUrl = bookmark.favicon
    root.classList.remove('has-favicon')
    if (bookmark.favicon) item.favicon.src = bookmark.favicon
    else item.favicon.removeAttribute('src')
  }
}

function center(element: Element): Point {
  const rect = element.getBoundingClientRect()
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

// Position (index) de l'emplacement le plus proche du point.
function closestSlot(slots: readonly Point[], point: Point): number {
  let closest = 0
  slots.forEach((slot, index) => {
    if (distance(slot, point) < distance(slots[closest] ?? slot, point)) closest = index
  })
  return closest
}

function translate2d(element: HTMLElement, x: number, y: number): void {
  element.style.transform = x === 0 && y === 0 ? '' : `translate(${String(x)}px, ${String(y)}px)`
}

// Durée et courbe d'animation lues dans les design tokens (tokens.css).
function motion(): KeyframeAnimationOptions | null {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  const style = getComputedStyle(document.documentElement)
  return {
    duration: parseFloat(style.getPropertyValue('--duration-normal')),
    easing: style.getPropertyValue('--ease-out').trim()
  }
}

// Fait glisser un élément de son ancienne position (`before`) à la nouvelle.
function slideFrom(element: Element, before: DOMRect, options: KeyframeAnimationOptions): void {
  const after = element.getBoundingClientRect()
  const x = before.left - after.left
  const y = before.top - after.top
  if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return
  element.animate(
    [{ transform: `translate(${String(x)}px, ${String(y)}px)` }, { transform: 'none' }],
    options
  )
}

export interface Favorites {
  // Cible du glisser-déposer des onglets (src/renderer/tab-drag.ts).
  dropTarget: TabDropTarget
}

export function setupFavorites(bar: HTMLElement): Favorites {
  const { bookmarks, commands, tabs } = window.plume

  const grid = bar.querySelector<HTMLElement>('.bar__favorites')
  const tabList = bar.querySelector<HTMLElement>('.tab-list')
  if (!grid || !tabList) throw new Error('Éléments des favoris introuvables')

  const items = new Map<BookmarkId, FavoriteItem>()
  // Faux jusqu'au premier affichage : au démarrage, rien ne glisse.
  let isRendered = false
  let state: Bookmark[] = []
  let activeUrl: string | null = null
  let drag: FavoriteDrag | null = null
  // Favori marqué comme point de dépôt d'un onglet glissé.
  let dropMark: HTMLElement | null = null

  const updateActive = (): void => {
    for (const bookmark of state) {
      const item = items.get(bookmark.id)
      if (item) updateFavoriteItem(item, bookmark, bookmark.url === activeUrl)
    }
  }

  const render = (next: Bookmark[]): void => {
    cancelDrag()
    state = next
    const options = isRendered ? motion() : null
    isRendered = true
    // Positions avant le changement (décalages en cours compris) : celles des
    // favoris et celles des éléments qui suivent la grille.
    const following = Array.from(bar.querySelectorAll<HTMLElement>(FOLLOWING_ELEMENTS))
    const before = new Map<Element, DOMRect>(
      [...Array.from(items.values(), ({ root }) => root), ...following].map((element) => [
        element,
        element.getBoundingClientRect()
      ])
    )

    const ids = new Set(next.map(({ id }) => id))
    for (const [id, item] of items) {
      if (ids.has(id)) continue
      item.root.remove()
      items.delete(id)
    }
    next.forEach((bookmark, index) => {
      let item = items.get(bookmark.id)
      if (!item) {
        item = createFavoriteItem(bookmark.id)
        items.set(bookmark.id, item)
      }
      // Le décalage d'un glissement est retiré sans transition : c'est
      // l'animation ci-dessous qui mène le favori à sa nouvelle place.
      item.root.style.transition = 'none'
      item.root.style.transform = ''
      updateFavoriteItem(item, bookmark, bookmark.url === activeUrl)
      const current = grid.children[index] ?? null
      if (current !== item.root) grid.insertBefore(item.root, current)
    })
    // Le navigateur applique la nouvelle disposition avant que les
    // transitions ne reviennent.
    grid.getBoundingClientRect()
    for (const { root } of items.values()) root.style.transition = ''

    if (!options) return
    for (const [element, rect] of before) {
      if (element.isConnected) slideFrom(element, rect, options)
    }
  }

  // Glisser-déposer des favoris pour les réordonner : le favori saisi suit la
  // souris, les autres glissent vers leur nouvel emplacement.
  const update = (current: FavoriteDrag, pointer: Point): void => {
    const { slots, from } = current
    const start = slots[from]
    if (!start) return
    const x = pointer.x - current.start.x
    const y = pointer.y - current.start.y
    translate2d(current.item, x, y)
    const to = closestSlot(slots, { x: start.x + x, y: start.y + y })
    if (to === current.to) return
    current.to = to
    current.items.forEach((item, index) => {
      if (item === current.item) return
      const target =
        index + (from < index && index <= to ? -1 : 0) + (to <= index && index < from ? 1 : 0)
      const origin = slots[index]
      const destination = slots[target]
      if (origin && destination) {
        translate2d(item, destination.x - origin.x, destination.y - origin.y)
      }
    })
  }

  const finishDrag = (isDropped: boolean): void => {
    const current = drag
    drag = null
    if (!current?.isStarted) return
    if (current.item.hasPointerCapture(current.pointerId)) {
      current.item.releasePointerCapture(current.pointerId)
    }
    grid.classList.remove('is-dragging')
    current.item.classList.remove('is-dragging')
    // Déposé à une autre place, le favori y reste jusqu'à la nouvelle liste du main.
    if (isDropped && current.to !== current.from) {
      commands.run('bookmark.move', { id: current.id, parent: 'grid', index: current.to })
    } else {
      for (const item of current.items) item.style.transform = ''
    }
  }

  function cancelDrag(): void {
    finishDrag(false)
  }

  // Favoris dans l'ordre de la grille.
  const gridItems = (): HTMLElement[] =>
    Array.from(grid.querySelectorAll<HTMLElement>(':scope > .favorite'))

  const favoriteFromEvent = (event: Event): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>('.favorite') : null

  const idOf = (element: HTMLElement): BookmarkId => Number(element.dataset['bookmarkId'])

  grid.addEventListener('pointerdown', (event) => {
    const item = favoriteFromEvent(event)
    if (event.button !== 0 || drag || !item) return
    const elements = gridItems()
    drag = {
      pointerId: event.pointerId,
      id: idOf(item),
      item,
      items: elements,
      slots: elements.map(center),
      from: elements.indexOf(item),
      to: elements.indexOf(item),
      start: { x: event.clientX, y: event.clientY },
      isStarted: false
    }
  })

  grid.addEventListener('pointermove', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    // Bouton relâché sans que l'interface le voie (hors de la fenêtre…).
    if ((event.buttons & 1) === 0) {
      cancelDrag()
      return
    }
    const pointer = { x: event.clientX, y: event.clientY }
    if (!drag.isStarted) {
      if (distance(pointer, drag.start) < DRAG_THRESHOLD) return
      drag.isStarted = true
      drag.item.setPointerCapture(drag.pointerId)
      grid.classList.add('is-dragging')
      drag.item.classList.add('is-dragging')
    }
    update(drag, pointer)
  })

  // Relâché sans avoir glissé : c'est un clic, le favori s'ouvre.
  grid.addEventListener('pointerup', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    const { id, isStarted } = drag
    finishDrag(true)
    if (!isStarted) commands.run('bookmark.open', id)
  })
  grid.addEventListener('pointercancel', cancelDrag)
  grid.addEventListener('lostpointercapture', cancelDrag)

  // Clic du milieu : le favori s'ouvre dans un nouvel onglet.
  grid.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault()
  })
  grid.addEventListener('auxclick', (event) => {
    const item = favoriteFromEvent(event)
    const bookmark = item ? state.find(({ id }) => id === idOf(item)) : undefined
    if (bookmark && event.button === 1) commands.run('tab.new', bookmark.url)
  })

  // Clic droit : menu du favori, affiché par le main.
  grid.addEventListener('contextmenu', (event) => {
    const item = favoriteFromEvent(event)
    if (!item) return
    event.preventDefault()
    commands.run('bookmark.menu', idOf(item))
  })

  // Onglet glissé jusqu'aux favoris : tout ce qui précède l'espace des onglets
  // épinglés (la grille, et au-dessus) sert de cible. Le favori est inséré
  // avant ou après celui dont la souris est la plus proche, ce qu'indique un
  // trait ; une grille vide le reçoit en premier.
  const markDrop = (element: HTMLElement | null, side: 'before' | 'after'): void => {
    if (dropMark && dropMark !== element) {
      dropMark.classList.remove('is-drop-before', 'is-drop-after')
    }
    dropMark = element
    element?.classList.toggle('is-drop-before', side === 'before')
    element?.classList.toggle('is-drop-after', side === 'after')
  }

  let dropIndex = 0
  const dropTarget: TabDropTarget = {
    // La copie de l'onglet prend la forme d'une tuile de favori (son icône seule).
    ghostClass: 'tab-ghost--tile',
    hover: (x, y) => {
      const isOver = (listAxis(tabList) === 'x' ? x : y) < pinnedZoneStart(bar)
      if (!isOver) {
        dropTarget.leave()
        return false
      }
      const elements = gridItems()
      const index = closestSlot(elements.map(center), { x, y })
      const element = elements[index] ?? null
      const isAfter = element !== null && x > center(element).x
      dropIndex = element ? index + (isAfter ? 1 : 0) : 0
      markDrop(element, isAfter ? 'after' : 'before')
      return true
    },
    leave: () => {
      markDrop(null, 'before')
    },
    // L'onglet reste à sa place : sa copie s'efface là où le favori apparaît.
    drop: (tabId: TabId) => {
      dropTarget.leave()
      commands.run('bookmark.add', { tabId, index: dropIndex })
      return false
    }
  }

  // Le favori de la page affichée est mis en avant, comme l'onglet actif.
  const onTabsChange = (tabsState: TabsState): void => {
    const active = tabsState.tabs.find(({ id }) => id === tabsState.activeTabId)
    const url = active?.url ?? null
    if (url === activeUrl) return
    activeUrl = url
    updateActive()
  }
  tabs.onStateChange(onTabsChange)
  void tabs.getState().then(onTabsChange)

  // Les dossiers ne s'affichent que dans le panneau Favoris.
  const onBookmarksChange = (bookmarksState: BookmarksState): void => {
    render(bookmarksState.grid)
  }
  bookmarks.onStateChange(onBookmarksChange)
  void bookmarks.getState().then(onBookmarksChange)

  return { dropTarget }
}
