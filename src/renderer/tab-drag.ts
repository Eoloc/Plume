// Glisser-déposer des onglets, dans la barre latérale (de haut en bas) comme
// dans la barre horizontale (de gauche à droite). Pendant le glissement, tout
// se passe dans l'interface : l'onglet saisi suit la souris et les autres
// s'écartent pour lui faire de la place. Seul `transform` bouge, ce que le GPU
// anime sans recalculer la mise en page (60 fps). Au dépôt, la nouvelle
// position part au main par la commande tab.move ; la liste n'est réordonnée
// qu'à la réception du nouvel état, comme pour tout autre changement.
//
// Glisser à travers la liste range toujours l'onglet (PLU-91). Comme dans
// Arc, il peut aussi former une vue partagée avec un autre onglet (commande
// split.merge) : il suffit de s'attarder au milieu de celui-ci, qui
// s'illumine ; bouger franchement annule la proposition. La décision est
// prise par tab-drop-intent.ts, sur la mise en page affichée.
//
// Une vue partagée occupe une seule place de la liste (un cadre,
// .tab-group, avec ses deux onglets) : saisie par son cadre, elle se déplace
// en entier. Saisi seul, un de ses onglets glisse dans le cadre et, passé de
// l'autre côté, échange sa place avec l'autre onglet (commande split.swap) ;
// sorti du cadre, il quitte la vue partagée.
//
// Un onglet peut aussi être glissé hors de la liste, sur une cible (la grille
// des favoris, l'autre zone d'onglets : épinglés ou non). La liste, qui
// défile, couperait l'onglet qui en sort : une copie flottante, posée sur la
// barre, suit alors la souris, pendant que l'onglet attend estompé à sa place.
// Le dépôt est confié à la cible. La page affichée en est une aussi
// (page-drop-target.ts) : la barre garde la souris (capture du pointeur) même
// quand elle passe au-dessus de la page, une autre vue.
//
// Les pastilles des espaces sont aussi une cible (space-drop-target.ts,
// PLU-106), même pour le cadre entier d'une vue partagée : l'onglet part dans
// un autre espace. S'y attarder fait passer la fenêtre à cet espace avec
// l'onglet ; le glissement reprend alors dans la liste de l'espace
// d'arrivée (resume), sans relâcher le bouton.
//
// Échap, ou un relâchement que la barre ne voit pas, abandonne le
// glissement : rien ne change.
//
// Saisir un onglet pour le déplacer ne l'affiche pas : seul un clic (relâché
// sans avoir glissé) l'active. Un onglet pas encore chargé le reste.
//
// L'onglet saisi se soulève légèrement (tab-bar.css) ; lâché, il se pose avec
// un léger rebond (.is-dropped, tab-motion.ts), à sa nouvelle place ou à
// l'ancienne.
//
// Sous macOS, comme dans Dia, le pavé tactile fait un petit « clic » sous le
// doigt (PLU-100, haptics.ts) chaque fois que les autres onglets s'écartent
// pour une nouvelle place, qu'un onglet d'une vue partagée passe de l'autre
// côté, ou qu'un onglet s'illumine pour une vue partagée. Rien tant que la
// place ne change pas, ni au début ni à la fin du glisser.

import type { TabId } from '../shared/ipc'
import {
  dropIntent,
  dwellRemaining,
  trackDwell,
  type DropSlot,
  type Dwell
} from './tab-drop-intent'
import { haptic } from './haptics'
import { finishSlides } from './tab-motion'

// Direction de la liste : x pour une ligne d'onglets, y pour une colonne.
export type Axis = 'x' | 'y'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence :
// un simple clic, même un peu tremblé, ne déplace rien.
const DRAG_THRESHOLD = 4
// Vitesse maximale du défilement automatique, en fraction de la taille d'un
// onglet par image.
const MAX_SCROLL_STEP = 0.25
// Forme de la copie flottante d'un onglet qui quitte sa vue partagée, tant
// qu'il ne survole aucune cible : un onglet de toute la largeur (tab-bar.css).
const HALF_GHOST_CLASS = 'tab-ghost--tab'
// Marge (px) autour du cadre d'une vue partagée où l'un de ses onglets, saisi
// seul, y reste : il faut en sortir franchement pour quitter la vue partagée.
const FRAME_SLACK = 6

// Cible où déposer un onglet en dehors de la liste.
export interface TabDropTarget {
  // Un glissement commence (id : l'onglet saisi ; canSplit : il peut former
  // une vue partagée ; isGroup : c'est le cadre entier d'une vue partagée).
  begin?: (id: TabId, canSplit: boolean, isGroup: boolean) => void
  // Forme de la copie flottante au-dessus de la cible : celle de ce que
  // l'onglet va devenir (classe CSS, tab-bar.css).
  ghostClass: string
  // Vrai si la souris (coordonnées dans la page) est au-dessus de la cible ;
  // la cible montre alors où l'onglet serait déposé. canSplit : l'onglet
  // glissé peut former une vue partagée avec un onglet de la cible ;
  // isDwelling : la souris s'y est attardée (tab-drop-intent.ts).
  hover: (x: number, y: number, canSplit: boolean, isDwelling: boolean) => boolean
  // La souris a quitté la cible, ou le glissement est abandonné.
  leave: () => void
  // Renvoie vrai si la cible garde la copie flottante : l'onglet va la
  // rejoindre, et la cible la retirera à son arrivée. Sinon la copie s'efface.
  drop: (id: TabId, ghost: HTMLElement) => boolean
  // Glissement terminé, quelle qu'en soit l'issue (après un éventuel dépôt).
  end?: () => void
}

// Ce que le clic et le dépôt dans la liste demandent au main.
export interface TabDropActions {
  // Relâché sans avoir glissé : l'onglet visé s'affiche.
  activate: (id: TabId) => void
  // Nouvelle place, comptée en onglets parmi ceux de la liste.
  move: (id: TabId, index: number) => void
  // Vue partagée avec l'onglet visé.
  split: (id: TabId, target: TabId) => void
  // Les deux onglets de la vue partagée de cet onglet échangent leur place.
  swap: (id: TabId) => void
}

// Onglet d'une vue partagée saisi seul : tant que la souris reste dans le
// cadre, il y glisse de gauche à droite (les deux onglets y sont toujours
// côte à côte, quelle que soit la position de la barre).
interface Swap {
  frame: HTMLElement
  // L'autre onglet de la vue partagée.
  other: HTMLElement
  // Distance (px) de l'onglet saisi à l'autre onglet : positive si l'autre est à droite.
  distance: number
  // Position de la souris dans le cadre quand le bouton a été enfoncé.
  grab: number
  // Vrai si l'onglet saisi a dépassé la moitié du chemin vers l'autre côté.
  isSwapped: boolean
}

interface Drag {
  pointerId: number
  axis: Axis
  // Onglet saisi ; pour une vue partagée, l'un de ses onglets.
  id: TabId
  item: HTMLElement
  // Un onglet d'une vue partagée, saisi seul. Hors de son cadre, il la
  // quitte : il ne glisse pas dans la liste, sa copie flottante le montre
  // déjà hors de sa vue partagée, et sa zone (ownTarget) montre où il sera
  // déposé. Dans son cadre, il peut échanger sa place (swap).
  isHalf: boolean
  swap: Swap | null
  // L'onglet saisi peut former une vue partagée (un onglet qui affiche une page).
  canSplit: boolean
  // Places de la liste (onglets et vues partagées), dans l'ordre, et le
  // début et la taille de chacune le long de la liste, dans ses coordonnées
  // (défilement compris), au moment où le bouton a été enfoncé.
  items: HTMLElement[]
  starts: number[]
  sizes: number[]
  // Les autres places, et ce qu'en voit tab-drop-intent.ts : leur début dans
  // la liste resserrée (sans l'élément saisi).
  others: HTMLElement[]
  slots: DropSlot[]
  // Décalage des places que l'élément saisi dépasse : sa taille et l'espacement.
  shift: number
  // Taille de la plus petite place : la bande où la liste défile toute seule.
  edge: number
  // Position de départ de l'élément saisi, puis celle où il serait déposé
  // (comptée en places, sans lui).
  from: number
  to: number
  // Onglet au milieu duquel l'onglet saisi serait déposé (vue partagée).
  splitWith: HTMLElement | null
  // Position de la souris dans la liste quand le bouton a été enfoncé.
  grab: number
  // Position de la souris dans la page, le long de la liste.
  pointer: number
  // Position de la souris dans la page.
  client: { x: number; y: number }
  // Cibles possibles, cible survolée, et copie flottante de l'onglet tant
  // qu'il y en a une (ghostClass : sa forme).
  targets: readonly TabDropTarget[]
  target: TabDropTarget | null
  ghost: HTMLElement | null
  ghostClass: string | null
  // Faux tant que la souris n'a pas dépassé DRAG_THRESHOLD.
  isStarted: boolean
  // Boucle du défilement automatique (requestAnimationFrame).
  frame: number | null
  // Attente de la souris, presque immobile, et minuteur qui la termine :
  // une souris immobile n'envoie plus d'événement.
  dwell: Dwell | null
  dwellTimer: number | null
}

export interface TabDrag {
  // Abandonne le glissement en cours : les onglets reviennent à leur place.
  cancel: () => void
  // Souris du glissement en cours, null s'il n'y en a pas.
  pointer: () => { pointerId: number; client: { x: number; y: number } } | null
  // Ce que survole la souris a changé sans qu'elle bouge ici (l'onglet est
  // sorti de la fenêtre, ou y revient).
  refresh: () => void
  // Reprend le glissement de l'onglet `id` (ou du cadre de sa vue partagée,
  // isGroup) avec la souris toujours enfoncée, après un changement d'espace
  // (PLU-106) : l'onglet, centré sous la souris, glisse dans cette liste.
  resume: (id: TabId, isGroup: boolean, pointerId: number, client: { x: number; y: number }) => void
  // Le main a répondu au dépôt sans rien déplacer (dépôt refusé) : les
  // onglets restés décalés reviennent à leur place.
  settle: () => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

// Direction actuelle de la liste, d'après sa mise en page (la barre peut changer de position).
export function listAxis(list: HTMLElement): Axis {
  return getComputedStyle(list).flexDirection.startsWith('row') ? 'x' : 'y'
}

// Places d'une zone d'onglets : onglets seuls et vues partagées, sans ceux
// qui s'effacent (fermés, tab-motion.ts).
export function listSlots(zone: HTMLElement): HTMLElement[] {
  return Array.from(
    zone.querySelectorAll<HTMLElement>(':scope > :is(.tab, .tab-group):not(.is-leaving)')
  )
}

// Onglets d'une place : l'onglet lui-même, ou les deux d'une vue partagée.
export function slotTabs(slot: HTMLElement): HTMLElement[] {
  return slot.classList.contains('tab')
    ? [slot]
    : Array.from(slot.querySelectorAll<HTMLElement>(':scope > .tab'))
}

// Vrai si une place est un onglet seul qui affiche une page : on peut
// former une vue partagée avec lui.
export function canSplitWith(slot: HTMLElement): boolean {
  return slot.classList.contains('tab') && slot.classList.contains('has-page')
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

// Position `pointer` (dans la page) dans les coordonnées de la liste :
// depuis son début, défilement compris. La liste est mesurée à chaque fois.
function inList(list: HTMLElement, axis: Axis, pointer: number): number {
  const rect = list.getBoundingClientRect()
  return pointer - (axis === 'x' ? rect.left : rect.top) + scrollOf(list, axis)
}

// Vrai si la souris s'est attardée, presque immobile.
function isDwelling(current: Drag): boolean {
  return dwellRemaining(current.dwell, performance.now()) === 0
}

// Copie flottante d'un onglet, posée sur la barre, dans la forme que lui
// donne la cible (une tuile de favori, un onglet épinglé…) : on voit ce
// qu'il va devenir. tab-bar.ts s'en sert aussi pour faire voler un onglet
// d'une zone à l'autre.
export function createGhost(
  item: HTMLElement,
  container: HTMLElement,
  className: string
): HTMLElement {
  const ghost = item.cloneNode(true) as HTMLElement
  ghost.classList.add('tab-ghost', className)
  ghost.removeAttribute('role')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.transform = ''
  container.append(ghost)
  return ghost
}

// La copie s'efface à l'endroit du dépôt, où le favori apparaît.
function fadeOut(ghost: HTMLElement): void {
  const style = getComputedStyle(document.documentElement)
  const duration = parseFloat(style.getPropertyValue('--duree-court-sortie'))
  const easing = style.getPropertyValue('--ease-envol').trim()
  const animation = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration,
    easing,
    fill: 'forwards'
  })
  animation.onfinish = () => {
    ghost.remove()
  }
}

// Échange de place possible pour un onglet d'une vue partagée saisi seul
// (half), la souris à la position `x` ; null s'il manque l'autre onglet.
function createSwap(frame: HTMLElement, half: HTMLElement, x: number): Swap | null {
  const other = slotTabs(frame).find((tab) => tab !== half)
  if (!other) return null
  return {
    frame,
    other,
    distance: other.getBoundingClientRect().left - half.getBoundingClientRect().left,
    grab: x - frame.getBoundingClientRect().left,
    isSwapped: false
  }
}

// Montre l'onglet avec lequel l'onglet saisi formerait une vue partagée (null : aucun).
function markSplit(current: Drag, element: HTMLElement | null): void {
  if (current.splitWith === element) return
  current.splitWith?.classList.remove('is-split-target')
  element?.classList.add('is-split-target')
  current.splitWith = element
  // Un cran : l'onglet formerait une vue partagée.
  if (element) haptic('levelChange')
}

// targets : les cibles hors de la liste, par ordre de priorité. ownTarget :
// la liste vue comme une cible, pour un onglet qui quitte sa vue partagée.
// pageTarget : la page affichée, qui passe avant toutes les autres (elle ne
// répond que hors de la barre, là où les autres répondent encore).
// outsideTarget : hors de la fenêtre (PLU-137), avant même la page ; elle seule
// répond aussi quand la souris semble encore dans le cadre d'une vue partagée,
// les coordonnées de la barre s'arrêtant au bord de la fenêtre.
// spaceTarget : les pastilles des espaces, juste après (au-dessus d'elles,
// les zones d'onglets répondraient encore), pour tout ce qu'on glisse.
export function setupTabDrag(
  list: HTMLElement,
  actions: TabDropActions,
  targets: readonly TabDropTarget[],
  ownTarget: TabDropTarget,
  pageTarget: TabDropTarget,
  spaceTarget: TabDropTarget,
  outsideTarget: TabDropTarget
): TabDrag {
  let drag: Drag | null = null
  // Places restées décalées après un dépôt, en attendant la réponse du main.
  let dropped: HTMLElement[] = []

  // Crée la copie flottante de l'onglet saisi dans la forme `ghostClass`, ou
  // la retire (null). Les onglets reprennent alors leur place dans la liste.
  const setGhost = (current: Drag, ghostClass: string | null): void => {
    if (ghostClass === current.ghostClass) return
    current.ghost?.remove()
    current.ghostClass = ghostClass
    current.ghost = ghostClass
      ? createGhost(current.item, list.parentElement ?? list, ghostClass)
      : null
    current.item.classList.toggle('is-over-target', current.ghost !== null)
    for (const item of current.items) translate(item, 0, current.axis)
    current.to = current.from
    markSplit(current, null)
  }

  // Vrai si la souris est dans le cadre de la vue partagée de l'onglet saisi
  // (à FRAME_SLACK près). La liste a pu défiler : le cadre est mesuré à
  // chaque fois.
  const isInFrame = (current: Drag, swap: Swap): boolean => {
    const rect = swap.frame.getBoundingClientRect()
    const { x, y } = current.client
    return (
      x >= rect.left - FRAME_SLACK &&
      x <= rect.right + FRAME_SLACK &&
      y >= rect.top - FRAME_SLACK &&
      y <= rect.bottom + FRAME_SLACK
    )
  }

  // Dans son cadre, l'onglet saisi suit la souris sans en sortir. Passé la
  // moitié du chemin, l'autre onglet glisse à la place qu'il a laissée.
  const updateSwap = (current: Drag, swap: Swap): void => {
    for (const target of current.targets) target.leave()
    current.target = null
    setGhost(current, null)
    const { distance } = swap
    const position = current.client.x - swap.frame.getBoundingClientRect().left
    const offset = clamp(position - swap.grab, Math.min(0, distance), Math.max(0, distance))
    translate(current.item, offset, 'x')
    const isSwapped = Math.abs(offset) > Math.abs(distance) / 2
    if (isSwapped === swap.isSwapped) return
    swap.isSwapped = isSwapped
    haptic('alignment')
    translate(swap.other, isSwapped ? -distance : 0, 'x')
  }

  // Les deux onglets reprennent leur place dans le cadre.
  const leaveSwap = (current: Drag, swap: Swap): void => {
    swap.isSwapped = false
    translate(current.item, 0, 'x')
    translate(swap.other, 0, 'x')
  }

  // Au-dessus d'une cible, la copie flottante suit la souris, et les onglets
  // reprennent leur place dans la liste. Renvoie faux ailleurs.
  const updateOverTarget = (current: Drag): boolean => {
    const { client } = current
    // La première cible survolée l'emporte ; les autres retirent leur marque.
    const dwelling = isDwelling(current)
    const target =
      current.targets.find((candidate) =>
        candidate.hover(client.x, client.y, current.canSplit, dwelling)
      ) ?? null
    for (const other of current.targets) if (other !== target) other.leave()
    current.target = target
    // Un onglet qui quitte sa vue partagée garde sa copie, même hors des cibles.
    setGhost(current, target?.ghostClass ?? (current.isHalf ? HALF_GHOST_CLASS : null))
    if (!current.ghost) return false
    // La copie est centrée sous la souris.
    const x = current.client.x - current.ghost.offsetWidth / 2
    const y = current.client.y - current.ghost.offsetHeight / 2
    current.ghost.style.transform = `translate(${String(x)}px, ${String(y)}px)`
    return true
  }

  // Place l'élément saisi sous la souris (sans sortir de la liste) et
  // écarte les autres places autour de celle où il serait déposé. Une vue
  // partagée proposée (la souris s'attarde au milieu d'un onglet) met cet
  // onglet en évidence sans rien déplacer : les places restent écartées.
  const update = (current: Drag): void => {
    const { swap, client } = current
    const isOutside = outsideTarget.hover(client.x, client.y, current.canSplit, false)
    if (swap && !isOutside && isInFrame(current, swap)) {
      updateSwap(current, swap)
      return
    }
    if (swap) leaveSwap(current, swap)
    if (updateOverTarget(current)) return
    const { axis, from, starts, sizes, shift } = current
    const position = inList(list, axis, current.pointer)
    const first = starts[0] ?? 0
    const last = (starts[starts.length - 1] ?? 0) + (sizes[sizes.length - 1] ?? 0)
    const start = starts[from] ?? 0
    const offset = clamp(position - current.grab, first - start, last - (sizes[from] ?? 0) - start)
    translate(current.item, offset, axis)

    const layout = { slots: current.slots, shift, index: current.to }
    const intent = dropIntent(position, layout, isDwelling(current))
    markSplit(current, intent.kind === 'split' ? (current.others[intent.target] ?? null) : null)
    if (intent.kind === 'split' || intent.index === current.to) return
    const to = intent.index
    current.to = to
    haptic('alignment')
    // Chaque place quitte sa position de départ pour celle de la liste
    // affichée : sans l'élément saisi, et la place ouverte avant la place `to`.
    current.others.forEach((item, index) => {
      translate(item, (index >= to ? shift : 0) - (index >= from ? shift : 0), axis)
    })
  }

  // La souris a bougé (ou la liste a défilé sous elle) : l'attente reprend
  // si elle s'est éloignée, et la vue partagée sera proposée à son terme.
  const watchDwell = (current: Drag, isReset: boolean): void => {
    const now = performance.now()
    const { x, y } = current.client
    current.dwell = trackDwell(isReset ? null : current.dwell, x, y, now)
    if (current.dwellTimer !== null) clearTimeout(current.dwellTimer)
    current.dwellTimer = null
    const remaining = dwellRemaining(current.dwell, now)
    if (remaining === 0 || !current.canSplit) return
    current.dwellTimer = window.setTimeout(() => {
      current.dwellTimer = null
      if (drag === current) update(current)
    }, remaining)
  }

  // Près d'un bout de la liste, elle défile d'autant plus vite que la souris
  // s'approche du bord (ou le dépasse).
  const autoScroll = (current: Drag): void => {
    const rect = list.getBoundingClientRect()
    const [low, high] = current.axis === 'x' ? [rect.left, rect.right] : [rect.top, rect.bottom]
    const { edge } = current
    const depth =
      current.pointer < low + edge
        ? current.pointer - (low + edge)
        : Math.max(0, current.pointer - (high - edge))
    // Au-dessus d'une autre cible, ou dans le cadre d'une vue partagée, la
    // liste ne défile pas.
    const isOverList = current.ghost ? current.target === ownTarget : !current.isHalf
    if (depth !== 0 && isOverList) {
      const before = scrollOf(list, current.axis)
      const step = clamp(depth / edge, -1, 1) * edge * MAX_SCROLL_STEP
      if (current.axis === 'x') list.scrollLeft += step
      else list.scrollTop += step
      if (scrollOf(list, current.axis) !== before) {
        // D'autres onglets passent sous la souris : l'attente recommence.
        watchDwell(current, true)
        update(current)
      }
    }
    current.frame = requestAnimationFrame(() => {
      autoScroll(current)
    })
  }

  const start = (current: Drag): void => {
    current.isStarted = true
    // Le rebond du dépôt précédent ne s'applique plus aux onglets qui s'écartent.
    for (const item of current.items) item.classList.remove('is-dropped')
    // La souris reste « attachée » à l'onglet même quand elle sort de la barre.
    current.item.setPointerCapture(current.pointerId)
    list.classList.add('is-dragging')
    current.item.classList.add('is-dragging')
    const isGroup = current.item.classList.contains('tab-group')
    for (const target of current.targets) target.begin?.(current.id, current.canSplit, isGroup)
    autoScroll(current)
  }

  // Nouvelle place de l'élément saisi, comptée en onglets : ceux des places
  // qui le précèdent une fois déposé.
  const dropIndex = (current: Drag): number =>
    current.others.slice(0, current.to).reduce((count, item) => count + slotTabs(item).length, 0)

  const resetItems = (items: readonly HTMLElement[], axis: Axis): void => {
    for (const item of items) translate(item, 0, axis)
  }

  // L'élément lâché se pose avec un rebond : en revenant à sa place, ou en
  // glissant à la nouvelle quand le main l'y range (tab-motion.ts).
  const drop = (current: Drag): void => {
    current.item.classList.add('is-dropped')
  }
  list.addEventListener('transitionend', (event) => {
    if (event.propertyName === 'transform' && event.target instanceof Element) {
      event.target.classList.remove('is-dropped')
    }
  })

  // Termine le glissement. Déposé à une autre place, l'élément y reste
  // décalé jusqu'au nouvel état du main ; sinon tout revient en place en douceur.
  const finish = (isDropped: boolean): void => {
    const current = drag
    drag = null
    if (!current?.isStarted) return
    if (current.frame !== null) cancelAnimationFrame(current.frame)
    if (current.dwellTimer !== null) clearTimeout(current.dwellTimer)
    if (current.item.hasPointerCapture(current.pointerId)) {
      current.item.releasePointerCapture(current.pointerId)
    }
    list.classList.remove('is-dragging')
    current.item.classList.remove('is-dragging')
    const { ghost, target, splitWith, swap } = current
    markSplit(current, null)
    const end = (): void => {
      for (const other of current.targets) other.end?.()
    }

    if (ghost) {
      // Déposé sur une cible : l'onglet, lui, est resté à sa place. Si la
      // cible garde la copie, il y attend estompé que le nouvel état le range.
      if (!isDropped || !target) {
        target?.leave()
        ghost.remove()
        current.item.classList.remove('is-over-target')
      } else if (!target.drop(current.id, ghost)) {
        fadeOut(ghost)
        current.item.classList.remove('is-over-target')
      }
    } else if (swap) {
      // Lâché dans son cadre, passé de l'autre côté : les deux onglets
      // restent décalés jusqu'au nouvel état du main.
      drop(current)
      if (isDropped && swap.isSwapped) {
        dropped = [current.item, swap.other]
        actions.swap(current.id)
      } else {
        leaveSwap(current, swap)
      }
    } else if (isDropped && splitWith) {
      drop(current)
      dropped = current.items
      actions.split(current.id, Number(splitWith.dataset['tabId']))
    } else if (isDropped && current.to !== current.from) {
      drop(current)
      dropped = current.items
      actions.move(current.id, dropIndex(current))
    } else {
      drop(current)
      resetItems(current.items, current.axis)
    }
    end()
  }

  // Prépare le glissement de `item` : un onglet, ou le cadre `group` d'une
  // vue partagée (isHalf : un onglet de celle-ci, saisi seul), avec la souris
  // au point `client`. null s'il n'est pas à une place de la liste.
  const prepare = (
    item: HTMLElement,
    group: HTMLElement | null,
    isHalf: boolean,
    pointerId: number,
    client: { x: number; y: number }
  ): Drag | null => {
    const items = listSlots(list)
    const slot = isHalf ? group : item
    const from = slot ? items.indexOf(slot) : -1
    if (from === -1) return null

    const axis = listAxis(list)
    // Un réordonnancement qui glisse encore : les places sont mesurées une fois atteintes.
    finishSlides([...items, ...items.flatMap(slotTabs)])
    const rects = items.map((element) => element.getBoundingClientRect())
    const origin = inList(list, axis, 0)
    const starts = rects.map((rect) => origin + (axis === 'x' ? rect.left : rect.top))
    const sizes = rects.map((rect) => (axis === 'x' ? rect.width : rect.height))
    const style = getComputedStyle(list)
    const gap = parseFloat(axis === 'x' ? style.columnGap : style.rowGap) || 0
    const shift = (sizes[from] ?? 0) + gap
    const isGroup = item === group
    const canSplit = !isGroup && item.classList.contains('has-page')
    // Liste resserrée : les places qui suivent l'élément saisi remontent de sa taille.
    const others = items.filter((_, index) => index !== from)
    const slots = items.flatMap((element, index): DropSlot[] =>
      index === from
        ? []
        : [
            {
              start: (starts[index] ?? 0) - (index > from ? shift : 0),
              size: sizes[index] ?? 0,
              canSplit: canSplit && canSplitWith(element)
            }
          ]
    )
    const pointer = axis === 'x' ? client.x : client.y
    return {
      pointerId,
      axis,
      id: Number((isGroup ? slotTabs(item)[0] : item)?.dataset['tabId']),
      item,
      isHalf,
      swap: isHalf && group ? createSwap(group, item, client.x) : null,
      canSplit,
      items,
      starts,
      sizes,
      others,
      slots,
      shift,
      edge: Math.min(...sizes),
      from,
      to: from,
      splitWith: null,
      grab: inList(list, axis, pointer),
      pointer,
      client,
      // Une vue partagée entière ne se déplace que dans sa zone, vers un autre
      // espace ou une autre fenêtre. Un onglet qui la quitte peut aussi revenir
      // dans sa zone.
      targets: isGroup
        ? [outsideTarget, spaceTarget]
        : [outsideTarget, pageTarget, spaceTarget, ...(isHalf ? [ownTarget] : []), ...targets],
      target: null,
      ghost: null,
      ghostClass: null,
      isStarted: false,
      frame: null,
      dwell: null,
      dwellTimer: null
    }
  }

  list.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag || !(event.target instanceof Element)) return
    // Les boutons fermer et son gardent leur clic : ils n'affichent pas l'onglet.
    if (event.target.closest('.tab__close, .tab__audio')) return
    // Un onglet seul, un onglet d'une vue partagée, ou le cadre de celle-ci.
    // Même seul, un onglet peut être glissé vers une cible.
    const tab = event.target.closest<HTMLElement>('.tab')
    const group = event.target.closest<HTMLElement>('.tab-group')
    const isHalf = tab !== null && group !== null && tab.parentElement === group
    const item = isHalf ? tab : (tab ?? group)
    if (!item) return
    drag = prepare(item, group, isHalf, event.pointerId, { x: event.clientX, y: event.clientY })
  })

  // Écouté dans toute la barre : d'un geste vif, la souris a déjà quitté la
  // liste, ou la fenêtre, au premier mouvement (PLU-137).
  window.addEventListener('pointermove', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    // Bouton relâché sans que l'interface le voie (hors de la fenêtre…) : rien à déplacer.
    if ((event.buttons & 1) === 0) {
      finish(false)
      return
    }
    const moved = Math.hypot(event.clientX - drag.client.x, event.clientY - drag.client.y)
    drag.pointer = pointerOf(event, drag.axis)
    if (!drag.isStarted) {
      // Dans toutes les directions : un onglet sort de sa vue partagée par le côté.
      if (moved < DRAG_THRESHOLD) return
      start(drag)
    }
    drag.client = { x: event.clientX, y: event.clientY }
    watchDwell(drag, false)
    update(drag)
  })

  // Relâché sans avoir glissé : c'est un clic, l'onglet s'affiche. Pour une
  // vue partagée saisie par son cadre, l'onglet que celui-ci désigne.
  window.addEventListener('pointerup', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    const { item, isStarted } = drag
    // L'onglet est déposé là où le bouton est relâché, même si la souris a
    // bougé depuis le dernier déplacement vu (hors de la fenêtre, par exemple).
    if (isStarted) {
      drag.pointer = pointerOf(event, drag.axis)
      drag.client = { x: event.clientX, y: event.clientY }
      update(drag)
    }
    finish(true)
    if (!isStarted) actions.activate(Number(item.dataset['tabId']))
  })
  // Glissement interrompu par le système (perte de la souris, Alt+Tab…).
  list.addEventListener('pointercancel', () => {
    finish(false)
  })
  list.addEventListener('lostpointercapture', () => {
    finish(false)
  })
  // Échap abandonne le glissement : les onglets reviennent à leur place.
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !drag?.isStarted) return
    event.preventDefault()
    finish(false)
  })

  return {
    cancel: () => {
      finish(false)
      dropped = []
    },
    pointer: () =>
      drag?.isStarted ? { pointerId: drag.pointerId, client: { ...drag.client } } : null,
    refresh: () => {
      if (drag?.isStarted) update(drag)
    },
    resume: (id, isGroup, pointerId, client) => {
      if (drag) return
      const tab = list.querySelector<HTMLElement>(`.tab[data-tab-id="${String(id)}"]`)
      const parent = tab?.parentElement
      const group = parent?.classList.contains('tab-group') ? parent : null
      // Un onglet seul a quitté sa vue partagée ; le cadre est parti en entier.
      if (!tab || (group !== null) !== isGroup) return
      const item = group ?? tab
      const current = prepare(item, group, false, pointerId, client)
      if (!current) return
      // La souris a pu être relâchée entre-temps : plus rien à glisser.
      try {
        item.setPointerCapture(pointerId)
      } catch {
        return
      }
      // L'élément repart centré sous la souris.
      current.grab = (current.starts[current.from] ?? 0) + (current.sizes[current.from] ?? 0) / 2
      drag = current
      start(current)
      watchDwell(current, true)
      update(current)
    },
    settle: () => {
      if (drag?.isStarted) return
      resetItems(dropped, listAxis(list))
      dropped = []
    }
  }
}
