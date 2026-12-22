// Panneau d'un dossier de la grille des favoris : point d'entrée de
// folder.html, affiché par le main dans sa propre vue, au-dessus des pages,
// quand on clique sur la tuile d'un dossier dans la barre horizontale
// (commande bookmark.showFolder). La barre est trop basse pour le déplier sur
// place comme dans la barre latérale (src/renderer/favorites.ts) : c'est une
// liste déroulante, sous la tuile (au-dessus si la barre est en bas).
// - clic : ouvrir le favori (son onglet s'il est déjà ouvert), ou entrer dans
//   le sous-dossier ; Ctrl+clic (Cmd+clic sous macOS) ou clic du milieu :
//   nouvel onglet ; clic droit : menu ;
// - ↑ ↓ : choisir ; Entrée : ouvrir ; ← : dossier parent ; Échap : fermer ;
// - glisser : réordonner, entrer dans un sous-dossier (lâché en son milieu),
//   ou sortir du dossier (lâché hors de la liste : retour dans la grille).
// Comme les autres panneaux, il ne modifie rien lui-même : il passe par les
// commandes du registre, et se met à jour quand le main lui envoie les
// nouveaux favoris.

import { formatAddress } from '../shared/address'
import {
  bookmarkName,
  countBookmarks,
  findBookmarkNode,
  formatBookmarkCount,
  isBookmarkFolder,
  type BookmarkFolder,
  type BookmarkId,
  type BookmarkNode,
  type BookmarksState
} from '../shared/bookmarks'
import type { FolderPanelRequest, PanelRequest } from '../shared/ipc'
import { hapticCue } from './haptics'
import { cancelExit, playExit, setOrigin } from './panel-exit'
import { setIcon } from './icons'
import { isNewTabClick, NEW_TAB_CLICK_HINT } from './platform'

const ICON_GLOBE = 'globe'
const ICON_FOLDER = 'folder'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence.
const DRAG_THRESHOLD = 4
// Écart (px) entre la tuile et la liste, et entre la liste et les bords de la fenêtre.
const ANCHOR_GAP = 6

// Où irait la ligne glissée : à une place du dossier, dans un sous-dossier,
// ou hors du dossier (dans la grille).
type Drop =
  | { type: 'move'; index: number; row: HTMLElement; side: 'before' | 'after' }
  | { type: 'into'; folder: BookmarkId; row: HTMLElement }
  | { type: 'out' }

interface Drag {
  pointerId: number
  id: BookmarkId
  index: number
  row: HTMLElement
  start: { x: number; y: number }
  isStarted: boolean
  drop: Drop | null
}

function renderIcon(node: BookmarkNode): HTMLElement {
  const icon = document.createElement('span')
  icon.className = 'folder-panel__icon'
  icon.setAttribute('aria-hidden', 'true')
  if (isBookmarkFolder(node)) {
    setIcon(icon, ICON_FOLDER)
    return icon
  }
  // Comme dans la palette : l'icône du site remplace le globe une fois chargée.
  setIcon(icon, ICON_GLOBE)
  if (node.favicon) {
    const favicon = document.createElement('img')
    favicon.alt = ''
    favicon.draggable = false
    favicon.referrerPolicy = 'no-referrer'
    favicon.addEventListener('load', () => {
      icon.replaceChildren(favicon)
    })
    favicon.src = node.favicon
  }
  return icon
}

// Une ligne : le nom vient du site ou de l'autre navigateur, il n'est jamais
// interprété comme du HTML (textContent seulement).
function renderRow(node: BookmarkNode, index: number): HTMLElement {
  const row = document.createElement('div')
  row.className = 'folder-panel__row'
  row.id = `folder-row-${String(index)}`
  row.setAttribute('role', 'option')
  row.dataset['index'] = String(index)
  const name = document.createElement('span')
  name.className = 'folder-panel__name'
  const detail = document.createElement('span')
  detail.className = 'folder-panel__detail'
  if (isBookmarkFolder(node)) {
    row.classList.add('is-folder')
    name.textContent = node.name
    detail.textContent = formatBookmarkCount(countBookmarks(node.children))
  } else {
    name.textContent = bookmarkName(node)
    detail.textContent = formatAddress(node.url)
    row.title = `${bookmarkName(node)}\n${formatAddress(node.url)}\n${NEW_TAB_CLICK_HINT}`
  }
  row.append(renderIcon(node), name, detail)
  return row
}

function setupFolderPanel(): void {
  const { commands, bookmarks, panel: folderPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#folder')
  const card = document.querySelector<HTMLElement>('.folder-panel__card')
  const back = document.querySelector<HTMLButtonElement>('.folder-panel__back')
  const title = document.querySelector<HTMLElement>('.folder-panel__title')
  const list = document.querySelector<HTMLElement>('.folder-panel__list')
  const empty = document.querySelector<HTMLElement>('.folder-panel__empty')
  if (!root || !card || !back || !title || !list || !empty) {
    throw new Error('Éléments du panneau du dossier introuvables')
  }

  let state: BookmarksState = { grid: [], folders: [] }
  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  // Dossier de la grille ouvert, puis les sous-dossiers où l'on est entré.
  let trail: BookmarkId[] = []
  let anchor: FolderPanelRequest['anchor'] | null = null
  let nodes: BookmarkNode[] = []
  let rows: HTMLElement[] = []
  let selected = 0
  let drag: Drag | null = null

  const shownFolder = (): BookmarkFolder | null => {
    const id = trail.at(-1)
    const node = id === undefined ? null : findBookmarkNode(state, id)
    return node && isBookmarkFolder(node) ? node : null
  }

  const select = (index: number): void => {
    if (rows.length === 0) return
    const next = ((index % rows.length) + rows.length) % rows.length
    rows[selected]?.classList.remove('is-selected')
    selected = next
    const row = rows[selected]
    row?.classList.add('is-selected')
    row?.scrollIntoView({ block: 'nearest' })
    list.setAttribute('aria-activedescendant', row?.id ?? '')
  }

  // Sous la tuile, alignée sur elle ; au-dessus si la place manque en dessous
  // (barre en bas), sans jamais sortir de la fenêtre.
  const place = (): void => {
    if (!anchor) return
    const { width, height } = card.getBoundingClientRect()
    const left = Math.max(ANCHOR_GAP, Math.min(anchor.x, window.innerWidth - width - ANCHOR_GAP))
    const below = anchor.y + anchor.height + ANCHOR_GAP
    const isAbove = below + height > window.innerHeight - ANCHOR_GAP && anchor.y > height
    card.style.left = `${String(left)}px`
    card.style.top = `${String(isAbove ? anchor.y - ANCHOR_GAP - height : below)}px`
    card.classList.toggle('is-above', isAbove)
  }

  const render = (): void => {
    while (trail.length > 0 && !shownFolder()) trail.pop()
    const folder = shownFolder()
    if (!folder) {
      close()
      return
    }
    title.textContent = folder.name
    card.setAttribute('aria-label', folder.name)
    back.hidden = trail.length < 2
    nodes = folder.children
    rows = nodes.map(renderRow)
    list.replaceChildren(...rows)
    empty.hidden = nodes.length > 0
    selected = Math.min(selected, Math.max(0, rows.length - 1))
    select(selected)
    place()
  }

  const enter = (id: BookmarkId): void => {
    trail = [...trail, id]
    selected = 0
    render()
  }

  const leave = (): void => {
    if (trail.length < 2) return
    trail = trail.slice(0, -1)
    selected = 0
    render()
  }

  const activate = (index: number, inNewTab = false): void => {
    const node = nodes[index]
    if (!node) return
    if (isBookmarkFolder(node)) {
      enter(node.id)
      return
    }
    close()
    commands.run(inNewTab ? 'bookmark.openNewTab' : 'bookmark.open', node.id)
  }

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    if (!request.folder) return
    isOpen = true
    openId = request.openId
    trail = [request.folder.id]
    anchor = request.folder.anchor
    selected = 0
    render()
    // L'animation d'ouverture repart du début, même si le panneau était déjà ouvert.
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    // Il sort de sa tuile.
    setOrigin(card, request.origin)
    card.focus()
  }

  // Comme les autres panneaux : il remonte vers sa tuile en s'envolant, son
  // contenu est vidé une fois effacé, puis le main le masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    cancelDrag()
    isOpen = false
    root.classList.remove('is-open')
    rows = []
    nodes = []
    trail = []
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        folderPanel.close(closingId)
      },
      () => {
        list.replaceChildren()
      }
    )
  }

  const rowIndex = (target: EventTarget | null): number | null => {
    if (!(target instanceof Element)) return null
    const index = target.closest<HTMLElement>('.folder-panel__row')?.dataset['index']
    return index === undefined ? null : Number(index)
  }

  // Glisser-déposer : au-dessus d'une ligne, avant ou après elle ; au milieu
  // d'un sous-dossier, dedans ; hors de la liste, dans la grille.
  const dropAt = (current: Drag, x: number, y: number): Drop | null => {
    const bounds = card.getBoundingClientRect()
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) {
      return { type: 'out' }
    }
    const index = rowIndex(document.elementFromPoint(x, y))
    const row = index === null ? undefined : rows[index]
    const node = index === null ? undefined : nodes[index]
    if (index === null || !row || !node || index === current.index) return null
    const rect = row.getBoundingClientRect()
    const ratio = (y - rect.top) / rect.height
    if (isBookmarkFolder(node) && ratio > 0.25 && ratio < 0.75) {
      return { type: 'into', folder: node.id, row }
    }
    const side = ratio < 0.5 ? 'before' : 'after'
    return { type: 'move', index: index + (side === 'after' ? 1 : 0), row, side }
  }

  // Sous macOS, un petit « clic » du pavé tactile (PLU-100) quand la marque
  // change de place. Le trait après une ligne et celui avant la suivante sont
  // la même place.
  const dropCue = hapticCue()
  const markDrop = (drop: Drop | null): void => {
    dropCue(
      drop === null
        ? null
        : drop.type === 'move'
          ? drop.index
          : drop.type === 'into'
            ? drop.row
            : 'out',
      drop?.type
    )
    for (const element of list.querySelectorAll('.is-drop-before, .is-drop-after, .is-drop-into')) {
      element.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-into')
    }
    card.classList.toggle('is-drop-out', drop?.type === 'out')
    if (drop?.type === 'move') drop.row.classList.add(`is-drop-${drop.side}`)
    if (drop?.type === 'into') drop.row.classList.add('is-drop-into')
  }

  const cancelDrag = (): void => {
    const current = drag
    drag = null
    if (!current?.isStarted) return
    if (list.hasPointerCapture(current.pointerId)) list.releasePointerCapture(current.pointerId)
    root.classList.remove('is-dragging')
    current.row.classList.remove('is-dragging')
    markDrop(null)
  }

  // Déposé : bookmark.move attend la place une fois la ligne retirée de la sienne.
  const finishDrag = (): void => {
    const current = drag
    const drop = current?.drop ?? null
    const folder = shownFolder()
    cancelDrag()
    if (!current || !drop || !folder) return
    if (drop.type === 'out') {
      commands.run('bookmark.move', { id: current.id, parent: 'grid', index: state.grid.length })
    } else if (drop.type === 'into') {
      const target = findBookmarkNode(state, drop.folder)
      const index = target && isBookmarkFolder(target) ? target.children.length : 0
      commands.run('bookmark.move', { id: current.id, parent: drop.folder, index })
    } else {
      const index = drop.index > current.index ? drop.index - 1 : drop.index
      if (index !== current.index) {
        commands.run('bookmark.move', { id: current.id, parent: folder.id, index })
      }
    }
  }

  list.addEventListener('pointerdown', (event) => {
    const index = rowIndex(event.target)
    const node = index === null ? undefined : nodes[index]
    const row = index === null ? undefined : rows[index]
    if (event.button !== 0 || drag || index === null || !node || !row) return
    drag = {
      pointerId: event.pointerId,
      id: node.id,
      index,
      row,
      start: { x: event.clientX, y: event.clientY },
      isStarted: false,
      drop: null
    }
  })

  list.addEventListener('pointermove', (event) => {
    const current = drag
    if (current?.pointerId !== event.pointerId) {
      // Survol : la ligne sous la souris est choisie.
      const index = rowIndex(event.target)
      if (!drag && index !== null && index !== selected) select(index)
      return
    }
    if ((event.buttons & 1) === 0) {
      cancelDrag()
      return
    }
    if (!current.isStarted) {
      const moved = Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y)
      if (moved < DRAG_THRESHOLD) return
      current.isStarted = true
      list.setPointerCapture(current.pointerId)
      root.classList.add('is-dragging')
      current.row.classList.add('is-dragging')
    }
    current.drop = dropAt(current, event.clientX, event.clientY)
    markDrop(current.drop)
  })

  // Relâché sans avoir glissé : c'est un clic.
  list.addEventListener('pointerup', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    const { isStarted, index } = drag
    if (isStarted) finishDrag()
    else {
      cancelDrag()
      activate(index, isNewTabClick(event))
    }
  })
  list.addEventListener('pointercancel', cancelDrag)
  list.addEventListener('lostpointercapture', () => {
    if (drag?.isStarted) cancelDrag()
  })

  // Clic du milieu : un nouvel onglet, le panneau reste ouvert.
  list.addEventListener('mousedown', (event) => {
    if (event.button === 1) event.preventDefault()
  })
  list.addEventListener('auxclick', (event) => {
    const index = rowIndex(event.target)
    const node = index === null ? undefined : nodes[index]
    if (event.button === 1 && node && !isBookmarkFolder(node)) {
      commands.run('bookmark.openNewTab', node.id)
    }
  })
  // Clic droit : menu du favori ou du sous-dossier, affiché par le main.
  list.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    const index = rowIndex(event.target)
    const node = index === null ? undefined : nodes[index]
    if (node) commands.run('bookmark.menu', node.id)
  })

  back.addEventListener('click', leave)

  document.addEventListener('keydown', (event) => {
    if (!isOpen) return
    switch (event.key) {
      case 'ArrowDown':
        select(selected + 1)
        break
      case 'ArrowUp':
        select(selected - 1)
        break
      case 'Enter':
        activate(selected)
        break
      case 'ArrowLeft':
      case 'Backspace':
        leave()
        break
      case 'Escape':
        if (drag?.isStarted) cancelDrag()
        else close()
        break
      default:
        return
    }
    event.preventDefault()
  })

  // Un clic à côté de la liste la ferme.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !card.contains(event.target)) close()
  })

  folderPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  const onStateChange = (next: BookmarksState): void => {
    state = next
    if (isOpen) render()
  }
  bookmarks.onStateChange(onStateChange)
  void bookmarks.getState().then(onStateChange)
}

setupFolderPanel()
