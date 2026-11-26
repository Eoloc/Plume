// Onglets de la barre, en colonne (barre latérale) ou en ligne (barre
// horizontale) : affiche les onglets envoyés par le main (titre, favicon,
// indicateur de chargement) et transforme les clics et les glisser-déposer en
// commandes du registre. Les onglets épinglés ont leur propre zone, au-dessus
// du séparateur, comme dans Arc : glisser un onglet d'une zone à l'autre
// l'épingle ou le désépingle. Le main reste la seule source de vérité :
// l'interface ne modifie jamais la liste elle-même, elle attend le nouvel état.
// Au changement d'espace, les onglets du nouvel espace arrivent en glissant
// depuis le côté où il se trouve dans la barre.

import type { FrameState, TabId, TabState, TabsState } from '../shared/ipc'
import type { SpaceId } from '../shared/spaces'
import { labelButton } from './commands'
import { mediaUsage } from './navigation'
import { listAxis, setupTabDrag, type Axis, type TabDropTarget } from './tab-drag'

// Éléments d'un onglet, gardés d'un rendu à l'autre : on ne met à jour que ce
// qui change, sans recréer le DOM (pas de clignotement des icônes).
interface TabItem {
  root: HTMLElement
  favicon: HTMLImageElement
  title: HTMLElement
  faviconUrl: string | null
}

// Onglet déposé dans l'autre zone, en route vers sa nouvelle place : la copie
// flottante attend là où il a été lâché, jusqu'au nouvel état du main.
interface Landing {
  id: TabId
  ghost: HTMLElement
}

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

  const close = document.createElement('button')
  close.className = 'tab__close'
  close.type = 'button'
  close.tabIndex = -1
  labelButton(close, 'tab.close')

  root.append(icon, title, close)
  const item: TabItem = { root, favicon, title, faviconUrl: null }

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

// isBeside : l'onglet s'affiche à côté de l'onglet actif, dans sa vue partagée.
function updateTabItem(item: TabItem, tab: TabState, isActive: boolean, isBeside: boolean): void {
  const { root } = item
  root.classList.toggle('is-active', isActive)
  root.classList.toggle('is-beside', isBeside)
  root.classList.toggle('is-loading', tab.isLoading)
  // Caméra ou micro utilisés : un point coloré sur l'icône, même en arrière-plan.
  root.classList.toggle('is-capturing', tab.usesCamera || tab.usesMicrophone)
  root.setAttribute('aria-selected', String(isActive))
  if (item.title.textContent !== tab.title) item.title.textContent = tab.title
  const tooltip = tab.url === '' ? tab.title : `${tab.title}\n${tab.url}`
  const usage = mediaUsage(tab)
  root.title = usage ? `${tooltip}\n${usage}` : tooltip

  if (tab.favicon !== item.faviconUrl) {
    item.faviconUrl = tab.favicon
    root.classList.remove('has-favicon')
    if (tab.favicon) item.favicon.src = tab.favicon
    else item.favicon.removeAttribute('src')
    // Déjà en cache (en revenant sur un espace) : tout de suite, sans clignotement.
    if (item.favicon.complete && item.favicon.naturalWidth > 0) root.classList.add('has-favicon')
  }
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

function zoneItems(zone: HTMLElement): HTMLElement[] {
  return Array.from(zone.querySelectorAll<HTMLElement>(':scope > .tab'))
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
  // Disposition affichée : chaque onglet, du haut vers le bas, et sa zone.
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

  // Cible où déposer un onglet venu de l'autre zone. Un trait, avant ou après
  // l'onglet le plus proche, montre où il sera placé ; une zone vide le
  // montre en soulignant le séparateur.
  const createZoneTarget = (
    zone: HTMLElement,
    pinned: boolean,
    isOver: (position: number) => boolean
  ): TabDropTarget => {
    let dropIndex = 0
    let mark: HTMLElement | null = null
    const setMark = (element: HTMLElement | null, isAfter: boolean): void => {
      if (mark && mark !== element) mark.classList.remove('is-drop-before', 'is-drop-after')
      mark = element
      element?.classList.toggle('is-drop-before', !isAfter)
      element?.classList.toggle('is-drop-after', isAfter)
    }
    const target: TabDropTarget = {
      ghostClass: pinned ? 'tab-ghost--pinned' : 'tab-ghost--tab',
      hover: (x, y) => {
        const axis = listAxis(list)
        const pointer = along(axis, x, y)
        if (!isOver(pointer)) {
          target.leave()
          return false
        }
        // L'onglet se placera avant le premier dont le milieu suit la souris.
        const elements = zoneItems(zone)
        const index = elements.findIndex((element) => middle(element, axis) > pointer)
        dropIndex = index === -1 ? elements.length : index
        setMark(elements[dropIndex] ?? elements[elements.length - 1] ?? null, index === -1)
        separator.classList.toggle('is-drop-target', elements.length === 0)
        return true
      },
      leave: () => {
        setMark(null, false)
        separator.classList.remove('is-drop-target')
      },
      drop: (id, ghost) => {
        target.leave()
        landing?.ghost.remove()
        landing = { id, ghost }
        commands.run('tab.move', { id, index: dropIndex, pinned })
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

  const pinnedDrag = setupTabDrag(
    pinnedZone,
    (id, index) => {
      commands.run('tab.move', { id, index, pinned: true })
    },
    [listTarget, favorites]
  )
  const listDrag = setupTabDrag(
    list,
    (id, index) => {
      commands.run('tab.move', { id, index, pinned: false })
    },
    [pinnedTarget, favorites]
  )

  // Position à l'écran de chaque élément qui peut bouger (onglets, décalages
  // en cours compris, et séparateur, que la zone des épinglés pousse).
  const measure = (): Map<HTMLElement, DOMRect> =>
    new Map(
      [separator, ...Array.from(items.values(), ({ root }) => root)].map((element) => [
        element,
        element.getBoundingClientRect()
      ])
    )

  // Les éléments qui ont changé de place glissent de leur ancienne position à
  // la nouvelle (technique FLIP) : chacun est d'abord décalé pour paraître ne
  // pas avoir bougé, puis le décalage est retiré avec une transition.
  const slideFrom = (before: Map<HTMLElement, DOMRect>): void => {
    for (const element of before.keys()) {
      element.style.transition = 'none'
      element.style.transform = ''
    }
    // Toutes les mesures d'abord, puis toutes les écritures : une seule mise en page.
    const offsets = Array.from(before, ([element, rect]) => {
      const after = element.getBoundingClientRect()
      return { element, x: rect.left - after.left, y: rect.top - after.top }
    })
    for (const { element, x, y } of offsets) {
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
    const nextLayout = state.tabs.map(
      ({ id, isPinned }) => `${isPinned ? 'pinned' : 'tab'}:${String(id)}`
    )
    const isReordered = !isSameOrder(layout, nextLayout)
    // Autre espace : ses onglets arrivent ensemble, sans glisser chacun à sa place.
    const previousSpaceId = spaceId
    const isSpaceSwitch = previousSpaceId !== undefined && state.spaceId !== previousSpaceId
    spaceId = state.spaceId
    // Un onglet ouvert, fermé ou déplacé pendant un glissement l'interrompt :
    // les positions calculées au départ ne correspondent plus.
    if (isReordered) {
      pinnedDrag.cancel()
      listDrag.cancel()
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
    // autres dans la liste.
    const pinnedCount = state.tabs.filter(({ isPinned }) => isPinned).length
    // Vue partagée affichée : l'autre onglet est lui aussi visible, à côté de l'onglet actif.
    const activeSplit = state.splits.find((split) => split.some((id) => id === state.activeTabId))
    state.tabs.forEach((tab, position) => {
      let item = items.get(tab.id)
      if (!item) {
        item = createTabItem(tab.id)
        // Ceux d'un autre espace n'ont pas leur propre animation d'apparition.
        if (isSpaceSwitch) item.root.classList.add('is-entered')
        items.set(tab.id, item)
      }
      const isActive = tab.id === state.activeTabId
      updateTabItem(item, tab, isActive, !isActive && activeSplit?.includes(tab.id) === true)
      const zone = tab.isPinned ? pinnedZone : list
      const index = tab.isPinned ? position : position - pinnedCount
      // Un élément n'est déplacé que s'il n'est pas déjà à sa place.
      const current = zone.children[index] ?? null
      if (current !== item.root) zone.insertBefore(item.root, current)
    })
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

  const tabIdFromEvent = (event: MouseEvent): TabId | null => {
    if (!(event.target instanceof Element)) return null
    const id = event.target.closest<HTMLElement>('.tab')?.dataset['tabId']
    return id === undefined ? null : Number(id)
  }

  const isOnCloseButton = (event: MouseEvent): boolean =>
    event.target instanceof Element && event.target.closest('.tab__close') !== null

  for (const zone of [pinnedZone, list]) {
    // L'onglet s'active dès l'appui du bouton, comme dans Chrome : le
    // changement paraît instantané. Le bouton fermer, lui, agit au clic.
    zone.addEventListener('mousedown', (event) => {
      const id = tabIdFromEvent(event)
      if (id === null) return
      // Clic du milieu : pas de défilement automatique, l'onglet se ferme au relâchement.
      if (event.button === 1) event.preventDefault()
      if (event.button !== 0 || isOnCloseButton(event)) return
      if (id !== activeTabId) commands.run('tab.activate', id)
    })

    zone.addEventListener('click', (event) => {
      const id = tabIdFromEvent(event)
      if (id !== null && isOnCloseButton(event)) commands.run('tab.close', id)
    })

    // Clic du milieu sur un onglet : il se ferme (un épinglé revient à sa page d'origine).
    zone.addEventListener('auxclick', (event) => {
      const id = tabIdFromEvent(event)
      if (id !== null && event.button === 1) commands.run('tab.close', id)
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
