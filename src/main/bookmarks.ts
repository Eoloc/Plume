// Favoris (src/shared/bookmarks.ts) : la grille d'icônes en haut de la barre,
// comme dans Arc, commune à toutes les fenêtres. Les commandes du registre les
// ajoutent, les déplacent, les modifient et les ouvrent (src/main/commands.ts) ;
// les interfaces reçoivent la liste complète à chaque changement.
//
// Stockage : le fichier bookmarks.json du dossier de données de Plume
// (%APPDATA%\plume sous Windows), en JSON mis en forme, lisible et facile à
// reprendre ailleurs :
//   { "version": 1, "bookmarks": [{ "title": "…", "url": "https://…", "favicon": "…" }] }
// Les favoris changent rarement (Ctrl+D, glisser-déposer) et tiennent en
// quelques kilo-octets : le fichier est réécrit en entier à chaque changement.

import { app, BrowserWindow, ipcMain } from 'electron'
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFaviconUrl, isWebUrl } from '../shared/address'
import { MAX_BOOKMARK_TITLE_LENGTH, type Bookmark, type BookmarkId } from '../shared/bookmarks'
import { IPC_CHANNELS, MAX_ADDRESS_LENGTH, type TabId, type TabState } from '../shared/ipc'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { writeSettings } from './settings-file'
import type { TabManager } from './tabs'

const BOOKMARKS_FILE = 'bookmarks.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const BOOKMARKS_VERSION = 1
// Au-delà, l'icône (une image data: peut être longue) n'est pas gardée : le
// fichier reste lisible.
const MAX_FAVICON_LENGTH = 32_768

// Favoris, dans l'ordre de la grille.
let bookmarks: Bookmark[] = []
// Compteur global : un identifiant n'est jamais réutilisé.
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

function createBookmark(url: string, title: string, favicon: unknown): Bookmark {
  return {
    id: nextBookmarkId++,
    url,
    title: title.trim().slice(0, MAX_BOOKMARK_TITLE_LENGTH),
    favicon: keptFavicon(favicon)
  }
}

function bookmarksPath(): string {
  return join(app.getPath('userData'), BOOKMARKS_FILE)
}

// Le fichier vient du disque (et a pu être modifié à la main) : on vérifie
// chaque favori, et un favori invalide est ignoré. Un fichier illisible est
// mis de côté (bookmarks.json.bak) avant d'être remplacé au prochain
// changement : les favoris qu'il contenait ne sont pas perdus.
function loadBookmarks(): Bookmark[] {
  let text: string
  try {
    text = readFileSync(bookmarksPath(), 'utf8')
  } catch {
    // Pas encore de favoris.
    return []
  }
  try {
    const data = JSON.parse(text) as Record<string, unknown> | null
    const list = data?.['version'] === BOOKMARKS_VERSION ? data['bookmarks'] : null
    if (!Array.isArray(list)) throw new Error('Format de fichier inconnu')
    return list.flatMap((item: unknown) => {
      if (typeof item !== 'object' || item === null) return []
      const { url, title, favicon } = item as Record<string, unknown>
      if (!isBookmarkUrl(url)) return []
      return [createBookmark(url, typeof title === 'string' ? title : '', favicon)]
    })
  } catch (error) {
    console.error(`Plume : ${BOOKMARKS_FILE} illisible, copié dans ${BOOKMARKS_FILE}.bak`, error)
    try {
      copyFileSync(bookmarksPath(), `${bookmarksPath()}.bak`)
    } catch {
      // Rien de plus à faire : on repart sans favoris.
    }
    return []
  }
}

// Enregistre les favoris et prévient les interfaces de toutes les fenêtres.
function commit(next: Bookmark[]): void {
  bookmarks = next
  writeSettings(
    BOOKMARKS_FILE,
    {
      version: BOOKMARKS_VERSION,
      bookmarks: bookmarks.map(({ title, url, favicon }) => ({ title, url, favicon }))
    },
    true
  )
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.bookmarksStateChanged, bookmarks)
  }
}

export function getBookmark(id: BookmarkId): Bookmark | null {
  return bookmarks.find((bookmark) => bookmark.id === id) ?? null
}

// Favori dont l'adresse est exactement celle de la page, null s'il n'y en a pas.
export function findBookmark(url: string): Bookmark | null {
  return bookmarks.find((bookmark) => bookmark.url === url) ?? null
}

// Ajoute la page d'un onglet aux favoris, à la position `index` de la grille
// (à la fin par défaut). Si elle y est déjà, son favori est déplacé là.
export function addBookmark(page: TabState, index = bookmarks.length): void {
  if (!isBookmarkUrl(page.url)) return
  const existing = findBookmark(page.url)
  if (existing) {
    moveBookmark(existing.id, index)
    return
  }
  // Une page sans titre a pour titre son adresse : le favori n'en garde pas.
  const title = page.title === page.url ? '' : page.title
  const next = [...bookmarks]
  next.splice(Math.min(index, next.length), 0, createBookmark(page.url, title, page.favicon))
  commit(next)
}

// Favori lu dans un autre navigateur (src/main/browser-import.ts).
export interface ImportedBookmark {
  url: string
  title: string
  favicon: string | null
}

// Vrai si l'adresse peut devenir un favori qui n'existe pas encore.
export function isNewBookmarkUrl(url: unknown): url is string {
  return isBookmarkUrl(url) && !findBookmark(url)
}

// Ajoute à la fin de la grille les favoris d'un autre navigateur, en un seul
// enregistrement. Une adresse déjà présente n'est pas ajoutée une seconde fois.
// Renvoie le nombre de favoris ajoutés.
export function importBookmarks(imported: readonly ImportedBookmark[]): number {
  const urls = new Set(bookmarks.map(({ url }) => url))
  const added: Bookmark[] = []
  for (const { url, title, favicon } of imported) {
    if (!isBookmarkUrl(url) || urls.has(url)) continue
    urls.add(url)
    added.push(createBookmark(url, title, favicon))
  }
  if (added.length > 0) commit([...bookmarks, ...added])
  return added.length
}

export function removeBookmark(id: BookmarkId): void {
  if (getBookmark(id)) commit(bookmarks.filter((bookmark) => bookmark.id !== id))
}

// Déplace un favori à la position `index` de la grille ; au-delà de la fin,
// il passe en dernier. Même si l'ordre n'a pas changé, les interfaces
// reçoivent la liste : c'est à sa réception que la barre range le favori déposé.
export function moveBookmark(id: BookmarkId, index: number): void {
  const bookmark = getBookmark(id)
  if (!bookmark) return
  const next = bookmarks.filter((other) => other !== bookmark)
  next.splice(Math.min(index, next.length), 0, bookmark)
  commit(next)
}

// Renomme un favori, ou change son adresse. Les valeurs doivent déjà être
// vérifiées (c'est le rôle des commandes). Une nouvelle adresse fait oublier
// l'icône de l'ancien site.
export function updateBookmark(id: BookmarkId, changes: { title: string } | { url: string }): void {
  const bookmark = getBookmark(id)
  if (!bookmark) return
  const updated =
    'title' in changes
      ? { ...bookmark, title: changes.title.trim().slice(0, MAX_BOOKMARK_TITLE_LENGTH) }
      : { ...bookmark, url: changes.url, favicon: null }
  commit(bookmarks.map((other) => (other === bookmark ? updated : other)))
}

// Icône d'une page, signalée par son onglet : les favoris de cette adresse la
// prennent (un favori ajouté pendant le chargement n'en a pas encore, et un
// site peut changer d'icône).
export function recordBookmarkFavicon(url: string, favicon: string | null): void {
  const kept = keptFavicon(favicon)
  if (!kept || !bookmarks.some((bookmark) => bookmark.url === url && bookmark.favicon !== kept)) {
    return
  }
  commit(
    bookmarks.map((bookmark) => (bookmark.url === url ? { ...bookmark, favicon: kept } : bookmark))
  )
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

// À appeler une seule fois au démarrage.
export function setupBookmarks(): void {
  bookmarks = loadBookmarks()
  ipcMain.handle(IPC_CHANNELS.bookmarksGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return bookmarks
  })
}
