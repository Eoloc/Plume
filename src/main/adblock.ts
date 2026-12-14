// Bloqueur de publicités et de traqueurs intégré (src/shared/adblock.ts),
// actif par défaut, dans toutes les sessions : celles des profils et des
// fenêtres privées (src/main/web-session.ts).
//
// Le moteur de filtrage est celui de Ghostery (@ghostery/adblocker), qui lit
// les listes au format Adblock Plus / uBlock Origin. Les listes et les
// moteurs sont gérés par src/main/adblock-lists.ts ; ce module les branche
// sur les pages :
// - chaque requête d'une page (script, image, cadre…) passe par le moteur du
//   niveau de son site ; une publicité ou un traqueur est annulé (ou remplacé
//   par un script neutre) et compté pour la page ;
// - un script ajouté aux pages (fourni par Ghostery) demande les règles
//   cosmétiques de la page : le main y injecte une feuille de style qui
//   masque les emplacements vides ;
// - un autre script (src/preload/adblock-page.ts) reçoit, au tout début de
//   chaque document (onglet et iframes), les petits scripts des listes
//   (scriptlets : publicités de YouTube, bandeaux de cookies…), et les
//   exécute avant ceux de la page. Ce qu'ils retirent compte parmi les
//   publicités bloquées.
//
// Une extension de blocage (uBlock Origin Lite…, src/main/extensions.ts)
// active dans un profil le remplace : le bloqueur intégré se retire alors des
// pages de ce profil. Les deux filtreraient sinon les mêmes requêtes, et le
// filtrage d'Electron (session.webRequest) passe avant celui des extensions.
//
// Le niveau global fait partie des réglages (Settings.adblockLevel). Les
// niveaux par site et les listes cochées de chaque niveau sont enregistrés
// dans adblock.json (dossier de données de Plume, %APPDATA%\Plume sous Windows) :
//   { "version": 1,
//     "lists": { "standard": ["easylist", …], "strict": ["easylist", …] },
//     "sites": { "exemple.fr": "off" } }
// Comme les autres réglages, ils valent pour toutes les fenêtres, privées comprises.

import { join } from 'node:path'
import { BrowserWindow, ipcMain, webContents as allWebContents } from 'electron'
import { Request, type FiltersEngine, type NetworkFilter } from '@ghostery/adblocker'
import {
  ADBLOCK_PAGE_CHANNELS,
  adblockSiteOf,
  BLOCKING_LEVELS,
  defaultLevelLists,
  FILTER_LIST_IDS,
  findSiteLevel,
  isAdblockLevel,
  isAdblockSite,
  NO_BLOCKED,
  type AdblockLevel,
  type AdblockState,
  type BlockedCounts,
  type BlockingLevel,
  type FilterListId
} from '../shared/adblock'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  adblockListsStatus,
  rebuildAdblockEngines,
  startAdblockLists,
  updateAdblockLists,
  type LoadedEngines
} from './adblock-lists'
import { isInterface, sendToInterfaces, windowFromEvent } from './ipc-guard'
import { countMonthlyBlocked, setupAdblockStats } from './adblock-stats'
import { getSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { getTabManager } from './tabs'

const ADBLOCK_FILE = 'adblock.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const ADBLOCK_VERSION = 1

// Canaux du script de Ghostery ajouté aux pages (règles cosmétiques).
const COSMETIC_CHANNEL = '@ghostery/adblocker/inject-cosmetic-filters'
const MUTATION_OBSERVER_CHANNEL = '@ghostery/adblocker/is-mutation-observer-enabled'
// Limites des informations envoyées par ce script (classes, identifiants et
// liens présents dans la page) : au-delà, elles sont ignorées.
const MAX_FEATURES = 10_000
const MAX_FEATURE_LENGTH = 1024

// Attente avant d'annuler une requête déjà bloquée sur la même page.
const REPEAT_DELAY_MS = 250

// Adresses retenues par page, au plus : au-delà, les éléments ne sont plus comptés.
const MAX_COUNTED_URLS = 10_000
// Interventions des scriptlets comptées par page, au plus : la page peut en
// signaler elle-même (elle voit le canal qu'ils utilisent).
const MAX_COUNTED_SCRIPTLETS = 100

// Délai entre deux mises à jour du compteur dans la barre : une page en
// bloque parfois des dizaines par seconde pendant son chargement.
const COUNTER_DELAY_MS = 200

let lists: Record<BlockingLevel, FilterListId[]> = {
  standard: defaultLevelLists('standard'),
  strict: defaultLevelLists('strict')
}
// Niveau particulier de chaque site.
let sites = new Map<string, AdblockLevel>()
// Moteurs prêts, null tant que les listes ne le sont pas (premier lancement).
let loaded: LoadedEngines | null = null
// Éléments bloqués sur chaque page, par identifiant de page (webContents.id),
// et leurs adresses : une page qui redemande sans fin une adresse bloquée
// (certains scripts de publicité le font des milliers de fois par seconde)
// ne la voit comptée qu'une fois. scriptlets : interventions des scriptlets.
interface PageBlocked {
  counts: BlockedCounts
  urls: Set<string>
  scriptlets: number
}
const pageCounts = new Map<number, PageBlocked>()
const watchedPages = new Set<number>()
// Sessions de pages où une extension de blocage remplace le bloqueur
// intégré, avec le nom de l'extension.
const replacedSessions = new WeakMap<Electron.Session, string>()
// Pages dont le compteur a changé depuis le dernier envoi à la barre.
const changedPages = new Set<Electron.WebContents>()
let counterTimer: NodeJS.Timeout | null = null

// Listes d'un niveau, dans l'ordre du catalogue et sans doublon. Le fichier
// vient du disque : une liste inconnue est ignorée.
function readLists(value: unknown, level: BlockingLevel): FilterListId[] {
  if (!Array.isArray(value)) return defaultLevelLists(level)
  return FILTER_LIST_IDS.filter((id) => value.includes(id))
}

function loadFile(): void {
  const data = readSettings(ADBLOCK_FILE)
  if (data?.['version'] !== ADBLOCK_VERSION) return
  const savedLists = data['lists'] as Record<string, unknown> | undefined
  lists = {
    standard: readLists(savedLists?.['standard'], 'standard'),
    strict: readLists(savedLists?.['strict'], 'strict')
  }
  const savedSites = data['sites']
  if (typeof savedSites !== 'object' || savedSites === null) return
  sites = new Map(
    Object.entries(savedSites).filter(
      (entry): entry is [string, AdblockLevel] =>
        isAdblockSite(entry[0]) && isAdblockLevel(entry[1])
    )
  )
}

function saveFile(): void {
  writeSettings(
    ADBLOCK_FILE,
    { version: ADBLOCK_VERSION, lists, sites: Object.fromEntries(sites) },
    true
  )
}

export function getAdblockState(): AdblockState {
  return {
    lists,
    sites: [...sites]
      .map(([site, level]) => ({ site, level }))
      .sort((a, b) => a.site.localeCompare(b.site)),
    ...adblockListsStatus()
  }
}

// Envoie l'état du bloqueur aux interfaces, et l'état des onglets (indicateur
// de l'adresse), qui en dépend.
function notifyState(): void {
  const state = getAdblockState()
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.adblockStateChanged, state)
  }
  refreshAdblockPages()
}

// Le niveau d'un site ou le niveau global a changé : la barre met à jour
// l'indicateur de chaque onglet.
export function refreshAdblockPages(): void {
  for (const window of BrowserWindow.getAllWindows()) getTabManager(window)?.refreshAdblock()
}

// Niveau du bloqueur pour une page : celui de son site, sinon le niveau
// global. null pour une page qui n'est pas un site web (fichier local, page interne).
export function adblockLevelOf(url: string): AdblockLevel | null {
  const site = adblockSiteOf(url)
  if (site === null) return null
  return findSiteLevel(sites, site) ?? getSettings().adblockLevel
}

// Niveau particulier d'un site, null s'il suit le niveau global.
export function siteAdblockLevel(site: string): AdblockLevel | null {
  return findSiteLevel(sites, site)
}

// Vrai si le bloqueur est désactivé pour le site de la page alors qu'il est
// actif ailleurs : l'adresse le signale.
export function isAdblockPaused(url: string): boolean {
  return getSettings().adblockLevel !== 'off' && adblockLevelOf(url) === 'off'
}

// Éléments bloqués sur une page depuis son chargement.
export function blockedCounts(page: Electron.WebContents): BlockedCounts {
  return pageCounts.get(page.id)?.counts ?? NO_BLOCKED
}

// Vrai si une extension de blocage remplace le bloqueur intégré dans cette
// session : il n'y bloque rien et l'adresse ne montre pas son compteur.
export function isAdblockReplaced(webSession: Electron.Session): boolean {
  return replacedSessions.has(webSession)
}

// Moteur à utiliser pour une page, null si rien n'y est bloqué.
function engineFor(page: Electron.WebContents, url = page.getURL()): FiltersEngine | null {
  if (replacedSessions.has(page.session)) return null
  const level = adblockLevelOf(url)
  return level === null || level === 'off' ? null : (loaded?.engines[level] ?? null)
}

// Page web d'où vient une requête ; null pour une interface de Plume ou une
// requête sans page (téléchargement des listes, service worker…).
function pageOf(webContentsId: number | undefined): Electron.WebContents | null {
  if (webContentsId === undefined) return null
  const page = allWebContents.fromId(webContentsId)
  return page && !page.isDestroyed() && !isInterface(page) ? page : null
}

function makeRequest(
  details: Electron.OnBeforeRequestListenerDetails | Electron.OnHeadersReceivedListenerDetails,
  page: Electron.WebContents,
  engine: FiltersEngine
): Request {
  const request = Request.fromRawDetails({
    requestId: String(details.id),
    tabId: page.id,
    url: details.url,
    // Le site qui fait la requête, pour distinguer les tiers ; à défaut,
    // celui de la page.
    sourceUrl: details.referrer || page.getURL(),
    type: details.resourceType
  })
  if (engine.config.guessRequestTypeFromUrl && request.type === 'other') {
    request.guessTypeOfRequest()
  }
  return request
}

// Vrai si la requête vise un traqueur connu des listes du bloqueur
// (catégorie « Traqueurs » : EasyPrivacy, uBlock – Privacy, Peter Lowe),
// quel que soit le niveau choisi pour les sites. Plume Mail s'en sert pour
// ne jamais charger les pixels espions des messages (PLU-66), qu'aucune
// page web ne compte. sourceUrl : le site d'où la requête est censée partir
// (les règles « $third-party » en dépendent). Faux tant que les listes ne
// sont pas prêtes.
export function isTrackerRequest(
  details: Electron.OnBeforeRequestListenerDetails,
  sourceUrl: string
): boolean {
  const engine = loaded?.engines.strict ?? loaded?.engines.standard
  if (!engine) return false
  const request = Request.fromRawDetails({
    url: details.url,
    sourceUrl,
    type: details.resourceType
  })
  if (request.type === 'other') request.guessTypeOfRequest()
  const { match, filter } = engine.match(request)
  return (
    match && filter !== undefined && loaded?.categories.get(filter.getId() >>> 0) === 'trackers'
  )
}

// Le compteur de la page a changé : la barre est prévenue, au plus toutes les 200 ms.
function scheduleCounter(page: Electron.WebContents): void {
  changedPages.add(page)
  counterTimer ??= setTimeout(() => {
    counterTimer = null
    for (const window of BrowserWindow.getAllWindows()) {
      const tabs = getTabManager(window)
      if ([...changedPages].some((changed) => tabs?.ownsPage(changed))) tabs?.refreshAdblock()
    }
    changedPages.clear()
  }, COUNTER_DELAY_MS)
}

// Ce qui a été bloqué sur une page. Le compteur repart de zéro à chaque
// nouvelle page.
function blockedOn(page: Electron.WebContents): PageBlocked {
  let blocked = pageCounts.get(page.id)
  if (!blocked) {
    blocked = { counts: { ...NO_BLOCKED }, urls: new Set(), scriptlets: 0 }
    pageCounts.set(page.id, blocked)
  }
  if (!watchedPages.has(page.id)) {
    const { id } = page
    watchedPages.add(id)
    page.on('did-navigate', () => {
      if (pageCounts.delete(id)) scheduleCounter(page)
    })
    page.once('destroyed', () => {
      pageCounts.delete(id)
      watchedPages.delete(id)
      changedPages.delete(page)
    })
  }
  return blocked
}

// Compte un élément bloqué, dans la catégorie de la liste qui l'a bloqué.
function countBlocked(
  page: Electron.WebContents,
  url: string,
  filter: NetworkFilter | undefined
): void {
  const blocked = blockedOn(page)
  if (blocked.urls.has(url) || blocked.urls.size >= MAX_COUNTED_URLS) return
  blocked.urls.add(url)
  const category = filter ? (loaded?.categories.get(filter.getId() >>> 0) ?? 'ads') : 'ads'
  blocked.counts[category] += 1
  countMonthlyBlocked(page)
  scheduleCounter(page)
}

// Compte parmi les publicités une intervention des scriptlets : le script
// des pages la signale une fois par adresse (une vidéo YouTube dont les
// publicités ont été retirées).
function countScriptlet(page: Electron.WebContents): void {
  const blocked = blockedOn(page)
  if (blocked.scriptlets >= MAX_COUNTED_SCRIPTLETS) return
  blocked.scriptlets += 1
  blocked.counts.ads += 1
  countMonthlyBlocked(page)
  scheduleCounter(page)
}

// Chaque requête d'une page passe ici avant de partir. La page elle-même
// (mainFrame) n'est jamais bloquée : seulement ce qu'elle charge.
function onBeforeRequest(
  details: Electron.OnBeforeRequestListenerDetails,
  callback: (response: Electron.CallbackResponse) => void
): void {
  const page = details.resourceType === 'mainFrame' ? null : pageOf(details.webContentsId)
  const engine = page ? engineFor(page) : null
  if (!page || !engine) {
    callback({})
    return
  }
  const { match, redirect, filter } = engine.match(makeRequest(details, page, engine))
  if (redirect) {
    countBlocked(page, details.url, filter)
    callback({ redirectURL: redirect.dataUrl })
  } else if (match) {
    // Adresse déjà bloquée sur cette page : la réponse attend un peu. Un
    // script qui réessaie dès l'échec (certains le font des milliers de fois
    // par seconde) est ainsi ralenti, sans rien coûter aux autres requêtes.
    if (pageCounts.get(page.id)?.urls.has(details.url)) {
      setTimeout(() => {
        callback({ cancel: true })
      }, REPEAT_DELAY_MS)
      return
    }
    countBlocked(page, details.url, filter)
    callback({ cancel: true })
  } else {
    callback({})
  }
}

// Certaines règles ajoutent une politique de sécurité (CSP) à une page ou à
// un cadre : elles interdisent par exemple les scripts d'un traqueur.
function onHeadersReceived(
  details: Electron.OnHeadersReceivedListenerDetails,
  callback: (response: Electron.HeadersReceivedResponse) => void
): void {
  const page = pageOf(details.webContentsId)
  // Pour la page elle-même, c'est sa nouvelle adresse qui compte.
  const engine = page
    ? engineFor(page, details.resourceType === 'mainFrame' ? details.url : page.getURL())
    : null
  const csp =
    page && engine ? engine.getCSPDirectives(makeRequest(details, page, engine)) : undefined
  if (csp === undefined) {
    callback({})
    return
  }
  const responseHeaders = { ...details.responseHeaders }
  const policies = [csp]
  for (const [name, values] of Object.entries(responseHeaders)) {
    if (name.toLowerCase() === 'content-security-policy') {
      policies.push(...values)
      Reflect.deleteProperty(responseHeaders, name)
    }
  }
  responseHeaders['content-security-policy'] = [policies.join(';')]
  callback({ responseHeaders })
}

// Script de Ghostery ajouté aux pages (règles cosmétiques). Il n'expose rien
// à la page : il tourne isolé, comme le script des mots de passe.
const COSMETIC_PRELOAD = require.resolve('@ghostery/adblocker-electron-preload')
// Script des scriptlets (src/preload/adblock-page.ts), isolé lui aussi.
const SCRIPTLETS_PRELOAD = join(__dirname, '../preload/adblock-page.js')

function filterRequests(webSession: Electron.Session): void {
  webSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, onBeforeRequest)
  webSession.webRequest.onHeadersReceived(
    { urls: ['<all_urls>'], types: ['mainFrame', 'subFrame'] },
    onHeadersReceived
  )
}

// Branche le bloqueur sur une session de pages : à appeler une fois par
// session (src/main/web-session.ts).
export function watchAdblock(webSession: Electron.Session): void {
  webSession.registerPreloadScript({ type: 'frame', filePath: COSMETIC_PRELOAD })
  webSession.registerPreloadScript({ type: 'frame', filePath: SCRIPTLETS_PRELOAD })
  filterRequests(webSession)
}

// Une extension de blocage devient active dans la session d'un profil
// (replacedBy : son nom), ou plus aucune ne l'est (null). Le bloqueur intégré
// cesse de filtrer les requêtes de cette session, ou reprend. Electron ne
// garde qu'un abonnement par événement : null le retire.
export function setAdblockReplacement(
  webSession: Electron.Session,
  replacedBy: string | null
): void {
  const wasReplaced = replacedSessions.has(webSession)
  if (replacedBy === null) {
    if (!wasReplaced) return
    replacedSessions.delete(webSession)
    filterRequests(webSession)
  } else {
    if (replacedSessions.get(webSession) === replacedBy) return
    replacedSessions.set(webSession, replacedBy)
    if (!wasReplaced) {
      webSession.webRequest.onBeforeRequest(null)
      webSession.webRequest.onHeadersReceived(null)
    }
  }
  refreshAdblockPages()
}

// Classes, identifiants et liens présents dans la page, envoyés par le
// script des pages pour trouver les règles qui s'y appliquent ; undefined au
// premier appel (règles du site seulement) ou si la donnée est invalide.
interface PageFeatures {
  classes: string[]
  hrefs: string[]
  ids: string[]
}

function isFeatureList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_FEATURES &&
    value.every((item) => typeof item === 'string' && item.length <= MAX_FEATURE_LENGTH)
  )
}

function readFeatures(value: unknown): PageFeatures | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { classes, hrefs, ids } = value as Record<string, unknown>
  return isFeatureList(classes) && isFeatureList(hrefs) && isFeatureList(ids)
    ? { classes, hrefs, ids }
    : undefined
}

// Page web dont le document principal a envoyé le message ; null pour une
// interface de Plume ou un sous-cadre.
function pageOfEvent(event: Electron.IpcMainInvokeEvent): Electron.WebContents | null {
  const page = event.sender
  return event.senderFrame === page.mainFrame && !isInterface(page) ? page : null
}

// Règles cosmétiques de la page : une feuille de style qui masque les
// emplacements vides. Les scripts des listes arrivent par un autre chemin
// (scriptletsFor), plus tôt. L'adresse envoyée par le script est ignorée :
// seule compte celle de la page, connue du main.
function injectCosmeticFilters(event: Electron.IpcMainInvokeEvent, features: unknown): void {
  const page = pageOfEvent(event)
  const url = page?.getURL() ?? ''
  const engine = page ? engineFor(page, url) : null
  if (!page || !engine) return
  const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
  const update = readFeatures(features)
  // Premier appel : règles générales et règles du site ; ensuite, celles
  // des éléments apparus dans la page.
  const isFirstRun = features === undefined
  if (!isFirstRun && !update) return
  const { active, styles } = engine.getCosmeticsFilters({
    url,
    hostname,
    domain,
    classes: update?.classes,
    hrefs: update?.hrefs,
    ids: update?.ids,
    getBaseRules: isFirstRun,
    getInjectionRules: false,
    // Règles « étendues » (:has-text(), :upward()…) : le moteur les décrit,
    // mais les appliquer demanderait de les évaluer dans la page à chaque
    // changement du DOM. Les sélecteurs que Chromium comprend (:has()) sont,
    // eux, dans la feuille de style.
    getExtendedRules: false,
    getRulesFromHostname: isFirstRun,
    getRulesFromDOM: !isFirstRun,
    callerContext: { frameId: event.frameId, processId: event.processId }
  })
  if (!active || styles.length === 0) return
  page.insertCSS(styles, { cssOrigin: 'user' }).catch((error: unknown) => {
    console.error('Plume : règle cosmétique non appliquée', error)
  })
}

// Domaines des cadres qui contiennent un document (le plus proche d'abord) :
// certaines règles ne valent que dans une iframe d'un site donné.
function ancestorsOf(frame: Electron.WebFrameMain): { hostname: string; domain: string }[] {
  const ancestors: { hostname: string; domain: string }[] = []
  for (let parent = frame.parent; parent; parent = parent.parent) {
    const { hostname, domain } = Request.fromRawDetails({ url: parent.url, type: 'subFrame' })
    if (hostname !== '') ancestors.push({ hostname, domain })
  }
  return ancestors
}

// Scriptlets d'un document qui commence (onglet ou iframe), demandés par le
// script des pages au tout début du document. Le niveau du bloqueur est
// celui de l'onglet, comme pour les requêtes ; les règles, celles du
// document (une vidéo YouTube intégrée reçoit celles de YouTube). Son
// adresse est celle que connaît Chromium, pas celle que dirait le script.
function scriptletsFor(event: Electron.IpcMainEvent): string[] {
  const page = event.sender
  const frame = event.senderFrame
  if (!frame || isInterface(page)) return []
  const url = frame.url
  if (!url.startsWith('https:') && !url.startsWith('http:')) return []
  const isMainFrame = frame === page.mainFrame
  const engine = engineFor(page, isMainFrame ? url : page.getURL())
  if (!engine) return []
  const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
  const { active, scripts } = engine.getCosmeticsFilters({
    url,
    hostname,
    domain,
    ancestors: isMainFrame ? undefined : ancestorsOf(frame),
    getBaseRules: false,
    getInjectionRules: true,
    getExtendedRules: false,
    getRulesFromHostname: true,
    getRulesFromDOM: false
  })
  return active ? scripts : []
}

// À appeler une seule fois au démarrage, après les réglages et avant les
// sessions des pages (setupWebSession). Les listes se préparent en
// arrière-plan, sans retarder le démarrage.
export function setupAdblock(): void {
  loadFile()
  setupAdblockStats()
  ipcMain.handle(IPC_CHANNELS.adblockGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getAdblockState()
  })
  ipcMain.handle(COSMETIC_CHANNEL, (event, _url: unknown, features: unknown) => {
    injectCosmeticFilters(event, features)
  })
  ipcMain.handle(MUTATION_OBSERVER_CHANNEL, (event) => {
    const page = pageOfEvent(event)
    const engine = page ? engineFor(page) : null
    return engine?.config.enableMutationObserver ?? false
  })
  // Message synchrone : le document attend la réponse, qu'il faut donc
  // toujours donner, même en cas d'erreur.
  ipcMain.on(ADBLOCK_PAGE_CHANNELS.scriptlets, (event) => {
    let scripts: string[] = []
    try {
      scripts = scriptletsFor(event)
    } catch (error) {
      console.error('Plume : scriptlets non préparés', error)
    }
    event.returnValue = scripts
  })
  ipcMain.on(ADBLOCK_PAGE_CHANNELS.scriptletApplied, (event) => {
    const page = event.sender
    if (!isInterface(page) && engineFor(page)) countScriptlet(page)
  })
  startAdblockLists(
    () => lists,
    (engines) => {
      loaded = engines
    },
    notifyState
  )
}

// Niveau particulier d'un site ; null : le site suit de nouveau le niveau
// global. Vrai si quelque chose a changé.
export function setSiteAdblockLevel(site: string, level: AdblockLevel | null): boolean {
  if (level === null) {
    if (!sites.delete(site)) return false
  } else {
    if (sites.get(site) === level) return false
    sites.set(site, level)
  }
  saveFile()
  notifyState()
  return true
}

// « Désactiver / Réactiver le bloqueur sur ce site ». Réactivé, le site
// reprend le niveau global ; s'il reste désactivé par le réglage d'un
// domaine parent (exemple.fr pour actu.exemple.fr), il reçoit le niveau
// global comme niveau particulier. Vrai si quelque chose a changé.
export function toggleSiteAdblock(site: string): boolean {
  const global = getSettings().adblockLevel
  if ((findSiteLevel(sites, site) ?? global) !== 'off') return setSiteAdblockLevel(site, 'off')
  if (global === 'off') return false
  sites.delete(site)
  if (findSiteLevel(sites, site) === 'off') sites.set(site, global)
  saveFile()
  notifyState()
  return true
}

// Coche ou décoche une liste d'un niveau ; les moteurs sont préparés de
// nouveau en arrière-plan (la liste est téléchargée si besoin).
export function setAdblockList(level: BlockingLevel, list: FilterListId, enabled: boolean): void {
  if (lists[level].includes(list) === enabled) return
  const next = enabled ? [...lists[level], list] : lists[level].filter((id) => id !== list)
  lists = { ...lists, [level]: FILTER_LIST_IDS.filter((id) => next.includes(id)) }
  saveFile()
  notifyState()
  void rebuildAdblockEngines()
}

// Remet les listes de chaque niveau comme au premier lancement.
export function resetAdblockLists(): void {
  const defaults = {
    standard: defaultLevelLists('standard'),
    strict: defaultLevelLists('strict')
  }
  if (BLOCKING_LEVELS.every((level) => lists[level].join() === defaults[level].join())) return
  lists = defaults
  saveFile()
  notifyState()
  void rebuildAdblockEngines()
}

export function updateAdblock(): void {
  void updateAdblockLists()
}
