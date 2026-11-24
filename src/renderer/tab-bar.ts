// Onglets de la barre, en colonne (barre latérale) ou en ligne (barre
// horizontale) : affiche les onglets envoyés par le main (titre, favicon,
// indicateur de chargement) et transforme les clics et les glisser-déposer en
// commandes du registre. Le main reste la seule source de
// vérité : l'interface ne modifie jamais la liste elle-même, elle attend le
// nouvel état.

import type { TabId, TabState, TabsState } from '../shared/ipc'
import { labelButton } from './commands'
import { listAxis, setupTabDrag, translate, type Axis, type TabDropTarget } from './tab-drag'

// Éléments d'un onglet, gardés d'un rendu à l'autre : on ne met à jour que ce
// qui change, sans recréer le DOM (pas de clignotement des icônes).
interface TabItem {
  root: HTMLElement
  favicon: HTMLImageElement
  title: HTMLElement
  faviconUrl: string | null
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
  return item
}

function updateTabItem(item: TabItem, tab: TabState, isActive: boolean): void {
  const { root } = item
  root.classList.toggle('is-active', isActive)
  root.classList.toggle('is-loading', tab.isLoading)
  root.setAttribute('aria-selected', String(isActive))
  if (item.title.textContent !== tab.title) item.title.textContent = tab.title
  root.title = tab.url === '' ? tab.title : `${tab.title}\n${tab.url}`

  if (tab.favicon !== item.faviconUrl) {
    item.faviconUrl = tab.favicon
    root.classList.remove('has-favicon')
    if (tab.favicon) item.favicon.src = tab.favicon
    else item.favicon.removeAttribute('src')
  }
}

function isSameOrder(a: readonly TabId[], b: readonly TabId[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

// favorites : la grille des favoris, où l'on peut glisser un onglet.
export function setupTabBar(bar: HTMLElement, favorites: TabDropTarget): void {
  const { commands, frame, tabs } = window.plume

  const list = bar.querySelector<HTMLElement>('.tab-list')
  const newTabButton = bar.querySelector<HTMLButtonElement>('[data-tab-action="new"]')
  if (!list || !newTabButton) throw new Error("Éléments de la barre d'onglets introuvables")
  labelButton(newTabButton, 'tab.new')

  const items = new Map<TabId, TabItem>()
  // Ordre des onglets affichés, du haut vers le bas.
  let order: TabId[] = []
  let activeTabId: TabId | null = null

  const drag = setupTabDrag(
    list,
    (id, index) => {
      commands.run('tab.move', { id, index })
    },
    favorites
  )

  // Position de chaque onglet à l'écran, le long de la liste, décalages en cours compris.
  const positionOf = (element: HTMLElement): number => {
    const rect = element.getBoundingClientRect()
    return listAxis(list) === 'x' ? rect.left : rect.top
  }
  const measure = (): Map<TabId, number> =>
    new Map(Array.from(items, ([id, item]) => [id, positionOf(item.root)]))

  // Les onglets qui ont changé de place glissent de leur ancienne position à
  // la nouvelle (technique FLIP) : chacun est d'abord décalé pour paraître ne
  // pas avoir bougé, puis le décalage est retiré avec une transition.
  const slideFrom = (before: Map<TabId, number>): void => {
    for (const { root } of items.values()) {
      root.style.transition = 'none'
      root.style.transform = ''
    }
    // Toutes les mesures d'abord, puis toutes les écritures : une seule mise en page.
    const axis = listAxis(list)
    const offsets = Array.from(before, ([id, position]) => {
      const root = items.get(id)?.root
      return { root, offset: root ? position - positionOf(root) : 0 }
    })
    for (const { root, offset } of offsets) {
      if (root && Math.abs(offset) >= 0.5) translate(root, offset, axis)
    }
    // Le navigateur enregistre ce point de départ avant que la transition ne démarre.
    list.getBoundingClientRect()
    for (const { root } of items.values()) {
      root.style.transition = ''
      root.style.transform = ''
    }
  }

  const render = (state: TabsState): void => {
    const nextOrder = state.tabs.map(({ id }) => id)
    const isReordered = !isSameOrder(order, nextOrder)
    // Un onglet ouvert ou fermé pendant un glissement l'interrompt : les
    // positions calculées au départ ne correspondent plus.
    if (isReordered) drag.cancel()
    const before = isReordered ? measure() : null
    order = nextOrder

    // Les onglets fermés disparaissent d'abord : les autres n'ont ensuite
    // à bouger que si leur ordre a changé.
    const ids = new Set(nextOrder)
    for (const [id, item] of items) {
      if (ids.has(id)) continue
      item.root.remove()
      items.delete(id)
    }

    state.tabs.forEach((tab, index) => {
      let item = items.get(tab.id)
      if (!item) {
        item = createTabItem(tab.id)
        items.set(tab.id, item)
      }
      updateTabItem(item, tab, tab.id === state.activeTabId)
      // Un élément n'est déplacé que s'il n'est pas déjà à sa place.
      const current = list.children[index] ?? null
      if (current !== item.root) list.insertBefore(item.root, current)
    })
    if (before) slideFrom(before)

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

  // L'onglet s'active dès l'appui du bouton, comme dans Chrome : le
  // changement paraît instantané. Le bouton fermer, lui, agit au clic.
  list.addEventListener('mousedown', (event) => {
    const id = tabIdFromEvent(event)
    if (id === null) return
    // Clic du milieu : pas de défilement automatique, l'onglet se ferme au relâchement.
    if (event.button === 1) event.preventDefault()
    if (event.button !== 0 || isOnCloseButton(event)) return
    if (id !== activeTabId) commands.run('tab.activate', id)
  })

  list.addEventListener('click', (event) => {
    const id = tabIdFromEvent(event)
    if (id !== null && isOnCloseButton(event)) commands.run('tab.close', id)
  })

  // Clic du milieu sur un onglet : il se ferme.
  list.addEventListener('auxclick', (event) => {
    const id = tabIdFromEvent(event)
    if (id !== null && event.button === 1) commands.run('tab.close', id)
  })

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

  // La liste s'oriente selon la position de la barre (appliquée par bar-layout.ts,
  // abonné avant). Un changement de position interrompt un glissement en cours.
  let axis: Axis | null = null
  const orient = (): void => {
    const next = listAxis(list)
    if (next === axis) return
    if (axis !== null) drag.cancel()
    axis = next
    list.setAttribute('aria-orientation', axis === 'x' ? 'horizontal' : 'vertical')
  }
  frame.onStateChange(orient)
  void frame.getState().then(orient)

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
