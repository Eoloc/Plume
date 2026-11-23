// Barre d'onglets verticale : affiche les onglets envoyés par le main (titre,
// favicon, indicateur de chargement) et transforme les clics en commandes du
// registre. Le main reste la seule source de vérité : l'interface ne modifie
// jamais la liste elle-même, elle attend le nouvel état.

import type { TabId, TabState, TabsState } from '../shared/ipc'
import { commandTitle, labelButton } from './commands'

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

export function setupTabBar(sidebar: HTMLElement): void {
  const { commands, tabs } = window.plume

  const list = sidebar.querySelector<HTMLElement>('.tab-list')
  const newTabButton = sidebar.querySelector<HTMLButtonElement>('[data-tab-action="new"]')
  if (!list || !newTabButton) throw new Error("Éléments de la barre d'onglets introuvables")
  newTabButton.title = commandTitle('tab.new')

  const items = new Map<TabId, TabItem>()
  let activeTabId: TabId | null = null

  const render = (state: TabsState): void => {
    // Les onglets fermés disparaissent d'abord : les autres n'ont ensuite
    // à bouger que si leur ordre a changé.
    const ids = new Set(state.tabs.map(({ id }) => id))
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

    // Avec beaucoup d'onglets, l'onglet qui devient actif (Ctrl+Tab…) reste visible.
    if (state.activeTabId !== activeTabId) {
      activeTabId = state.activeTabId
      if (activeTabId !== null) {
        items.get(activeTabId)?.root.scrollIntoView({ block: 'nearest' })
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

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
