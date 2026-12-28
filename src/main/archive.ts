// Onglets archivés (src/shared/archive.ts), comme dans Arc : un onglet en
// veille qu'on n'a pas regardé depuis le délai de rangement choisi dans les
// paramètres (PLU-93, src/shared/tab-sleep.ts) est fermé et rangé ici par son
// gestionnaire d'onglets (src/main/tabs.ts), de même que ceux rangés d'un
// coup par « Nettoyer les onglets ». Chacun garde son espace d'origine. La
// palette les propose ; la commande archive.open en rouvre un, avec son
// historique, dans son espace s'il existe encore (sinon dans l'espace
// affiché), dans la fenêtre d'où elle part. La liste est commune à toutes
// les fenêtres (les fenêtres privées n'archivent rien), et les interfaces la
// reçoivent complète à chaque changement.
//
// Stockage : le fichier archive.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows), réécrit en entier à chaque changement. Seuls
// les MAX_ARCHIVED_TABS derniers onglets sont gardés, et une même page n'y
// figure qu'une fois : le fichier reste petit. La version 1, d'avant PLU-93,
// ne gardait pas l'espace d'origine : ses onglets se rouvrent dans l'espace
// affiché.

import { BrowserWindow, ipcMain } from 'electron'
import { isFaviconUrl } from '../shared/address'
import type { ArchivedTab, ArchivedTabId } from '../shared/archive'
import { IPC_CHANNELS } from '../shared/ipc'
import type { SpaceId } from '../shared/spaces'
import { parseSideNote, type SideNote } from '../shared/side-note'
import { parseVolume } from '../shared/tab-audio'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { parseBookmarkUrl, parseHistory, type SavedHistory } from './session-format'
import { readSettings, writeSettings } from './settings-file'
import { isSpaceId } from './spaces'

const ARCHIVE_FILE = 'archive.json'
// Version du format du fichier ; la version 1 reste lisible, un fichier d'un
// autre format est ignoré.
const ARCHIVE_VERSION = 2
// Nombre d'onglets archivés gardés ; au-delà, les plus anciens sont oubliés.
const MAX_ARCHIVED_TABS = 100

// Onglet à archiver, ou à rouvrir : son historique, son icône, son espace
// d'origine (null : inconnu), son volume (PLU-96), l'adresse du favori depuis
// lequel il a été ouvert (PLU-111, null sinon) et la note posée à côté de sa
// page (PLU-134, null sinon).
export interface ArchiveEntry {
  history: SavedHistory
  favicon: string | null
  spaceId: SpaceId | null
  volume: number
  bookmarkUrl: string | null
  sideNote: SideNote | null
}

// Onglet archivé, avec de quoi le rouvrir tel qu'il était.
interface StoredTab extends ArchiveEntry {
  id: ArchivedTabId
  archivedAt: number
}

// Du plus récemment archivé au plus ancien.
let archived: StoredTab[] = []
// Compteur global : un identifiant n'est jamais réutilisé.
let nextArchivedTabId = 1

// Page affichée par l'onglet au moment de son archivage.
function currentEntry(history: SavedHistory): { url: string; title: string } {
  return history.entries[history.index] ?? { url: '', title: '' }
}

function toState({ id, history, favicon, spaceId, archivedAt }: StoredTab): ArchivedTab {
  const { url, title } = currentEntry(history)
  return { id, title: title || url, url, favicon, spaceId, archivedAt }
}

export function getArchivedTabs(): ArchivedTab[] {
  return archived.map(toState)
}

// Enregistre la liste et prévient les interfaces de toutes les fenêtres.
function commit(next: StoredTab[]): void {
  archived = next.slice(0, MAX_ARCHIVED_TABS)
  writeSettings(ARCHIVE_FILE, {
    version: ARCHIVE_VERSION,
    tabs: archived.map((tab) => ({
      history: tab.history,
      favicon: tab.favicon,
      spaceId: tab.spaceId,
      volume: tab.volume,
      bookmarkUrl: tab.bookmarkUrl,
      sideNote: tab.sideNote,
      archivedAt: tab.archivedAt
    }))
  })
  const state = getArchivedTabs()
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.archiveStateChanged, state)
  }
}

// Range des onglets fermés par leur gestionnaire, en tête de la liste. Une
// page déjà archivée n'y reste qu'une fois : sa version la plus récente.
// Renvoie l'identifiant donné à chaque onglet, dans l'ordre : de quoi les
// reprendre (« Annuler », PLU-93).
export function archiveTabs(tabs: readonly ArchiveEntry[]): ArchivedTabId[] {
  if (tabs.length === 0) return []
  const archivedAt = Date.now()
  const added = tabs.map((tab) => ({ ...tab, id: nextArchivedTabId++, archivedAt }))
  const urls = new Set(added.map(({ history }) => currentEntry(history).url))
  commit([...added, ...archived.filter(({ history }) => !urls.has(currentEntry(history).url))])
  return added.map(({ id }) => id)
}

// Retire des onglets de la liste pour les rouvrir, en un seul enregistrement ;
// null pour chacun de ceux qui n'y sont plus.
export function takeArchivedTabs(ids: readonly ArchivedTabId[]): (ArchiveEntry | null)[] {
  const taken = ids.map((id) => archived.find((other) => other.id === id) ?? null)
  if (taken.some((tab) => tab !== null)) {
    commit(archived.filter((other) => !taken.includes(other)))
  }
  return taken.map((tab) =>
    tab
      ? {
          history: tab.history,
          favicon: tab.favicon,
          spaceId: tab.spaceId,
          volume: tab.volume,
          bookmarkUrl: tab.bookmarkUrl,
          sideNote: tab.sideNote
        }
      : null
  )
}

// Retire un onglet de la liste pour le rouvrir ; null s'il n'y est plus.
export function takeArchivedTab(id: ArchivedTabId): ArchiveEntry | null {
  return takeArchivedTabs([id])[0] ?? null
}

// Le fichier vient du disque : un onglet invalide est ignoré, les autres sont
// gardés. La version 1 n'a pas d'espace d'origine ; un onglet archivé avant
// PLU-96 n'a pas de volume : il revient à 100 %. Avant PLU-111, pas de favori.
function loadArchive(): StoredTab[] {
  const data = readSettings(ARCHIVE_FILE)
  const version = data?.['version']
  const list = version === ARCHIVE_VERSION || version === 1 ? data?.['tabs'] : null
  if (!Array.isArray(list)) return []
  return list.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const { history, favicon, spaceId, volume, bookmarkUrl, sideNote, archivedAt } = item as Record<
      string,
      unknown
    >
    const savedHistory = parseHistory(history)
    if (!savedHistory || typeof archivedAt !== 'number' || !Number.isFinite(archivedAt)) return []
    return [
      {
        id: nextArchivedTabId++,
        history: savedHistory,
        favicon: typeof favicon === 'string' && isFaviconUrl(favicon) ? favicon : null,
        spaceId: isSpaceId(spaceId) ? spaceId : null,
        volume: parseVolume(volume),
        bookmarkUrl: parseBookmarkUrl(bookmarkUrl),
        sideNote: parseSideNote(sideNote),
        archivedAt
      }
    ]
  })
}

// À appeler une seule fois au démarrage, après les réglages.
export function setupArchive(): void {
  archived = loadArchive().slice(0, MAX_ARCHIVED_TABS)
  ipcMain.handle(IPC_CHANNELS.archiveGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getArchivedTabs()
  })
}
