// Favoris : les sites gardés en grille d'icônes en haut de la barre, comme
// dans Arc, et l'arborescence de dossiers du panneau Favoris (favoris
// importés d'un autre navigateur, favoris rangés hors de la grille). Le main
// les enregistre (src/main/bookmarks.ts) ; la barre affiche la grille
// (src/renderer/favorites.ts), le panneau Favoris l'arborescence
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
  // Grille de la barre : seulement les favoris qu'on y met soi-même.
  grid: Bookmark[]
  // Racine de l'arborescence du panneau Favoris : dossiers, et favoris rangés
  // hors de tout dossier.
  folders: BookmarkNode[]
}

// Où se trouve, ou va, un favori : la grille, la racine de l'arborescence
// (null) ou un dossier. Un dossier ne va jamais dans la grille.
export type BookmarkParent = 'grid' | BookmarkId | null

// Longueur maximale du nom d'un favori ou d'un dossier (vérifiée côté main).
export const MAX_BOOKMARK_TITLE_LENGTH = 1000

// Nom d'un dossier qu'on vient de créer, à renommer.
export const NEW_FOLDER_NAME = 'Nouveau dossier'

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
// proche (vide pour la grille et la racine). isPinned : il est dans la grille.
export interface BookmarkEntry {
  bookmark: Bookmark
  path: string[]
  isPinned: boolean
}

export interface FolderEntry {
  folder: BookmarkFolder
  path: string[]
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

// Tous les favoris : ceux de la grille, puis ceux des dossiers, dans l'ordre.
export function listBookmarks(state: BookmarksState): BookmarkEntry[] {
  const entries: BookmarkEntry[] = state.grid.map((bookmark) => ({
    bookmark,
    path: [],
    isPinned: true
  }))
  walk(state.folders, [], (node, path) => {
    if (!isBookmarkFolder(node)) entries.push({ bookmark: node, path, isPinned: false })
  })
  return entries
}

// Tous les dossiers, dans l'ordre.
export function listFolders(state: BookmarksState): FolderEntry[] {
  const entries: FolderEntry[] = []
  walk(state.folders, [], (node, path) => {
    if (isBookmarkFolder(node)) entries.push({ folder: node, path })
  })
  return entries
}

// Favori ou dossier, où qu'il soit ; null s'il n'existe pas (ou plus).
export function findBookmarkNode(state: BookmarksState, id: BookmarkId): BookmarkNode | null {
  const pinned = state.grid.find((bookmark) => bookmark.id === id)
  if (pinned) return pinned
  let found: BookmarkNode | null = null
  walk(state.folders, [], (node) => {
    if (node.id === id) found = node
  })
  return found
}

// Nombre de favoris d'un dossier, sous-dossiers compris.
export function countBookmarks(nodes: readonly BookmarkNode[]): number {
  let count = 0
  walk(nodes, [], (node) => {
    if (!isBookmarkFolder(node)) count++
  })
  return count
}

// « 12 favoris », « 1 favori », « Vide ».
export function formatBookmarkCount(count: number): string {
  if (count === 0) return 'Vide'
  return `${String(count)} ${count > 1 ? 'favoris' : 'favori'}`
}
