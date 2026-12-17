// Panneau Favoris : point d'entrée de bookmarks.html, affiché par le main dans
// sa propre vue, au-dessus des pages (Ctrl+Maj+O). Il montre la grille de la
// barre, comme un dossier (avec ses propres dossiers), puis l'arborescence
// des dossiers (favoris importés, rangés), repliable, et la filtre au fil de
// la frappe. Tout se fait au
// clavier, comme dans la palette et l'historique :
// - taper : chercher ; ↑ ↓ (ou Tab, Maj+Tab) : choisir ; → ← : déplier, replier ;
// - Entrée : ouvrir le favori (ou déplier le dossier) ; Alt+Entrée : l'ouvrir
//   dans un onglet en arrière-plan (tous ceux d'un dossier, dans de nouveaux onglets) ;
// - F2 : renommer sur place ; Maj+Suppr : supprimer ; Échap : fermer.
// À la souris : clic pour ouvrir (ou déplier), clic du milieu ou Ctrl+clic
// pour un onglet en arrière-plan, clic droit pour le menu, et glisser-déposer
// pour ranger : d'un dossier à l'autre, vers la grille (le favori ou le
// dossier s'y épingle) ou hors de la grille.
// Le panneau ne modifie rien lui-même : il passe par les commandes du registre,
// et se met à jour quand le main lui envoie les nouveaux favoris.

import { formatAddress } from '../shared/address'
import {
  bookmarkName,
  countBookmarks,
  formatBookmarkCount,
  formatBookmarkPath,
  isBookmarkFolder,
  listBookmarks,
  listFolders,
  MAX_BOOKMARK_TITLE_LENGTH,
  nodeName,
  type BookmarkFolder,
  type BookmarkId,
  type BookmarkNode,
  type BookmarkParent,
  type BookmarksState
} from '../shared/bookmarks'
import { COMMANDS } from '../shared/commands'
import type { PanelRequest } from '../shared/ipc'
import { commandShortcutText, commandTitle } from './commands'
import { fuzzyMatch } from './fuzzy'
import { hapticCue } from './haptics'
import { cancelExit, playExit, setOrigin } from './panel-exit'
import { fold } from '../shared/fold'
import { setIcon } from './icons'

const ICON_GLOBE = 'globe'
const ICON_STAR = 'star'
const ICON_FOLDER = 'folder'
const ICON_CHEVRON = 'chevron-right'
const ICON_RENAME = 'rename'
const ICON_DELETE = 'delete'

// Clé de la ligne de la grille ; les autres lignes ont pour clé leur identifiant.
const GRID_KEY = 'grid'
const GRID_LABEL = 'Grille de la barre'

// Distance (px) à parcourir, bouton enfoncé, avant que le glissement commence.
const DRAG_THRESHOLD = 4
// Glissement près du haut ou du bas de la liste (px) : elle défile, d'un pas par mouvement.
const AUTOSCROLL_MARGIN = 32
const AUTOSCROLL_STEP = 12
// Temps (ms) passé sur un dossier replié, pendant un glissement, avant qu'il se déplie.
const DRAG_EXPAND_DELAY = 700

// Nombre maximal de résultats d'une recherche.
const MAX_SEARCH_RESULTS = 200

// Ligne affichée : la grille (node null), un dossier ou un favori. parent et
// index : la liste qui la contient et sa place dans cette liste (pour le
// glisser-déposer). path : dossiers qui la contiennent (montrés en recherche).
interface Row {
  key: string
  node: BookmarkNode | null
  depth: number
  parent: BookmarkParent
  index: number
  path: string[]
}

// Où irait l'élément glissé : la liste et la position, et la ligne qui le
// montre (trait avant ou après elle, ou la ligne entière pour « dedans »).
interface Drop {
  parent: BookmarkParent
  index: number
  rowIndex: number
  position: 'before' | 'after' | 'inside'
}

interface Drag {
  pointerId: number
  row: Row
  start: { x: number; y: number }
  isStarted: boolean
  // Un dossier ne peut pas aller en lui-même.
  forbidden: Set<BookmarkId>
  drop: Drop | null
  // Dossier replié survolé, et le moment où il se dépliera.
  expandKey: string | null
  expandTimer: number | null
}

function keyOf(id: BookmarkId): string {
  return String(id)
}

// Identifiants d'un dossier et de tous ses sous-dossiers.
function folderIds(folder: BookmarkFolder): Set<BookmarkId> {
  const ids = new Set<BookmarkId>([folder.id])
  for (const child of folder.children) {
    if (isBookmarkFolder(child)) for (const id of folderIds(child)) ids.add(id)
  }
  return ids
}

// Plus grand identifiant connu : un dossier créé depuis le panneau en aura un plus grand.
function maxId(state: BookmarksState): BookmarkId {
  let max = 0
  for (const { bookmark } of listBookmarks(state)) max = Math.max(max, bookmark.id)
  for (const { folder } of listFolders(state)) max = Math.max(max, folder.id)
  return max
}

function renderIcon(row: Row): HTMLElement {
  const icon = document.createElement('span')
  icon.className = 'bookmark-row__icon'
  icon.setAttribute('aria-hidden', 'true')
  const { node } = row
  if (node === null) {
    setIcon(icon, ICON_STAR)
  } else if (isBookmarkFolder(node)) {
    setIcon(icon, ICON_FOLDER)
  } else {
    // Comme dans la palette : l'icône du site remplace le globe une fois chargée.
    setIcon(icon, ICON_GLOBE)
    if (node.favicon) {
      const favicon = document.createElement('img')
      favicon.className = 'bookmark-row__favicon'
      favicon.alt = ''
      favicon.referrerPolicy = 'no-referrer'
      favicon.src = node.favicon
      if (favicon.complete && favicon.naturalWidth > 0) {
        icon.replaceChildren(favicon)
      } else {
        favicon.addEventListener('load', () => {
          icon.replaceChildren(favicon)
        })
      }
    }
  }
  return icon
}

// Une ligne de la liste. Le nom et l'adresse viennent des sites ou de l'autre
// navigateur : ils ne sont jamais interprétés comme du HTML (textContent seulement).
function renderRow(
  row: Row,
  index: number,
  state: BookmarksState,
  isExpanded: boolean,
  isSearch: boolean
): HTMLElement {
  const element = document.createElement('div')
  element.className = 'bookmark-row'
  element.id = `bookmark-row-${String(index)}`
  element.setAttribute('role', 'treeitem')
  element.setAttribute('aria-level', String(row.depth + 1))
  element.dataset['index'] = String(index)
  element.style.setProperty('--depth', String(row.depth))

  const { node } = row
  const isContainer = node === null || isBookmarkFolder(node)
  // Flèche des dossiers (et de la grille), tournée quand ils sont dépliés.
  const chevron = document.createElement('span')
  chevron.className = 'bookmark-row__chevron'
  chevron.setAttribute('aria-hidden', 'true')
  if (isContainer && !isSearch) {
    setIcon(chevron, ICON_CHEVRON)
    element.setAttribute('aria-expanded', String(isExpanded))
    element.classList.toggle('is-expanded', isExpanded)
  }

  const text = document.createElement('span')
  text.className = 'bookmark-row__text'
  const title = document.createElement('span')
  title.className = 'bookmark-row__title'
  const detail = document.createElement('span')
  detail.className = 'bookmark-row__detail'
  if (node === null) {
    title.textContent = GRID_LABEL
    detail.textContent = formatBookmarkCount(countBookmarks(state.grid))
  } else if (isBookmarkFolder(node)) {
    title.textContent = node.name
    const count = formatBookmarkCount(countBookmarks(node.children))
    detail.textContent = row.path.length > 0 ? `${formatBookmarkPath(row.path)} · ${count}` : count
  } else {
    const address = formatAddress(node.url)
    title.textContent = bookmarkName(node)
    detail.textContent =
      row.path.length > 0 ? `${formatBookmarkPath(row.path)} · ${address}` : address
  }
  text.append(title, detail)
  element.append(chevron, renderIcon(row), text)

  // Renommer et supprimer : visibles au survol et sur la ligne choisie ; au
  // clavier, F2 et Maj+Suppr. La grille elle-même ne se renomme ni ne se supprime.
  if (node !== null) {
    const isFolder = isBookmarkFolder(node)
    const rename = document.createElement('button')
    rename.className = 'bookmark-row__action bookmark-row__rename-button'
    rename.type = 'button'
    rename.tabIndex = -1
    setIcon(rename, ICON_RENAME)
    const renameLabel = COMMANDS[isFolder ? 'bookmark.renameFolder' : 'bookmark.rename'].label
    rename.setAttribute('aria-label', renameLabel)
    rename.title = `${renameLabel} (F2)`
    const remove = document.createElement('button')
    remove.className = 'bookmark-row__action bookmark-row__delete'
    remove.type = 'button'
    remove.tabIndex = -1
    setIcon(remove, ICON_DELETE)
    const removeLabel = COMMANDS[isFolder ? 'bookmark.deleteFolder' : 'bookmark.remove'].label
    remove.setAttribute('aria-label', removeLabel)
    remove.title = `${removeLabel} (Maj+Suppr)`
    element.append(rename, remove)
  }
  return element
}

function setupBookmarks(): void {
  const { commands, bookmarks, panel: bookmarksPanel } = window.plume

  const root = document.querySelector<HTMLElement>('#bookmarks')
  const panel = document.querySelector<HTMLElement>('.bookmarks__panel')
  const input = document.querySelector<HTMLInputElement>('.bookmarks__input')
  const tree = document.querySelector<HTMLElement>('.bookmarks__tree')
  const empty = document.querySelector<HTMLElement>('.bookmarks__empty')
  const newFolder = document.querySelector<HTMLElement>('.bookmarks__new-folder')
  if (!root || !panel || !input || !tree || !empty || !newFolder) {
    throw new Error('Éléments du panneau Favoris introuvables')
  }
  newFolder.title = commandTitle('bookmark.createFolder')

  let state: BookmarksState = { grid: [], folders: [] }
  let isOpen = false
  // Numéro de l'ouverture en cours, rappelé au main à la fermeture.
  let openId = 0
  // Dossiers dépliés (et la grille), gardés d'une ouverture à l'autre.
  const expanded = new Set<string>()
  let rows: Row[] = []
  let elements: HTMLElement[] = []
  let selected = 0
  // Renommage sur place en cours : le champ remplace le nom de la ligne. Les
  // nouveaux favoris arrivés pendant ce temps ne s'affichent qu'après.
  let renaming: { id: BookmarkId; field: HTMLInputElement } | null = null
  // Dossier demandé par « Nouveau dossier » : le premier dossier plus récent
  // que cet identifiant est le nouveau, à renommer dès son arrivée.
  let awaitedFolderAfter: BookmarkId | null = null
  let drag: Drag | null = null
  // Un glissement se termine par un clic que le panneau ignore.
  let suppressClick = false

  const isSearch = (): boolean => input.value.trim() !== ''

  // Lignes de l'arborescence : la grille (et ses dossiers), puis les dossiers
  // et favoris de la racine, avec le contenu des dossiers dépliés.
  const treeRows = (): Row[] => {
    const list: Row[] = [{ key: GRID_KEY, node: null, depth: 0, parent: null, index: -1, path: [] }]
    const visit = (nodes: readonly BookmarkNode[], parent: BookmarkParent, depth: number): void => {
      nodes.forEach((node, index) => {
        list.push({ key: keyOf(node.id), node, depth, parent, index, path: [] })
        if (isBookmarkFolder(node) && expanded.has(keyOf(node.id))) {
          visit(node.children, node.id, depth + 1)
        }
      })
    }
    if (expanded.has(GRID_KEY)) visit(state.grid, 'grid', 1)
    visit(state.folders, null, 0)
    return list
  }

  // Recherche : les dossiers et les favoris dont le nom, l'adresse ou le
  // dossier contient le texte, les plus pertinents d'abord, à plat.
  const searchRows = (text: string): Row[] => {
    const folded = fold(text)
    const found: { row: Row; score: number }[] = []
    for (const { folder, path } of listFolders(state)) {
      const match = fuzzyMatch(folded, `${folder.name} ${path.join(' ')}`)
      if (match) {
        found.push({
          score: match.score,
          row: { key: keyOf(folder.id), node: folder, depth: 0, parent: null, index: -1, path }
        })
      }
    }
    for (const { bookmark, path } of listBookmarks(state)) {
      const match = fuzzyMatch(
        folded,
        `${bookmarkName(bookmark)} ${formatAddress(bookmark.url)} ${path.join(' ')}`
      )
      if (match) {
        found.push({
          score: match.score,
          row: { key: keyOf(bookmark.id), node: bookmark, depth: 0, parent: null, index: -1, path }
        })
      }
    }
    return found
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_SEARCH_RESULTS)
      .map(({ row }) => row)
  }

  const select = (index: number): void => {
    if (rows.length === 0) return
    // On repart de l'autre bout de la liste après la dernière ligne.
    const next = ((index % rows.length) + rows.length) % rows.length
    elements[selected]?.classList.remove('is-selected')
    selected = next
    const element = elements[selected]
    element?.classList.add('is-selected')
    element?.scrollIntoView({ block: 'nearest' })
    input.setAttribute('aria-activedescendant', element?.id ?? '')
  }

  // Affiche les lignes ; la ligne choisie reste la même (par sa clé) si elle
  // est toujours là. selectKey : ligne à choisir à la place.
  const render = (selectKey: string | null = null): void => {
    if (renaming) return
    const previousKey = selectKey ?? rows[selected]?.key ?? null
    const text = input.value.trim()
    const search = text !== ''
    rows = search ? searchRows(text) : treeRows()
    elements = rows.map((row, index) => renderRow(row, index, state, expanded.has(row.key), search))
    for (const element of elements) {
      const row = rows[Number(element.dataset['index'])]
      if (drag?.isStarted && row?.key === drag.row.key) element.classList.add('is-dragging')
    }
    const scrollTop = tree.scrollTop
    tree.replaceChildren(...elements)
    tree.scrollTop = scrollTop
    const hasBookmarks = state.grid.length > 0 || state.folders.length > 0
    empty.hidden = search ? rows.length > 0 : hasBookmarks
    empty.textContent = search
      ? `Rien dans tes favoris pour « ${text} ».`
      : `Pas encore de favori. ${commandShortcutText('bookmark.toggle')} épingle la page affichée dans la grille.`
    const keyIndex = previousKey === null ? -1 : rows.findIndex((row) => row.key === previousKey)
    selected = keyIndex >= 0 ? keyIndex : Math.min(selected, rows.length - 1)
    select(Math.max(0, selected))
  }

  // Déplie les dossiers qui contiennent un favori ou un dossier, pour le montrer.
  const reveal = (id: BookmarkId): void => {
    const visit = (nodes: readonly BookmarkNode[], ancestors: string[]): boolean =>
      nodes.some((node) => {
        if (node.id === id) {
          for (const key of ancestors) expanded.add(key)
          return true
        }
        return isBookmarkFolder(node) && visit(node.children, [...ancestors, keyOf(node.id)])
      })
    if (!visit(state.grid, [GRID_KEY])) visit(state.folders, [])
  }

  const toggleFolder = (row: Row | undefined, isOpenWanted?: boolean): void => {
    if (!row || (row.node !== null && !isBookmarkFolder(row.node))) return
    const willOpen = isOpenWanted ?? !expanded.has(row.key)
    if (willOpen) expanded.add(row.key)
    else expanded.delete(row.key)
    render(row.key)
  }

  // Un dossier (ou la grille) trouvé par la recherche : la recherche s'efface
  // et l'arborescence s'ouvre sur lui.
  const showInTree = (row: Row): void => {
    if (row.node !== null) reveal(row.node.id)
    if (row.node === null || isBookmarkFolder(row.node)) expanded.add(row.key)
    input.value = ''
    render(row.key)
  }

  // Entrée ou clic : un favori s'ouvre (son onglet s'il est déjà ouvert) et
  // le panneau se ferme ; en arrière-plan, le panneau reste ouvert. Alt+Entrée
  // sur un dossier ouvre tous ses favoris.
  const activate = (row: Row | undefined, inBackground: boolean): void => {
    if (!row) return
    const { node } = row
    if (node === null || isBookmarkFolder(node)) {
      if (inBackground && node !== null) {
        close()
        commands.run('bookmark.openFolder', node.id)
      } else if (isSearch()) {
        showInTree(row)
      } else {
        toggleFolder(row)
      }
      return
    }
    if (inBackground) {
      commands.run('tab.openLink', node.url)
      return
    }
    close()
    commands.run('bookmark.open', node.id)
  }

  const remove = (row: Row | undefined): void => {
    const node = row?.node
    if (!node) return
    if (isBookmarkFolder(node)) commands.run('bookmark.deleteFolder', node.id)
    else commands.run('bookmark.remove', node.id)
  }

  // Renommage sur place : Entrée (ou un clic ailleurs) enregistre, Échap annule.
  const finishRename = (isSaved: boolean): void => {
    const current = renaming
    if (!current) return
    renaming = null
    const value = current.field.value
    const node = rows.find((row) => row.node?.id === current.id)?.node
    const previous = node ? (isBookmarkFolder(node) ? node.name : node.title) : null
    if (isSaved && previous !== null && value.trim() !== previous) {
      commands.run('bookmark.update', { id: current.id, title: value })
    }
    input.focus()
    render()
  }

  const startRename = (index: number): void => {
    // Un renommage déjà en cours s'enregistre d'abord (la liste est alors
    // redessinée : la ligne est cherchée ensuite).
    finishRename(true)
    const row = rows[index]
    const element = elements[index]
    const title = element?.querySelector('.bookmark-row__title')
    if (!row?.node || !element || !title) return
    select(index)
    const { node } = row
    const field = document.createElement('input')
    field.className = 'bookmark-row__rename'
    field.type = 'text'
    field.spellcheck = false
    field.maxLength = MAX_BOOKMARK_TITLE_LENGTH
    field.value = isBookmarkFolder(node) ? node.name : node.title
    // Un favori sans nom reprend celui du site.
    field.placeholder = isBookmarkFolder(node) ? 'Nom du dossier' : nodeName(node)
    field.setAttribute('aria-label', isBookmarkFolder(node) ? 'Nom du dossier' : 'Nom du favori')
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finishRename(true)
      else if (event.key === 'Escape') finishRename(false)
      else return
      event.preventDefault()
      // Échap ferme le renommage, pas le panneau.
      event.stopPropagation()
    })
    field.addEventListener('blur', () => {
      finishRename(true)
    })
    title.replaceWith(field)
    renaming = { id: node.id, field }
    field.focus()
    field.select()
  }

  // « Nouveau dossier » : dans le dossier choisi (ou la grille), sinon à la
  // racine ; il se renomme dès que le main l'a créé.
  const createFolder = (): void => {
    const row = isSearch() ? undefined : rows[selected]
    const parent: BookmarkParent =
      row?.key === GRID_KEY ? 'grid' : row?.node && isBookmarkFolder(row.node) ? row.node.id : null
    if (parent !== null) expanded.add(parent === 'grid' ? GRID_KEY : keyOf(parent))
    input.value = ''
    awaitedFolderAfter = maxId(state)
    commands.run('bookmark.createFolder', parent)
  }

  const onStateChange = (next: BookmarksState): void => {
    state = next
    if (awaitedFolderAfter !== null) {
      const after = awaitedFolderAfter
      const created = listFolders(state).find(({ folder }) => folder.id > after)?.folder
      if (created) {
        awaitedFolderAfter = null
        if (isOpen) {
          reveal(created.id)
          render(keyOf(created.id))
          startRename(selected)
          return
        }
      }
    }
    if (isOpen) render()
  }

  const open = (request: Extract<PanelRequest, { type: 'open' }>): void => {
    isOpen = true
    openId = request.openId
    input.value = ''
    tree.scrollTop = 0
    render()
    select(0)
    // L'animation d'ouverture repart du début, même si le panneau était déjà ouvert.
    // (Lire la taille force le navigateur à prendre en compte le retrait de la classe.)
    cancelExit(root)
    root.classList.remove('is-open')
    root.getBoundingClientRect()
    root.classList.add('is-open')
    setOrigin(panel, request.origin)
    input.focus()
  }

  // Comme l'historique : le panneau repart en s'envolant, son contenu est
  // vidé une fois effacé, puis le main le masque (panel-exit.ts).
  const close = (): void => {
    if (!isOpen) return
    cancelDrag()
    if (renaming) finishRename(true)
    isOpen = false
    awaitedFolderAfter = null
    root.classList.remove('is-open')
    rows = []
    elements = []
    const closingId = openId
    playExit(
      root,
      () => !isOpen,
      () => {
        bookmarksPanel.close(closingId)
      },
      () => {
        input.value = ''
        tree.replaceChildren()
        empty.hidden = true
      }
    )
  }

  // Glisser-déposer : où irait l'élément glissé, d'après la ligne sous la
  // souris. Le haut ou le bas d'une ligne : avant ou après elle ; le milieu
  // d'un dossier (ou la grille) : dedans, à la fin. Après un dossier déplié :
  // au début de son contenu. null si l'endroit n'est pas permis.
  const dropAt = (current: Drag, x: number, y: number): Drop | null => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('.bookmark-row')
    const rowIndex = element ? Number(element.dataset['index']) : -1
    const row = rows[rowIndex]
    if (!element || !row || row.key === current.row.key) return null
    const allows = (parent: BookmarkParent): boolean =>
      parent === 'grid' || parent === null || !current.forbidden.has(parent)
    const { node } = row
    if (node === null) {
      return allows('grid')
        ? { parent: 'grid', index: state.grid.length, rowIndex, position: 'inside' }
        : null
    }
    const rect = element.getBoundingClientRect()
    const ratio = (y - rect.top) / rect.height
    if (isBookmarkFolder(node)) {
      const isOpenFolder = expanded.has(row.key) && node.children.length > 0
      if (ratio > 0.25 && (ratio < 0.75 || isOpenFolder)) {
        if (!allows(node.id)) return null
        return ratio < 0.75
          ? { parent: node.id, index: node.children.length, rowIndex, position: 'inside' }
          : { parent: node.id, index: 0, rowIndex, position: 'after' }
      }
    }
    const isAfter = ratio >= (isBookmarkFolder(node) ? 0.75 : 0.5)
    if (!allows(row.parent)) return null
    return {
      parent: row.parent,
      index: row.index + (isAfter ? 1 : 0),
      rowIndex,
      position: isAfter ? 'after' : 'before'
    }
  }

  // Sous macOS, un petit « clic » du pavé tactile (PLU-100) quand la marque
  // change de place : une autre position dans un dossier, ou un autre
  // dossier où entrer.
  const dropCue = hapticCue()
  const markDrop = (drop: Drop | null): void => {
    if (drop === null) dropCue(null)
    else if (drop.position === 'inside') dropCue(drop.rowIndex, 'inside')
    else dropCue(drop.parent, drop.index)
    for (const element of tree.querySelectorAll(
      '.is-drop-before, .is-drop-after, .is-drop-inside'
    )) {
      element.classList.remove('is-drop-before', 'is-drop-after', 'is-drop-inside')
    }
    if (drop) elements[drop.rowIndex]?.classList.add(`is-drop-${drop.position}`)
  }

  const clearExpandTimer = (current: Drag): void => {
    if (current.expandTimer !== null) window.clearTimeout(current.expandTimer)
    current.expandTimer = null
    current.expandKey = null
  }

  // Un dossier replié survolé assez longtemps se déplie, pour y déposer plus loin.
  const watchExpand = (current: Drag, drop: Drop | null): void => {
    const row = drop?.position === 'inside' ? rows[drop.rowIndex] : undefined
    const key = row && !expanded.has(row.key) ? row.key : null
    if (key === current.expandKey) return
    clearExpandTimer(current)
    if (key === null) return
    current.expandKey = key
    current.expandTimer = window.setTimeout(() => {
      current.expandTimer = null
      if (drag !== current) return
      expanded.add(key)
      render()
      current.drop = null
      markDrop(null)
    }, DRAG_EXPAND_DELAY)
  }

  const cancelDrag = (): void => {
    const current = drag
    drag = null
    if (!current) return
    clearExpandTimer(current)
    if (!current.isStarted) return
    if (tree.hasPointerCapture(current.pointerId)) tree.releasePointerCapture(current.pointerId)
    root.classList.remove('is-dragging')
    for (const element of tree.querySelectorAll('.is-dragging')) {
      element.classList.remove('is-dragging')
    }
    markDrop(null)
  }

  // Déposé : la commande part avec la position dans la liste d'arrivée, une
  // fois l'élément retiré de sa place (comme bookmark.move l'attend).
  const finishDrag = (): void => {
    const current = drag
    const drop = current?.drop ?? null
    cancelDrag()
    const { node } = current?.row ?? { node: null }
    if (!current || !drop || node === null) return
    let index = drop.index
    if (drop.parent === current.row.parent && current.row.index < index) index -= 1
    if (drop.parent === current.row.parent && index === current.row.index) return
    if (drop.parent !== 'grid' && drop.parent !== null) expanded.add(keyOf(drop.parent))
    commands.run('bookmark.move', { id: node.id, parent: drop.parent, index })
  }

  input.addEventListener('input', () => {
    tree.scrollTop = 0
    render()
    select(0)
  })

  input.addEventListener('keydown', (event) => {
    const row = rows[selected]
    const isFolderRow = row !== undefined && (row.node === null || isBookmarkFolder(row.node))
    switch (event.key) {
      case 'ArrowDown':
        select(selected + 1)
        break
      case 'ArrowUp':
        select(selected - 1)
        break
      case 'Tab':
        select(selected + (event.shiftKey ? -1 : 1))
        break
      // → et ← servent au texte pendant une recherche.
      case 'ArrowRight':
        if (isSearch() || !row) return
        if (isFolderRow && !expanded.has(row.key)) toggleFolder(row, true)
        else if (isFolderRow) select(selected + 1)
        break
      case 'ArrowLeft': {
        if (isSearch() || !row) return
        if (isFolderRow && expanded.has(row.key)) {
          toggleFolder(row, false)
        } else {
          // Remonte au dossier qui contient la ligne.
          const parentIndex = rows.findLastIndex(
            (other, index) => index < selected && other.depth < row.depth
          )
          if (parentIndex >= 0) select(parentIndex)
        }
        break
      }
      case 'Enter':
        activate(row, event.altKey)
        break
      case 'F2':
        startRename(selected)
        break
      case 'Delete':
        // Suppr seul efface du texte dans le champ ; Maj+Suppr supprime.
        if (!event.shiftKey) return
        remove(row)
        break
      default:
        return
    }
    event.preventDefault()
  })

  const rowIndex = (target: EventTarget | null): number | null => {
    if (!(target instanceof Element)) return null
    const index = target.closest<HTMLElement>('.bookmark-row')?.dataset['index']
    return index === undefined ? null : Number(index)
  }

  // Souris : survol pour choisir ; le clavier reste dans le champ de
  // recherche (sauf pendant un renommage).
  tree.addEventListener('mousemove', (event) => {
    if (drag?.isStarted) return
    const index = rowIndex(event.target)
    if (index !== null && index !== selected) select(index)
  })
  tree.addEventListener('mousedown', (event) => {
    if (!(event.target instanceof Element && event.target.closest('.bookmark-row__rename'))) {
      event.preventDefault()
    }
  })
  tree.addEventListener('click', (event) => {
    if (suppressClick) {
      suppressClick = false
      return
    }
    const index = rowIndex(event.target)
    if (index === null || !(event.target instanceof Element)) return
    if (event.target.closest('.bookmark-row__rename')) return
    if (event.target.closest('.bookmark-row__rename-button')) startRename(index)
    else if (event.target.closest('.bookmark-row__delete')) remove(rows[index])
    else activate(rows[index], event.ctrlKey || event.metaKey || event.altKey)
  })
  // Clic du milieu : un onglet en arrière-plan, le panneau reste ouvert.
  tree.addEventListener('auxclick', (event) => {
    const index = rowIndex(event.target)
    const node = index === null ? null : rows[index]?.node
    if (event.button === 1 && node && !isBookmarkFolder(node)) {
      commands.run('tab.openLink', node.url)
    }
  })
  // Clic droit : menu du favori ou du dossier, affiché par le main.
  tree.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    const index = rowIndex(event.target)
    const node = index === null ? null : rows[index]?.node
    if (node) commands.run('bookmark.menu', node.id)
  })

  tree.addEventListener('pointerdown', (event) => {
    suppressClick = false
    const index = rowIndex(event.target)
    const row = index === null ? undefined : rows[index]
    if (event.button !== 0 || drag || isSearch() || renaming || !row?.node) return
    if (event.target instanceof Element && event.target.closest('button')) return
    drag = {
      pointerId: event.pointerId,
      row,
      start: { x: event.clientX, y: event.clientY },
      isStarted: false,
      forbidden: isBookmarkFolder(row.node) ? folderIds(row.node) : new Set(),
      drop: null,
      expandKey: null,
      expandTimer: null
    }
  })

  tree.addEventListener('pointermove', (event) => {
    const current = drag
    if (current?.pointerId !== event.pointerId) return
    // Bouton relâché sans que le panneau le voie (hors de la fenêtre…).
    if ((event.buttons & 1) === 0) {
      cancelDrag()
      return
    }
    if (!current.isStarted) {
      const moved = Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y)
      if (moved < DRAG_THRESHOLD) return
      current.isStarted = true
      tree.setPointerCapture(current.pointerId)
      root.classList.add('is-dragging')
      elements
        .find((element) => rows[Number(element.dataset['index'])]?.key === current.row.key)
        ?.classList.add('is-dragging')
    }
    const bounds = tree.getBoundingClientRect()
    if (event.clientY < bounds.top + AUTOSCROLL_MARGIN) tree.scrollTop -= AUTOSCROLL_STEP
    else if (event.clientY > bounds.bottom - AUTOSCROLL_MARGIN) tree.scrollTop += AUTOSCROLL_STEP
    current.drop = dropAt(current, event.clientX, event.clientY)
    markDrop(current.drop)
    watchExpand(current, current.drop)
  })

  tree.addEventListener('pointerup', (event) => {
    if (drag?.pointerId !== event.pointerId) return
    if (drag.isStarted) {
      suppressClick = true
      finishDrag()
    } else {
      cancelDrag()
    }
  })
  tree.addEventListener('pointercancel', cancelDrag)
  tree.addEventListener('lostpointercapture', () => {
    if (drag?.isStarted) cancelDrag()
  })

  newFolder.addEventListener('click', createFolder)

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (drag?.isStarted) cancelDrag()
      else close()
    }
  })

  // Un clic à côté du panneau le ferme.
  root.addEventListener('mousedown', (event) => {
    if (event.target instanceof Node && !panel.contains(event.target)) close()
  })

  bookmarksPanel.onRequest((request) => {
    if (request.type === 'open') open(request)
    else close()
  })

  bookmarks.onStateChange(onStateChange)
  void bookmarks.getState().then(onStateChange)
}

setupBookmarks()
