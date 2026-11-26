// Onglets archivés (src/shared/archive.ts), comme dans Arc : un onglet non
// épinglé qu'on n'a pas regardé depuis le délai choisi dans les paramètres
// est fermé et rangé ici par son gestionnaire d'onglets (src/main/tabs.ts),
// de même que ceux rangés d'un coup par « Nettoyer les onglets ». La palette
// les propose ; la commande archive.open en rouvre un, avec son historique,
// dans la fenêtre d'où elle part. La liste est commune à toutes les fenêtres
// (les fenêtres privées n'archivent rien), et les interfaces la reçoivent
// complète à chaque changement.
//
// Stockage : le fichier archive.json du dossier de données de Plume
// (%APPDATA%\plume sous Windows), réécrit en entier à chaque changement. Seuls
// les MAX_ARCHIVED_TABS derniers onglets sont gardés, et une même page n'y
// figure qu'une fois : le fichier reste petit.

import { BrowserWindow, ipcMain } from 'electron'
import { isFaviconUrl } from '../shared/address'
import type { ArchivedTab, ArchivedTabId } from '../shared/archive'
import { IPC_CHANNELS } from '../shared/ipc'
import type { ArchiveDelay } from '../shared/settings'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { parseHistory, type SavedHistory } from './session-store'
import { readSettings, writeSettings } from './settings-file'
import { getSettings } from './settings'

const ARCHIVE_FILE = 'archive.json'
// Version du format du fichier : un fichier d'un autre format est ignoré.
const ARCHIVE_VERSION = 1
// Nombre d'onglets archivés gardés ; au-delà, les plus anciens sont oubliés.
const MAX_ARCHIVED_TABS = 100

const HOUR_MS = 60 * 60 * 1000

// Durée de chaque délai d'archivage ; null : jamais.
const ARCHIVE_DELAYS_MS: Readonly<Record<ArchiveDelay, number | null>> = {
  '12h': 12 * HOUR_MS,
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  never: null
}

// Onglet archivé, avec de quoi le rouvrir tel qu'il était.
interface StoredTab {
  id: ArchivedTabId
  history: SavedHistory
  favicon: string | null
  archivedAt: number
}

// Du plus récemment archivé au plus ancien.
let archived: StoredTab[] = []
// Compteur global : un identifiant n'est jamais réutilisé.
let nextArchivedTabId = 1

// Délai d'archivage choisi dans les paramètres, en millisecondes ; null : jamais.
export function archiveDelayMs(): number | null {
  return ARCHIVE_DELAYS_MS[getSettings().archiveDelay]
}

// Page affichée par l'onglet au moment de son archivage.
function currentEntry(history: SavedHistory): { url: string; title: string } {
  return history.entries[history.index] ?? { url: '', title: '' }
}

function toState({ id, history, favicon, archivedAt }: StoredTab): ArchivedTab {
  const { url, title } = currentEntry(history)
  return { id, title: title || url, url, favicon, archivedAt }
}

export function getArchivedTabs(): ArchivedTab[] {
  return archived.map(toState)
}

// Enregistre la liste et prévient les interfaces de toutes les fenêtres.
function commit(next: StoredTab[]): void {
  archived = next.slice(0, MAX_ARCHIVED_TABS)
  writeSettings(ARCHIVE_FILE, {
    version: ARCHIVE_VERSION,
    tabs: archived.map(({ history, favicon, archivedAt }) => ({ history, favicon, archivedAt }))
  })
  const state = getArchivedTabs()
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.archiveStateChanged, state)
  }
}

// Range des onglets fermés par leur gestionnaire, en tête de la liste. Une
// page déjà archivée n'y reste qu'une fois : sa version la plus récente.
export function archiveTabs(
  tabs: readonly { history: SavedHistory; favicon: string | null }[]
): void {
  if (tabs.length === 0) return
  const archivedAt = Date.now()
  const added = tabs.map(({ history, favicon }) => ({
    id: nextArchivedTabId++,
    history,
    favicon,
    archivedAt
  }))
  const urls = new Set(added.map(({ history }) => currentEntry(history).url))
  commit([...added, ...archived.filter(({ history }) => !urls.has(currentEntry(history).url))])
}

// Retire un onglet de la liste pour le rouvrir ; null s'il n'y est plus.
export function takeArchivedTab(
  id: ArchivedTabId
): { history: SavedHistory; favicon: string | null } | null {
  const tab = archived.find((other) => other.id === id)
  if (!tab) return null
  commit(archived.filter((other) => other !== tab))
  return { history: tab.history, favicon: tab.favicon }
}

// Le fichier vient du disque : un onglet invalide est ignoré, les autres sont gardés.
function loadArchive(): StoredTab[] {
  const data = readSettings(ARCHIVE_FILE)
  const list = data?.['version'] === ARCHIVE_VERSION ? data['tabs'] : null
  if (!Array.isArray(list)) return []
  return list.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const { history, favicon, archivedAt } = item as Record<string, unknown>
    const savedHistory = parseHistory(history)
    if (!savedHistory || typeof archivedAt !== 'number' || !Number.isFinite(archivedAt)) return []
    return [
      {
        id: nextArchivedTabId++,
        history: savedHistory,
        favicon: typeof favicon === 'string' && isFaviconUrl(favicon) ? favicon : null,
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
