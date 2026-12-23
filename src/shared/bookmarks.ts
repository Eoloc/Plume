// Favoris : les sites gardés en grille d'icônes en haut de la barre, comme
// dans Arc, avec leurs dossiers, et l'arborescence de dossiers du panneau
// Favoris (favoris importés d'un autre navigateur, favoris rangés hors de la
// grille). Le main les enregistre (src/main/bookmarks.ts) ; la barre affiche
// la grille (src/renderer/favorites.ts), le panneau Favoris l'arborescence
// (src/renderer/bookmarks.ts), et la palette les propose tous.

import { formatDomain } from './address'

// Identifiant d'un favori ou d'un dossier (ils partagent la même
// numérotation), unique pendant toute la vie de l'application. Il n'est pas
// enregistré : le fichier ne garde que l'ordre et l'arborescence.
export type BookmarkId = number

export interface Bookmark {
  id: BookmarkId
  url: string
  // Nom choisi pour le favori, à défaut le titre de la page ; vide si elle n'en a pas.
  title: string
  // Adresse de l'icône du site (http, https ou data), null si elle n'est pas connue.
  favicon: string | null
}

// Dossier de favoris : ses favoris et sous-dossiers, dans l'ordre.
export interface BookmarkFolder {
  id: BookmarkId
  name: string
  children: BookmarkNode[]
}

export type BookmarkNode = Bookmark | BookmarkFolder

export interface BookmarksState {
  // Grille de la barre : seulement les favoris et les dossiers qu'on y met
  // soi-même (sous-dossiers compris).
  grid: BookmarkNode[]
  // Racine de l'arborescence du panneau Favoris : dossiers, et favoris rangés
  // hors de tout dossier.
  folders: BookmarkNode[]
  // Favori qu'on vient d'ajouter à la grille, un par un : la barre le fête
  // (PLU-124). Absent des autres états, imports compris.
  addedId?: BookmarkId
}

// Où se trouve, ou va, un favori ou un dossier : la grille, la racine de
// l'arborescence (null) ou un dossier.
export type BookmarkParent = 'grid' | BookmarkId | null

// Longueur maximale du nom d'un favori ou d'un dossier (vérifiée côté main).
export const MAX_BOOKMARK_TITLE_LENGTH = 1000

// Nom d'un dossier qu'on vient de créer, à renommer.
export const NEW_FOLDER_NAME = 'Nouveau dossier'

// Nom de la grille dans le chemin d'un dossier de la grille et de son contenu
// (« Grille › Travail »).
export const GRID_PATH_NAME = 'Grille'

// « Ranger la grille par site » : un site devient un dossier à partir de ce
// nombre de favoris dans la grille.
export const MIN_SITE_GROUP_SIZE = 3

export function isBookmarkFolder(node: BookmarkNode): node is BookmarkFolder {
  return 'children' in node
}

// Nom affiché d'un favori : son titre, ou à défaut le domaine du site.
export function bookmarkName(bookmark: Bookmark): string {
  return bookmark.title || formatDomain(bookmark.url)
}

// Nom affiché d'un favori ou d'un dossier.
export function nodeName(node: BookmarkNode): string {
  return isBookmarkFolder(node) ? node.name : bookmarkName(node)
}

// Chemin d'un favori ou d'un dossier, tel qu'on l'affiche : « Importés de
// Brave › Barre de favoris ».
export function formatBookmarkPath(path: readonly string[]): string {
  return path.join(' › ')
}

// Favori avec les noms des dossiers qui le contiennent, du plus haut au plus
// proche : vide pour un favori posé dans la grille ou à la racine, « Grille »
// en tête dans un dossier de la grille. isPinned : il est dans la grille (ou
// dans l'un de ses dossiers).
export interface BookmarkEntry {
  bookmark: Bookmark
  path: string[]
  isPinned: boolean
}

export interface FolderEntry {
  folder: BookmarkFolder
  path: string[]
  isPinned: boolean
}

// Parcourt l'arborescence dans l'ordre affiché (un dossier avant son contenu).
function walk(
  nodes: readonly BookmarkNode[],
  path: string[],
  visit: (node: BookmarkNode, path: string[]) => void
): void {
  for (const node of nodes) {
    visit(node, path)
    if (isBookmarkFolder(node)) walk(node.children, [...path, node.name], visit)
  }
}

// Chemin d'un élément de la grille : « Grille » puis ses dossiers ; vide pour
// un favori posé dans la grille même (comme avant les dossiers).
function gridPath(node: BookmarkNode, path: string[]): string[] {
  return path.length === 0 && !isBookmarkFolder(node) ? [] : [GRID_PATH_NAME, ...path]
}

// Tous les favoris : ceux de la grille (dossiers compris), puis ceux du
// panneau, dans l'ordre.
export function listBookmarks(state: BookmarksState): BookmarkEntry[] {
  const entries: BookmarkEntry[] = []
  walk(state.grid, [], (node, path) => {
    if (!isBookmarkFolder(node)) {
      entries.push({ bookmark: node, path: gridPath(node, path), isPinned: true })
    }
  })
  walk(state.folders, [], (node, path) => {
    if (!isBookmarkFolder(node)) entries.push({ bookmark: node, path, isPinned: false })
  })
  return entries
}

// Tous les dossiers, ceux de la grille d'abord, dans l'ordre.
export function listFolders(state: BookmarksState): FolderEntry[] {
  const entries: FolderEntry[] = []
  walk(state.grid, [], (node, path) => {
    if (isBookmarkFolder(node)) {
      entries.push({ folder: node, path: gridPath(node, path), isPinned: true })
    }
  })
  walk(state.folders, [], (node, path) => {
    if (isBookmarkFolder(node)) entries.push({ folder: node, path, isPinned: false })
  })
  return entries
}

// Favori ou dossier, où qu'il soit ; null s'il n'existe pas (ou plus).
export function findBookmarkNode(state: BookmarksState, id: BookmarkId): BookmarkNode | null {
  let found: BookmarkNode | null = null
  const visit = (node: BookmarkNode): void => {
    if (node.id === id) found = node
  }
  walk(state.grid, [], visit)
  walk(state.folders, [], visit)
  return found
}

// Favoris d'une liste, sous-dossiers compris, dans l'ordre.
export function flattenBookmarks(nodes: readonly BookmarkNode[]): Bookmark[] {
  const bookmarks: Bookmark[] = []
  walk(nodes, [], (node) => {
    if (!isBookmarkFolder(node)) bookmarks.push(node)
  })
  return bookmarks
}

// Nombre de favoris d'un dossier, sous-dossiers compris.
export function countBookmarks(nodes: readonly BookmarkNode[]): number {
  return flattenBookmarks(nodes).length
}

// « 12 favoris », « 1 favori », « Vide ».
export function formatBookmarkCount(count: number): string {
  if (count === 0) return 'Vide'
  return `${String(count)} ${count > 1 ? 'favoris' : 'favori'}`
}

// Site de la grille à regrouper : son domaine (le nom de son dossier) et ses
// favoris posés dans la grille même, dans l'ordre.
export interface SiteGroup {
  domain: string
  bookmarks: Bookmark[]
}

// « Ranger la grille par site » : les favoris posés dans la grille (pas ceux
// de ses dossiers), regroupés par domaine (« github.com », sans « www. »),
// pour chaque site qui en a au moins MIN_SITE_GROUP_SIZE, dans l'ordre de
// leur premier favori. Le main s'en sert pour ranger, la palette pour
// montrer l'aperçu.
export function gridSiteGroups(grid: readonly BookmarkNode[]): SiteGroup[] {
  const groups = new Map<string, Bookmark[]>()
  for (const node of grid) {
    if (isBookmarkFolder(node)) continue
    const domain = formatDomain(node.url)
    const group = groups.get(domain)
    if (group) group.push(node)
    else groups.set(domain, [node])
  }
  return Array.from(groups, ([domain, bookmarks]) => ({ domain, bookmarks })).filter(
    ({ bookmarks }) => bookmarks.length >= MIN_SITE_GROUP_SIZE
  )
}
