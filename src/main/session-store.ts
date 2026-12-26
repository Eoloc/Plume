// Restauration de session : les onglets ouverts de chaque espace (avec leur
// historique de navigation), leur ordre, l'onglet actif, les vues partagées,
// l'espace affiché, le dernier espace affiché de chaque profil et Plume Mail
// (s'il est affiché) sont enregistrés dans le fichier
// session.json du dossier de données de Plume (%APPDATA%\Plume sous Windows),
// puis rouverts au démarrage suivant, si le réglage « Restaurer la session »
// est activé (src/main/index.ts). Les onglets épinglés, eux, sont toujours
// rouverts : sans restauration, sur leur page d'origine.
//
// Le fichier est réécrit peu après chaque changement des onglets, et une
// dernière fois à la fermeture de la fenêtre : même après un plantage, la
// session perdue se limite à la dernière seconde.
//
// Onglets inactifs (PLU-93, src/shared/tab-sleep.ts) : la session garde aussi
// l'horloge d'usage (src/main/usage-clock.ts), le dernier affichage de chaque
// onglet et sa mise en veille sur cette horloge, et son dernier affichage en
// heure réelle. Au démarrage, l'horloge reprend où elle en était : le temps
// passé Plume fermé ne compte pas. Une session d'avant PLU-93 (lastActiveAt
// en heure réelle, sans horloge) est convertie sans rien mettre en veille ni
// ranger : chaque onglet compte comme vu à l'instant.
//
// Volume des onglets (PLU-96) : chaque onglet garde le sien ; une session
// d'avant n'en a pas, ses onglets reviennent à 100 %.
//
// Favori d'un onglet (PLU-111) : l'adresse du favori depuis lequel il a été
// ouvert, pour qu'un clic sur ce favori y revienne même après un redémarrage.
//
// Note à côté de la page (PLU-134) : son identifiant, son côté et sa part. Son
// texte est dans le dossier de Notes.

import { app, type BrowserWindow } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFaviconUrl, isWebUrl } from '../shared/address'
import { clampSplitRatio } from '../shared/layout'
import { isMailUrl, isTabUrl } from '../shared/mail'
import { withoutMailTabs } from '../shared/app-panel'
import { isAppId, type AppId } from '../shared/apps'
import type { ProfileId, SpaceId } from '../shared/spaces'
import { parseVolume } from '../shared/tab-audio'
import { parseSideNote, type SideNote } from '../shared/side-note'
import { parseTabTimes } from '../shared/tab-sleep'
import { getSpace, getSpaces, isProfileId, isSpaceId } from './spaces'
import type { TabManager } from './tabs'
import { startUsageClock } from './usage-clock'

// Version du format du fichier. La version 1, d'avant les espaces, n'avait
// que les onglets d'une fenêtre : ils reviennent dans le premier espace. Un
// fichier d'un autre format est ignoré.
const SESSION_VERSION = 2
// Délai entre un changement et son enregistrement. Une page déclenche souvent
// plusieurs changements d'affilée (navigation, titre, icône) : ils sont
// enregistrés en une seule écriture.
const SAVE_DELAY_MS = 1000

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

export interface SavedSession {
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
  // Horloge d'usage (PLU-93), en millisecondes. Absente des sessions
  // enregistrées avant.
  usageClock: number
}

function sessionPath(): string {
  return join(app.getPath('userData'), 'session.json')
}

// Lit la session enregistrée ; null s'il n'y en a pas ou si le fichier est illisible.
export function loadSession(): SavedSession | null {
  try {
    return parseSession(JSON.parse(readFileSync(sessionPath(), 'utf8')))
  } catch {
    return null
  }
}

// Ne garde d'une session que les onglets épinglés de chaque espace, chacun
// sur sa page d'origine (titre et icône enregistrés en attendant qu'elle se
// charge), sans vue partagée ni application. L'espace affiché reste le même.
export function pinnedTabsOnly(session: SavedSession): SavedSession {
  const spaces = session.spaces.flatMap(({ spaceId, tabs }) => {
    const pinned = tabs.flatMap((tab) => {
      const { history, pinnedUrl } = tab
      if (pinnedUrl === null) return []
      const title = history?.entries.find(({ url }) => url === pinnedUrl)?.title ?? ''
      const pinnedHistory = { entries: [{ url: pinnedUrl, title }], index: 0 }
      return [{ ...tab, history: pinnedHistory }]
    })
    return pinned.length > 0 ? [{ spaceId, tabs: pinned, activeIndex: 0, splits: [] }] : []
  })
  return { ...session, spaces, shownApp: null }
}

// Enregistre la session des onglets d'une fenêtre à chaque changement.
export function watchSession(window: BrowserWindow, tabs: TabManager): void {
  let timer: NodeJS.Timeout | null = null
  // Contenu du dernier enregistrement : rien n'est réécrit s'il n'a pas changé.
  let lastSaved: string | null = null

  const save = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    // Une fois la fenêtre détruite, ses onglets sont fermés : il n'y a plus
    // rien à lire, le dernier enregistrement a été fait à sa fermeture.
    if (window.isDestroyed()) return
    const content = JSON.stringify({ version: SESSION_VERSION, ...tabs.getSession() })
    if (content === lastSaved) return
    writeSession(content)
    lastSaved = content
  }

  tabs.onStateChange(() => {
    timer ??= setTimeout(save, SAVE_DELAY_MS)
  })
  // « close » arrive avant la destruction de la fenêtre : les pages sont
  // encore là, on peut lire leur historique.
  window.on('close', save)
}

// L'écriture est synchrone : le fichier ne fait que quelques kilo-octets, et
// une écriture qui se terminerait après la fermeture de la fenêtre serait
// perdue. On écrit d'abord un fichier temporaire, puis on le renomme : en cas
// de plantage en pleine écriture, l'ancien fichier reste intact.
function writeSession(content: string): void {
  const path = sessionPath()
  const temporaryPath = `${path}.tmp`
  try {
    writeFileSync(temporaryPath, content, 'utf8')
    renameSync(temporaryPath, path)
  } catch (error) {
    console.error("Plume : impossible d'enregistrer la session", error)
  }
}

// Le fichier vient du disque : on vérifie chaque valeur avant de s'en servir.
// Les onglets d'un espace qui n'existe plus sont ignorés ; l'espace affiché,
// s'il n'existe plus, est remplacé par le premier. L'horloge d'usage démarre
// à la valeur enregistrée (à zéro pour une session d'avant PLU-93).
function parseSession(data: unknown): SavedSession | null {
  if (!isRecord(data)) return null
  const firstSpaceId = getSpaces()[0]?.id ?? 1
  const usage = isIndex(data['usageClock']) ? data['usageClock'] : null
  startUsageClock(usage ?? 0)
  if (data['version'] === 1) {
    const tabs = parseTabs(data, null)
    return {
      spaces: tabs ? [{ spaceId: firstSpaceId, ...tabs }] : [],
      activeSpaceId: firstSpaceId,
      activeSpaceByProfile: [],
      shownApp: null,
      usageClock: 0
    }
  }
  if (data['version'] !== SESSION_VERSION || !Array.isArray(data['spaces'])) return null
  const ids = new Set<SpaceId>()
  const spaces = data['spaces'].flatMap((saved: unknown) => {
    if (!isRecord(saved)) return []
    const { spaceId } = saved
    if (!isSpaceId(spaceId) || ids.has(spaceId) || !getSpace(spaceId)) return []
    const tabs = parseTabs(saved, usage)
    if (!tabs) return []
    ids.add(spaceId)
    return [{ spaceId, ...tabs }]
  })
  const { activeSpaceId } = data
  return {
    spaces,
    activeSpaceId:
      isSpaceId(activeSpaceId) && getSpace(activeSpaceId) ? activeSpaceId : firstSpaceId,
    activeSpaceByProfile: parseActiveSpaces(data['activeSpaceByProfile']),
    shownApp: parseShownApp(data),
    usageClock: usage ?? 0
  }
}

function parseShownApp(data: Record<string, unknown>): AppId | null {
  const { shownApp } = data
  if (isAppId(shownApp)) return shownApp
  return data['isMailShown'] === true ? 'mail' : null
}

// Dernier espace affiché de chaque profil ; un espace qui n'est plus dans ce
// profil est ignoré.
function parseActiveSpaces(data: unknown): SavedSession['activeSpaceByProfile'] {
  if (!Array.isArray(data)) return []
  return data.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return []
    const { profileId, spaceId } = entry
    if (!isProfileId(profileId) || !isSpaceId(spaceId)) return []
    return getSpace(spaceId)?.profileId === profileId ? [{ profileId, spaceId }] : []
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
