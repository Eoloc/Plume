// Contenu de session.json (src/main/session-store.ts) : ce qu'on y enregistre,
// et sa relecture au démarrage. Ce module ne fait que des calculs, sans rien
// d'Electron : il se teste seul (session-format.test.ts, npm test).
//
// Version 3 (PLU-137) : une liste de fenêtres, de la dernière utilisée à la
// plus ancienne, chacune avec ses onglets et sa place à l'écran :
//   { "version": 3,
//     "windows": [{ "spaces": [{ "spaceId": 1, "tabs": […], "activeIndex": 0, "splits": [] }],
//                   "activeSpaceId": 1, "activeSpaceByProfile": [], "shownApp": null,
//                   "placement": { "version": 1, "bounds": {…}, … } }],
//     "usageClock": 123456 }
// Version 2 : les mêmes onglets, d'une seule fenêtre, à la racine du fichier ;
// sa place n'était que dans window-state.json. Version 1, d'avant les espaces :
// une seule liste d'onglets, qui reviennent dans le premier espace. Un fichier
// d'un autre format est ignoré.

import { isFaviconUrl, isWebUrl } from '../shared/address.ts'
import { withoutMailTabs } from '../shared/app-panel.ts'
import { isAppId, type AppId } from '../shared/apps.ts'
import { clampSplitRatio } from '../shared/layout.ts'
import { parseSideNote, type SideNote } from '../shared/side-note.ts'
import type { ProfileId, SpaceId } from '../shared/spaces.ts'
import { parseVolume } from '../shared/tab-audio.ts'
import { parseTabTimes } from '../shared/tab-sleep.ts'
import { isMailUrl, isTabUrl } from '../shared/tab-url.ts'
import { isProfileId, isSpaceId } from './spaces-file.ts'
import { parseWindowState, serializeWindowState, type SavedWindowState } from './window-bounds.ts'

export const SESSION_VERSION = 3

// Une page de l'historique d'un onglet. L'état interne de la page (position de
// défilement, contenu des formulaires) n'est volontairement pas enregistré :
// il pourrait contenir des informations saisies par l'utilisateur.
export interface SavedEntry {
  url: string
  title: string
}

// Historique d'un onglet : ses pages, de la plus ancienne à la plus récente,
// et la position de la page affichée.
export interface SavedHistory {
  entries: SavedEntry[]
  index: number
}

export interface SavedTab {
  // null pour un onglet vide (aucune page ouverte).
  history: SavedHistory | null
  favicon: string | null
  // Page d'origine d'un onglet épinglé, null pour un onglet qui ne l'est pas.
  pinnedUrl: string | null
  // Adresse du favori depuis lequel l'onglet a été ouvert, null sinon.
  bookmarkUrl: string | null
  // Dernière fois que l'onglet a été affiché, sur l'horloge d'usage : de là
  // part le délai de mise en veille (PLU-93).
  lastActiveAt: number
  // Mise en veille de l'onglet, sur l'horloge d'usage : de là part le délai
  // de rangement. null pour un onglet qui n'est pas en veille.
  asleepAt: number | null
  // Dernière fois que l'onglet a été affiché, en heure réelle (Date.now()) :
  // pour l'infobulle d'un onglet en veille.
  lastSeenAt: number
  // Volume de l'onglet, de 0 à 1 (PLU-96). Le son coupé, lui, n'est pas
  // enregistré (PLU-77).
  volume: number
  // Note posée à côté de la page (PLU-134), null sinon ; absente des sessions
  // enregistrées avant.
  sideNote: SideNote | null
}

// Vue partagée : la position de ses deux onglets dans la liste (gauche, puis
// droite) et la part de la largeur donnée à celui de gauche.
export interface SavedSplit {
  tabs: [number, number]
  ratio: number
}

// Onglets d'un espace.
export interface SavedTabs {
  // Onglets dans l'ordre d'affichage.
  tabs: SavedTab[]
  // Position de l'onglet actif dans la liste.
  activeIndex: number
  splits: SavedSplit[]
}

export interface SavedSpaceTabs extends SavedTabs {
  spaceId: SpaceId
}

// Onglets d'une fenêtre, et ce qu'elle affiche.
export interface SavedWindowTabs {
  // Onglets de chaque espace qui en a.
  spaces: SavedSpaceTabs[]
  // Espace affiché dans la fenêtre.
  activeSpaceId: SpaceId
  // Dernier espace affiché de chaque profil : revenir au profil le rouvre.
  // Absent des sessions enregistrées avant les profils (PLU-45).
  activeSpaceByProfile: { profileId: ProfileId; spaceId: SpaceId }[]
  // Application affichée (Plume Mail, PLU-82 ; Notes, PLU-131) : elle se
  // rouvre affichée. Les sessions d'avant Notes n'ont que isMailShown.
  shownApp: AppId | null
}

export interface SavedWindow extends SavedWindowTabs {
  // Taille et place à l'écran ; null si elles ne sont pas connues (session
  // d'avant PLU-137) : c'est alors window-state.json qui les donne.
  placement: SavedWindowState | null
}

export interface SavedSession {
  // De la dernière fenêtre utilisée à la plus ancienne ; au moins une.
  windows: SavedWindow[]
  // Horloge d'usage (PLU-93), en millisecondes ; 0 pour une session d'avant.
  usageClock: number
}

// Ce qu'il faut savoir des espaces pour relire leurs onglets : dans l'ordre de
// la barre (src/main/spaces.ts), au moins un.
export type KnownSpaces = readonly { id: SpaceId; profileId: ProfileId }[]

function profileOf(id: SpaceId, known: KnownSpaces): ProfileId | null {
  return known.find((space) => space.id === id)?.profileId ?? null
}

// Contenu du fichier pour une session.
export function serializeSession({ windows, usageClock }: SavedSession): string {
  return JSON.stringify({
    version: SESSION_VERSION,
    windows: windows.map((window) => ({
      ...window,
      placement: window.placement && serializeWindowState(window.placement)
    })),
    usageClock
  })
}

// Sans « Restaurer la session » : ne reviennent que les onglets épinglés, dans
// une seule fenêtre, celle qui a servi en dernier. Ceux des autres fenêtres
// l'y rejoignent, après les siens.
export function pinnedWindow({ windows }: SavedSession): SavedWindow | null {
  const [first] = windows
  if (!first) return null
  const spaces: SavedSpaceTabs[] = []
  for (const { spaceId, tabs } of windows.flatMap((window) => window.spaces)) {
    const pinned = pinnedTabs(tabs)
    if (pinned.length === 0) continue
    const known = spaces.find((space) => space.spaceId === spaceId)
    if (known) known.tabs.push(...pinned)
    else spaces.push({ spaceId, tabs: pinned, activeIndex: 0, splits: [] })
  }
  return { ...first, spaces, shownApp: null }
}

// Les onglets épinglés, chacun sur sa page d'origine (titre et icône
// enregistrés en attendant qu'elle se charge).
function pinnedTabs(tabs: readonly SavedTab[]): SavedTab[] {
  return tabs.flatMap((tab) => {
    const { history, pinnedUrl } = tab
    if (pinnedUrl === null) return []
    const title = history?.entries.find(({ url }) => url === pinnedUrl)?.title ?? ''
    return [{ ...tab, history: { entries: [{ url: pinnedUrl, title }], index: 0 } }]
  })
}

// Le fichier vient du disque : on vérifie chaque valeur avant de s'en servir.
// null s'il n'est pas d'un format connu, ou s'il n'a aucune fenêtre valable.
// Une fenêtre sans onglet ne revient que si aucune n'en a.
export function parseSession(data: unknown, known: KnownSpaces): SavedSession | null {
  if (!isRecord(data)) return null
  const usage = isIndex(data['usageClock']) ? data['usageClock'] : null
  if (data['version'] === 1) {
    const spaceId = firstSpaceOf(known)
    const tabs = parseTabs(data, null)
    const window: SavedWindow = {
      spaces: tabs ? [{ spaceId, ...tabs }] : [],
      activeSpaceId: spaceId,
      activeSpaceByProfile: [],
      shownApp: null,
      placement: null
    }
    return { windows: [window], usageClock: 0 }
  }
  let windows: SavedWindow[]
  if (data['version'] === 2) windows = parseWindow(data, usage, known)
  else if (data['version'] === SESSION_VERSION && Array.isArray(data['windows'])) {
    windows = data['windows'].flatMap((window: unknown) => parseWindow(window, usage, known))
  } else return null
  const filled = windows.filter(({ spaces }) => spaces.length > 0)
  windows = filled.length > 0 ? filled : windows.slice(0, 1)
  return windows.length > 0 ? { windows, usageClock: usage ?? 0 } : null
}

function firstSpaceOf(known: KnownSpaces): SpaceId {
  return known[0]?.id ?? 1
}

// Une fenêtre (liste vide si elle est invalide). Les onglets d'un espace qui
// n'existe plus sont ignorés ; l'espace affiché, s'il n'existe plus, est
// remplacé par le premier.
function parseWindow(data: unknown, usage: number | null, known: KnownSpaces): SavedWindow[] {
  if (!isRecord(data) || !Array.isArray(data['spaces'])) return []
  const exists = (id: unknown): id is SpaceId => isSpaceId(id) && profileOf(id, known) !== null
  const ids = new Set<SpaceId>()
  const spaces = data['spaces'].flatMap((saved: unknown) => {
    if (!isRecord(saved)) return []
    const { spaceId } = saved
    if (!exists(spaceId) || ids.has(spaceId)) return []
    const tabs = parseTabs(saved, usage)
    if (!tabs) return []
    ids.add(spaceId)
    return [{ spaceId, ...tabs }]
  })
  const { activeSpaceId } = data
  return [
    {
      spaces,
      activeSpaceId: exists(activeSpaceId) ? activeSpaceId : firstSpaceOf(known),
      activeSpaceByProfile: parseActiveSpaces(data['activeSpaceByProfile'], known),
      shownApp: parseShownApp(data),
      placement: parseWindowState(data['placement'])
    }
  ]
}

function parseShownApp(data: Record<string, unknown>): AppId | null {
  const { shownApp } = data
  if (isAppId(shownApp)) return shownApp
  return data['isMailShown'] === true ? 'mail' : null
}

// Dernier espace affiché de chaque profil ; un espace qui n'est plus dans ce
// profil est ignoré.
function parseActiveSpaces(
  data: unknown,
  known: KnownSpaces
): SavedWindowTabs['activeSpaceByProfile'] {
  if (!Array.isArray(data)) return []
  return data.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return []
    const { profileId, spaceId } = entry
    if (!isProfileId(profileId) || !isSpaceId(spaceId)) return []
    return profileOf(spaceId, known) === profileId ? [{ profileId, spaceId }] : []
  })
}

// Onglets d'un espace ; null s'il n'a aucun onglet valide. Un onglet invalide
// est ignoré, les autres sont rouverts. L'onglet Plume Mail des sessions
// d'avant PLU-82 aussi : Plume Mail n'est plus un onglet. usage : l'horloge
// d'usage enregistrée, null pour une session d'avant PLU-93.
function parseTabs(data: Record<string, unknown>, usage: number | null): SavedTabs | null {
  const tabs = parseAllTabs(data, usage)
  return tabs && withoutMailTabs(tabs, isMailUrl)
}

function parseAllTabs(data: Record<string, unknown>, usage: number | null): SavedTabs | null {
  const { tabs, activeIndex } = data
  if (!Array.isArray(tabs) || !isIndex(activeIndex)) return null
  const parsedTabs = tabs.map((tab: unknown) => parseTab(tab, usage))
  const savedTabs = parsedTabs.filter((tab) => tab !== null)
  if (savedTabs.length === 0) return null
  // Position de chaque onglet du fichier dans la liste gardée ; null pour un
  // onglet ignoré.
  let kept = 0
  const positions = parsedTabs.map((tab) => (tab === null ? null : kept++))
  return {
    tabs: savedTabs,
    activeIndex: Math.min(activeIndex, savedTabs.length - 1),
    splits: parseSplits(data['splits'], positions, savedTabs)
  }
}

// splits est absent des sessions enregistrées avant la vue partagée. Une vue
// partagée est ignorée si l'un de ses onglets l'est, est vide ou fait déjà
// partie d'une autre vue partagée.
function parseSplits(
  data: unknown,
  positions: readonly (number | null)[],
  tabs: readonly SavedTab[]
): SavedSplit[] {
  if (!Array.isArray(data)) return []
  const used = new Set<number>()
  // Position dans la liste gardée d'un onglet qui affiche une page, sinon null.
  const position = (index: unknown): number | null => {
    const kept = isIndex(index) ? (positions[index] ?? null) : null
    return kept !== null && tabs[kept]?.history && !used.has(kept) ? kept : null
  }
  return data.flatMap((split: unknown) => {
    if (!isRecord(split)) return []
    const { tabs: pair, ratio } = split
    if (!Array.isArray(pair) || pair.length !== 2) return []
    if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return []
    const left = position(pair[0])
    const right = position(pair[1])
    if (left === null || right === null || left === right) return []
    used.add(left)
    used.add(right)
    return [{ tabs: [left, right], ratio: clampSplitRatio(ratio) }]
  })
}

// pinnedUrl est absent des sessions enregistrées avant les onglets épinglés :
// ces onglets ne sont pas épinglés. Seul un onglet avec une page (web, ou
// Plume Mail) s'épingle.
// Instants du dernier affichage et de la mise en veille : voir parseTabTimes
// (src/shared/tab-sleep.ts). Le volume est absent des sessions enregistrées
// avant PLU-96 : ces onglets sont à 100 %, comme ceux dont le volume est
// invalide (parseVolume). De même pour le favori, d'avant PLU-111 : aucun.
function parseTab(data: unknown, usage: number | null): SavedTab | null {
  if (!isRecord(data)) return null
  const { history, favicon, pinnedUrl = null } = data
  if (favicon !== null && !(typeof favicon === 'string' && isFaviconUrl(favicon))) return null
  if (pinnedUrl !== null && !(typeof pinnedUrl === 'string' && isTabUrl(pinnedUrl))) return null
  const times = parseTabTimes(data, usage, Date.now())
  const volume = parseVolume(data['volume'])
  if (history === null) {
    return {
      history: null,
      favicon: null,
      pinnedUrl: null,
      bookmarkUrl: null,
      ...times,
      volume,
      sideNote: null
    }
  }
  const savedHistory = parseHistory(history)
  if (!savedHistory) return null
  const bookmarkUrl = parseBookmarkUrl(data['bookmarkUrl'])
  const sideNote = parseSideNote(data['sideNote'])
  return { history: savedHistory, favicon, pinnedUrl, bookmarkUrl, ...times, volume, sideNote }
}

// Adresse du favori d'un onglet lue sur le disque (session, onglets
// archivés) ; null si elle est absente ou invalide.
export function parseBookmarkUrl(data: unknown): string | null {
  return typeof data === 'string' && isWebUrl(data) ? data : null
}

// Historique d'un onglet lu sur le disque (session, onglets archivés), null
// s'il est invalide.
export function parseHistory(data: unknown): SavedHistory | null {
  if (!isRecord(data)) return null
  const { entries, index } = data
  if (!Array.isArray(entries) || !entries.every(isEntry)) return null
  if (!isIndex(index) || index >= entries.length) return null
  return { entries: entries.map(({ url, title }) => ({ url, title })), index }
}

// Seules les pages web (http, https) et Plume Mail (plume://mail) sont rouvertes.
function isEntry(data: unknown): data is SavedEntry {
  return (
    isRecord(data) &&
    typeof data['url'] === 'string' &&
    isTabUrl(data['url']) &&
    typeof data['title'] === 'string'
  )
}

function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data)
}

function isIndex(data: unknown): data is number {
  return Number.isSafeInteger(data) && (data as number) >= 0
}
