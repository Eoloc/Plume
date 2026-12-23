// Favoris de la barre, comme dans Arc : une grille de tuiles en haut de la
// barre latérale, une rangée d'icônes dans la barre horizontale. Elle ne
// montre que les favoris et les dossiers qu'on y met soi-même ; les autres
// dossiers (favoris importés, rangés) sont dans le panneau Favoris
// (src/renderer/bookmarks.ts). Un clic ouvre le favori (son onglet s'il est
// déjà ouvert), Ctrl+clic (Cmd+clic sous macOS) ou le clic du milieu l'ouvre
// toujours dans un nouvel onglet, le clic droit affiche son menu (renommer,
// changer l'adresse, retirer).
//
// Dossiers de la grille : leur tuile montre les icônes de leurs premiers
// favoris. Un clic l'ouvre : dans la barre latérale, il se déplie sur place,
// sous sa rangée, dans un cadre léger (un nouveau clic, Échap ou un clic
// ailleurs le referme) ; dans la barre horizontale, son contenu s'affiche
// dans un panneau sous la tuile (src/renderer/folder.ts).
//
// Glisser-déposer : on réordonne les tuiles en les glissant ; un favori lâché
// au milieu d'un autre forme un dossier avec lui (comme deux onglets forment
// une vue partagée), lâché au milieu d'un dossier il y entre, en dernier. Un
// dossier survolé un moment pendant le glissement s'ouvre, pour choisir la
// place. Un favori glissé hors du cadre d'un dossier ouvert en sort, vers la
// grille. Un onglet glissé dans la grille devient un favori (ou entre dans
// le dossier sur lequel on le lâche). Sous macOS, comme pour les onglets, le
// pavé tactile fait un petit « clic » (PLU-100) quand les tuiles s'écartent
// pour une nouvelle place ou que la marque passe à une autre tuile.
//
// Comme pour les onglets, le main reste la seule source de vérité : chaque
// geste devient une commande du registre, et la grille attend le nouvel état
// pour se mettre à jour. Les déplacements sont animés par `transform`
// seulement (technique FLIP, comme dans tab-bar.ts).

import { formatAddress } from '../shared/address'
import {
  bookmarkName,
  countBookmarks,
  findBookmarkNode,
  flattenBookmarks,
  formatBookmarkCount,
  isBookmarkFolder,
  listBookmarks,
  listFolders,
  MAX_BOOKMARK_TITLE_LENGTH,
  type BookmarkFolder,
  type BookmarkId,
  type BookmarkNode,
  type BookmarksState
} from '../shared/bookmarks'
import type { TabId, TabsState } from '../shared/ipc'
import { closeDropCase, openDropCase } from './drop-case'
import { haptic, hapticCue } from './haptics'
import { favoriteMoment } from './joy-moments'
import { middleOf, type Joys } from './joys'
import { isNewTabClick, NEW_TAB_CLICK_HINT } from './platform'
import { barZonesOf } from './tab-bar'
import { listAxis, type TabDropTarget } from './tab-drag'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence :
// un simple clic, même un peu tremblé, ne déplace rien.
const DRAG_THRESHOLD = 4
// Part de la tuile, depuis chacun de ses bords, où lâcher la tuile glissée la
// range avant ou après elle ; au milieu, elle forme un dossier avec elle (ou
// entre dans le dossier). Même logique que les onglets (tab-drag.ts).
const GROUP_EDGE = 0.25
// Temps (ms) passé au milieu d'un dossier fermé, pendant un glissement, avant
// qu'il s'ouvre (barre latérale).
const DRAG_OPEN_DELAY = 700
// Icônes de favoris en miniature sur la tuile d'un dossier.
const FOLDER_PREVIEW_COUNT = 4
// Après un geste dans le cadre d'un dossier (ouvrir un favori, menu), la
// barre peut perdre le clavier (la page s'affiche) : le cadre reste ouvert.
const FRAME_BLUR_GRACE_MS = 600

// Éléments de la barre placés après la grille : quand elle gagne ou perd une
// ligne, ils glissent à leur nouvelle place au lieu de sauter.
const FOLLOWING_ELEMENTS = '.bar__pinned, .bar__separator, .tab-list, .bar__new-tab'

interface FavoriteItem {
  root: HTMLElement
  // Favori : son icône ; dossier : les miniatures de ses premiers favoris.
  favicon: HTMLImageElement | null
  faviconUrl: string | null
  previews: HTMLElement | null
  previewKey: string | null
}

interface Point {
  x: number
  y: number
}

// Liste de tuiles où déposer : la grille, ou le dossier montré dans le cadre.
// rects : place de chaque tuile, sans les décalages du glissement.
interface Zone {
  parent: 'grid' | BookmarkId
  tiles: HTMLElement[]
  rects: DOMRect[]
}

// Ce que ferait le dépôt : déplacer (à cette place de cette liste), former un
// dossier avec un favori, ou entrer dans un dossier.
type FavoriteDrop =
  | { type: 'move'; parent: 'grid' | BookmarkId; index: number }
  | { type: 'group'; target: BookmarkId }
  | { type: 'into'; folder: BookmarkId }

interface FavoriteDrag {
  pointerId: number
  id: BookmarkId
  isFolder: boolean
  item: HTMLElement
  // Zone de départ, et toutes les zones (la grille, le cadre ouvert).
  home: Zone
  zones: Zone[]
  // Place de départ dans sa zone, puis celle où il serait déposé.
  from: number
  to: number
  // Écart entre la souris et le centre de la tuile saisie.
  grab: Point
  start: Point
  pointer: Point
  // Faux tant que la souris n'a pas dépassé DRAG_THRESHOLD.
  isStarted: boolean
  drop: FavoriteDrop | null
}

// Dossier déplié dans la barre latérale : le dossier de la grille, puis les
// sous-dossiers où l'on est entré (trail), et son cadre.
interface OpenFolder {
  trail: BookmarkId[]
  element: HTMLElement
  back: HTMLButtonElement
  title: HTMLElement
  list: HTMLElement
  empty: HTMLElement
  items: Map<BookmarkId, FavoriteItem>
  rename: HTMLInputElement | null
}

function createFavoriteItem(node: BookmarkNode): FavoriteItem {
  const root = document.createElement('div')
  root.className = 'favorite'
  root.setAttribute('role', 'link')
  root.dataset['bookmarkId'] = String(node.id)

  if (isBookmarkFolder(node)) {
    root.classList.add('favorite--folder')
    root.setAttribute('role', 'button')
    const previews = document.createElement('span')
    previews.className = 'favorite__previews'
    previews.setAttribute('aria-hidden', 'true')
    root.append(previews)
    return { root, favicon: null, faviconUrl: null, previews, previewKey: null }
  }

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
  return { root, favicon, faviconUrl: null, previews: null, previewKey: null }
}

// Miniatures d'un dossier : les icônes de ses premiers favoris (sous-dossiers
// compris), une case discrète pour un site sans icône ; un dossier vide garde
// l'icône de dossier.
function updatePreviews(item: FavoriteItem, folder: BookmarkFolder): void {
  const { previews } = item
  if (!previews) return
  const shown = flattenBookmarks(folder.children).slice(0, FOLDER_PREVIEW_COUNT)
  const key = shown.map(({ favicon }) => favicon ?? '').join('\n') + `#${String(shown.length)}`
  if (key === item.previewKey) return
  item.previewKey = key
  item.root.classList.toggle('has-previews', shown.length > 0)
  previews.replaceChildren(
    ...shown.map(({ favicon }) => {
      const mini = document.createElement('span')
      mini.className = 'favorite__mini'
      if (favicon) {
        const image = document.createElement('img')
        image.alt = ''
        image.draggable = false
        image.referrerPolicy = 'no-referrer'
        image.addEventListener('load', () => {
          mini.classList.add('has-favicon')
        })
        image.src = favicon
        mini.append(image)
      }
      return mini
    })
  )
}

function updateFavoriteItem(
  item: FavoriteItem,
  node: BookmarkNode,
  activeUrl: string | null
): void {
  const { root } = item
  if (isBookmarkFolder(node)) {
    const count = formatBookmarkCount(countBookmarks(node.children))
    root.classList.toggle(
      'is-active',
      activeUrl !== null && flattenBookmarks(node.children).some(({ url }) => url === activeUrl)
    )
    root.setAttribute('aria-label', node.name)
    root.title = `${node.name}\n${count}`
    updatePreviews(item, node)
    return
  }
  const name = bookmarkName(node)
  root.classList.toggle('is-active', node.url === activeUrl)
  root.setAttribute('aria-label', name)
  root.title = `${name}\n${formatAddress(node.url)}\n${NEW_TAB_CLICK_HINT}`
  if (node.favicon !== item.faviconUrl && item.favicon) {
    item.faviconUrl = node.favicon
    root.classList.remove('has-favicon')
    if (node.favicon) item.favicon.src = node.favicon
    else item.favicon.removeAttribute('src')
  }
}

function center(rect: DOMRect): Point {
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

// Vrai si le point est au milieu de la tuile, loin de ses bords.
function isInner(rect: DOMRect, point: Point): boolean {
  const x = (point.x - rect.left) / rect.width
  const y = (point.y - rect.top) / rect.height
  return x > GROUP_EDGE && x < 1 - GROUP_EDGE && y > GROUP_EDGE && y < 1 - GROUP_EDGE
}

function contains(rect: DOMRect, point: Point): boolean {
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  )
}

function translate2d(element: HTMLElement, x: number, y: number): void {
  element.style.transform = x === 0 && y === 0 ? '' : `translate(${String(x)}px, ${String(y)}px)`
}

// Durée et courbe d'animation lues dans les design tokens (tokens.css).
function motion(): KeyframeAnimationOptions | null {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null
  const style = getComputedStyle(document.documentElement)
  return {
    duration: parseFloat(style.getPropertyValue('--duree-moyen')),
    easing: style.getPropertyValue('--ease-pose').trim()
  }
}

// Fait glisser un élément de son ancienne position (`before`) à la nouvelle.
function slideFrom(element: Element, before: DOMRect, options: KeyframeAnimationOptions): boolean {
  const after = element.getBoundingClientRect()
  const x = before.left - after.left
  const y = before.top - after.top
  if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) return false
  element.animate(
    [{ transform: `translate(${String(x)}px, ${String(y)}px)` }, { transform: 'none' }],
    options
  )
  return true
}

// Plus grand identifiant connu : un dossier créé ensuite en aura un plus grand.
function maxId(state: BookmarksState): BookmarkId {
  let max = 0
  for (const { bookmark } of listBookmarks(state)) max = Math.max(max, bookmark.id)
  for (const { folder } of listFolders(state)) max = Math.max(max, folder.id)
  return max
}

function isVerticalBar(): boolean {
  return document.documentElement.dataset['orientation'] !== 'horizontal'
}

export interface Favorites {
  // Cible du glisser-déposer des onglets (src/renderer/tab-drag.ts).
  dropTarget: TabDropTarget
}

export function setupFavorites(bar: HTMLElement, joys: Joys): Favorites {
  const { bookmarks, commands, tabs } = window.plume

  const grid = bar.querySelector<HTMLElement>('.bar__favorites')
  const tabList = bar.querySelector<HTMLElement>('.tab-list')
  if (!grid || !tabList) throw new Error('Éléments des favoris introuvables')

  const items = new Map<BookmarkId, FavoriteItem>()
  // Faux jusqu'au premier affichage : au démarrage, rien ne glisse.
  let isRendered = false
  let state: BookmarksState = { grid: [], folders: [] }
  let activeUrl: string | null = null
  let drag: FavoriteDrag | null = null
  let open: OpenFolder | null = null
  // Dossier qu'un dépôt vient de créer : le premier dossier plus récent que
  // cet identifiant est le nouveau, à renommer dès son arrivée.
  let awaitedFolderAfter: BookmarkId | null = null
  // Tuile marquée pendant un glissement (trait, dossier ou favori visé).
  let marked: HTMLElement | null = null
  const markCue = hapticCue()
  // Dossier fermé survolé pendant un glissement, et le moment où il s'ouvrira.
  let openTimer: { id: BookmarkId; timer: number } | null = null
  // Dernier geste dans le cadre d'un dossier (voir FRAME_BLUR_GRACE_MS).
  let lastFrameAction = 0

  const gridItems = (): HTMLElement[] =>
    Array.from(grid.querySelectorAll<HTMLElement>(':scope > .favorite'))

  const frameItems = (): HTMLElement[] =>
    open ? Array.from(open.list.querySelectorAll<HTMLElement>(':scope > .favorite')) : []

  const shownFolder = (): BookmarkFolder | null => {
    const id = open?.trail.at(-1)
    const node = id === undefined ? null : findBookmarkNode(state, id)
    return node && isBookmarkFolder(node) ? node : null
  }

  const nodeOf = (element: HTMLElement): BookmarkNode | null =>
    findBookmarkNode(state, Number(element.dataset['bookmarkId']))

  const idOf = (element: HTMLElement): BookmarkId => Number(element.dataset['bookmarkId'])

  // Place les tuiles d'une liste dans l'ordre, en gardant celles qui y sont
  // déjà (leur icône ne se recharge pas). Le cadre du dossier ouvert, posé
  // dans la grille entre deux tuiles, reste en place.
  const reconcile = (
    container: HTMLElement,
    nodes: readonly BookmarkNode[],
    tiles: Map<BookmarkId, FavoriteItem>
  ): void => {
    const ids = new Set(nodes.map(({ id }) => id))
    for (const [id, item] of tiles) {
      if (ids.has(id)) continue
      item.root.remove()
      tiles.delete(id)
    }
    let previous: Element | null = null
    for (const node of nodes) {
      let item = tiles.get(node.id)
      if (!item) {
        item = createFavoriteItem(node)
        tiles.set(node.id, item)
      }
      // Le décalage d'un glissement est retiré sans transition : c'est
      // l'animation FLIP qui mène la tuile à sa nouvelle place.
      item.root.style.transition = 'none'
      item.root.style.transform = ''
      updateFavoriteItem(item, node, activeUrl)
      // Le cadre du dossier ouvert peut se trouver entre deux tuiles : on le saute.
      let next: Element | null = previous
        ? previous.nextElementSibling
        : container.firstElementChild
      if (next && !next.classList.contains('favorite')) next = next.nextElementSibling
      if (next !== item.root) container.insertBefore(item.root, next)
      previous = item.root
    }
  }

  // Nombre de colonnes de la grille de la barre latérale.
  const columnCount = (): number => {
    const columns = getComputedStyle(grid).gridTemplateColumns
    return columns === 'none' ? 1 : Math.max(1, columns.trim().split(/\s+/).length)
  }

  // Le cadre se place sous la rangée du dossier ouvert, sur toute la largeur.
  const placeFrame = (): void => {
    if (!open) return
    const rootId = open.trail[0]
    const index = state.grid.findIndex(({ id }) => id === rootId)
    const tiles = gridItems()
    const columns = columnCount()
    const last = Math.min(tiles.length - 1, Math.floor(index / columns) * columns + columns - 1)
    const anchor = tiles[last]
    if (anchor && anchor.nextElementSibling !== open.element) anchor.after(open.element)
  }

  // Contenu du cadre : nom du dossier montré, ses favoris et sous-dossiers.
  const renderFrame = (): void => {
    if (!open) return
    while (open.trail.length > 0 && !shownFolder()) open.trail.pop()
    const rootId = open.trail[0]
    const folder = shownFolder()
    if (!folder || rootId === undefined || !state.grid.some(({ id }) => id === rootId)) {
      open.element.remove()
      open = null
      for (const element of grid.querySelectorAll('.favorite.is-open')) {
        element.classList.remove('is-open')
      }
      return
    }
    open.back.hidden = open.trail.length < 2
    open.title.textContent = folder.name
    open.title.title = `${folder.name}\nDouble-cliquer pour renommer`
    open.element.setAttribute('aria-label', folder.name)
    reconcile(open.list, folder.children, open.items)
    open.empty.hidden = folder.children.length > 0
    for (const [id, item] of items) item.root.classList.toggle('is-open', id === rootId)
    placeFrame()
  }

  const createFrame = (trail: BookmarkId[]): OpenFolder => {
    const element = document.createElement('div')
    element.className = 'favorite-folder'
    element.setAttribute('role', 'group')

    const header = document.createElement('div')
    header.className = 'favorite-folder__header'
    const back = document.createElement('button')
    back.type = 'button'
    back.className = 'favorite-folder__back'
    back.setAttribute('aria-label', 'Dossier parent')
    back.title = 'Dossier parent'
    const title = document.createElement('span')
    title.className = 'favorite-folder__title'
    header.append(back, title)

    const list = document.createElement('div')
    list.className = 'favorite-folder__grid'
    const empty = document.createElement('p')
    empty.className = 'favorite-folder__empty'
    empty.textContent = 'Dossier vide : glisse-y un favori ou un onglet'
    element.append(header, list, empty)

    back.addEventListener('click', () => {
      if (!open || open.trail.length < 2) return
      withFlip(() => {
        open?.trail.pop()
        renderFrame()
      })
    })
    title.addEventListener('dblclick', () => {
      startRename()
    })
    return { trail, element, back, title, list, empty, items: new Map(), rename: null }
  }

  // Enregistre les positions, applique le changement, puis fait glisser les
  // tuiles, le cadre et ce qui suit la grille de leur ancienne place à la
  // nouvelle. Le contenu du cadre ne glisse que si le cadre lui-même n'a pas
  // bougé (sinon il le suit déjà).
  const withFlip = (change: () => void, animate = true): void => {
    const options = isRendered && animate ? motion() : null
    const frameBefore = open?.element.isConnected ? open.element : null
    const following = Array.from(bar.querySelectorAll<HTMLElement>(FOLLOWING_ELEMENTS))
    const outer = [...Array.from(items.values(), ({ root }) => root), ...following]
    if (frameBefore) outer.push(frameBefore)
    const before = new Map<Element, DOMRect>(
      outer.map((element) => [element, element.getBoundingClientRect()])
    )
    const inner = new Map<Element, DOMRect>(
      frameItems().map((element) => [element, element.getBoundingClientRect()])
    )
    change()
    // Le navigateur applique la nouvelle disposition avant que les
    // transitions ne reviennent.
    grid.getBoundingClientRect()
    for (const { root } of items.values()) root.style.transition = ''
    for (const { root } of open?.items.values() ?? []) root.style.transition = ''
    if (!options) return
    let isFrameMoved = false
    for (const [element, rect] of before) {
      if (!element.isConnected) continue
      const moved = slideFrom(element, rect, options)
      if (element === open?.element) isFrameMoved = moved
    }
    // Un cadre qui vient d'apparaître s'ouvre en fondu, en glissant un peu.
    if (open && open.element !== frameBefore) {
      open.element.animate(
        [{ opacity: 0, transform: 'translateY(calc(-1 * var(--space-1)))' }, { opacity: 1 }],
        options
      )
      return
    }
    if (isFrameMoved) return
    for (const [element, rect] of inner) {
      if (element.isConnected) slideFrom(element, rect, options)
    }
  }

  const render = (): void => {
    cancelDrag()
    withFlip(() => {
      reconcile(grid, state.grid, items)
      renderFrame()
    })
    isRendered = true
  }

  // Ouvre un dossier de la grille sous sa rangée (barre latérale), ou dans un
  // sous-dossier du cadre. animate : faux pendant un glissement, où les
  // positions sont relues aussitôt.
  const openFolder = (trail: BookmarkId[], animate = true): void => {
    finishRename(true)
    withFlip(() => {
      if (open && open.trail[0] === trail[0]) {
        open.trail = trail
      } else {
        open?.element.remove()
        open = createFrame(trail)
      }
      renderFrame()
    }, animate)
  }

  const closeFolder = (): void => {
    if (!open) return
    finishRename(true)
    withFlip(() => {
      open?.element.remove()
      open = null
      for (const { root } of items.values()) root.classList.remove('is-open')
    })
  }

  // Clic sur la tuile d'un dossier de la grille.
  const toggleFolder = (tile: HTMLElement): void => {
    const id = idOf(tile)
    if (!isVerticalBar()) {
      const rect = tile.getBoundingClientRect()
      commands.run('bookmark.showFolder', {
        id,
        anchor: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
      })
      return
    }
    if (open?.trail[0] === id) closeFolder()
    else openFolder([id])
  }

  // Renommage sur place du dossier montré dans le cadre : Entrée (ou un clic
  // ailleurs) enregistre, Échap annule.
  function finishRename(isSaved: boolean): void {
    const current = open
    const field = current?.rename
    if (!current || !field) return
    current.rename = null
    field.replaceWith(current.title)
    const folder = shownFolder()
    const value = field.value.trim()
    if (isSaved && folder && value !== '' && value !== folder.name) {
      commands.run('bookmark.update', { id: folder.id, title: value })
    }
  }

  function startRename(): void {
    const current = open
    const folder = shownFolder()
    if (!current || !folder || current.rename) return
    const field = document.createElement('input')
    field.className = 'favorite-folder__rename'
    field.type = 'text'
    field.spellcheck = false
    field.maxLength = MAX_BOOKMARK_TITLE_LENGTH
    field.value = folder.name
    field.placeholder = 'Nom du dossier'
    field.setAttribute('aria-label', 'Nom du dossier')
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finishRename(true)
      else if (event.key === 'Escape') finishRename(false)
      else return
      event.preventDefault()
      // Échap ferme le renommage, pas le dossier.
      event.stopPropagation()
    })
    field.addEventListener('blur', () => {
      finishRename(true)
    })
    current.rename = field
    current.title.replaceWith(field)
    field.focus()
    field.select()
  }

  // Un dossier créé par un dépôt (favori lâché sur un autre) : il s'ouvre, et
  // son nom se saisit sur place ; dans la barre horizontale, dans la palette.
  const revealCreatedFolder = (): boolean => {
    if (awaitedFolderAfter === null) return false
    const after = awaitedFolderAfter
    const created = listFolders(state).find(({ folder }) => folder.id > after)?.folder
    if (!created) return false
    awaitedFolderAfter = null
    if (!isVerticalBar()) {
      commands.run('bookmark.renameFolder', created.id)
      return false
    }
    const isRoot = state.grid.some(({ id }) => id === created.id)
    const trail = isRoot ? [created.id] : [...(open?.trail ?? []), created.id]
    openFolder(trail)
    startRename()
    return true
  }

  // Tuile marquée pendant un glissement : un trait avant ou après elle, ou
  // toute la tuile (dossier où entrer, favori avec qui former un dossier).
  const mark = (
    element: HTMLElement | null,
    kind: 'is-drop-before' | 'is-drop-after' | 'is-drop-into' | 'is-group-target' | null
  ): void => {
    if (marked && (marked !== element || kind === null)) {
      marked.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into', 'is-group-target')
    }
    marked = kind === null ? null : element
    markCue(marked, kind)
    if (!element || kind === null) return
    for (const name of ['is-drop-before', 'is-drop-after', 'is-drop-into', 'is-group-target']) {
      element.classList.toggle(name, name === kind)
    }
  }

  const clearOpenTimer = (): void => {
    if (openTimer) window.clearTimeout(openTimer.timer)
    openTimer = null
  }

  // Dossier fermé de la grille survolé en son milieu : il s'ouvre au bout
  // d'un moment (barre latérale), pour choisir la place de ce qu'on y dépose.
  const watchOpen = (folder: BookmarkId | null, onOpen: () => void): void => {
    if (folder === null || !isVerticalBar() || open?.trail[0] === folder) {
      clearOpenTimer()
      return
    }
    if (openTimer?.id === folder) return
    clearOpenTimer()
    const timer = window.setTimeout(() => {
      openTimer = null
      openFolder([folder], false)
      onOpen()
    }, DRAG_OPEN_DELAY)
    openTimer = { id: folder, timer }
  }

  const zoneOf = (parent: 'grid' | BookmarkId, tiles: HTMLElement[]): Zone => ({
    parent,
    tiles,
    rects: tiles.map((tile) => tile.getBoundingClientRect())
  })

  // Zones où déposer : la grille, et le cadre du dossier ouvert.
  const currentZones = (): Zone[] => {
    const zones = [zoneOf('grid', gridItems())]
    const folder = shownFolder()
    if (open && folder) zones.push(zoneOf(folder.id, frameItems()))
    return zones
  }

  // Zone sous la souris : le cadre ouvert, sinon la grille (et ses abords),
  // sinon aucune.
  const zoneAt = (zones: readonly Zone[], point: Point): Zone | null => {
    const frame = zones.find(({ parent }) => parent !== 'grid')
    if (frame && open && contains(open.element.getBoundingClientRect(), point)) return frame
    const area = grid.getBoundingClientRect()
    const margin = 8
    const isOverGrid =
      point.x >= area.left - margin &&
      point.x <= area.right + margin &&
      point.y >= area.top - margin &&
      point.y <= area.bottom + margin
    return isOverGrid ? (zones.find(({ parent }) => parent === 'grid') ?? null) : null
  }

  // Ce que permet la tuile visée en son milieu : entrer dans un dossier, ou
  // former un dossier avec un favori (seulement pour un favori glissé). Un
  // dossier ne va ni en lui-même, ni dans ses sous-dossiers.
  const targetOf = (
    tile: HTMLElement,
    isFolderDragged: boolean,
    id: BookmarkId | null
  ): FavoriteDrop | null => {
    const node = nodeOf(tile)
    if (!node || node.id === id) return null
    if (isBookmarkFolder(node)) {
      if (isFolderDragged && id !== null && open?.trail.includes(id)) return null
      return { type: 'into', folder: node.id }
    }
    return isFolderDragged || id === null ? null : { type: 'group', target: node.id }
  }

  // Les tuiles de la zone de départ reprennent leur place.
  const resetShift = (current: FavoriteDrag): void => {
    if (current.to === current.from) return
    current.to = current.from
    for (const tile of current.home.tiles) {
      if (tile !== current.item) tile.style.transform = ''
    }
  }

  // Glissement d'une tuile : elle suit la souris ; dans sa zone, les autres
  // glissent vers leur nouvelle place ; ailleurs, un trait montre où elle irait.
  const update = (current: FavoriteDrag, pointer: Point): void => {
    current.pointer = pointer
    const natural = current.home.rects[current.from]
    if (!natural) return
    const origin = center(natural)
    translate2d(
      current.item,
      pointer.x - current.grab.x - origin.x,
      pointer.y - current.grab.y - origin.y
    )
    const zone = zoneAt(current.zones, pointer)
    const isOwnFrame = zone !== null && zone.parent !== 'grid' && open?.trail.includes(current.id)
    if (!zone || isOwnFrame) {
      resetShift(current)
      mark(null, null)
      watchOpen(null, () => undefined)
      // Sorti du cadre d'un dossier : le favori revient dans la grille, à la fin.
      current.drop =
        !zone && current.home.parent !== 'grid'
          ? { type: 'move', parent: 'grid', index: state.grid.length }
          : null
      return
    }
    const slots = zone.rects.map(center)
    const slot = closestSlot(slots, pointer)
    if (zone === current.home) {
      // Comme pour les onglets : au milieu d'une tuile (à sa place de
      // départ), les autres reprennent leur place et cette tuile est visée ;
      // près de ses bords, les tuiles s'écartent.
      const tile = zone.tiles[slot]
      const rect = zone.rects[slot]
      const target =
        tile && rect && tile !== current.item && isInner(rect, pointer)
          ? targetOf(tile, current.isFolder, current.id)
          : null
      if (target && tile) {
        resetShift(current)
        current.drop = target
        mark(tile, target.type === 'into' ? 'is-drop-into' : 'is-group-target')
        watchOpen(
          target.type === 'into' && zone.parent === 'grid' && current.home.parent === 'grid'
            ? target.folder
            : null,
          () => {
            relayout(current)
          }
        )
        return
      }
      mark(null, null)
      watchOpen(null, () => undefined)
      if (slot !== current.to) {
        current.to = slot
        haptic('alignment')
        const { from, to } = current
        zone.tiles.forEach((element, index) => {
          if (element === current.item) return
          const destination =
            index + (from < index && index <= to ? -1 : 0) + (to <= index && index < from ? 1 : 0)
          const a = slots[index]
          const b = slots[destination]
          if (a && b) translate2d(element, b.x - a.x, b.y - a.y)
        })
      }
      current.drop =
        current.to === current.from
          ? null
          : { type: 'move', parent: zone.parent, index: current.to }
      return
    }
    // Une autre zone : la tuile visée en son milieu, sinon un trait.
    resetShift(current)
    watchOpen(null, () => undefined)
    const tile = zone.tiles[slot]
    const rect = zone.rects[slot]
    if (!tile || !rect) {
      mark(null, null)
      current.drop = { type: 'move', parent: zone.parent, index: 0 }
      return
    }
    const target = isInner(rect, pointer) ? targetOf(tile, current.isFolder, current.id) : null
    if (target) {
      current.drop = target
      mark(tile, target.type === 'into' ? 'is-drop-into' : 'is-group-target')
      return
    }
    const isAfter = pointer.x > center(rect).x
    mark(tile, isAfter ? 'is-drop-after' : 'is-drop-before')
    current.drop = { type: 'move', parent: zone.parent, index: slot + (isAfter ? 1 : 0) }
  }

  // Un dossier vient de s'ouvrir pendant le glissement : les places sont relues.
  const relayout = (current: FavoriteDrag): void => {
    if (drag !== current) return
    // Les tuiles reprennent leur place sans transition, pour la relire aussitôt.
    for (const tile of current.home.tiles) {
      if (tile === current.item) continue
      tile.style.transition = 'none'
      tile.style.transform = ''
    }
    const transform = current.item.style.transform
    current.item.style.transform = ''
    current.zones = currentZones()
    current.item.style.transform = transform
    for (const tile of current.home.tiles) tile.style.transition = ''
    const home = current.zones.find(({ parent }) => parent === current.home.parent)
    if (!home) {
      cancelDrag()
      return
    }
    current.home = home
    current.from = home.tiles.indexOf(current.item)
    current.to = current.from
    current.drop = null
    mark(null, null)
    update(current, current.pointer)
  }

  const finishDrag = (isDropped: boolean): void => {
    const current = drag
    drag = null
    clearOpenTimer()
    mark(null, null)
    if (!current?.isStarted) return
    if (current.item.hasPointerCapture(current.pointerId)) {
      current.item.releasePointerCapture(current.pointerId)
    }
    grid.classList.remove('is-dragging')
    current.item.classList.remove('is-dragging')
    const { drop } = current
    // Déposé ailleurs, la tuile reste là jusqu'au nouvel état du main.
    if (!isDropped || !drop) {
      for (const tile of current.home.tiles) tile.style.transform = ''
      return
    }
    if (drop.type === 'group') {
      awaitedFolderAfter = maxId(state)
      commands.run('bookmark.group', { id: current.id, target: drop.target })
    } else if (drop.type === 'into') {
      const folder = findBookmarkNode(state, drop.folder)
      const index = folder && isBookmarkFolder(folder) ? folder.children.length : 0
      commands.run('bookmark.move', { id: current.id, parent: drop.folder, index })
    } else {
      commands.run('bookmark.move', { id: current.id, parent: drop.parent, index: drop.index })
    }
  }

  function cancelDrag(): void {
    finishDrag(false)
  }

  const favoriteFromEvent = (event: Event): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>('.favorite') : null

  // Tuile du cadre ouvert (et non de la grille).
  const isFrameTile = (tile: HTMLElement): boolean =>
    open !== null && tile.parentElement === open.list

  grid.addEventListener('pointerdown', (event) => {
    const item = favoriteFromEvent(event)
    if (event.button !== 0 || drag || !item) return
    const node = nodeOf(item)
    if (!node) return
    const zones = currentZones()
    const home = zones.find(({ tiles }) => tiles.includes(item))
    if (!home) return
    const from = home.tiles.indexOf(item)
    const rect = home.rects[from]
    if (!rect) return
    const origin = center(rect)
    const pointer = { x: event.clientX, y: event.clientY }
    drag = {
      pointerId: event.pointerId,
      id: node.id,
      isFolder: isBookmarkFolder(node),
      item,
      home,
      zones,
      from,
      to: from,
      grab: { x: pointer.x - origin.x, y: pointer.y - origin.y },
      start: pointer,
      pointer,
      isStarted: false,
      drop: null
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
      finishRename(true)
      drag.isStarted = true
      drag.item.setPointerCapture(drag.pointerId)
      grid.classList.add('is-dragging')
      drag.item.classList.add('is-dragging')
    }
    update(drag, pointer)
  })

  // Relâché sans avoir glissé : c'est un clic. Un favori s'ouvre (dans un
  // nouvel onglet si Ctrl, ou Cmd sous macOS, est enfoncé) ; un
  // dossier de la grille s'ouvre ou se ferme, un sous-dossier s'affiche dans
  // le cadre.
  grid.addEventListener('pointerup', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    const { item, isStarted, isFolder, id } = drag
    finishDrag(true)
    if (isStarted) return
    if (!isFolder) {
      if (isFrameTile(item)) lastFrameAction = performance.now()
      commands.run(isNewTabClick(event) ? 'bookmark.openNewTab' : 'bookmark.open', id)
    } else if (isFrameTile(item) && open) {
      openFolder([...open.trail, id])
    } else {
      toggleFolder(item)
    }
  })
  grid.addEventListener('pointercancel', cancelDrag)
  grid.addEventListener('lostpointercapture', cancelDrag)

  // Clic du milieu : le favori s'ouvre dans un nouvel onglet.
  grid.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault()
  })
  grid.addEventListener('auxclick', (event) => {
    const item = favoriteFromEvent(event)
    const node = item ? nodeOf(item) : null
    if (node && !isBookmarkFolder(node) && event.button === 1) {
      if (item && isFrameTile(item)) lastFrameAction = performance.now()
      commands.run('bookmark.openNewTab', node.id)
    }
  })

  // Clic droit : menu du favori ou du dossier, affiché par le main.
  grid.addEventListener('contextmenu', (event) => {
    const item = favoriteFromEvent(event)
    if (!item) return
    event.preventDefault()
    lastFrameAction = performance.now()
    commands.run('bookmark.menu', idOf(item))
  })

  // Le cadre se referme d'un clic hors de la grille, d'Échap, ou quand la
  // barre perd le clavier (clic sur la page).
  document.addEventListener('pointerdown', (event) => {
    if (open && event.target instanceof Node && !grid.contains(event.target)) closeFolder()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !open) return
    if (drag?.isStarted) cancelDrag()
    else closeFolder()
  })
  window.addEventListener('blur', () => {
    if (open && !drag && performance.now() - lastFrameAction > FRAME_BLUR_GRACE_MS) closeFolder()
  })

  // La largeur de la barre (nombre de colonnes) ou sa position change : le
  // cadre se replace, ou se ferme dans la barre horizontale.
  let gridWidth = 0
  new ResizeObserver(() => {
    const width = grid.getBoundingClientRect().width
    if (width === gridWidth) return
    gridWidth = width
    if (!open) return
    if (isVerticalBar()) placeFrame()
    else closeFolder()
  }).observe(grid)

  // Onglet glissé jusqu'aux favoris : tout ce qui précède l'espace des onglets
  // épinglés (la grille, son cadre, et au-dessus) sert de cible. Une grille
  // vide ouvre sa case « Ajouter aux favoris » (drop-case.ts). Le favori est
  // inséré avant ou après la tuile dont la souris est la plus proche, ce
  // qu'indique un trait ; une grille vide le reçoit en premier. Lâché au
  // milieu d'un dossier, il y entre (et le dossier s'ouvre si on attend).
  let tabDrop: { folder: BookmarkId | null; index: number } = { folder: null, index: 0 }
  const dropTarget: TabDropTarget = {
    // La copie de l'onglet prend la forme d'une tuile de favori (son icône seule).
    ghostClass: 'tab-ghost--tile',
    hover: (x, y) => {
      const pinnedStart = barZonesOf(bar).pinned
      if ((listAxis(tabList) === 'x' ? x : y) >= pinnedStart) {
        dropTarget.leave()
        return false
      }
      if (gridItems().length === 0) openDropCase(bar, 'favorite', pinnedStart)
      const point = { x, y }
      const zones = currentZones()
      const zone = zoneAt(zones, point) ?? zones[0]
      if (!zone) return false
      const folderId = zone.parent === 'grid' ? null : zone.parent
      const index = closestSlot(zone.rects.map(center), point)
      const tile = zone.tiles[index] ?? null
      const rect = zone.rects[index]
      const target = tile && rect && isInner(rect, point) ? targetOf(tile, true, null) : null
      if (tile && target?.type === 'into') {
        const folder = findBookmarkNode(state, target.folder)
        tabDrop = {
          folder: target.folder,
          index: folder && isBookmarkFolder(folder) ? folder.children.length : 0
        }
        mark(tile, 'is-drop-into')
        if (zone.parent === 'grid') watchOpen(target.folder, () => undefined)
        return true
      }
      watchOpen(null, () => undefined)
      const isAfter = tile !== null && rect !== undefined && x > center(rect).x
      tabDrop = { folder: folderId, index: tile ? index + (isAfter ? 1 : 0) : 0 }
      mark(tile, tile ? (isAfter ? 'is-drop-after' : 'is-drop-before') : null)
      return true
    },
    leave: () => {
      mark(null, null)
      clearOpenTimer()
      closeDropCase(bar, 'favorite')
    },
    // L'onglet reste à sa place : sa copie s'efface là où le favori apparaît.
    drop: (tabId: TabId) => {
      dropTarget.leave()
      const { folder, index } = tabDrop
      commands.run('bookmark.add', folder === null ? { tabId, index } : { tabId, index, folder })
      return false
    }
  }

  // Le favori de la page affichée (et le dossier qui le contient) est mis en
  // avant, comme l'onglet actif.
  const onTabsChange = (tabsState: TabsState): void => {
    const active = tabsState.tabs.find(({ id }) => id === tabsState.activeTabId)
    const url = active?.url ?? null
    if (url === activeUrl) return
    activeUrl = url
    const refresh = (tiles: Map<BookmarkId, FavoriteItem>): void => {
      for (const [id, item] of tiles) {
        const node = findBookmarkNode(state, id)
        if (node) updateFavoriteItem(item, node, activeUrl)
      }
    }
    refresh(items)
    if (open) refresh(open.items)
  }
  tabs.onStateChange(onTabsChange)
  void tabs.getState().then(onTabsChange)

  // Un favori de plus (PLU-124) : une étoile éclot dans sa tuile, puis fond dans
  // l'icône du site. Rangé dans un dossier fermé, il n'a pas de tuile : c'est
  // celle du dossier, déjà là, qui la reçoit.
  const bloom = (id: BookmarkId): void => {
    const own = items.get(id) ?? open?.items.get(id)
    const holder = [...(open?.items ?? []), ...items].find(([folderId]) => {
      const node = findBookmarkNode(state, folderId)
      return (
        node && isBookmarkFolder(node) && findBookmarkNode({ grid: node.children, folders: [] }, id)
      )
    })?.[1]
    const tile = (own ?? holder)?.root
    const center = tile ? middleOf(tile) : null
    if (!tile || !center) return
    const { x, y } = center
    // Taille au repos : l'animation d'entrée a déjà pu la réduire.
    const k = Math.min(tile.offsetWidth / 84, tile.offsetHeight / 68)
    const isPlaying = joys.play('favorite', {
      anchor: tile,
      box: { left: x - 110 * k, top: y - 110 * k, right: x + 110 * k, bottom: y + 130 * k },
      create: ({ area, palette }) => favoriteMoment({ x, y, k, area }, palette),
      onFrame: ({ time, tile: [width, height], icon }) => {
        if (own) tile.style.scale = `${String(width)} ${String(height)}`
        const before = own ? 0 : Math.max(0, 1 - time / 0.12)
        tile.style.setProperty('--joy-icon', Math.max(before, icon).toFixed(3))
      },
      onEnd: () => {
        tile.classList.remove('is-blooming')
        tile.style.scale = ''
        tile.style.removeProperty('--joy-icon')
      }
    })
    if (isPlaying) tile.classList.add('is-blooming')
  }

  const onBookmarksChange = ({ addedId, ...bookmarksState }: BookmarksState): void => {
    state = bookmarksState
    render()
    if (addedId !== undefined) bloom(addedId)
    revealCreatedFolder()
  }
  bookmarks.onStateChange(onBookmarksChange)
  void bookmarks.getState().then(onBookmarksChange)

  return { dropTarget }
}
