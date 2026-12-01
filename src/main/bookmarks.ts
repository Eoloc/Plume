// Favoris (src/shared/bookmarks.ts) : la grille d'icônes en haut de la barre,
// comme dans Arc, et l'arborescence de dossiers du panneau Favoris, communes
// à toutes les fenêtres. Les commandes du registre les ajoutent, les
// déplacent, les modifient et les ouvrent (src/main/commands.ts) ; les
// interfaces reçoivent l'état complet à chaque changement.
//
// Stockage : le fichier bookmarks.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows), en JSON mis en forme, lisible et facile à
// reprendre ailleurs :
//   {
//     "version": 2,
//     "grid": [{ "title": "…", "url": "https://…", "favicon": "…" }],
//     "folders": [{ "name": "Importés de Brave (Personne 1)", "children": [
//       { "name": "Barre de favoris", "children": [{ "title": "…", "url": "…", "favicon": null }] }
//     ] }]
//   }
// Un favori a une adresse (url), un dossier des enfants (children). La
// version 1 du fichier n'avait que la grille ("bookmarks") : elle est migrée
// au démarrage, après une copie de l'ancien fichier (bookmarks.v1.json).
// Les favoris changent rarement (Ctrl+D, glisser-déposer, import) : le
// fichier est réécrit en entier à chaque changement.

import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFaviconUrl, isWebUrl } from '../shared/address'
import {
  countBookmarks,
  formatBookmarkCount,
  isBookmarkFolder,
  MAX_BOOKMARK_TITLE_LENGTH,
  NEW_FOLDER_NAME,
  type Bookmark,
  type BookmarkFolder,
  type BookmarkId,
  type BookmarkNode,
  type BookmarkParent,
  type BookmarksState
} from '../shared/bookmarks'
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH, type TabId, type TabState } from '../shared/ipc'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { writeSettings } from './settings-file'
import type { TabManager } from './tabs'

const BOOKMARKS_FILE = 'bookmarks.json'
// Copie du fichier d'avant les dossiers, faite une seule fois à sa migration.
const BOOKMARKS_V1_BACKUP = 'bookmarks.v1.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const BOOKMARKS_VERSION = 2
// Au-delà, l'icône (une image data: peut être longue) n'est pas gardée : le
// fichier reste lisible.
const MAX_FAVICON_LENGTH = 32_768
// Au-delà de ce nombre de favoris, « Ouvrir tous les favoris du dossier »
// demande confirmation avant d'ouvrir autant d'onglets.
const OPEN_ALL_CONFIRM_COUNT = 10
// Profondeur maximale des dossiers lus dans un fichier (modifié à la main) ou
// chez un autre navigateur : au-delà, les dossiers sont ignorés.
export const MAX_FOLDER_DEPTH = 64

// Favoris de la grille, dans l'ordre, et arborescence du panneau Favoris.
let state: BookmarksState = { grid: [], folders: [] }
// Compteur global, commun aux favoris et aux dossiers : un identifiant n'est
// jamais réutilisé.
let nextBookmarkId = 1

// Onglet ouvert depuis chaque favori, dans chaque fenêtre. Comme dans Arc, un
// clic sur le favori revient à cet onglet, même si on y a navigué ailleurs
// depuis, au lieu d'en ouvrir un nouveau à chaque fois.
const openedTabs = new WeakMap<TabManager, Map<BookmarkId, TabId>>()

function keptFavicon(favicon: unknown): string | null {
  return typeof favicon === 'string' &&
    favicon.length <= MAX_FAVICON_LENGTH &&
    isFaviconUrl(favicon)
    ? favicon
    : null
}

function isBookmarkUrl(url: unknown): url is string {
  return typeof url === 'string' && url.length <= MAX_ADDRESS_LENGTH && isWebUrl(url)
}

function cleanName(name: string): string {
  return name.trim().slice(0, MAX_BOOKMARK_TITLE_LENGTH)
}

function createBookmark(url: string, title: string, favicon: unknown): Bookmark {
  return { id: nextBookmarkId++, url, title: cleanName(title), favicon: keptFavicon(favicon) }
}

function createFolderNode(name: string, children: BookmarkNode[] = []): BookmarkFolder {
  return { id: nextBookmarkId++, name: cleanName(name) || NEW_FOLDER_NAME, children }
}

function bookmarksPath(name = BOOKMARKS_FILE): string {
  return join(app.getPath('userData'), name)
}

// Favori ou dossier lu dans le fichier ; null s'il est invalide (il est alors
// ignoré, avec son contenu pour un dossier).
function readNode(item: unknown, depth: number): BookmarkNode | null {
  if (typeof item !== 'object' || item === null) return null
  const { url, title, favicon, name, children } = item as Record<string, unknown>
  if (Array.isArray(children)) {
    if (depth >= MAX_FOLDER_DEPTH) return null
    return createFolderNode(typeof name === 'string' ? name : '', readNodes(children, depth + 1))
  }
  if (!isBookmarkUrl(url)) return null
  return createBookmark(url, typeof title === 'string' ? title : '', favicon)
}

function readNodes(list: unknown[], depth: number): BookmarkNode[] {
  return list.flatMap((item) => {
    const node = readNode(item, depth)
    return node ? [node] : []
  })
}

// Favoris de la grille lus dans le fichier : les dossiers n'y ont pas leur place.
function readGrid(list: unknown[]): Bookmark[] {
  return readNodes(list, MAX_FOLDER_DEPTH).flatMap((node) => (isBookmarkFolder(node) ? [] : [node]))
}

// Le fichier vient du disque (et a pu être modifié à la main) : on vérifie
// chaque favori, et un favori invalide est ignoré. Un fichier illisible est
// mis de côté (bookmarks.json.bak) avant d'être remplacé au prochain
// changement : les favoris qu'il contenait ne sont pas perdus.
function loadBookmarks(): BookmarksState {
  let text: string
  try {
    text = readFileSync(bookmarksPath(), 'utf8')
  } catch {
    // Pas encore de favoris.
    return { grid: [], folders: [] }
  }
  try {
    const data = JSON.parse(text) as Record<string, unknown> | null
    const version = data?.['version']
    // Version 1 : la grille seule. Elle devient la grille de la version 2,
    // enregistrée tout de suite, après une copie de l'ancien fichier (sans
    // copie, l'ancien fichier reste tel quel jusqu'au prochain changement).
    if (version === 1 && Array.isArray(data?.['bookmarks'])) {
      const migrated = { grid: readGrid(data['bookmarks']), folders: [] }
      try {
        copyFileSync(bookmarksPath(), bookmarksPath(BOOKMARKS_V1_BACKUP))
        save(migrated)
      } catch (error) {
        console.error(`Plume : impossible de copier ${BOOKMARKS_FILE} avant sa migration`, error)
      }
      return migrated
    }
    const grid = data?.['grid']
    const folders = data?.['folders']
    if (version !== BOOKMARKS_VERSION || !Array.isArray(grid) || !Array.isArray(folders)) {
      throw new Error('Format de fichier inconnu')
    }
    return { grid: readGrid(grid), folders: readNodes(folders, 0) }
  } catch (error) {
    console.error(`Plume : ${BOOKMARKS_FILE} illisible, copié dans ${BOOKMARKS_FILE}.bak`, error)
    try {
      copyFileSync(bookmarksPath(), `${bookmarksPath()}.bak`)
    } catch {
      // Rien de plus à faire : on repart sans favoris.
    }
    return { grid: [], folders: [] }
  }
}

// Forme enregistrée d'un favori ou d'un dossier : sans identifiant.
function savedNode(node: BookmarkNode): object {
  if (isBookmarkFolder(node)) return { name: node.name, children: node.children.map(savedNode) }
  const { title, url, favicon } = node
  return { title, url, favicon }
}

function save(saved: BookmarksState): void {
  writeSettings(
    BOOKMARKS_FILE,
    {
      version: BOOKMARKS_VERSION,
      grid: saved.grid.map(savedNode),
      folders: saved.folders.map(savedNode)
    },
    true
  )
}

// Enregistre les favoris et prévient les interfaces de toutes les fenêtres.
function commit(): void {
  save(state)
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.bookmarksStateChanged, state)
  }
}

// Emplacement d'un favori ou d'un dossier : la liste qui le contient
// (siblings), le parent de cette liste et sa position dans la liste.
interface Location {
  node: BookmarkNode
  siblings: BookmarkNode[]
  parent: BookmarkParent
  index: number
}

function locate(id: BookmarkId): Location | null {
  const pinned = state.grid.findIndex((bookmark) => bookmark.id === id)
  const pinnedNode = state.grid[pinned]
  if (pinnedNode) return { node: pinnedNode, siblings: state.grid, parent: 'grid', index: pinned }
  const visit = (siblings: BookmarkNode[], parent: BookmarkParent): Location | null => {
    for (const [index, node] of siblings.entries()) {
      if (node.id === id) return { node, siblings, parent, index }
      if (isBookmarkFolder(node)) {
        const found = visit(node.children, node.id)
        if (found) return found
      }
    }
    return null
  }
  return visit(state.folders, null)
}

// Liste d'un parent ; null pour un dossier qui n'existe pas.
function childrenOf(parent: BookmarkParent): BookmarkNode[] | null {
  if (parent === 'grid') return state.grid
  if (parent === null) return state.folders
  const folder = locate(parent)?.node
  return folder && isBookmarkFolder(folder) ? folder.children : null
}

// Favoris d'une liste, sous-dossiers compris, dans l'ordre.
function allBookmarksOf(nodes: readonly BookmarkNode[]): Bookmark[] {
  return nodes.flatMap((node) => (isBookmarkFolder(node) ? allBookmarksOf(node.children) : [node]))
}

// Tous les favoris, ceux de la grille d'abord.
function allBookmarks(): Bookmark[] {
  return [...state.grid, ...allBookmarksOf(state.folders)]
}

export function getBookmark(id: BookmarkId): Bookmark | null {
  const node = locate(id)?.node
  return node && !isBookmarkFolder(node) ? node : null
}

export function getBookmarkFolder(id: BookmarkId): BookmarkFolder | null {
  const node = locate(id)?.node
  return node && isBookmarkFolder(node) ? node : null
}

// Favori de la grille dont l'adresse est exactement celle de la page, null
// s'il n'y en a pas.
export function findPinnedBookmark(url: string): Bookmark | null {
  return state.grid.find((bookmark) => bookmark.url === url) ?? null
}

// Favori dont l'adresse est exactement celle de la page, celui de la grille
// d'abord ; null s'il n'y en a pas.
export function findBookmark(url: string): Bookmark | null {
  return allBookmarks().find((bookmark) => bookmark.url === url) ?? null
}

// Ajoute la page d'un onglet à la grille, à la position `index` (à la fin
// par défaut). Si elle y est déjà, son favori est déplacé là. Une page déjà
// rangée dans un dossier y reste : la grille en reçoit un autre favori.
export function addBookmark(page: TabState, index = state.grid.length): void {
  if (!isBookmarkUrl(page.url)) return
  const existing = findPinnedBookmark(page.url)
  if (existing) {
    moveBookmark(existing.id, 'grid', index)
    return
  }
  // Une page sans titre a pour titre son adresse : le favori n'en garde pas.
  const title = page.title === page.url ? '' : page.title
  state.grid.splice(
    Math.min(index, state.grid.length),
    0,
    createBookmark(page.url, title, page.favicon)
  )
  commit()
}

// Favori ou dossier lu dans un autre navigateur (src/main/browser-import.ts).
export interface ImportedBookmark {
  url: string
  title: string
  favicon: string | null
}
export interface ImportedFolder {
  name: string
  children: ImportedNode[]
}
export type ImportedNode = ImportedBookmark | ImportedFolder

function isImportedFolder(node: ImportedNode): node is ImportedFolder {
  return 'children' in node
}

// Vrai si l'adresse peut devenir un favori qui n'existe encore nulle part.
export function isNewBookmarkUrl(url: unknown): url is string {
  return isBookmarkUrl(url) && !findBookmark(url)
}

// Adresses des favoris de la grille.
export function pinnedUrls(): Set<string> {
  return new Set(state.grid.map(({ url }) => url))
}

// Ajoute des dossiers à une liste : un dossier du même nom qu'un dossier déjà
// là y verse son contenu (de même pour ses sous-dossiers), au lieu de
// créer un second dossier. Un second import, ou le rangement de la grille,
// complète ainsi le dossier « Importés de… » existant.
function mergeNodes(target: BookmarkNode[], added: readonly BookmarkNode[]): void {
  for (const node of added) {
    const twin = isBookmarkFolder(node)
      ? target.find((other) => isBookmarkFolder(other) && other.name === node.name)
      : undefined
    if (twin && isBookmarkFolder(twin) && isBookmarkFolder(node)) {
      mergeNodes(twin.children, node.children)
    } else {
      target.push(node)
    }
  }
}

// Ajoute les favoris d'un autre navigateur, en un seul enregistrement : ceux
// de sa grille (Arc) à la fin de la grille, et son arborescence dans le
// dossier folderName, à la racine. Une adresse déjà dans Plume n'est pas
// ajoutée une seconde fois ; un dossier qu'elles laissent vide non plus (un
// dossier déjà vide chez l'autre navigateur est gardé). Renvoie le nombre de
// favoris ajoutés.
export function importBookmarks(
  folderName: string,
  grid: readonly ImportedBookmark[],
  folders: readonly ImportedNode[]
): number {
  const existing = new Set(allBookmarks().map(({ url }) => url))
  let added = 0
  const toNodes = (nodes: readonly ImportedNode[], depth: number): BookmarkNode[] =>
    nodes.flatMap((node): BookmarkNode[] => {
      if (isImportedFolder(node)) {
        if (depth >= MAX_FOLDER_DEPTH) return []
        const children = toNodes(node.children, depth + 1)
        if (children.length === 0 && node.children.length > 0) return []
        return [createFolderNode(node.name, children)]
      }
      if (!isBookmarkUrl(node.url) || existing.has(node.url)) return []
      added++
      return [createBookmark(node.url, node.title, node.favicon)]
    })
  const pinned: Bookmark[] = []
  for (const { url, title, favicon } of grid) {
    if (!isBookmarkUrl(url) || existing.has(url)) continue
    existing.add(url)
    added++
    pinned.push(createBookmark(url, title, favicon))
  }
  const children = toNodes(folders, 1)
  if (added === 0) return 0
  state.grid.push(...pinned)
  if (children.length > 0) mergeNodes(state.folders, [createFolderNode(folderName, children)])
  commit()
  return added
}

// Range dans le dossier folderName les favoris de la grille qui viennent d'un
// autre navigateur : ceux dont l'adresse est dans son arborescence (folders)
// y prennent la même place, et quittent la grille. Ils gardent leur nom et
// leur icône. Renvoie le nombre de favoris rangés.
export function tidyPinnedBookmarks(folderName: string, folders: readonly ImportedNode[]): number {
  // Une adresse en double dans la grille : seul le premier favori est rangé.
  const pinned = new Map<string, Bookmark>()
  for (const bookmark of state.grid) {
    if (!pinned.has(bookmark.url)) pinned.set(bookmark.url, bookmark)
  }
  const moved = new Set<Bookmark>()
  const toNodes = (nodes: readonly ImportedNode[], depth: number): BookmarkNode[] =>
    nodes.flatMap((node): BookmarkNode[] => {
      if (isImportedFolder(node)) {
        if (depth >= MAX_FOLDER_DEPTH) return []
        const children = toNodes(node.children, depth + 1)
        return children.length > 0 ? [createFolderNode(node.name, children)] : []
      }
      const bookmark = pinned.get(node.url)
      if (!bookmark || moved.has(bookmark)) return []
      moved.add(bookmark)
      return [bookmark]
    })
  const children = toNodes(folders, 1)
  if (moved.size === 0) return 0
  state.grid = state.grid.filter((bookmark) => !moved.has(bookmark))
  mergeNodes(state.folders, [createFolderNode(folderName, children)])
  commit()
  return moved.size
}

// Vide la grille : tous ses favoris passent, dans le même ordre, dans le
// dossier folderName, à la racine. Rien n'est supprimé.
function clearGrid(folderName: string): void {
  if (state.grid.length === 0) return
  const moved = state.grid
  state.grid = []
  mergeNodes(state.folders, [createFolderNode(folderName, moved)])
  commit()
}

// Supprime un favori ou un dossier (avec tout son contenu).
export function removeBookmark(id: BookmarkId): void {
  const location = locate(id)
  if (!location) return
  location.siblings.splice(location.index, 1)
  commit()
}

// Vrai si `id` est le dossier `ancestor` ou l'un de ses sous-dossiers.
function isInside(id: BookmarkId, ancestor: BookmarkFolder): boolean {
  return (
    ancestor.id === id ||
    ancestor.children.some((child) => isBookmarkFolder(child) && isInside(id, child))
  )
}

// Déplace un favori ou un dossier à la position `index` de la liste de
// `parent` (la grille, la racine ou un dossier) ; au-delà de la fin, il passe
// en dernier. Un dossier ne va ni dans la grille ni dans lui-même. Même si
// l'ordre n'a pas changé, les interfaces reçoivent l'état : c'est à sa
// réception que la barre range le favori déposé.
export function moveBookmark(id: BookmarkId, parent: BookmarkParent, index: number): void {
  const location = locate(id)
  if (!location) return
  const { node } = location
  if (isBookmarkFolder(node)) {
    if (parent === 'grid' || (parent !== null && isInside(parent, node))) return
  }
  const target = childrenOf(parent)
  if (!target) return
  location.siblings.splice(location.index, 1)
  target.splice(Math.min(index, target.length), 0, node)
  commit()
}

// Épingle un favori dans la grille (à la fin), ou le range hors de la grille,
// à la fin de la racine de l'arborescence.
export function togglePinnedBookmark(id: BookmarkId): void {
  const location = locate(id)
  if (!location || isBookmarkFolder(location.node)) return
  if (location.parent === 'grid') moveBookmark(id, null, state.folders.length)
  else moveBookmark(id, 'grid', state.grid.length)
}

// Crée un dossier vide à la fin de `parent` (la racine ou un dossier) ;
// renvoie son identifiant, null si le parent n'existe pas.
export function createBookmarkFolder(parent: BookmarkId | null): BookmarkId | null {
  const target = childrenOf(parent)
  if (!target) return null
  const folder = createFolderNode(NEW_FOLDER_NAME)
  target.push(folder)
  commit()
  return folder.id
}

// Renomme un favori ou un dossier, ou change l'adresse d'un favori. Les
// valeurs doivent déjà être vérifiées (c'est le rôle des commandes). Un favori
// sans nom reprend celui du site ; un dossier garde toujours un nom. Une
// nouvelle adresse fait oublier l'icône de l'ancien site.
export function updateBookmark(id: BookmarkId, changes: { title: string } | { url: string }): void {
  const node = locate(id)?.node
  if (!node) return
  if (isBookmarkFolder(node)) {
    if (!('title' in changes) || cleanName(changes.title) === '') return
    node.name = cleanName(changes.title)
  } else if ('title' in changes) {
    node.title = cleanName(changes.title)
  } else {
    node.url = changes.url
    node.favicon = null
  }
  commit()
}

// Icône d'une page, signalée par son onglet : les favoris de cette adresse la
// prennent (un favori ajouté pendant le chargement n'en a pas encore, et un
// site peut changer d'icône).
export function recordBookmarkFavicon(url: string, favicon: string | null): void {
  const kept = keptFavicon(favicon)
  if (!kept) return
  const changed = allBookmarks().filter(
    (bookmark) => bookmark.url === url && bookmark.favicon !== kept
  )
  if (changed.length === 0) return
  for (const bookmark of changed) bookmark.favicon = kept
  commit()
}

// Ouvre un favori : l'onglet déjà ouvert depuis ce favori, sinon un onglet qui
// affiche son adresse, sinon un nouvel onglet.
export function openBookmark(tabs: TabManager, id: BookmarkId): void {
  const bookmark = getBookmark(id)
  if (!bookmark) return
  let opened = openedTabs.get(tabs)
  if (!opened) {
    opened = new Map()
    openedTabs.set(tabs, opened)
  }
  const openTabs = tabs.getState().tabs
  const remembered = opened.get(id)
  const target =
    openTabs.find((tab) => tab.id === remembered) ??
    openTabs.find((tab) => tab.url === bookmark.url)
  if (target) {
    opened.set(id, target.id)
    tabs.activate(target.id)
    return
  }
  const tab = tabs.create({ url: bookmark.url, activate: true, openerId: null })
  opened.set(id, tab.id)
}

// Ouvre tous les favoris d'un dossier (sous-dossiers compris), chacun dans un
// nouvel onglet : le premier s'affiche, les autres attendent en arrière-plan.
// Au-delà de OPEN_ALL_CONFIRM_COUNT, une confirmation est demandée.
export async function openBookmarkFolder(
  window: Electron.BrowserWindow,
  tabs: TabManager,
  id: BookmarkId
): Promise<void> {
  const folder = getBookmarkFolder(id)
  if (!folder) return
  const urls = allBookmarksOf(folder.children).map(({ url }) => url)
  if (urls.length === 0) return
  if (urls.length > OPEN_ALL_CONFIRM_COUNT) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message: `Ouvrir ${String(urls.length)} onglets ?`,
      detail: `Tous les favoris du dossier « ${folder.name} » s'ouvrent, sous-dossiers compris.`,
      buttons: ['Annuler', 'Ouvrir'],
      defaultId: 1,
      cancelId: 0,
      noLink: true
    })
    if (response !== 1 || window.isDestroyed()) return
  }
  urls.forEach((url, index) => {
    tabs.create({ url, activate: index === 0, openerId: null })
  })
}

// Supprime un dossier ; s'il contient des favoris, après confirmation.
export async function deleteBookmarkFolder(
  window: Electron.BrowserWindow,
  id: BookmarkId
): Promise<void> {
  const folder = getBookmarkFolder(id)
  if (!folder) return
  const count = countBookmarks(folder.children)
  if (count > 0) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      message: `Supprimer le dossier « ${folder.name} » ?`,
      detail: `Il contient ${formatBookmarkCount(count)}, supprimés avec lui.`,
      buttons: ['Annuler', 'Supprimer'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    if (response !== 1) return
  }
  removeBookmark(id)
}

// Vide la grille après confirmation : ses favoris passent dans un dossier
// « Grille du 30 novembre 2026 ». Renvoie vrai si la grille a été vidée.
export async function confirmClearGrid(window: Electron.BrowserWindow): Promise<boolean> {
  const count = state.grid.length
  if (count === 0) return false
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date())
  const folderName = `Grille du ${date}`
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: `Ranger les ${formatBookmarkCount(count)} de la grille dans un dossier ?`,
    detail: `Ils passent dans le dossier « ${folderName} » du panneau Favoris. Aucun favori n'est supprimé.`,
    buttons: ['Annuler', 'Ranger'],
    defaultId: 1,
    cancelId: 0,
    noLink: true
  })
  if (response !== 1) return false
  clearGrid(folderName)
  return true
}

// À appeler une seule fois au démarrage.
export function setupBookmarks(): void {
  state = loadBookmarks()
  ipcMain.handle(IPC_CHANNELS.bookmarksGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return state
  })
}
