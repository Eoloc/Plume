// Import depuis un autre navigateur (src/shared/browser-import.ts) : les
// favoris et l'historique de Chrome, Edge, Brave ou Arc installés sur le PC.
// La palette demande la liste des profils trouvés ; la commande import.run
// importe celui qu'on a choisi (src/main/commands.ts).
//
// Ces navigateurs sont tous construits sur Chromium et rangent leurs profils
// de la même façon, dans un dossier « User Data » de %LOCALAPPDATA% (sous
// macOS, un dossier de ~/Library/Application Support) :
// - Local State : un fichier JSON qui liste les profils et leur nom ;
// - <profil>\Bookmarks : les favoris, en JSON (dossiers et liens) ;
// - <profil>\History : l'historique, une base SQLite (tables urls et visits) ;
// - <profil>\Favicons : les icônes des sites, une autre base SQLite.
// Arc range ses favoris et onglets épinglés à part, dans StorableSidebar.json.
//
// Rien n'est jamais modifié chez l'autre navigateur : les fichiers sont lus
// tels quels (JSON) ou copiés dans un dossier temporaire avant d'être ouverts
// (SQLite). Le navigateur peut ainsi rester ouvert : il garde ses bases
// verrouillées, mais pas leur copie. Les mots de passe et les cookies,
// chiffrés, ne sont pas importés.
//
// L'historique peut compter des centaines de milliers de visites : il est lu
// et ajouté par portions, en rendant la main entre deux portions, pour que
// Plume reste fluide pendant l'import.

import { app, ipcMain } from 'electron'
import { copyFile, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite'
import { setImmediate as nextTurn } from 'node:timers/promises'
import type { BrowserId, ImportContent, ImportSource } from '../shared/browser-import'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  importBookmarks,
  isNewBookmarkUrl,
  MAX_FOLDER_DEPTH,
  pinnedUrls,
  tidyPinnedBookmarks,
  type ImportedBookmark,
  type ImportedNode
} from './bookmarks'
import { importHistory, type ImportedPage } from './history'
import { windowFromEvent } from './ipc-guard'

const IS_MAC = process.platform === 'darwin'

// Navigateurs reconnus, avec le chemin de leur dossier « User Data » dans
// %LOCALAPPDATA% (windows) ou ~/Library/Application Support (mac). Sous
// macOS, ce dossier ne s'appelle pas « User Data » : c'est celui du
// navigateur lui-même. Arc est cherché à part.
const BROWSERS: readonly {
  id: Exclude<BrowserId, 'arc'>
  name: string
  windows: string[]
  mac: string[]
}[] = [
  {
    id: 'chrome',
    name: 'Google Chrome',
    windows: ['Google', 'Chrome', 'User Data'],
    mac: ['Google', 'Chrome']
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    windows: ['Microsoft', 'Edge', 'User Data'],
    mac: ['Microsoft Edge']
  },
  {
    id: 'brave',
    name: 'Brave',
    windows: ['BraveSoftware', 'Brave-Browser', 'User Data'],
    mac: ['BraveSoftware', 'Brave-Browser']
  }
]

// Arc sous Windows : son paquet Microsoft Store (TheBrowserCompany.Arc_<éditeur>),
// son dossier « User Data » et le fichier de sa barre latérale dans ce paquet.
const ARC_PACKAGE_PREFIX = 'TheBrowserCompany.Arc_'
const ARC_USER_DATA = ['LocalCache', 'Local', 'Arc', 'User Data']
const ARC_SIDEBAR = ['LocalCache', 'Roaming', 'Arc', 'StorableSidebar.json']
// Arc sous macOS : les mêmes, dans ~/Library/Application Support/Arc.
const ARC_MAC_USER_DATA = ['Arc', 'User Data']
const ARC_MAC_SIDEBAR = ['Arc', 'StorableSidebar.json']

// Dossiers de favoris de Chromium : la barre de favoris, « Autres favoris »
// et les favoris du téléphone (synchronisés), avec le nom de leur dossier
// dans Plume.
const BOOKMARK_ROOTS: readonly { key: string; name: string }[] = [
  { key: 'bookmark_bar', name: 'Barre de favoris' },
  { key: 'other', name: 'Autres favoris' },
  { key: 'synced', name: 'Favoris du mobile' }
]

// Nom d'un dossier sans nom chez l'autre navigateur, et du dossier d'un
// espace d'Arc sans nom.
const UNNAMED_FOLDER = 'Dossier'
const UNNAMED_SPACE = 'Espace'
// Barre latérale d'Arc dont on n'a pas reconnu les espaces : ses liens, à plat.
const ARC_SIDEBAR_FOLDER = 'Barre latérale'

// Dates de Chromium : des microsecondes depuis le 1er janvier 1601. Celles de
// Plume : des millisecondes depuis le 1er janvier 1970. Écart entre les deux
// origines, en millisecondes.
const CHROMIUM_EPOCH_OFFSET_MS = 11_644_473_600_000
// Date d'une colonne de Chromium convertie en date de Plume, calculée par
// SQLite : la valeur d'origine dépasse les entiers exacts de JavaScript.
const toPlumeTime = (column: string): string =>
  `${column} / 1000 - ${String(CHROMIUM_EPOCH_OFFSET_MS)}`

// Visites ignorées : celles des cadres d'une page (publicités, lecteurs
// intégrés…), que Chromium enregistre aussi mais n'affiche pas.
const SUBFRAME_TRANSITIONS = '3, 4'

// Nombre de pages de l'historique lues et ajoutées à la fois.
const HISTORY_BATCH_SIZE = 500

// Taille d'icône préférée, en pixels : la plus petite d'au moins cette taille,
// sinon la plus grande.
const FAVICON_SIZE = 32

// Favoris d'un profil, dans l'ordre de l'autre navigateur, sans leur icône :
// ceux de sa grille (seulement chez Arc) et son arborescence.
interface SourceBookmarks {
  grid: ImportedBookmark[]
  folders: ImportedNode[]
}

// Profil trouvé, avec ce qu'il faut pour l'importer.
interface FoundProfile {
  source: ImportSource
  // Dossier du profil.
  dir: string
  bookmarks: SourceBookmarks
}

// Dossier où les navigateurs rangent leurs profils : %LOCALAPPDATA% sous
// Windows, ~/Library/Application Support sous macOS.
function browsersRoot(): string {
  if (IS_MAC) return app.getPath('appData')
  return process.env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local')
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

// Fichier JSON lu et décodé ; null s'il manque ou s'il est illisible.
async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function isFolder(node: ImportedNode): node is Exclude<ImportedNode, ImportedBookmark> {
  return 'children' in node
}

// Liens d'une arborescence, à plat, dans l'ordre.
function flattenLinks(nodes: readonly ImportedNode[]): ImportedBookmark[] {
  return nodes.flatMap((node) => (isFolder(node) ? flattenLinks(node.children) : [node]))
}

// Favori ou dossier d'un fichier Bookmarks de Chromium ; null pour un
// élément inconnu, ou un dossier trop profond.
function chromiumNode(node: unknown, depth: number): ImportedNode | null {
  const record = asRecord(node)
  if (!record) return null
  if (record['type'] === 'url') {
    return { url: asString(record['url']), title: asString(record['name']), favicon: null }
  }
  if (record['type'] !== 'folder' || depth >= MAX_FOLDER_DEPTH) return null
  return {
    name: asString(record['name']) || UNNAMED_FOLDER,
    children: chromiumNodes(record['children'], depth + 1)
  }
}

function chromiumNodes(children: unknown, depth: number): ImportedNode[] {
  return asArray(children).flatMap((child) => {
    const node = chromiumNode(child, depth)
    return node ? [node] : []
  })
}

// Favoris d'un fichier Bookmarks de Chromium, avec leurs dossiers : un dossier
// par racine (barre de favoris, autres favoris, favoris du mobile) qui
// contient quelque chose.
function chromiumBookmarks(data: unknown): ImportedNode[] {
  const roots = asRecord(asRecord(data)?.['roots'])
  return BOOKMARK_ROOTS.flatMap(({ key, name }) => {
    const children = chromiumNodes(asRecord(roots?.[key])?.['children'], 1)
    return children.length > 0 ? [{ name, children }] : []
  })
}

// Favoris de la barre latérale d'Arc. Le fichier liste ses éléments à la
// suite (identifiant, puis élément) ; chacun connaît ses enfants
// (childrenIds). Un élément qui porte un onglet (adresse enregistrée) est un
// lien, les autres des dossiers. Les favoris de la grille d'Arc (conteneur
// « topApps ») restent dans la grille ; les onglets épinglés de chaque espace
// (son conteneur « pinned ») vont dans un dossier du nom de l'espace, avec
// leurs dossiers. Les onglets non épinglés, éphémères chez Arc, ne sont pas
// importés.
function arcBookmarks(data: unknown): SourceBookmarks {
  const items = new Map<string, Record<string, unknown>>()
  const spaces: Record<string, unknown>[] = []
  for (const container of asArray(asRecord(asRecord(data)?.['sidebar'])?.['containers'])) {
    const record = asRecord(container)
    for (const item of asArray(record?.['items'])) {
      const itemRecord = asRecord(item)
      const id = asString(itemRecord?.['id'])
      if (itemRecord && id !== '') items.set(id, itemRecord)
    }
    for (const space of asArray(record?.['spaces'])) {
      const spaceRecord = asRecord(space)
      if (spaceRecord) spaces.push(spaceRecord)
    }
  }
  // Lien porté par un élément ; null pour un dossier ou un conteneur.
  const linkOf = (item: Record<string, unknown>): ImportedBookmark | null => {
    const tab = asRecord(asRecord(item['data'])?.['tab'])
    const url = asString(tab?.['savedURL'])
    if (url === '') return null
    return { url, title: asString(item['title']) || asString(tab?.['savedTitle']), favicon: null }
  }
  const childNodes = (item: Record<string, unknown>, depth: number): ImportedNode[] =>
    asArray(item['childrenIds']).flatMap((childId): ImportedNode[] => {
      const child = items.get(asString(childId))
      if (!child) return []
      const link = linkOf(child)
      if (link) return [link]
      if (depth >= MAX_FOLDER_DEPTH) return []
      return [
        { name: asString(child['title']) || UNNAMED_FOLDER, children: childNodes(child, depth + 1) }
      ]
    })

  const grid: ImportedBookmark[] = []
  for (const item of items.values()) {
    const type = asRecord(asRecord(asRecord(item['data'])?.['itemContainer'])?.['containerType'])
    if (type && 'topApps' in type) grid.push(...flattenLinks(childNodes(item, 1)))
  }
  const folders: ImportedNode[] = []
  for (const space of spaces) {
    // containerIDs : ["pinned", <conteneur épinglé>, "unpinned", <conteneur>].
    const ids = asArray(space['containerIDs'])
    const pinned = ids.indexOf('pinned')
    const container = pinned >= 0 ? items.get(asString(ids[pinned + 1])) : undefined
    if (!container) continue
    const children = childNodes(container, 1)
    if (children.length > 0) {
      folders.push({ name: asString(space['title']) || UNNAMED_SPACE, children })
    }
  }
  // Organisation non reconnue (autre version d'Arc) : tous les liens, à plat.
  if (grid.length === 0 && folders.length === 0) {
    const links = [...items.values()].flatMap((item) => {
      const link = linkOf(item)
      return link ? [link] : []
    })
    if (links.length > 0) folders.push({ name: ARC_SIDEBAR_FOLDER, children: links })
  }
  return { grid, folders }
}

// Dossiers de profils d'un dossier « User Data », avec leur nom : ceux que
// liste Local State, sinon le profil par défaut. Un nom de dossier venu du
// fichier ne doit pas sortir de « User Data ».
async function listProfiles(userData: string): Promise<{ dir: string; name: string }[]> {
  const localState = asRecord(await readJson(join(userData, 'Local State')))
  const infoCache = asRecord(asRecord(localState?.['profile'])?.['info_cache']) ?? {}
  const names = Object.keys(infoCache).filter(
    (dir) => dir !== '' && dir !== '.' && dir !== '..' && basename(dir) === dir
  )
  if (names.length === 0) names.push('Default')
  const profiles: { dir: string; name: string }[] = []
  for (const dir of names) {
    const path = join(userData, dir)
    if (await exists(path)) {
      profiles.push({ dir: path, name: asString(asRecord(infoCache[dir])?.['name']) || dir })
    }
  }
  return profiles
}

// Profils d'un navigateur. extraBookmarks : favoris rangés hors du profil
// (barre latérale d'Arc), ajoutés au premier profil.
async function findBrowserProfiles(
  browser: BrowserId,
  browserName: string,
  userData: string,
  extraBookmarks: SourceBookmarks = { grid: [], folders: [] }
): Promise<FoundProfile[]> {
  const found: FoundProfile[] = []
  const pinned = pinnedUrls()
  for (const [index, { dir, name }] of (await listProfiles(userData)).entries()) {
    const bookmarks: SourceBookmarks = {
      grid: index === 0 ? extraBookmarks.grid : [],
      folders: [
        ...(index === 0 ? extraBookmarks.folders : []),
        ...chromiumBookmarks(await readJson(join(dir, 'Bookmarks')))
      ]
    }
    const folderUrls = new Set(flattenLinks(bookmarks.folders).map(({ url }) => url))
    const hasHistory = await exists(join(dir, 'History'))
    // Les adresses déjà dans Plume, ou en double, ne comptent pas.
    const newUrls = new Set(
      [...bookmarks.grid.map(({ url }) => url), ...folderUrls].filter(isNewBookmarkUrl)
    )
    // Favoris de la grille de Plume que ce profil range dans ses dossiers.
    const gridBookmarkCount = [...pinned].filter((url) => folderUrls.has(url)).length
    if (newUrls.size === 0 && !hasHistory && gridBookmarkCount === 0) continue
    found.push({
      source: {
        id: `${browser}:${basename(dir)}`,
        browser,
        browserName,
        profileName: name,
        newBookmarkCount: newUrls.size,
        gridBookmarkCount,
        hasHistory
      },
      dir,
      bookmarks
    })
  }
  return found
}

// Profils de tous les navigateurs installés, dans l'ordre de BROWSERS puis Arc.
async function findProfiles(): Promise<FoundProfile[]> {
  const root = browsersRoot()
  const found: FoundProfile[] = []
  for (const { id, name, windows, mac } of BROWSERS) {
    const userData = join(root, ...(IS_MAC ? mac : windows))
    if (await exists(userData)) found.push(...(await findBrowserProfiles(id, name, userData)))
  }
  if (IS_MAC) {
    const userData = join(root, ...ARC_MAC_USER_DATA)
    if (await exists(userData)) {
      const sidebar = arcBookmarks(await readJson(join(root, ...ARC_MAC_SIDEBAR)))
      found.push(...(await findBrowserProfiles('arc', 'Arc', userData, sidebar)))
    }
    return found
  }
  let packages: string[] = []
  try {
    packages = await readdir(join(root, 'Packages'))
  } catch {
    // Pas de dossier des applications du Microsoft Store.
  }
  for (const arcPackage of packages.filter((name) => name.startsWith(ARC_PACKAGE_PREFIX))) {
    const packageDir = join(root, 'Packages', arcPackage)
    const userData = join(packageDir, ...ARC_USER_DATA)
    if (!(await exists(userData))) continue
    const sidebar = arcBookmarks(await readJson(join(packageDir, ...ARC_SIDEBAR)))
    found.push(...(await findBrowserProfiles('arc', 'Arc', userData, sidebar)))
  }
  return found
}

// Ouvre une copie d'une base SQLite de l'autre navigateur, dans un dossier
// temporaire effacé ensuite. Son journal est copié avec elle : SQLite y
// retrouve les dernières écritures, ou annule celles qui étaient en cours.
async function readDatabaseCopy<T>(
  path: string,
  read: (db: DatabaseSync) => Promise<T> | T
): Promise<T> {
  const dir = await mkdtemp(join(app.getPath('temp'), 'plume-import-'))
  try {
    const copy = join(dir, basename(path))
    await copyFile(path, copy)
    for (const suffix of ['-journal', '-wal']) {
      try {
        await copyFile(`${path}${suffix}`, `${copy}${suffix}`)
      } catch {
        // Pas de journal : la base est à jour.
      }
    }
    const db = new DatabaseSync(copy)
    try {
      return await read(db)
    } finally {
      db.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// Icônes des favoris, lues dans la base Favicons du profil : une image PNG
// par adresse, gardée en data: (le favori n'a pas à la télécharger). Sans
// base lisible, les favoris prendront leur icône à leur première ouverture.
async function readFavicons(dir: string, urls: readonly string[]): Promise<Map<string, string>> {
  const favicons = new Map<string, string>()
  if (urls.length === 0) return favicons
  try {
    await readDatabaseCopy(join(dir, 'Favicons'), (db) => {
      const query = db.prepare(
        `SELECT bitmap.image_data AS image FROM icon_mapping AS mapping
         JOIN favicon_bitmaps AS bitmap ON bitmap.icon_id = mapping.icon_id
         WHERE mapping.page_url = ?1 AND bitmap.image_data IS NOT NULL
         ORDER BY bitmap.width < ?2, abs(bitmap.width - ?2)
         LIMIT 1`
      )
      for (const url of urls) {
        const image = query.get(url, FAVICON_SIZE)?.['image']
        if (image instanceof Uint8Array) {
          favicons.set(url, `data:image/png;base64,${Buffer.from(image).toString('base64')}`)
        }
      }
    })
  } catch (error) {
    console.error('Plume : icônes des favoris illisibles', error)
  }
  return favicons
}

// Dossier de Plume où vont les favoris d'un profil : « Importés de Brave (Personne 1) ».
function importFolderName(source: ImportSource): string {
  return `Importés de ${source.browserName} (${source.profileName})`
}

// Importe les favoris d'un profil, avec leur icône. Renvoie le nombre de
// favoris ajoutés.
async function importProfileBookmarks(profile: FoundProfile): Promise<number> {
  const { grid, folders } = profile.bookmarks
  const wanted = [...grid, ...flattenLinks(folders)]
    .map(({ url }) => url)
    .filter((url) => isNewBookmarkUrl(url))
  const favicons = await readFavicons(profile.dir, [...new Set(wanted)])
  const withFavicon = (nodes: readonly ImportedNode[]): ImportedNode[] =>
    nodes.map((node) =>
      isFolder(node)
        ? { ...node, children: withFavicon(node.children) }
        : { ...node, favicon: favicons.get(node.url) ?? null }
    )
  return importBookmarks(
    importFolderName(profile.source),
    grid.map((bookmark) => ({ ...bookmark, favicon: favicons.get(bookmark.url) ?? null })),
    withFavicon(folders)
  )
}

function asNumber(value: SQLOutputValue | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null
}

// Historique du profil, par portions de HISTORY_BATCH_SIZE pages : chaque page
// avec ses visites (celles des 90 derniers jours chez Chromium). Une page sans
// visite connue garde au moins sa dernière visite.
async function importProfileHistory(profile: FoundProfile): Promise<void> {
  await readDatabaseCopy(join(profile.dir, 'History'), async (db) => {
    const pagesQuery = db.prepare(
      `SELECT id, url, title, ${toPlumeTime('last_visit_time')} AS lastVisit FROM urls
       WHERE id > ? AND hidden = 0 AND last_visit_time > 0
       ORDER BY id LIMIT ?`
    )
    const visitsQuery = db.prepare(
      `SELECT url AS pageId, ${toPlumeTime('visit_time')} AS time FROM visits
       WHERE url BETWEEN ? AND ? AND visit_time > 0
         AND (transition & 255) NOT IN (${SUBFRAME_TRANSITIONS})`
    )
    let after = 0
    for (;;) {
      const rows = pagesQuery.all(after, HISTORY_BATCH_SIZE)
      const first = asNumber(rows[0]?.['id'])
      const last = asNumber(rows.at(-1)?.['id'])
      if (first === null || last === null) break
      const visits = new Map<number, number[]>()
      for (const visit of visitsQuery.all(first, last)) {
        const pageId = asNumber(visit['pageId'])
        const time = asNumber(visit['time'])
        if (pageId === null || time === null) continue
        const times = visits.get(pageId) ?? []
        times.push(time)
        visits.set(pageId, times)
      }
      const pages: ImportedPage[] = rows.flatMap((row) => {
        const id = asNumber(row['id'])
        const lastVisit = asNumber(row['lastVisit'])
        if (id === null || lastVisit === null) return []
        return [
          {
            url: asString(row['url']),
            title: asString(row['title']),
            visits: visits.get(id) ?? [lastVisit]
          }
        ]
      })
      importHistory(pages)
      after = last
      // Plume reprend la main (navigation, interface) avant la portion suivante.
      await nextTurn()
    }
  })
}

// Un seul import à la fois : un second lancé pendant le premier est ignoré.
let isImporting = false

// Ce qu'un import a ajouté : le nombre de favoris, et s'il y a eu de l'historique.
export interface ImportResult {
  bookmarks: number
  history: boolean
}

// Importe les favoris et/ou l'historique d'un profil trouvé sur le PC.
export async function importFromBrowser(
  sourceId: string,
  content: ImportContent
): Promise<ImportResult> {
  const result: ImportResult = { bookmarks: 0, history: false }
  if (isImporting) return result
  isImporting = true
  try {
    const profile = (await findProfiles()).find(({ source }) => source.id === sourceId)
    if (!profile) return result
    if (content !== 'history') {
      try {
        result.bookmarks = await importProfileBookmarks(profile)
      } catch (error) {
        console.error(`Plume : impossible d'importer les favoris de ${sourceId}`, error)
      }
    }
    if (content === 'bookmarks' || !profile.source.hasHistory) return result
    try {
      await importProfileHistory(profile)
      result.history = true
    } catch (error) {
      console.error(`Plume : impossible d'importer l'historique de ${sourceId}`, error)
    }
    return result
  } finally {
    isImporting = false
  }
}

// Range les favoris de la grille venus d'un profil (importés quand les
// favoris n'avaient pas encore de dossiers) : le navigateur est relu, et
// chaque favori de la grille qu'il range dans un dossier rejoint ce dossier,
// dans le dossier « Importés de… » du profil. Renvoie le nombre de favoris rangés.
export async function tidyImportedBookmarks(sourceId: string): Promise<number> {
  const profile = (await findProfiles()).find(({ source }) => source.id === sourceId)
  if (!profile) return 0
  return tidyPinnedBookmarks(importFolderName(profile.source), profile.bookmarks.folders)
}

// À appeler une seule fois au démarrage.
export function setupBrowserImport(): void {
  ipcMain.handle(IPC_CHANNELS.browserImportSources, async (event): Promise<ImportSource[]> => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    try {
      return (await findProfiles()).map(({ source }) => source)
    } catch (error) {
      console.error('Plume : impossible de chercher les autres navigateurs', error)
      return []
    }
  })
}
