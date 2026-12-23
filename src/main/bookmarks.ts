// Favoris (src/shared/bookmarks.ts) : la grille d'icônes en haut de la barre,
// comme dans Arc, avec ses dossiers, et l'arborescence de dossiers du panneau
// Favoris, communes
// à toutes les fenêtres. Les commandes du registre les ajoutent, les
// déplacent, les modifient et les ouvrent (src/main/commands.ts) ; les
// interfaces reçoivent l'état complet à chaque changement.
//
// Stockage : le fichier bookmarks.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows), en JSON mis en forme, lisible et facile à
// reprendre ailleurs :
//   {
//     "version": 3,
//     "grid": [{ "title": "…", "url": "https://…", "favicon": "…" },
//       { "name": "Travail", "children": [{ "title": "…", "url": "…", "favicon": null }] }],
//     "folders": [{ "name": "Importés de Brave (Personne 1)", "children": [
//       { "name": "Barre de favoris", "children": [{ "title": "…", "url": "…", "favicon": null }] }
//     ] }]
//   }
// Un favori a une adresse (url), un dossier des enfants (children). Les
// anciennes versions sont migrées au démarrage, après une copie de l'ancien
// fichier : la version 1 n'avait que la grille ("bookmarks", copie
// bookmarks.v1.json), la version 2 une grille sans dossiers (copie
// bookmarks.v2.json), qui se lit telle quelle.
// Les favoris changent rarement (Ctrl+D, glisser-déposer, import) : le
// fichier est réécrit en entier à chaque changement.

import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFaviconUrl, isWebUrl } from '../shared/address'
import { findBookmarkTab, isOnBookmarkSite } from '../shared/bookmark-tab'
import { MAX_FAVICON_LENGTH } from '../shared/favicon'
import {
  countBookmarks,
  flattenBookmarks,
  formatBookmarkCount,
  gridSiteGroups,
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
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH, type TabState } from '../shared/ipc'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { writeSettings } from './settings-file'
import type { TabManager } from './tabs'

const BOOKMARKS_FILE = 'bookmarks.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const BOOKMARKS_VERSION = 3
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

// Ancienne version du fichier : les favoris lus sont enregistrés tout de
// suite dans la version actuelle, après une copie de l'ancien fichier
// (bookmarks.v<version>.json). Sans copie, l'ancien fichier reste tel quel
// jusqu'au prochain changement : rien ne se perd.
function migrate(migrated: BookmarksState, version: number): BookmarksState {
  try {
    copyFileSync(bookmarksPath(), bookmarksPath(`bookmarks.v${String(version)}.json`))
    save(migrated)
  } catch (error) {
    console.error(`Plume : impossible de copier ${BOOKMARKS_FILE} avant sa migration`, error)
  }
  return migrated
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
    // Version 1 : la grille seule, qui devient la grille.
    if (version === 1 && Array.isArray(data?.['bookmarks'])) {
      return migrate({ grid: readNodes(data['bookmarks'], 0), folders: [] }, 1)
    }
    const grid = data?.['grid']
    const folders = data?.['folders']
    const isKnown = version === 2 || version === BOOKMARKS_VERSION
    if (!isKnown || !Array.isArray(grid) || !Array.isArray(folders)) {
      throw new Error('Format de fichier inconnu')
    }
    const loaded = { grid: readNodes(grid, 0), folders: readNodes(folders, 0) }
    // Version 2 : même forme, mais une grille sans dossiers.
    return version === 2 ? migrate(loaded, 2) : loaded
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
// addedId : le favori qu'on vient d'ajouter, que la barre fête (PLU-124).
function commit(addedId?: BookmarkId): void {
  save(state)
  const sent = addedId === undefined ? state : { ...state, addedId }
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.bookmarksStateChanged, sent)
  }
}

// Emplacement d'un favori ou d'un dossier : la liste qui le contient
// (siblings), le parent de cette liste et sa position dans la liste. inGrid :
// il est dans la grille, ou dans l'un de ses dossiers.
interface Location {
  node: BookmarkNode
  siblings: BookmarkNode[]
  parent: BookmarkParent
  index: number
  inGrid: boolean
}

function locate(id: BookmarkId): Location | null {
  const visit = (
    siblings: BookmarkNode[],
    parent: BookmarkParent,
    inGrid: boolean
  ): Location | null => {
    for (const [index, node] of siblings.entries()) {
      if (node.id === id) return { node, siblings, parent, index, inGrid }
      if (isBookmarkFolder(node)) {
        const found = visit(node.children, node.id, inGrid)
        if (found) return found
      }
    }
    return null
  }
  return visit(state.grid, 'grid', true) ?? visit(state.folders, null, false)
}

// Liste d'un parent ; null pour un dossier qui n'existe pas.
function childrenOf(parent: BookmarkParent): BookmarkNode[] | null {
  if (parent === 'grid') return state.grid
  if (parent === null) return state.folders
  const folder = locate(parent)?.node
  return folder && isBookmarkFolder(folder) ? folder.children : null
}

// Tous les favoris, ceux de la grille (et de ses dossiers) d'abord.
function allBookmarks(): Bookmark[] {
  return [...flattenBookmarks(state.grid), ...flattenBookmarks(state.folders)]
}

// Favoris posés dans la grille même, hors de ses dossiers.
function gridBookmarks(): Bookmark[] {
  return state.grid.flatMap((node) => (isBookmarkFolder(node) ? [] : [node]))
}

export function getBookmark(id: BookmarkId): Bookmark | null {
  const node = locate(id)?.node
  return node && !isBookmarkFolder(node) ? node : null
}

export function getBookmarkFolder(id: BookmarkId): BookmarkFolder | null {
  const node = locate(id)?.node
  return node && isBookmarkFolder(node) ? node : null
}

// Favori de la grille (ou de l'un de ses dossiers) dont l'adresse est
// exactement celle de la page, null s'il n'y en a pas.
export function findPinnedBookmark(url: string): Bookmark | null {
  return flattenBookmarks(state.grid).find((bookmark) => bookmark.url === url) ?? null
}

// Vrai si le favori ou le dossier est dans la grille, ou dans l'un de ses dossiers.
export function isInGrid(id: BookmarkId): boolean {
  return locate(id)?.inGrid ?? false
}

// Favori dont l'adresse est exactement celle de la page, celui de la grille
// d'abord ; null s'il n'y en a pas.
export function findBookmark(url: string): Bookmark | null {
  return allBookmarks().find((bookmark) => bookmark.url === url) ?? null
}

// Ajoute la page d'un onglet à la grille, ou à l'un de ses dossiers
// (`parent`), à la position `index` (à la fin par défaut). Si elle est déjà
// dans la grille, son favori est déplacé là. Une page déjà rangée dans un
// dossier du panneau y reste : la grille en reçoit un autre favori.
export function addBookmark(
  page: TabState,
  parent: 'grid' | BookmarkId = 'grid',
  index = Number.MAX_SAFE_INTEGER
): void {
  const target = childrenOf(parent)
  if (!isBookmarkUrl(page.url) || !target) return
  const existing = findPinnedBookmark(page.url)
  if (existing) {
    moveBookmark(existing.id, parent, index)
    return
  }
  // Une page sans titre a pour titre son adresse : le favori n'en garde pas.
  const title = page.title === page.url ? '' : page.title
  const bookmark = createBookmark(page.url, title, page.favicon)
  target.splice(Math.min(index, target.length), 0, bookmark)
  commit(bookmark.id)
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

// Adresses des favoris posés dans la grille (hors de ses dossiers).
export function pinnedUrls(): Set<string> {
  return new Set(gridBookmarks().map(({ url }) => url))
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
// leur icône. Les dossiers de la grille ne sont pas touchés. Renvoie le
// nombre de favoris rangés.
export function tidyPinnedBookmarks(folderName: string, folders: readonly ImportedNode[]): number {
  // Une adresse en double dans la grille : seul le premier favori est rangé.
  const pinned = new Map<string, Bookmark>()
  for (const bookmark of gridBookmarks()) {
    if (!pinned.has(bookmark.url)) pinned.set(bookmark.url, bookmark)
  }
  const moved = new Set<BookmarkNode>()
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
  state.grid = state.grid.filter((node) => !moved.has(node))
  mergeNodes(state.folders, [createFolderNode(folderName, children)])
  commit()
  return moved.size
}

// « Ranger la grille par site » : les favoris d'un site (domain), ou de tous
// les sites (null), posés dans la grille passent dans un dossier de la
// grille nommé d'après le site (gridSiteGroups, src/shared/bookmarks.ts). Le
// dossier prend la place du premier d'entre eux ; un dossier de la grille du
// même nom (un rangement précédent) les reçoit à la fin. Renvoie le nombre
// de favoris rangés.
export function tidyGridBySite(domain: string | null): number {
  const groups = gridSiteGroups(state.grid).filter(
    (group) => domain === null || group.domain === domain
  )
  let moved = 0
  for (const { domain: name, bookmarks } of groups) {
    const members = new Set<BookmarkNode>(bookmarks)
    const twin = state.grid.find(
      (node): node is BookmarkFolder => isBookmarkFolder(node) && node.name === name
    )
    const folder = twin ?? createFolderNode(name)
    folder.children.push(...bookmarks)
    state.grid = state.grid.flatMap((node) => {
      if (!members.has(node)) return [node]
      return !twin && node === bookmarks[0] ? [folder] : []
    })
    moved += bookmarks.length
  }
  if (moved > 0) commit()
  return moved
}

// Favori lâché au milieu d'un autre (src/renderer/favorites.ts) : un
// « Nouveau dossier » prend la place du favori visé et les contient tous les
// deux, le favori visé d'abord. Renvoie l'identifiant du dossier, null si
// l'un des deux n'est pas un favori.
export function groupBookmarks(id: BookmarkId, targetId: BookmarkId): BookmarkId | null {
  const dragged = locate(id)
  const target = locate(targetId)
  if (!dragged || !target || id === targetId) return null
  if (isBookmarkFolder(dragged.node) || isBookmarkFolder(target.node)) return null
  dragged.siblings.splice(dragged.index, 1)
  // Le favori glissé pouvait être avant le favori visé, dans la même liste.
  const index = target.siblings.indexOf(target.node)
  const folder = createFolderNode(NEW_FOLDER_NAME, [target.node, dragged.node])
  target.siblings.splice(index, 1, folder)
  commit()
  return folder.id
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
// en dernier. Un dossier ne va pas dans lui-même. Même si
// l'ordre n'a pas changé, les interfaces reçoivent l'état : c'est à sa
// réception que la barre range le favori déposé.
export function moveBookmark(id: BookmarkId, parent: BookmarkParent, index: number): void {
  const location = locate(id)
  if (!location) return
  const { node } = location
  if (isBookmarkFolder(node) && typeof parent === 'number' && isInside(parent, node)) return
  const target = childrenOf(parent)
  if (!target) return
  location.siblings.splice(location.index, 1)
  target.splice(Math.min(index, target.length), 0, node)
  commit()
}

// Épingle un favori ou un dossier dans la grille (à la fin), ou le retire de
// la grille (ou de l'un de ses dossiers) : il passe à la fin de la racine de
// l'arborescence, rien n'est supprimé.
export function togglePinnedBookmark(id: BookmarkId): void {
  const location = locate(id)
  if (!location) return
  if (location.inGrid) moveBookmark(id, null, state.folders.length)
  else moveBookmark(id, 'grid', state.grid.length)
}

// Crée un dossier vide à la fin de `parent` (la grille, la racine ou un
// dossier) ; renvoie son identifiant, null si le parent n'existe pas.
export function createBookmarkFolder(parent: BookmarkParent): BookmarkId | null {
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
// site peut changer d'icône). source : l'adresse d'où elle vient. Les favoris
// d'avant PLU-109 ont gardé cette adresse, que l'interface ne sait pas
// toujours charger : ils reçoivent l'image à la place.
export function recordBookmarkFavicon(url: string, favicon: string, source: string | null): void {
  const kept = keptFavicon(favicon)
  if (!kept) return
  const changed = allBookmarks().filter(
    (bookmark) =>
      bookmark.favicon !== kept &&
      (bookmark.url === url || (source !== null && bookmark.favicon === source))
  )
  if (changed.length === 0) return
  for (const bookmark of changed) bookmark.favicon = kept
  commit()
}

// Ouvre un favori. Comme dans Arc, un clic revient à son onglet s'il est déjà
// ouvert dans l'espace affiché, même si on y a navigué depuis (PLU-111,
// src/shared/bookmark-tab.ts) ; sinon il ouvre un nouvel onglet.
export function openBookmark(tabs: TabManager, id: BookmarkId): void {
  const bookmark = getBookmark(id)
  if (!bookmark) return
  const { url } = bookmark
  const urls = allBookmarks().map((other) => other.url)
  const target = findBookmarkTab(url, tabs.getBookmarkTabs(), urls)
  if (!target) {
    openBookmarkInNewTab(tabs, id)
    return
  }
  // Un onglet ouvert autrement devient celui de ce favori ; celui d'un autre
  // favori du même site lui reste.
  if (!isOnBookmarkSite(target)) tabs.linkBookmark(target.id, url)
  tabs.activate(target.id)
}

// Ouvre un favori dans un nouvel onglet, même s'il en a déjà un (Ctrl+clic,
// clic du milieu), et l'affiche.
export function openBookmarkInNewTab(tabs: TabManager, id: BookmarkId): void {
  const url = getBookmark(id)?.url
  if (url !== undefined) tabs.create({ url, activate: true, openerId: null, bookmarkUrl: url })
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
  const urls = flattenBookmarks(folder.children).map(({ url }) => url)
  if (urls.length === 0) return
  if (urls.length > OPEN_ALL_CONFIRM_COUNT) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question',
      message: `Ouvrir ${String(urls.length)} onglets ?`,
      detail: `Tous les favoris du dossier « ${folder.name} » s’ouvrent, sous-dossiers compris.`,
      buttons: ['Annuler', 'Ouvrir'],
      defaultId: 1,
      cancelId: 0,
      noLink: true
    })
    if (response !== 1 || window.isDestroyed()) return
  }
  urls.forEach((url, index) => {
    tabs.create({ url, activate: index === 0, openerId: null, bookmarkUrl: url })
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
      message: `Supprimer le dossier « ${folder.name} » ?`,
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

// Vide la grille après confirmation : ses favoris et ses dossiers passent
// dans un dossier « Grille du 30 novembre 2026 ». Renvoie vrai si la grille a
// été vidée.
export async function confirmClearGrid(window: Electron.BrowserWindow): Promise<boolean> {
  if (state.grid.length === 0) return false
  const count = countBookmarks(state.grid)
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date())
  const folderName = `Grille du ${date}`
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message:
      count > 0
        ? `Ranger les ${formatBookmarkCount(count)} de la grille dans un dossier ?`
        : 'Ranger la grille dans un dossier ?',
    detail: `Ils passent dans le dossier « ${folderName} » du panneau Favoris. Aucun favori n’est supprimé.`,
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
