// Onglets de la barre, en colonne (barre latérale) ou en ligne (barre
// horizontale) : affiche les onglets envoyés par le main (titre, favicon,
// indicateur de chargement) et transforme les clics et les glisser-déposer en
// commandes du registre. Les onglets épinglés ont leur propre zone, au-dessus
// du séparateur, comme dans Arc : glisser un onglet d'une zone à l'autre
// l'épingle ou le désépingle. Le main reste la seule source de vérité :
// l'interface ne modifie jamais la liste elle-même, elle attend le nouvel état.
// Au changement d'espace, les onglets du nouvel espace arrivent en glissant
// depuis le côté où il se trouve dans la barre. Les deux onglets d'une vue
// partagée n'occupent qu'une place, côte à côte dans un même cadre, comme dans Arc.
// Un onglet glissé sur la page affichée forme une vue partagée avec elle.
// Un onglet qui joue du son affiche un haut-parleur (barré s'il est coupé) :
// un clic dessus coupe ou rétablit le son, sans afficher l'onglet (PLU-77) ;
// la molette dessus monte ou baisse le son de l'onglet de 5 %, sans faire
// défiler la liste, et la bulle du volume le montre (PLU-96, volume-bubble.ts).
// Tout ce qui change dans la barre est animé (PLU-83, tab-motion.ts) : le
// fond de l'onglet actif glisse d'un onglet à l'autre, un nouvel onglet sort
// du bouton « + » ou de l'onglet qui l'a ouvert, un onglet fermé s'efface et
// les autres remontent, un onglet épinglé vole jusqu'à sa nouvelle place.
// Un onglet en veille (PLU-93) est grisé : son infobulle dit depuis quand on
// ne l'a pas regardé ; un clic le réveille.

import type { FrameState, TabId, TabState, TabsState } from '../shared/ipc'
import type { SpaceId } from '../shared/spaces'
import {
  muteToggleLabel,
  TAB_VOLUME_STEP,
  tabAudio,
  volumeIcon,
  volumeLabel
} from '../shared/tab-audio'
import { asleepNote } from '../shared/tab-sleep'
import { DEFAULT_ZOOM, zoomLabel } from '../shared/zoom'
import { labelButton, withShortcut } from './commands'
import { closeDropCase, dropCaseSize, openDropCase } from './drop-case'
import { createFeather } from './feather'
import { hapticCue } from './haptics'
import type { Joys } from './joys'
import { mediaUsage } from './navigation'
import { createOutsideDropTarget } from './outside-drop-target'
import { createPageDropTarget } from './page-drop-target'
import { createSpaceDropTarget } from './space-drop-target'
import type { VolumeBubble } from './volume-bubble'
import { createWheelSteps } from './volume-slider'
import { tabChanges } from './tab-changes'
import { carryAway } from './tidy-cloud'
import {
  archiveDuration,
  barEdge,
  cascadeDelay,
  centerOf,
  enter,
  fadeHighlight,
  fly,
  leave,
  readMotion,
  slideFrom,
  slideHighlight,
  type Point
} from './tab-motion'
import {
  canSplitWith,
  createGhost,
  listAxis,
  listSlots,
  setupTabDrag,
  slotTabs,
  type Axis,
  type TabDropTarget
} from './tab-drag'
import { barZoneAt, barZones, isOverMiddle } from './tab-drop-intent'

// Éléments d'un onglet, gardés d'un rendu à l'autre : on ne met à jour que ce
// qui change, sans recréer le DOM (pas de clignotement des icônes).
interface TabItem {
  root: HTMLElement
  // Fond de l'onglet quand il est actif (tab-motion.ts, slideHighlight).
  highlight: HTMLElement
  favicon: HTMLImageElement
  title: HTMLElement
  audio: HTMLButtonElement
  faviconUrl: string | null
  // Haut-parleur affiché (son, coupé, volume), pour ne le mettre à jour qu'à
  // un changement.
  audioKey: string
  // Infobulle sans la mention de la mise en veille, et dernier affichage de
  // l'onglet s'il est en veille (null sinon) : la durée se recalcule au survol.
  tooltip: string
  asleepSince: number | null
}

// Onglet déposé dans l'autre zone, en route vers sa nouvelle place : la copie
// flottante attend là où il a été lâché, jusqu'au nouvel état du main.
interface Landing {
  id: TabId
  ghost: HTMLElement
}

// Place de la barre : un onglet seul, ou les deux onglets d'une vue partagée,
// de gauche à droite.
type Slot = [TabState] | [TabState, TabState]

// Le main garde les deux onglets d'une vue partagée voisins, dans la même zone.
function slotsOf(state: TabsState): Slot[] {
  const slots: Slot[] = []
  for (const tab of state.tabs) {
    const previous = slots[slots.length - 1]
    const left = previous?.length === 1 ? previous[0] : undefined
    const isRight =
      left !== undefined &&
      left.isPinned === tab.isPinned &&
      state.splits.some(([leftId, rightId]) => leftId === left.id && rightId === tab.id)
    if (previous && isRight) previous.push(tab)
    else slots.push([tab])
  }
  return slots
}

function slotKey(slot: Slot): string {
  return slot.map(({ id }) => String(id)).join('+')
}

// Clé du cadre d'une vue partagée : la même quel que soit l'ordre de ses
// onglets. Quand ils échangent leur place, le cadre reste, sans réapparaître.
function groupKey(slot: Slot): string {
  return slot
    .map(({ id }) => id)
    .sort((a, b) => a - b)
    .join('+')
}

// Fond d'un onglet, ou du cadre d'une vue partagée, quand il est actif.
function createHighlight(): HTMLElement {
  const highlight = document.createElement('span')
  highlight.className = 'tab__highlight'
  highlight.setAttribute('aria-hidden', 'true')
  return highlight
}

function highlightOf(slot: HTMLElement): HTMLElement | null {
  return slot.querySelector<HTMLElement>(':scope > .tab__highlight')
}

// Cadre d'une vue partagée : son fond, puis ses deux onglets côte à côte.
function createGroup(): HTMLElement {
  const group = document.createElement('div')
  group.className = 'tab-group'
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', 'Vue partagée')
  group.append(createHighlight())
  return group
}

// Icône et infobulle d'un onglet dont la page a une note à côté d'elle.
const SIDE_NOTE = 'En vue partagée avec une note'
// Infobulle d'un onglet dont la page a planté.
const CRASHED_NOTE = 'La page a planté : elle se recharge dès que tu affiches l’onglet'

function createTabItem(id: TabId): TabItem {
  const root = document.createElement('div')
  root.className = 'tab'
  root.setAttribute('role', 'tab')
  root.dataset['tabId'] = String(id)

  const icon = document.createElement('span')
  icon.className = 'tab__icon'
  const favicon = document.createElement('img')
  favicon.className = 'tab__favicon'
  favicon.alt = ''
  favicon.draggable = false
  // Le site ne voit pas d'où vient la demande de son icône.
  favicon.referrerPolicy = 'no-referrer'
  // Chargement (PLU-86) : une petite plume qui se balance remplace l'icône.
  icon.append(favicon, createFeather('feather--loading tab__loader'))

  const title = document.createElement('span')
  title.className = 'tab__title'

  // Icône de la vue partagée, quand un onglet glissé au milieu de celui-ci
  // formerait une vue partagée avec lui.
  const splitHint = document.createElement('span')
  splitHint.className = 'tab__split-hint'
  splitHint.setAttribute('aria-hidden', 'true')

  // Haut-parleur, affiché seulement quand l'onglet joue du son ou qu'il est coupé.
  const audio = document.createElement('button')
  audio.className = 'tab__audio'
  audio.type = 'button'
  audio.tabIndex = -1

  const close = document.createElement('button')
  close.className = 'tab__close'
  close.type = 'button'
  close.tabIndex = -1
  labelButton(close, 'tab.close')

  // Une note est posée à côté de la page (PLU-134).
  const note = document.createElement('span')
  note.className = 'tab__note'
  note.title = SIDE_NOTE
  note.setAttribute('role', 'img')
  note.setAttribute('aria-label', SIDE_NOTE)

  const highlight = createHighlight()
  root.append(highlight, icon, title, note, audio, splitHint, close)
  const item: TabItem = {
    root,
    highlight,
    favicon,
    title,
    audio,
    faviconUrl: null,
    audioKey: '',
    tooltip: '',
    asleepSince: null
  }
  root.addEventListener('pointerenter', () => {
    updateTooltip(item)
  })

  // L'icône du site n'apparaît qu'une fois chargée : en cas d'erreur, l'icône
  // par défaut reste affichée au lieu d'une image cassée.
  favicon.addEventListener('load', () => {
    root.classList.add('has-favicon')
  })
  return item
}

function updateTabItem(item: TabItem, tab: TabState, isActive: boolean): void {
  const { root } = item
  root.classList.toggle('is-active', isActive)
  // Seul un onglet qui affiche une page peut entrer dans une vue partagée.
  root.classList.toggle('has-page', tab.url !== '')
  root.classList.toggle('is-loading', tab.isLoading)
  // Caméra ou micro utilisés : un point coloré sur l'icône, même en arrière-plan.
  root.classList.toggle('is-capturing', tab.usesCamera || tab.usesMicrophone)
  // Page plantée (en arrière-plan) : une icône d'alerte à la place de celle
  // du site, jusqu'à ce qu'on l'affiche et qu'elle se recharge (PLU-74).
  root.classList.toggle('is-crashed', tab.isCrashed)
  // En veille (PLU-93) : titre et icône atténués, la page est déchargée.
  root.classList.toggle('is-asleep', tab.isAsleep)
  root.classList.toggle('has-note', tab.hasNote)
  root.setAttribute('aria-selected', String(isActive))
  if (item.title.textContent !== tab.title) item.title.textContent = tab.title
  updateAudio(item, tab)
  const tooltip = tab.url === '' ? tab.title : `${tab.title}\n${tab.url}`
  const notes = [
    tab.url === '' || tab.zoom === DEFAULT_ZOOM ? null : zoomLabel(tab.zoom),
    mediaUsage(tab),
    tab.isCrashed ? CRASHED_NOTE : null,
    tab.hasNote ? SIDE_NOTE : null
  ].filter((note): note is string => note !== null)
  item.tooltip = [tooltip, ...notes].join('\n')
  item.asleepSince = tab.isAsleep ? tab.lastSeenAt : null
  updateTooltip(item)

  if (tab.favicon !== item.faviconUrl) {
    item.faviconUrl = tab.favicon
    root.classList.remove('has-favicon')
    if (tab.favicon) item.favicon.src = tab.favicon
    else item.favicon.removeAttribute('src')
    // Déjà en cache (en revenant sur un espace) : tout de suite, sans clignotement.
    if (item.favicon.complete && item.favicon.naturalWidth > 0) root.classList.add('has-favicon')
  }
}

// Infobulle de l'onglet ; en veille, depuis quand on ne l'a pas regardé.
function updateTooltip(item: TabItem): void {
  const since = item.asleepSince
  const title = since === null ? item.tooltip : `${item.tooltip}\n${asleepNote(since, Date.now())}`
  if (item.root.title !== title) item.root.title = title
}

// Le haut-parleur apparaît en fondu (tab-bar.css), avec une ou deux ondes
// selon le volume (PLU-96) ; son infobulle dit le volume et ce que fera le
// clic, avec le raccourci.
function updateAudio(item: TabItem, tab: TabState): void {
  const audio = tabAudio(tab)
  const key = `${audio ?? ''}:${String(tab.isMuted)}:${String(tab.volume)}`
  if (key === item.audioKey) return
  item.audioKey = key
  if (audio === null) {
    delete item.root.dataset['audio']
    return
  }
  item.root.dataset['audio'] = audio
  item.root.dataset['volume'] = volumeIcon(tab.isMuted, tab.volume)
  const label = muteToggleLabel(tab.isMuted)
  const volume = volumeLabel(tab.volume)
  item.audio.setAttribute('aria-label', `${label}. ${volume}`)
  item.audio.title = `${volume}\n${withShortcut(label, 'tab.toggleMute')}\nMolette : régler le volume`
}

function isSameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, index) => key === b[index])
}

// Position d'un point ou d'un rectangle le long de la barre.
function along(axis: Axis, x: number, y: number): number {
  return axis === 'x' ? x : y
}

function middle(element: Element, axis: Axis): number {
  const rect = element.getBoundingClientRect()
  return along(axis, rect.left + rect.width / 2, rect.top + rect.height / 2)
}

// Début, le long de la barre, de la liste des onglets et de la zone des
// épinglés, pour un onglet glissé (tab-drop-intent.ts, barZones) : chacune
// garde une bande avant son premier onglet, séparateur compris pour la
// liste ; vide, la zone des épinglés a la taille de sa case « Épingler ici ».
// Ce qui précède les épinglés revient aux favoris (favorites.ts).
export function barZonesOf(bar: HTMLElement): { list: number; pinned: number } {
  const pinned = bar.querySelector<HTMLElement>('.bar__pinned')
  const separator = bar.querySelector('.bar__separator')
  const list = bar.querySelector<HTMLElement>('.tab-list')
  if (!pinned || !separator || !list) return { list: 0, pinned: 0 }
  const axis = listAxis(list)
  const startOf = (element: Element): number => {
    const rect = element.getBoundingClientRect()
    return along(axis, rect.left, rect.top)
  }
  // Demi-hauteur d'un onglet (sans le léger agrandissement de l'onglet saisi),
  // ou de la case quand il n'y en a aucun.
  const tab = bar.querySelector<HTMLElement>(':is(.tab-list, .bar__pinned) .tab')
  const caseElement = bar.querySelector<HTMLElement>('[data-drop-case="pin"]')
  const height = tab?.offsetHeight ?? caseElement?.offsetHeight ?? 0
  return barZones({
    listStart: startOf(list),
    separatorStart: startOf(separator),
    pinnedStart: listSlots(pinned).length > 0 ? startOf(pinned) : null,
    reach: height / 2,
    caseSize: dropCaseSize(bar, 'pin')
  })
}

// favorites : la grille des favoris, où l'on peut glisser un onglet.
// volume : la bulle du volume, que montre la molette sur un haut-parleur.
// joys : le nuage qui emporte les onglets inactifs rangés (PLU-124).
export function setupTabBar(
  bar: HTMLElement,
  favorites: TabDropTarget,
  volume: VolumeBubble,
  joys: Joys
): void {
  const { commands, frame, tabs } = window.plume

  const spaceName = bar.querySelector<HTMLElement>('.bar__space-name')
  const pinnedZone = bar.querySelector<HTMLElement>('.bar__pinned')
  const separator = bar.querySelector<HTMLElement>('.bar__separator')
  const list = bar.querySelector<HTMLElement>('.tab-list')
  const newTabButton = bar.querySelector<HTMLButtonElement>('[data-tab-action="new"]')
  if (!spaceName || !pinnedZone || !separator || !list || !newTabButton) {
    throw new Error("Éléments de la barre d'onglets introuvables")
  }
  // Où poser les copies flottantes des onglets, comme tab-drag.ts.
  const ghostLayer = list.parentElement ?? list
  labelButton(newTabButton, 'tab.new')

  const items = new Map<TabId, TabItem>()
  // Cadres des vues partagées, par leurs onglets (groupKey).
  const groups = new Map<string, HTMLElement>()
  // Disposition affichée : chaque place, du haut vers le bas, et sa zone.
  let layout: string[] = []
  let activeTabId: TabId | null = null
  let landing: Landing | null = null
  // Espace dont les onglets sont affichés (undefined avant le premier rendu),
  // et ordre des espaces dans la barre.
  let spaceId: SpaceId | null | undefined
  let spaceOrder: SpaceId[] = []
  // État précédent de l'espace affiché, pour savoir ce qui a changé.
  let previous: TabsState | null = null
  // Fond visible de l'onglet actif : celui de son onglet, ou du cadre de sa vue partagée.
  let highlight: HTMLElement | null = null
  // Onglets en vol d'une zone à l'autre : de quoi les poser tout de suite.
  let flights: (() => void)[] = []
  // Onglet lâché sur la pastille d'un espace (PLU-106) : il attend estompé
  // de partir ; s'il reste (envoi refusé), il reprend son aspect.
  let sentAway: TabId | null = null
  // Onglet glissé qui s'est attardé sur une pastille : son glissement
  // reprendra dans la liste de cet espace, dès que celui-ci s'affiche.
  let resuming: {
    id: TabId
    isGroup: boolean
    spaceId: SpaceId
    pointerId: number
    client: { x: number; y: number }
  } | null = null

  // Les onglets d'un autre espace (et son nom) arrivent du côté de celui-ci :
  // de la droite s'il est après l'espace quitté dans la barre, de la gauche
  // sinon. Après un glissement à deux doigts (.is-swiped, space-swipe.ts),
  // ils partent de là où les doigts ont laissé les précédents.
  const spaceZones = [spaceName, pinnedZone, list]
  const enterSpace = (from: SpaceId | null, to: SpaceId | null): void => {
    const isBefore = spaceOrder.indexOf(to ?? 0) < spaceOrder.indexOf(from ?? 0)
    for (const zone of spaceZones) {
      zone.style.setProperty('--space-enter-direction', isBefore ? '-1' : '1')
      zone.classList.remove('is-space-entering')
    }
    // Lire une dimension relance l'animation, même déjà en cours.
    bar.getBoundingClientRect()
    for (const zone of spaceZones) zone.classList.add('is-space-entering')
  }
  for (const zone of spaceZones) {
    zone.addEventListener('animationend', (event) => {
      if (event.target === zone) zone.classList.remove('is-space-entering', 'is-swiped')
    })
  }

  // Cible où déposer un onglet venu de l'autre zone, ou qui quitte sa vue
  // partagée. Un trait, avant ou après la place la plus proche, montre où il
  // sera placé ; une liste vide le montre en soulignant le séparateur, une
  // zone des épinglés vide en ouvrant sa case « Épingler ici ». Si la souris
  // s'attarde au milieu d'un onglet, celui-ci est mis en évidence : l'onglet
  // déposé formera une vue partagée avec lui, et prendra sa zone. Sous
  // macOS, le pavé tactile fait un petit « clic » (PLU-100) quand le trait
  // change de place ou qu'un onglet s'illumine.
  const createZoneTarget = (zone: HTMLElement, pinned: boolean): TabDropTarget => {
    // Place avant laquelle l'onglet sera déposé.
    let dropSlot = 0
    let mark: HTMLElement | null = null
    let splitWith: HTMLElement | null = null
    const placeCue = hapticCue('alignment')
    const splitCue = hapticCue('levelChange')
    const setMark = (element: HTMLElement | null, isAfter: boolean): void => {
      if (mark && mark !== element) mark.classList.remove('is-drop-before', 'is-drop-after')
      mark = element
      element?.classList.toggle('is-drop-before', !isAfter)
      element?.classList.toggle('is-drop-after', isAfter)
    }
    const setSplit = (element: HTMLElement | null): void => {
      if (splitWith && splitWith !== element) splitWith.classList.remove('is-split-target')
      splitWith = element
      element?.classList.add('is-split-target')
      splitCue(element)
    }
    const target: TabDropTarget = {
      ghostClass: pinned ? 'tab-ghost--pinned' : 'tab-ghost--tab',
      hover: (x, y, canSplit, isDwelling) => {
        const axis = listAxis(list)
        const pointer = along(axis, x, y)
        const zones = barZonesOf(bar)
        if (barZoneAt(pointer, zones) !== (pinned ? 'pinned' : 'list')) {
          target.leave()
          return false
        }
        const elements = listSlots(zone)
        const over =
          canSplit && isDwelling
            ? elements.find((element) => {
                const rect = element.getBoundingClientRect()
                const start = along(axis, rect.left, rect.top)
                const size = along(axis, rect.width, rect.height)
                return canSplitWith(element) && isOverMiddle(pointer, start, size)
              })
            : undefined
        setSplit(over ?? null)
        if (over) {
          setMark(null, false)
          placeCue(null)
          separator.classList.remove('is-drop-target')
          return true
        }
        // L'onglet se placera avant la première place dont le milieu suit la souris.
        const index = elements.findIndex((element) => middle(element, axis) > pointer)
        dropSlot = index === -1 ? elements.length : index
        placeCue(dropSlot)
        setMark(elements[dropSlot] ?? elements[elements.length - 1] ?? null, index === -1)
        const isEmpty = elements.length === 0
        if (pinned && isEmpty) openDropCase(bar, 'pin', zones.list)
        else separator.classList.toggle('is-drop-target', isEmpty)
        return true
      },
      leave: () => {
        setMark(null, false)
        placeCue(null)
        setSplit(null)
        separator.classList.remove('is-drop-target')
        if (pinned) closeDropCase(bar, 'pin')
      },
      drop: (id, ghost) => {
        const split = splitWith
        target.leave()
        landing?.ghost.remove()
        landing = { id, ghost }
        if (split) {
          commands.run('split.merge', { id, target: Number(split.dataset['tabId']) })
          return true
        }
        // Position comptée en onglets, sans l'onglet déposé (il peut venir de cette zone).
        const index = listSlots(zone)
          .slice(0, dropSlot)
          .flatMap(slotTabs)
          .filter((tab) => tab.dataset['tabId'] !== String(id)).length
        commands.run('tab.move', { id, index, pinned, leaveSplit: true })
        return true
      }
    }
    return target
  }

  // Les épinglés reçoivent ce qui tombe dans leur zone (barZonesOf) ; la
  // liste, ce qui tombe sur elle, juste avant elle ou après.
  const pinnedTarget = createZoneTarget(pinnedZone, true)
  const listTarget = createZoneTarget(list, false)

  // Un clic sur un onglet l'affiche, sauf s'il l'est déjà.
  const activate = (id: TabId): void => {
    if (id !== activeTabId) commands.run('tab.activate', id)
  }
  // Glissé au milieu d'un onglet, un onglet forme une vue partagée avec lui.
  const split = (id: TabId, target: TabId): void => {
    commands.run('split.merge', { id, target })
  }
  // Glissé de l'autre côté de son cadre, un onglet d'une vue partagée
  // échange sa place avec l'autre.
  const swap = (id: TabId): void => {
    commands.run('split.swap', id)
  }
  // Glissé sur la page affichée, il forme une vue partagée avec elle.
  const pageTarget = createPageDropTarget(bar)
  // Glissé sur la pastille d'un autre espace, il y part (PLU-106). En s'y
  // attardant, la fenêtre passe à cet espace avec lui, et le glissement
  // reprend dans sa liste à l'arrivée de son état (render, plus bas).
  const spaceTarget = createSpaceDropTarget(bar, {
    send: (id, spaceId, follow, withSplit) => {
      sentAway = id
      commands.run('tab.sendToSpace', { id, spaceId, go: follow, split: withSplit })
    },
    dwell: (id, spaceId, withSplit) => {
      const pointer = pinnedDrag.pointer() ?? listDrag.pointer()
      if (!pointer) return
      resuming = { id, isGroup: withSplit, spaceId, ...pointer }
      commands.run('tab.sendToSpace', { id, spaceId, go: true, split: withSplit })
    }
  })
  // Glissé hors de la fenêtre, il part dans une autre (PLU-137) : le main le
  // montre sous la souris et s'occupe du dépôt. Son onglet attend estompé.
  const outsideTarget = createOutsideDropTarget({
    dropped: (id) => {
      sentAway = id
    },
    changed: () => {
      pinnedDrag.refresh()
      listDrag.refresh()
    }
  })
  const pinnedDrag = setupTabDrag(
    pinnedZone,
    {
      activate,
      move: (id, index) => {
        commands.run('tab.move', { id, index, pinned: true })
      },
      split,
      swap
    },
    [listTarget, favorites],
    pinnedTarget,
    pageTarget,
    spaceTarget,
    outsideTarget
  )
  const listDrag = setupTabDrag(
    list,
    {
      activate,
      move: (id, index) => {
        commands.run('tab.move', { id, index, pinned: false })
      },
      split,
      swap
    },
    [pinnedTarget, favorites],
    listTarget,
    pageTarget,
    spaceTarget,
    outsideTarget
  )

  // Position à l'écran de chaque élément qui peut bouger (onglets, cadres
  // des vues partagées, décalages en cours compris, et séparateur, que la
  // zone des épinglés pousse).
  const measure = (): Map<HTMLElement, DOMRect> =>
    new Map(
      [separator, ...Array.from(items.values(), ({ root }) => root), ...groups.values()].map(
        (element) => [element, element.getBoundingClientRect()]
      )
    )

  // Zone d'un onglet seul ou d'une vue partagée ; null pour un onglet d'une vue partagée.
  const zoneOf = (element: HTMLElement): HTMLElement | null =>
    element.parentElement === pinnedZone || element.parentElement === list
      ? element.parentElement
      : null

  // D'où sort un nouvel onglet : du bord de la barre s'il est rouvert, de
  // l'onglet qui l'a ouvert (un lien), sinon du bouton « + ».
  const enterFrom = (tab: TabState, root: HTMLElement, isReopen: boolean): Point | null => {
    if (isReopen) return barEdge(bar, root.getBoundingClientRect())
    const opener = tab.openerId === null ? undefined : items.get(tab.openerId)?.root
    const rect = (opener ?? newTabButton).getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 ? centerOf(rect) : null
  }

  const render = (state: TabsState): void => {
    const motion = readMotion()
    const slots = slotsOf(state)
    const nextLayout = slots.map(
      (slot) => `${slot[0].isPinned ? 'pinned' : 'tab'}:${slotKey(slot)}`
    )
    const isReordered = !isSameOrder(layout, nextLayout)
    // Autre espace : ses onglets arrivent ensemble, sans glisser chacun à sa
    // place. Au premier rendu, rien ne bouge.
    const previousSpaceId = spaceId
    const isFirst = previousSpaceId === undefined
    const isSpaceSwitch = !isFirst && state.spaceId !== previousSpaceId
    spaceId = state.spaceId
    const changes = previous && !isSpaceSwitch ? tabChanges(previous, state) : null
    // Onglets inactifs que Plume vient de ranger : un nuage les emporte (PLU-124).
    const isTidy =
      changes !== null &&
      state.tidyNotice !== null &&
      state.tidyNotice.id !== previous?.tidyNotice?.id
    if (isSpaceSwitch) joys.stop('tidy')
    previous = state
    // Un onglet ouvert, fermé ou déplacé pendant un glissement l'interrompt :
    // les positions calculées au départ ne correspondent plus. Un dépôt que
    // le main a refusé laisse tout en place : les onglets décalés y reviennent.
    if (isReordered) {
      pinnedDrag.cancel()
      listDrag.cancel()
    } else {
      pinnedDrag.settle()
      listDrag.settle()
    }
    // Les onglets encore en vol se posent : leurs places vont être mesurées.
    for (const land of flights) land()
    flights = []
    const before = isReordered && !isSpaceSwitch ? measure() : null
    // Zone de chaque onglet avant le changement : celui qui en change vole.
    const zonesBefore = new Map(
      before ? Array.from(items.values(), ({ root }) => [root, zoneOf(root)] as const) : []
    )
    // Fond de l'onglet actif, là où on le voit (même en train de glisser).
    const highlightFrom =
      highlight?.isConnected && !isSpaceSwitch ? highlight.getBoundingClientRect() : null
    layout = nextLayout
    const ids = new Set(state.tabs.map(({ id }) => id))

    // Onglet lâché sur une pastille, toujours là : l'envoi n'a rien fait.
    if (sentAway !== null) {
      const root = ids.has(sentAway) ? items.get(sentAway)?.root : undefined
      const group = root?.parentElement
      root?.classList.remove('is-over-target')
      if (group?.classList.contains('tab-group')) group.classList.remove('is-over-target')
      sentAway = null
    }

    // Onglet déposé dans l'autre zone, ou hors de sa vue partagée : la copie
    // flottante vole de l'endroit où elle a été lâchée jusqu'à lui.
    let landed: { root: HTMLElement; ghost: HTMLElement; from: DOMRect } | null = null
    if (landing) {
      const root = items.get(landing.id)?.root
      root?.classList.remove('is-over-target')
      if (root && ids.has(landing.id)) {
        landed = { root, ghost: landing.ghost, from: landing.ghost.getBoundingClientRect() }
        before?.delete(root)
      } else {
        landing.ghost.remove()
      }
      landing = null
    }

    // Les onglets fermés quittent d'abord le flux : les autres glissent à
    // leur place. Archivés, ils s'envolent vers le bas dans l'ordre de la
    // barre, et la liste ne se resserre qu'ensuite.
    const archived = [...(changes?.archived ?? [])]
    const isCarried =
      isTidy &&
      carryAway(
        joys,
        list,
        archived.flatMap((id) => {
          const root = items.get(id)?.root
          const rect = root && zoneOf(root) === list ? before?.get(root) : undefined
          return root && rect ? [{ root, rect }] : []
        })
      )
    for (const [id, item] of items) {
      if (ids.has(id)) continue
      items.delete(id)
      const { root } = item
      const rect = before?.get(root)
      before?.delete(root)
      // Dans une vue partagée, l'onglet part avec son cadre (plus bas).
      const zone = zoneOf(root)
      if (!zone) {
        root.classList.add('is-leaving')
        continue
      }
      const archiveIndex = archived.indexOf(id)
      if (rect && !(isCarried && archiveIndex !== -1))
        leave(root, rect, zone, motion, archiveIndex === -1 ? null : archiveIndex)
      else root.remove()
    }

    // Le main envoie les épinglés en tête : ils vont dans leur zone, les
    // autres dans la liste. Une vue partagée prend une seule place, son cadre.
    const positions = new Map([
      [pinnedZone, 0],
      [list, 0]
    ])
    const shownGroups = new Set<string>()
    // Nouveaux onglets, dans l'ordre de la barre, avec leur état.
    const entering: [TabState, HTMLElement][] = []
    for (const slot of slots) {
      const roots = slot.map((tab) => {
        let item = items.get(tab.id)
        if (!item) {
          item = createTabItem(tab.id)
          items.set(tab.id, item)
          entering.push([tab, item.root])
        }
        updateTabItem(item, tab, tab.id === state.activeTabId)
        return item.root
      })
      let element = roots[0]
      if (slot.length === 2) {
        const key = groupKey(slot)
        const group = groups.get(key) ?? createGroup()
        groups.set(key, group)
        shownGroups.add(key)
        const [left, right] = slotTabs(group)
        if (left !== roots[0] || right !== roots[1]) {
          group.replaceChildren(highlightOf(group) ?? createHighlight(), ...roots)
        }
        // La vue partagée affichée est mise en évidence comme un onglet actif.
        const active = slot.find(({ id }) => id === state.activeTabId)
        group.classList.toggle('is-active', active !== undefined)
        // Un clic sur le cadre active l'onglet de gauche, sauf si la vue partagée est déjà affichée.
        group.dataset['tabId'] = String((active ?? slot[0]).id)
        element = group
      }
      if (!element) continue
      const zone = slot[0].isPinned ? pinnedZone : list
      const index = positions.get(zone) ?? 0
      positions.set(zone, index + 1)
      // Un élément n'est déplacé que s'il n'est pas déjà à sa place.
      const current = zone.children[index] ?? null
      if (current !== element) zone.insertBefore(element, current)
    }
    // Les vues partagées défaites ou fermées : leurs onglets restants ont
    // déjà trouvé leur place ; celle dont un onglet a été fermé s'efface avec lui.
    for (const [key, group] of groups) {
      if (shownGroups.has(key)) continue
      groups.delete(key)
      const rect = before?.get(group)
      const zone = zoneOf(group)
      before?.delete(group)
      if (rect && zone && group.querySelector(':scope > .tab.is-leaving')) {
        leave(group, rect, zone, motion, null)
      } else {
        group.remove()
      }
    }

    // Un onglet seul qui change de zone (épinglé, désépinglé) vole jusqu'à
    // sa nouvelle place ; les autres y glissent.
    const crossing: [HTMLElement, DOMRect][] = []
    for (const [root, zone] of zonesBefore) {
      const from = before?.get(root)
      const after = zoneOf(root)
      if (!from || !zone || !after || after === zone) continue
      before?.delete(root)
      crossing.push([root, from])
    }
    if (before) slideFrom(before, motion, archiveDuration(archived.length, motion))
    for (const [root, from] of crossing) {
      const shape = zoneOf(root) === pinnedZone ? 'tab-ghost--pinned' : 'tab-ghost--tab'
      flights.push(fly(root, createGhost(root, ghostLayer, shape), from, motion, false))
    }
    if (landed) flights.push(fly(landed.root, landed.ghost, landed.from, motion, true))

    // Les nouveaux onglets sortent de ce qui les a ouverts, en cascade.
    if (changes) {
      entering.forEach(([tab, root], index) => {
        enter(root, enterFrom(tab, root, changes.isReopen), motion, cascadeDelay(index, motion))
      })
    }

    if (isSpaceSwitch) {
      list.scrollTop = 0
      list.scrollLeft = 0
      enterSpace(previousSpaceId, state.spaceId)
    }

    // Le fond de l'onglet actif glisse de l'ancien au nouveau. Un onglet qui
    // arrive (ou vole) apporte le sien ; sans onglet actif avant ou après
    // (Plume Mail affiché), il apparaît ou s'efface sur place.
    const activeRoot = state.activeTabId === null ? undefined : items.get(state.activeTabId)?.root
    const activeSlot = activeRoot && !zoneOf(activeRoot) ? activeRoot.parentElement : activeRoot
    const nextHighlight = activeSlot ? highlightOf(activeSlot) : null
    if (nextHighlight !== highlight) {
      const isArriving =
        activeRoot !== undefined &&
        (entering.some(([, root]) => root === activeRoot) ||
          activeRoot.classList.contains('is-landing'))
      if (!isFirst && !isSpaceSwitch) {
        if (nextHighlight && highlightFrom && !isArriving) {
          // L'ancien fond disparaît à l'instant où le nouveau part de sa place.
          highlight?.getAnimations().forEach((animation) => {
            animation.cancel()
          })
          slideHighlight(nextHighlight, highlightFrom, motion)
        } else {
          if (highlight?.isConnected) fadeHighlight(highlight, false, motion)
          if (nextHighlight && !isArriving) fadeHighlight(nextHighlight, true, motion)
        }
      }
      highlight = nextHighlight
    }

    // Avec beaucoup d'onglets, l'onglet qui devient actif (Ctrl+Tab…) reste visible.
    if (state.activeTabId !== activeTabId) {
      activeTabId = state.activeTabId
      if (activeTabId !== null) {
        items.get(activeTabId)?.root.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
    }

    // Arrivé dans l'espace de la pastille où il s'est attardé (PLU-106),
    // l'onglet glissé reprend son glissement dans sa zone, sous la souris.
    if (resuming && state.spaceId === resuming.spaceId) {
      const { id, isGroup, pointerId, client } = resuming
      resuming = null
      const tab = state.tabs.find((other) => other.id === id)
      if (tab) (tab.isPinned ? pinnedDrag : listDrag).resume(id, isGroup, pointerId, client)
    }
  }

  // Onglet visé par un clic ; selector '.tab, .tab-group' compte aussi le
  // cadre d'une vue partagée, qui désigne l'un de ses onglets.
  const tabIdFromEvent = (event: MouseEvent, selector = '.tab'): TabId | null => {
    if (!(event.target instanceof Element)) return null
    const id = event.target.closest<HTMLElement>(selector)?.dataset['tabId']
    return id === undefined ? null : Number(id)
  }

  const isOnButton = (event: MouseEvent, selector: string): boolean =>
    event.target instanceof Element && event.target.closest(selector) !== null

  for (const zone of [pinnedZone, list]) {
    // Le clic gauche, qui affiche l'onglet, est géré avec le glisser-déposer
    // (tab-drag.ts) : saisir un onglet pour le déplacer ne l'affiche pas.
    // Clic du milieu : pas de défilement automatique, l'onglet se ferme au relâchement.
    zone.addEventListener('mousedown', (event) => {
      if (event.button === 1 && tabIdFromEvent(event, '.tab, .tab-group') !== null) {
        event.preventDefault()
      }
    })

    zone.addEventListener('click', (event) => {
      const id = tabIdFromEvent(event)
      if (id === null) return
      if (isOnButton(event, '.tab__close')) commands.run('tab.close', id)
      // Le haut-parleur coupe ou rétablit le son, sans afficher l'onglet.
      else if (isOnButton(event, '.tab__audio')) commands.run('tab.toggleMute', id)
    })

    // Clic du milieu sur un onglet : il se ferme (un épinglé revient à sa page d'origine).
    zone.addEventListener('auxclick', (event) => {
      const id = tabIdFromEvent(event)
      if (id !== null && event.button === 1) commands.run('tab.close', id)
    })

    // Clic droit sur un onglet : son menu, affiché par le main.
    zone.addEventListener('contextmenu', (event) => {
      const id = tabIdFromEvent(event)
      if (id === null) return
      event.preventDefault()
      commands.run('tab.menu', id)
    })
  }

  newTabButton.addEventListener('click', () => {
    commands.run('tab.new')
  })

  // Molette sur le haut-parleur d'un onglet (PLU-96) : ±5 % par cran, sans
  // faire défiler la liste ni changer d'espace. En phase de capture : avant
  // le défilement des onglets en ligne (plus bas) et le changement d'espace
  // (space-swipe.ts).
  const wheelSteps = createWheelSteps()
  for (const zone of [pinnedZone, list]) {
    zone.addEventListener(
      'wheel',
      (event) => {
        if (!isOnButton(event, '.tab[data-audio] .tab__audio')) return
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
        const id = tabIdFromEvent(event)
        if (id === null) return
        event.preventDefault()
        event.stopPropagation()
        const steps = wheelSteps(event)
        if (steps === 0) return
        const delta = steps * TAB_VOLUME_STEP
        volume.step(id, delta)
        commands.run('tab.setVolume', { id, delta })
      },
      { capture: true, passive: false }
    )
  }

  // Onglets en ligne : la molette les fait défiler de gauche à droite.
  list.addEventListener(
    'wheel',
    (event) => {
      if (listAxis(list) !== 'x' || event.deltaX !== 0) return
      list.scrollLeft += event.deltaY
      event.preventDefault()
    },
    { passive: false }
  )

  // Les zones s'orientent selon la position de la barre (appliquée par
  // bar-layout.ts, abonné avant). Un changement de position interrompt un
  // glissement en cours.
  let axis: Axis | null = null
  const orient = (): void => {
    const next = listAxis(list)
    if (next === axis) return
    if (axis !== null) {
      pinnedDrag.cancel()
      listDrag.cancel()
    }
    axis = next
    const orientation = axis === 'x' ? 'horizontal' : 'vertical'
    list.setAttribute('aria-orientation', orientation)
    pinnedZone.setAttribute('aria-orientation', orientation)
  }
  frame.onStateChange(orient)
  void frame.getState().then(orient)

  const onFrameChange = ({ spaces }: FrameState): void => {
    spaceOrder = spaces.map(({ id }) => id)
  }
  frame.onStateChange(onFrameChange)
  void frame.getState().then(onFrameChange)

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
