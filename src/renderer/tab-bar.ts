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
// un clic dessus coupe ou rétablit le son, sans afficher l'onglet (PLU-77).

import type { FrameState, TabId, TabState, TabsState } from '../shared/ipc'
import type { SpaceId } from '../shared/spaces'
import { muteToggleLabel, tabAudio, type TabAudio } from '../shared/tab-audio'
import { labelButton, withShortcut } from './commands'
import { mediaUsage } from './navigation'
import { createPageDropTarget } from './page-drop-target'
import {
  canSplitWith,
  isOverMiddle,
  listAxis,
  listSlots,
  setupTabDrag,
  slotTabs,
  type Axis,
  type TabDropTarget
} from './tab-drag'

// Éléments d'un onglet, gardés d'un rendu à l'autre : on ne met à jour que ce
// qui change, sans recréer le DOM (pas de clignotement des icônes).
interface TabItem {
  root: HTMLElement
  favicon: HTMLImageElement
  title: HTMLElement
  audio: HTMLButtonElement
  faviconUrl: string | null
  audioState: TabAudio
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

// Cadre d'une vue partagée : ses deux onglets côte à côte.
function createGroup(): HTMLElement {
  const group = document.createElement('div')
  group.className = 'tab-group'
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', 'Vue partagée')
  return group
}

// Infobulle d'un onglet dont la page a planté.
const CRASHED_NOTE = "La page a planté : elle se rechargera quand vous afficherez l'onglet"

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
  icon.append(favicon)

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

  root.append(icon, title, audio, splitHint, close)
  const item: TabItem = { root, favicon, title, audio, faviconUrl: null, audioState: null }

  // L'icône du site n'apparaît qu'une fois chargée : en cas d'erreur, l'icône
  // par défaut reste affichée au lieu d'une image cassée.
  favicon.addEventListener('load', () => {
    root.classList.add('has-favicon')
  })
  // L'animation d'apparition ne joue qu'une fois : un onglet déplacé dans le
  // DOM (d'une zone à l'autre, par exemple) ne la rejoue pas.
  root.addEventListener('animationend', (event) => {
    if (event.animationName === 'tab-enter') root.classList.add('is-entered')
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
  root.setAttribute('aria-selected', String(isActive))
  if (item.title.textContent !== tab.title) item.title.textContent = tab.title
  updateAudio(item, tabAudio(tab))
  const tooltip = tab.url === '' ? tab.title : `${tab.title}\n${tab.url}`
  const notes = [mediaUsage(tab), tab.isCrashed ? CRASHED_NOTE : null].filter(
    (note): note is string => note !== null
  )
  root.title = [tooltip, ...notes].join('\n')

  if (tab.favicon !== item.faviconUrl) {
    item.faviconUrl = tab.favicon
    root.classList.remove('has-favicon')
    if (tab.favicon) item.favicon.src = tab.favicon
    else item.favicon.removeAttribute('src')
    // Déjà en cache (en revenant sur un espace) : tout de suite, sans clignotement.
    if (item.favicon.complete && item.favicon.naturalWidth > 0) root.classList.add('has-favicon')
  }
}

// Le haut-parleur apparaît en fondu (tab-bar.css) ; son infobulle dit ce que
// fera le clic, avec le raccourci.
function updateAudio(item: TabItem, audio: TabAudio): void {
  if (audio === item.audioState) return
  item.audioState = audio
  if (audio === null) {
    delete item.root.dataset['audio']
    return
  }
  item.root.dataset['audio'] = audio
  const label = muteToggleLabel(audio === 'muted')
  item.audio.setAttribute('aria-label', label)
  item.audio.title = withShortcut(label, 'tab.toggleMute')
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

// Début, le long de la barre, de l'espace des onglets épinglés : il s'étend
// jusqu'à la liste des onglets. Sans onglet épinglé, il se réduit à la bande
// du séparateur. Ce qui le précède revient aux favoris (favorites.ts).
export function pinnedZoneStart(bar: HTMLElement): number {
  const pinned = bar.querySelector('.bar__pinned')
  const separator = bar.querySelector('.bar__separator')
  const list = bar.querySelector<HTMLElement>('.tab-list')
  const zone = pinned?.childElementCount ? pinned : separator
  if (!zone || !list) return 0
  const rect = zone.getBoundingClientRect()
  const gap = parseFloat(getComputedStyle(bar).rowGap) || 0
  return along(listAxis(list), rect.left, rect.top) - gap
}

// favorites : la grille des favoris, où l'on peut glisser un onglet.
export function setupTabBar(bar: HTMLElement, favorites: TabDropTarget): void {
  const { commands, frame, tabs } = window.plume

  const pinnedZone = bar.querySelector<HTMLElement>('.bar__pinned')
  const separator = bar.querySelector<HTMLElement>('.bar__separator')
  const list = bar.querySelector<HTMLElement>('.tab-list')
  const newTabButton = bar.querySelector<HTMLButtonElement>('[data-tab-action="new"]')
  if (!pinnedZone || !separator || !list || !newTabButton) {
    throw new Error("Éléments de la barre d'onglets introuvables")
  }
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

  // Les onglets d'un autre espace arrivent du côté de celui-ci : de la droite
  // s'il est après l'espace quitté dans la barre, de la gauche sinon.
  const enterSpace = (from: SpaceId | null, to: SpaceId | null): void => {
    const isBefore = spaceOrder.indexOf(to ?? 0) < spaceOrder.indexOf(from ?? 0)
    for (const zone of [pinnedZone, list]) {
      zone.style.setProperty('--space-enter-direction', isBefore ? '-1' : '1')
      zone.classList.remove('is-space-entering')
    }
    // Lire une dimension relance l'animation, même déjà en cours.
    bar.getBoundingClientRect()
    for (const zone of [pinnedZone, list]) zone.classList.add('is-space-entering')
  }
  for (const zone of [pinnedZone, list]) {
    zone.addEventListener('animationend', (event) => {
      if (event.target === zone) zone.classList.remove('is-space-entering')
    })
  }

  // Cible où déposer un onglet venu de l'autre zone, ou qui quitte sa vue
  // partagée. Un trait, avant ou après la place la plus proche, montre où il
  // sera placé ; une zone vide le montre en soulignant le séparateur. Au
  // milieu d'un onglet, celui-ci est mis en évidence : l'onglet déposé
  // formera une vue partagée avec lui, et prendra sa zone.
  const createZoneTarget = (
    zone: HTMLElement,
    pinned: boolean,
    isOver: (position: number) => boolean
  ): TabDropTarget => {
    // Place avant laquelle l'onglet sera déposé.
    let dropSlot = 0
    let mark: HTMLElement | null = null
    let splitWith: HTMLElement | null = null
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
    }
    const target: TabDropTarget = {
      ghostClass: pinned ? 'tab-ghost--pinned' : 'tab-ghost--tab',
      hover: (x, y, canSplit) => {
        const axis = listAxis(list)
        const pointer = along(axis, x, y)
        if (!isOver(pointer)) {
          target.leave()
          return false
        }
        const elements = listSlots(zone)
        const over = canSplit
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
          separator.classList.remove('is-drop-target')
          return true
        }
        // L'onglet se placera avant la première place dont le milieu suit la souris.
        const index = elements.findIndex((element) => middle(element, axis) > pointer)
        dropSlot = index === -1 ? elements.length : index
        setMark(elements[dropSlot] ?? elements[elements.length - 1] ?? null, index === -1)
        separator.classList.toggle('is-drop-target', elements.length === 0)
        return true
      },
      leave: () => {
        setMark(null, false)
        setSplit(null)
        separator.classList.remove('is-drop-target')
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

  const listStart = (): number => {
    const rect = list.getBoundingClientRect()
    return along(listAxis(list), rect.left, rect.top)
  }
  // Les épinglés reçoivent ce qui tombe entre les favoris et la liste des
  // onglets ; la liste, ce qui tombe sur elle ou après.
  const pinnedTarget = createZoneTarget(
    pinnedZone,
    true,
    (position) => position >= pinnedZoneStart(bar) && position < listStart()
  )
  const listTarget = createZoneTarget(list, false, (position) => position >= listStart())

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
    pageTarget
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
    pageTarget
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

  // Les éléments qui ont changé de place glissent de leur ancienne position à
  // la nouvelle (technique FLIP) : chacun est d'abord décalé pour paraître ne
  // pas avoir bougé, puis le décalage est retiré avec une transition. Les
  // deux onglets d'une vue partagée qui se forme glissent ainsi l'un vers
  // l'autre ; ceux d'une vue partagée déplacée suivent simplement son cadre.
  const slideFrom = (before: Map<HTMLElement, DOMRect>): void => {
    for (const element of before.keys()) {
      element.style.transition = 'none'
      element.style.transform = ''
    }
    // Toutes les mesures d'abord, puis toutes les écritures : une seule mise en page.
    const offsets = new Map(
      Array.from(before, ([element, rect]) => {
        const after = element.getBoundingClientRect()
        return [element, { x: rect.left - after.left, y: rect.top - after.top }]
      })
    )
    for (const [element, offset] of offsets) {
      // Un onglet d'une vue partagée glisse déjà avec son cadre.
      const parent = element.parentElement ? offsets.get(element.parentElement) : undefined
      const x = offset.x - (parent?.x ?? 0)
      const y = offset.y - (parent?.y ?? 0)
      if (element.isConnected && (Math.abs(x) >= 0.5 || Math.abs(y) >= 0.5)) {
        element.style.transform = `translate(${String(x)}px, ${String(y)}px)`
      }
    }
    // Le navigateur enregistre ce point de départ avant que la transition ne démarre.
    bar.getBoundingClientRect()
    for (const element of before.keys()) {
      element.style.transition = ''
      element.style.transform = ''
    }
  }

  const render = (state: TabsState): void => {
    const slots = slotsOf(state)
    const nextLayout = slots.map(
      (slot) => `${slot[0].isPinned ? 'pinned' : 'tab'}:${slotKey(slot)}`
    )
    const isReordered = !isSameOrder(layout, nextLayout)
    // Autre espace : ses onglets arrivent ensemble, sans glisser chacun à sa place.
    const previousSpaceId = spaceId
    const isSpaceSwitch = previousSpaceId !== undefined && state.spaceId !== previousSpaceId
    spaceId = state.spaceId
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
    const before = isReordered && !isSpaceSwitch ? measure() : null
    layout = nextLayout

    // Onglet déposé dans l'autre zone : il part de l'endroit où la copie
    // flottante a été lâchée, et la copie disparaît.
    if (landing) {
      const root = items.get(landing.id)?.root
      if (root) {
        root.classList.remove('is-over-target')
        before?.set(root, landing.ghost.getBoundingClientRect())
      }
      landing.ghost.remove()
      landing = null
    }

    // Les onglets fermés disparaissent d'abord : les autres n'ont ensuite
    // à bouger que si leur ordre a changé.
    const ids = new Set(state.tabs.map(({ id }) => id))
    for (const [id, item] of items) {
      if (ids.has(id)) continue
      item.root.remove()
      items.delete(id)
    }

    // Le main envoie les épinglés en tête : ils vont dans leur zone, les
    // autres dans la liste. Une vue partagée prend une seule place, son cadre.
    const positions = new Map([
      [pinnedZone, 0],
      [list, 0]
    ])
    const shownGroups = new Set<string>()
    for (const slot of slots) {
      const roots = slot.map((tab) => {
        let item = items.get(tab.id)
        if (!item) {
          item = createTabItem(tab.id)
          // Ceux d'un autre espace n'ont pas leur propre animation d'apparition.
          if (isSpaceSwitch) item.root.classList.add('is-entered')
          items.set(tab.id, item)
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
        if (group.children[0] !== roots[0] || group.children[1] !== roots[1]) {
          group.replaceChildren(...roots)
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
    // Les vues partagées défaites ou fermées : leurs onglets ont déjà trouvé leur place.
    for (const [key, group] of groups) {
      if (shownGroups.has(key)) continue
      group.remove()
      groups.delete(key)
    }
    if (before) slideFrom(before)
    if (isSpaceSwitch) {
      list.scrollTop = 0
      list.scrollLeft = 0
      enterSpace(previousSpaceId, state.spaceId)
    }

    // Avec beaucoup d'onglets, l'onglet qui devient actif (Ctrl+Tab…) reste visible.
    if (state.activeTabId !== activeTabId) {
      activeTabId = state.activeTabId
      if (activeTabId !== null) {
        items.get(activeTabId)?.root.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      }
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
