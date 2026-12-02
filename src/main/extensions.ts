// Extensions du Chrome Web Store (src/shared/extensions.ts), installées par
// profil : la session de pages de chaque profil (src/main/web-session.ts)
// a ses propres extensions, rangées dans son dossier
// (src/main/extension-files.ts), partagées par tous ses espaces.
//
// Electron sait charger une extension dans une session, mais ne fournit
// qu'une partie des API de Chrome. Deux bibliothèques complètent :
// - electron-chrome-extensions ajoute les API qui touchent au navigateur :
//   onglets et fenêtres (chrome.tabs, chrome.windows), bouton d'action et
//   popup (chrome.action), menus du clic droit, notifications ;
// - electron-chrome-web-store fait fonctionner le bouton « Ajouter » de
//   chromewebstore.google.com, télécharge les extensions chez Google et les
//   met à jour.
//
// Plume dessine lui-même les boutons des extensions (src/renderer/navigation.ts
// et le menu des extensions, extensions.html) : il lit pour cela l'état des
// boutons dans la bibliothèque et y déclenche l'ouverture des popups.
//
// Choix enregistrés dans extensions.json (dossier de données de Plume) :
//   { "version": 1,
//     "profiles": { "": { "disabled": ["…"], "pinned": ["…"] }, "travail": { … } } }
// La clé d'un profil est celle de sa session ('' : la session par défaut).
//
// Sécurité :
// - aucune extension en navigation privée : une fenêtre privée a sa propre
//   session, en mémoire seulement, où rien n'est chargé ;
// - les interfaces de Plume (barre, palette, paramètres…) ont leur propre
//   session (src/main/interface-page.ts) : aucune extension ne les atteint ;
// - une installation demande toujours confirmation, avec ce que l'extension
//   pourra faire ; Manifest V2 est refusé, comme dans Chrome ;
// - chrome.permissions.request (autorisations demandées après coup) est refusé.

import {
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  webContents as allWebContents
} from 'electron'
import { ElectronChromeExtensions } from 'electron-chrome-extensions'
import {
  installChromeWebStore,
  installExtension,
  uninstallExtension,
  updateExtensions
} from 'electron-chrome-web-store'
import { rm } from 'node:fs/promises'
import { isWebUrl } from '../shared/address'
import {
  compareExtensionNames,
  extensionIdFromStore,
  isContentBlocker,
  isExtensionId,
  MAX_PINNED_EXTENSIONS,
  permissionWarnings,
  type ExtensionAction,
  type ExtensionId,
  type ExtensionInfo,
  type ExtensionsState
} from '../shared/extensions'
import { IPC_CHANNELS } from '../shared/ipc'
import { EXTENSION_POPUP_GAP, type Bounds } from '../shared/layout'
import { sessionKey } from '../shared/spaces'
import { setAdblockReplacement } from './adblock'
import {
  discardStagedExtension,
  extensionIconUrl,
  installedExtensions,
  keepStagedExtension,
  profileExtensionsPath,
  readExtensionManifest,
  stageExtension,
  type ExtensionManifest
} from './extension-files'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { isPrivateWindow } from './private-window'
import { getSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { getTabManager } from './tabs'

const EXTENSIONS_FILE = 'extensions.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const EXTENSIONS_VERSION = 1

// Mises à jour, comme dans Chrome : une première vérification peu après le
// démarrage (pour ne pas le ralentir), puis toutes les 5 heures.
const FIRST_UPDATE_DELAY_MS = 60 * 1000
const UPDATE_INTERVAL_MS = 5 * 60 * 60 * 1000

// Au démarrage, Plume attend au plus ce délai que les extensions soient
// chargées avant d'ouvrir les pages : une extension abîmée ne le bloque pas.
const LOAD_TIMEOUT_MS = 3000

// Un clic sur le bouton d'une extension dont la popup vient de se fermer (le
// clic lui-même l'a fermée) ne la rouvre pas : le bouton ouvre et ferme.
const POPUP_REOPEN_DELAY_MS = 300

// Écart que la bibliothèque laisse entre le point d'ancrage et sa popup
// (PopupView.POSITION_PADDING).
const POPUP_PADDING = 5

// Parties internes d'electron-chrome-extensions dont Plume se sert pour
// dessiner lui-même les boutons des extensions. La bibliothèque propose
// sinon un élément <browser-action-list> à mettre dans la page de la barre,
// ce qui donnerait à la barre un accès à l'API des extensions. Sa version
// est figée dans package.json : à revérifier à chaque mise à jour.
interface ActionValues {
  title?: string
  text?: string
  color?: unknown
  iconModified?: number
}

interface ActionEntry extends ActionValues {
  id: string
  // Valeurs propres à un onglet, par identifiant de page.
  tabs: Record<string, ActionValues | undefined>
}

interface ActionObserver {
  isDestroyed: () => boolean
  send: (channel: string) => void
}

interface BrowserActionInternals {
  // Abonnés prévenus de chaque changement des boutons (icône, badge…).
  observers: Set<ActionObserver>
  getState: () => { actions: ActionEntry[] }
  activateClick: (details: {
    eventType: 'click'
    extensionId: string
    tabId: number
    anchorRect: Bounds
    alignment: string
  }) => void
  handleCRXRequest: (request: Request) => Response
}

interface LibraryInternals {
  api: { browserAction: BrowserActionInternals }
}

// Extension installée sur le disque.
interface InstalledExtension {
  dir: string
  manifest: ExtensionManifest
  icon: string | null
}

// Extensions d'un profil, dans sa session.
interface Profile {
  key: string
  webSession: Electron.Session
  path: string
  library: ElectronChromeExtensions
  actions: BrowserActionInternals
  installed: Map<ExtensionId, InstalledExtension>
  // Chargement des extensions activées, à la création de la session.
  loaded: Promise<void>
  // Relectures du disque, l'une après l'autre.
  refreshing: Promise<void>
}

// Choix enregistrés d'un profil.
interface ProfileChoices {
  disabled: Set<ExtensionId>
  // Dans l'ordre où elles ont été épinglées.
  pinned: ExtensionId[]
}

const profiles = new Map<string, Profile>()
const sessionProfiles = new WeakMap<Electron.Session, Profile>()
const choices = new Map<string, ProfileChoices>()
// Extensions en cours d'installation depuis la palette.
const installing = new Set<ExtensionId>()
// Vrai pendant que Plume signale lui-même un onglet à la bibliothèque : elle
// croit alors qu'il devient l'onglet actif, et le demanderait à Plume.
let isSyncing = false
// Dernière popup fermée (voir POPUP_REOPEN_DELAY_MS).
let lastPopupClosed: { id: ExtensionId; at: number } | null = null

// Icônes des boutons (data:image/png), par extension, onglet et version de
// l'icône ; null : pas d'icône. Elles sont lues une seule fois, en arrière-plan.
const actionIcons = new Map<string, string | null>()
const pendingIcons = new Set<string>()
// Au-delà, le cache repart de zéro (des icônes propres à des onglets fermés).
const MAX_CACHED_ICONS = 500

// Dernier état envoyé à chaque fenêtre : on n'envoie que ce qui change.
const lastSent = new WeakMap<Electron.BrowserWindow, string>()
let isNotifyScheduled = false

function isProfileKey(value: string): boolean {
  return /^[a-z0-9-]*$/.test(value)
}

function idsOf(value: unknown): ExtensionId[] {
  return Array.isArray(value) ? [...new Set(value.filter(isExtensionId))] : []
}

function loadFile(): void {
  const data = readSettings(EXTENSIONS_FILE)
  if (data?.['version'] !== EXTENSIONS_VERSION) return
  const saved = data['profiles']
  if (typeof saved !== 'object' || saved === null) return
  for (const [key, value] of Object.entries(saved)) {
    if (!isProfileKey(key) || typeof value !== 'object' || value === null) continue
    const record = value as Record<string, unknown>
    choices.set(key, {
      disabled: new Set(idsOf(record['disabled'])),
      pinned: idsOf(record['pinned']).slice(0, MAX_PINNED_EXTENSIONS)
    })
  }
}

function saveFile(): void {
  const saved = Object.fromEntries(
    [...choices].map(([key, { disabled, pinned }]) => [key, { disabled: [...disabled], pinned }])
  )
  writeSettings(EXTENSIONS_FILE, { version: EXTENSIONS_VERSION, profiles: saved }, true)
}

function choicesOf(key: string): ProfileChoices {
  let profileChoices = choices.get(key)
  if (!profileChoices) {
    profileChoices = { disabled: new Set(), pinned: [] }
    choices.set(key, profileChoices)
  }
  return profileChoices
}

function isLoaded(profile: Profile, id: ExtensionId): boolean {
  return profile.webSession.extensions.getExtension(id) !== null
}

// Profil affiché dans une fenêtre ; null dans une fenêtre privée.
function windowProfile(window: Electron.BrowserWindow): Profile | null {
  if (isPrivateWindow(window)) return null
  const profile = getTabManager(window)?.getProfile()
  return profile ? (profiles.get(sessionKey(profile.session)) ?? null) : null
}

// Fenêtre normale dont l'onglet affiche cette page.
function windowOfPage(page: Electron.WebContents): Electron.BrowserWindow | null {
  return (
    BrowserWindow.getAllWindows().find((window) => getTabManager(window)?.ownsPage(page)) ?? null
  )
}

// Fenêtre où ouvrir un onglet demandé par une extension : la fenêtre
// demandée, sinon celle qui a le focus, sinon la première fenêtre normale.
function windowForTab(windowId: unknown): Electron.BrowserWindow | null {
  const isNormal = (
    window: Electron.BrowserWindow | null | undefined
  ): window is Electron.BrowserWindow =>
    !!window && !window.isDestroyed() && !isPrivateWindow(window) && !!getTabManager(window)
  const requested = typeof windowId === 'number' ? BrowserWindow.fromId(windowId) : null
  if (isNormal(requested)) return requested
  const focused = BrowserWindow.getFocusedWindow()
  if (isNormal(focused)) return focused
  return BrowserWindow.getAllWindows().find(isNormal) ?? null
}

// chrome.tabs.create : un onglet dans un espace du profil de l'extension.
// Seules une adresse web ou une page d'extension s'y ouvrent.
function createTab(
  webSession: Electron.Session,
  details: { url?: string; active?: boolean; windowId?: number }
): Promise<[Electron.WebContents, Electron.BrowserWindow]> {
  const window = windowForTab(details.windowId)
  const url =
    typeof details.url === 'string' &&
    (isWebUrl(details.url) || details.url.startsWith('chrome-extension://'))
      ? details.url
      : null
  const page = window
    ? getTabManager(window)?.openInSession(webSession, url, details.active !== false)
    : null
  if (!window || !page) return Promise.reject(new Error('Aucun espace de ce profil'))
  return Promise.resolve([page, window])
}

// Branche les extensions sur une session de pages : à appeler une fois par
// session, hors navigation privée (src/main/web-session.ts). Les extensions
// activées du profil se chargent en arrière-plan.
export function watchExtensions(webSession: Electron.Session, key: string): void {
  if (sessionProfiles.has(webSession)) return
  const library = new ElectronChromeExtensions({
    session: webSession,
    createTab: (details) => createTab(webSession, details),
    // chrome.tabs.update : l'onglet s'affiche.
    selectTab: (page) => {
      if (isSyncing) return
      const window = windowOfPage(page)
      if (window) getTabManager(window)?.activatePage(page)
    },
    // chrome.tabs.remove : l'onglet se ferme (sauf s'il l'est déjà).
    removeTab: (page) => {
      if (page.isDestroyed()) return
      const window = windowOfPage(page)
      if (window) getTabManager(window)?.closePage(page)
    },
    requestPermissions: () => Promise.resolve(false)
  })
  const actions = (library as unknown as LibraryInternals).api.browserAction
  // Chaque changement d'un bouton (icône, badge, titre) met la barre à jour.
  actions.observers.add({
    isDestroyed: () => false,
    send: () => {
      scheduleNotify()
    }
  })
  library.on(
    'browser-action-popup-created',
    (popup: { extensionId: string; browserWindow?: Electron.BrowserWindow }) => {
      popup.browserWindow?.once('closed', () => {
        lastPopupClosed = { id: popup.extensionId, at: Date.now() }
      })
    }
  )

  const profile: Profile = {
    key,
    webSession,
    path: profileExtensionsPath(key),
    library,
    actions,
    installed: new Map(),
    loaded: Promise.resolve(),
    refreshing: Promise.resolve()
  }
  profiles.set(key, profile)
  sessionProfiles.set(webSession, profile)

  webSession.extensions.on('extension-loaded', () => {
    void refresh(profile)
  })
  webSession.extensions.on('extension-unloaded', () => {
    void refresh(profile)
  })

  profile.loaded = (async () => {
    await installChromeWebStore({
      session: webSession,
      extensionsPath: profile.path,
      // Plume charge lui-même les extensions (sauf celles désactivées) et
      // décide quand chercher les mises à jour.
      loadExtensions: false,
      autoUpdate: false,
      minimumManifestVersion: 3,
      beforeInstall: (details) => confirmStoreInstall(profile, details)
    })
    const installed = await installedExtensions(key)
    const { disabled } = choicesOf(key)
    await Promise.all(
      [...installed.keys()].filter((id) => !disabled.has(id)).map((id) => load(profile, id))
    )
    await refresh(profile)
  })().catch((error: unknown) => {
    console.error('Plume : extensions non chargées', error)
  })
}

// Charge une extension installée (sans rien télécharger si elle est sur le disque).
async function load(profile: Profile, id: ExtensionId): Promise<void> {
  try {
    const extension = await installExtension(id, {
      session: profile.webSession,
      extensionsPath: profile.path
    })
    // Comme la bibliothèque : le service worker d'une extension Manifest V3
    // démarre tout de suite (il reçoit onInstalled, onStartup…).
    const manifest = extension.manifest as Record<string, unknown>
    const background = manifest['background'] as Record<string, unknown> | undefined
    if (typeof background?.['service_worker'] === 'string') {
      await profile.webSession.serviceWorkers
        .startWorkerForScope(`chrome-extension://${id}`)
        .catch(() => undefined)
    }
  } catch (error) {
    console.error(`Plume : extension ${id} non chargée`, error)
  }
}

// Relit les extensions installées d'un profil (le disque, et leurs
// manifestes s'ils ont changé), puis prévient les interfaces et le bloqueur
// intégré.
function refresh(profile: Profile): Promise<void> {
  profile.refreshing = profile.refreshing.then(async () => {
    const next = new Map<ExtensionId, InstalledExtension>()
    for (const [id, dir] of await installedExtensions(profile.key)) {
      const known = profile.installed.get(id)
      if (known?.dir === dir) {
        next.set(id, known)
        continue
      }
      const manifest = await readExtensionManifest(dir)
      if (manifest) next.set(id, { dir, manifest, icon: extensionIconUrl(manifest.iconPath) })
    }
    profile.installed = next
    const blocker = [...next].find(
      ([id, extension]) => extension.manifest.blocksContent && isLoaded(profile, id)
    )
    setAdblockReplacement(profile.webSession, blocker?.[1].manifest.name ?? null)
    scheduleNotify()
  })
  return profile.refreshing
}

// Au démarrage : attend que les extensions des sessions déjà préparées
// soient chargées, au plus LOAD_TIMEOUT_MS.
export async function whenExtensionsLoaded(): Promise<void> {
  await Promise.race([
    Promise.all([...profiles.values()].map(({ loaded }) => loaded)),
    new Promise((resolve) => setTimeout(resolve, LOAD_TIMEOUT_MS))
  ])
}

// Une page d'un onglet est créée : les extensions de sa session la suivent
// (chrome.tabs). La bibliothèque la croit alors active ; on lui redonne
// l'onglet réellement affiché.
export function trackExtensionTab(
  window: Electron.BrowserWindow,
  page: Electron.WebContents
): void {
  const profile = sessionProfiles.get(page.session)
  if (!profile) return
  isSyncing = true
  try {
    profile.library.addTab(page, window)
    const active = getTabManager(window)?.getActivePage()
    if (active && active !== page && active.session === page.session) {
      profile.library.selectTab(active)
    }
  } finally {
    isSyncing = false
  }
}

// La fenêtre affiche un autre onglet (chrome.tabs.onActivated) : ses boutons
// d'extension peuvent changer (badge propre à l'onglet).
export function selectExtensionTab(page: Electron.WebContents): void {
  const profile = sessionProfiles.get(page.session)
  if (!profile) return
  isSyncing = true
  try {
    profile.library.selectTab(page)
  } finally {
    isSyncing = false
  }
  scheduleNotify()
}

// Entrées des extensions (chrome.contextMenus) pour le menu du clic droit
// d'une page.
export function extensionMenuItems(
  page: Electron.WebContents,
  params: Electron.ContextMenuParams
): Electron.MenuItem[] {
  const profile = sessionProfiles.get(page.session)
  if (!profile || profile.webSession.extensions.getAllExtensions().length === 0) return []
  return profile.library.getContextMenuItems(page, params)
}

// Couleur de badge donnée par une extension : un texte CSS (« #d00 ») ou
// quatre nombres de 0 à 255 (rouge, vert, bleu, opacité).
function badgeColor(value: unknown): string | null {
  if (typeof value === 'string') {
    return /^(#[\da-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(value) ? value : null
  }
  const parts: unknown[] = Array.isArray(value) ? value : []
  if (parts.length === 4 && parts.every((n): n is number => typeof n === 'number')) {
    const [r, g, b, a] = parts
    return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${String((a ?? 255) / 255)})`
  }
  return null
}

// Icône d'un bouton d'extension, lue dans la bibliothèque (adresse crx://) ;
// undefined tant qu'elle n'est pas prête : l'état est renvoyé une fois lue.
function actionIcon(
  profile: Profile,
  id: ExtensionId,
  tabId: number | null,
  modified: number
): string | null | undefined {
  const cacheKey = `${profile.key}/${id}/${String(tabId ?? '')}/${String(modified)}`
  if (actionIcons.has(cacheKey)) return actionIcons.get(cacheKey)
  if (!pendingIcons.has(cacheKey)) {
    pendingIcons.add(cacheKey)
    const query = tabId === null ? '' : `?tabId=${String(tabId)}`
    const read = async (): Promise<string | null> => {
      const response = profile.actions.handleCRXRequest(
        new Request(`crx://extension-icon/${id}/32/1${query}`)
      )
      if (!response.ok) return null
      const image = Buffer.from(await response.arrayBuffer())
      return `data:image/png;base64,${image.toString('base64')}`
    }
    void read()
      .catch(() => null)
      .then((icon) => {
        if (actionIcons.size >= MAX_CACHED_ICONS) actionIcons.clear()
        actionIcons.set(cacheKey, icon)
        pendingIcons.delete(cacheKey)
        scheduleNotify()
      })
  }
  return undefined
}

// Bouton d'une extension tel qu'il se présente sur l'onglet tabId (null :
// aucun onglet de ce profil affiché).
function actionFor(
  profile: Profile,
  entry: ActionEntry,
  tabId: number | null,
  extension: InstalledExtension
): ExtensionAction {
  const own = tabId === null ? undefined : entry.tabs[String(tabId)]
  const title = own?.title ?? entry.title ?? ''
  const ownIcon = own?.iconModified !== undefined
  const icon = actionIcon(
    profile,
    entry.id,
    ownIcon ? tabId : null,
    (ownIcon ? own.iconModified : entry.iconModified) ?? 0
  )
  return {
    // Le titre par défaut est le nom du manifeste, parfois pas encore traduit.
    title: title === '' || title.startsWith('__MSG_') ? extension.manifest.name : title,
    icon: icon ?? extension.icon,
    badgeText: own?.text ?? entry.text ?? '',
    badgeColor: badgeColor(own?.color ?? entry.color)
  }
}

// Extensions du profil de l'espace affiché dans une fenêtre.
export function extensionsState(window: Electron.BrowserWindow): ExtensionsState {
  const profile = windowProfile(window)
  const tabs = getTabManager(window)
  if (!profile || !tabs) {
    return { available: false, profile: null, extensions: [], adblockReplacedBy: null }
  }
  const active = tabs.getActivePage()
  const tabId = active && active.session === profile.webSession ? active.id : null
  const actions = new Map(profile.actions.getState().actions.map((entry) => [entry.id, entry]))
  const { pinned } = choicesOf(profile.key)
  const extensions: ExtensionInfo[] = [...profile.installed].map(([id, extension]) => {
    const { manifest } = extension
    const enabled = isLoaded(profile, id)
    const entry = enabled ? actions.get(id) : undefined
    return {
      id,
      name: manifest.name || id,
      version: manifest.version,
      description: manifest.description,
      icon: extension.icon,
      enabled,
      pinned: pinned.includes(id),
      permissions: manifest.permissions,
      hasOptions: manifest.optionsPage !== null,
      action: entry ? actionFor(profile, entry, tabId, extension) : null,
      blocksContent: manifest.blocksContent
    }
  })
  const blocker = extensions.find(({ enabled, blocksContent }) => enabled && blocksContent)
  return {
    available: true,
    profile: tabs.getProfile()?.name ?? null,
    extensions: extensions.sort(compareExtensionNames),
    adblockReplacedBy: blocker?.name ?? null
  }
}

// Envoie l'état aux interfaces des fenêtres dont il a changé, une fois les
// changements d'affilée regroupés.
function scheduleNotify(): void {
  if (isNotifyScheduled) return
  isNotifyScheduled = true
  setImmediate(() => {
    isNotifyScheduled = false
    for (const window of BrowserWindow.getAllWindows()) {
      if (window.isDestroyed() || !getTabManager(window)) continue
      const state = extensionsState(window)
      const serialized = JSON.stringify(state)
      if (lastSent.get(window) === serialized) continue
      lastSent.set(window, serialized)
      sendToInterfaces(window, IPC_CHANNELS.extensionsStateChanged, state)
    }
  })
}

// Suit l'espace et l'onglet affichés d'une fenêtre : ses extensions changent
// avec le profil de l'espace, leurs boutons avec l'onglet.
export function watchExtensionsWindow(window: Electron.BrowserWindow): void {
  const tabs = getTabManager(window)
  tabs?.onStateChange(scheduleNotify)
  tabs?.onSpaceChange(scheduleNotify)
  scheduleNotify()
}

// Point d'ancrage des popups : le coin de la page le plus proche de
// l'adresse, comme le menu des extensions. La bibliothèque pose la popup
// sous ce point (au-dessus avec « top »), son bord droit sur lui (son bord
// gauche avec « right »).
function popupAnchor(window: Electron.BrowserWindow): { anchorRect: Bounds; alignment: string } {
  const page = getTabManager(window)?.getPageArea() ?? { x: 0, y: 0, width: 0, height: 0 }
  const left = page.x + EXTENSION_POPUP_GAP
  const right = page.x + page.width - EXTENSION_POPUP_GAP
  const top = page.y + EXTENSION_POPUP_GAP - POPUP_PADDING
  const bottom = page.y + page.height - EXTENSION_POPUP_GAP + POPUP_PADDING
  switch (getSettings().tabPosition) {
    case 'right':
      return { anchorRect: { x: right, y: top, width: 0, height: 0 }, alignment: 'bottom' }
    case 'bottom':
      return { anchorRect: { x: left, y: bottom, width: 0, height: 0 }, alignment: 'top right' }
    default:
      return { anchorRect: { x: left, y: top, width: 0, height: 0 }, alignment: 'bottom right' }
  }
}

// Bouton d'une extension : sa popup s'ouvre sur l'onglet affiché, ou
// l'extension est prévenue du clic (chrome.action.onClicked).
export function activateExtension(window: Electron.BrowserWindow, id: ExtensionId): void {
  const profile = windowProfile(window)
  const page = getTabManager(window)?.getActivePage()
  if (!profile || !isLoaded(profile, id) || !page || page.session !== profile.webSession) return
  if (lastPopupClosed?.id === id && Date.now() - lastPopupClosed.at < POPUP_REOPEN_DELAY_MS) return
  try {
    profile.actions.activateClick({
      eventType: 'click',
      extensionId: id,
      tabId: page.id,
      ...popupAnchor(window)
    })
  } catch (error) {
    console.error(`Plume : bouton de l'extension ${id}`, error)
  }
}

export async function setExtensionEnabled(
  window: Electron.BrowserWindow,
  id: ExtensionId,
  enabled: boolean
): Promise<void> {
  const profile = windowProfile(window)
  if (!profile?.installed.has(id)) return
  const { disabled } = choicesOf(profile.key)
  if (enabled) {
    disabled.delete(id)
    saveFile()
    await load(profile, id)
  } else {
    disabled.add(id)
    saveFile()
    profile.webSession.extensions.removeExtension(id)
  }
  await refresh(profile)
}

// Épingle l'icône d'une extension dans la barre (MAX_PINNED_EXTENSIONS au plus).
export function setExtensionPinned(
  window: Electron.BrowserWindow,
  id: ExtensionId,
  pinned: boolean
): void {
  const profile = windowProfile(window)
  if (!profile?.installed.has(id)) return
  const profileChoices = choicesOf(profile.key)
  const isPinned = profileChoices.pinned.includes(id)
  if (pinned === isPinned) return
  if (pinned && profileChoices.pinned.length >= MAX_PINNED_EXTENSIONS) return
  profileChoices.pinned = pinned
    ? [...profileChoices.pinned, id]
    : profileChoices.pinned.filter((other) => other !== id)
  saveFile()
  scheduleNotify()
}

// Ouvre la page d'options d'une extension activée dans un nouvel onglet.
export function openExtensionOptions(window: Electron.BrowserWindow, id: ExtensionId): void {
  const profile = windowProfile(window)
  const optionsPage = profile?.installed.get(id)?.manifest.optionsPage
  if (!profile || !optionsPage || !isLoaded(profile, id)) return
  getTabManager(window)?.openInSession(
    profile.webSession,
    `chrome-extension://${id}/${optionsPage}`,
    true
  )
}

// Supprime une extension du profil, après confirmation.
export async function removeExtension(
  window: Electron.BrowserWindow,
  id: ExtensionId
): Promise<void> {
  const profile = windowProfile(window)
  const extension = profile?.installed.get(id)
  if (!profile || !extension) return
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: `Supprimer « ${extension.manifest.name} » ?`,
    detail: "L'extension est retirée de ce profil. Pour la retrouver, il faudra la réinstaller.",
    buttons: ['Annuler', 'Supprimer'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  if (response !== 1) return
  try {
    await uninstallExtension(id, { session: profile.webSession, extensionsPath: profile.path })
  } catch (error) {
    console.error(`Plume : extension ${id} non supprimée`, error)
  }
  const profileChoices = choicesOf(profile.key)
  profileChoices.disabled.delete(id)
  profileChoices.pinned = profileChoices.pinned.filter((other) => other !== id)
  saveFile()
  await refresh(profile)
}

// Profil supprimé : ses extensions quittent sa session, leur dossier est
// effacé et ses choix (désactivées, épinglées) oubliés.
export async function removeProfileExtensions(key: string): Promise<void> {
  const profile = profiles.get(key)
  if (profile) {
    for (const extension of profile.webSession.extensions.getAllExtensions()) {
      profile.webSession.extensions.removeExtension(extension.id)
    }
  }
  if (choices.delete(key)) saveFile()
  await rm(profileExtensionsPath(key), { recursive: true, force: true }).catch((error: unknown) => {
    console.error('Plume : dossier des extensions du profil non effacé', error)
  })
  if (profile) await refresh(profile)
}

// Nom du profil d'une fenêtre, tel qu'on l'écrit dans un message.
function profileLabel(window: Electron.BrowserWindow): string {
  const profile = getTabManager(window)?.getProfile()
  return profile ? `le profil « ${profile.name} »` : 'ce profil'
}

// Écran de confirmation d'une installation : ce que l'extension pourra
// faire, en clair. Vrai si l'installation est acceptée.
async function confirmInstall(
  window: Electron.BrowserWindow,
  name: string,
  permissions: readonly string[],
  blocksContent: boolean,
  icon: Electron.NativeImage
): Promise<boolean> {
  const details = [
    permissions.length > 0
      ? `Elle pourra :\n${permissions.map((permission) => `•  ${permission}`).join('\n')}`
      : 'Elle ne demande aucune autorisation particulière.',
    blocksContent
      ? 'Tant qu’elle sera active, le bloqueur de publicités intégré se retirera de ce profil.'
      : '',
    `Elle sera installée pour ${profileLabel(window)} seulement, et ne fonctionnera pas dans les fenêtres privées.`
  ]
  const { response } = await dialog.showMessageBox(window, {
    type: 'none',
    ...(icon.isEmpty() ? {} : { icon }),
    title: 'Ajouter une extension',
    message: `Ajouter « ${name} » ?`,
    detail: details.filter((line) => line !== '').join('\n\n'),
    buttons: ['Annuler', 'Ajouter l’extension'],
    defaultId: 1,
    cancelId: 0,
    noLink: true
  })
  return response === 1
}

// Extension Manifest V2 : refusée, comme dans Chrome et Dia.
async function refuseManifestV2(window: Electron.BrowserWindow, name: string): Promise<void> {
  await dialog.showMessageBox(window, {
    type: 'info',
    message: `« ${name} » ne peut pas être installée`,
    detail:
      "Elle utilise l'ancien format d'extension, Manifest V2, que Chrome n'accepte plus. Comme Chrome et Dia, Plume n'installe que les extensions Manifest V3 : cherchez une version plus récente, ou une autre extension, sur le Chrome Web Store.",
    noLink: true
  })
}

// Bouton « Ajouter » de la page d'une extension sur le Chrome Web Store :
// confirmation, puis la bibliothèque l'installe dans le dossier du profil.
// La bibliothèque refuse déjà Manifest V2 (le store l'annonce alors
// lui-même) ; on le vérifie de nouveau.
async function confirmStoreInstall(
  profile: Profile,
  details: {
    id: string
    localizedName: string
    manifest: unknown
    icon: Electron.NativeImage
    frame: Electron.WebFrameMain
    browserWindow?: Electron.BrowserWindow
  }
): Promise<{ action: 'allow' | 'deny' }> {
  const page = allWebContents.fromFrame(details.frame)
  const window = (page ? windowOfPage(page) : null) ?? details.browserWindow ?? null
  const manifest =
    typeof details.manifest === 'object' && details.manifest !== null
      ? (details.manifest as Record<string, unknown>)
      : {}
  if (!window || !isExtensionId(details.id)) return { action: 'deny' }
  const name = details.localizedName || details.id
  if (manifest['manifest_version'] !== 3) {
    await refuseManifestV2(window, name)
    return { action: 'deny' }
  }
  const accepted = await confirmInstall(
    window,
    name,
    permissionWarnings(manifest),
    isContentBlocker(manifest),
    details.icon
  )
  if (accepted && choicesOf(profile.key).disabled.delete(details.id)) saveFile()
  return { action: accepted ? 'allow' : 'deny' }
}

// Résultat d'une installation depuis la palette : faite, déjà installée,
// ou abandonnée (refus, erreur…).
export type InstallResult = 'installed' | 'alreadyInstalled' | 'none'

// Installe l'extension d'une adresse du Chrome Web Store (ou de son
// identifiant) dans le profil de l'espace affiché : téléchargement,
// vérification du format, confirmation.
export async function installExtensionFrom(
  window: Electron.BrowserWindow,
  address: string
): Promise<InstallResult> {
  const profile = windowProfile(window)
  if (!profile) {
    await dialog.showMessageBox(window, {
      type: 'info',
      message: 'Extensions indisponibles en navigation privée',
      detail: 'Installez-la depuis une fenêtre normale.',
      noLink: true
    })
    return 'none'
  }
  const id = extensionIdFromStore(address)
  if (id === null) {
    await dialog.showMessageBox(window, {
      type: 'info',
      message: 'Adresse non reconnue',
      detail:
        "Collez l'adresse de la page d'une extension sur chromewebstore.google.com, ou son identifiant (32 lettres).",
      noLink: true
    })
    return 'none'
  }
  if (profile.installed.has(id)) return 'alreadyInstalled'
  if (installing.has(id)) return 'none'
  installing.add(id)
  // Le téléchargement prend un instant : la barre des tâches le montre.
  window.setProgressBar(2, { mode: 'indeterminate' })
  try {
    let staged: Awaited<ReturnType<typeof stageExtension>>
    try {
      staged = await stageExtension(id)
    } catch {
      await dialog.showMessageBox(window, {
        type: 'error',
        message: "Impossible de télécharger l'extension",
        detail: "Vérifiez l'adresse de l'extension et votre connexion à Internet.",
        noLink: true
      })
      return 'none'
    } finally {
      if (!window.isDestroyed()) window.setProgressBar(-1)
    }
    const { manifest } = staged
    const name = manifest.name || id
    const accepted =
      manifest.manifestVersion === 3 &&
      (await confirmInstall(
        window,
        name,
        manifest.permissions,
        manifest.blocksContent,
        manifest.iconPath
          ? nativeImage.createFromPath(manifest.iconPath)
          : nativeImage.createEmpty()
      ))
    if (manifest.manifestVersion !== 3) await refuseManifestV2(window, name)
    if (!accepted) {
      await discardStagedExtension(id)
      return 'none'
    }
    await keepStagedExtension(staged, profile.key)
    if (choicesOf(profile.key).disabled.delete(id)) saveFile()
    await load(profile, id)
    await refresh(profile)
    return 'installed'
  } catch (error) {
    console.error(`Plume : extension ${id} non installée`, error)
    return 'none'
  } finally {
    installing.delete(id)
  }
}

// Cherche les mises à jour des extensions activées d'un profil ; renvoie le
// nombre d'extensions mises à jour.
async function updateProfile(profile: Profile): Promise<number> {
  const versions = (): Map<string, string> =>
    new Map(
      profile.webSession.extensions.getAllExtensions().map(({ id, version }) => [id, version])
    )
  const before = versions()
  try {
    await updateExtensions(profile.webSession)
  } catch (error) {
    console.error('Plume : mise à jour des extensions impossible', error)
  }
  await refresh(profile)
  const after = versions()
  return [...after].filter(([id, version]) => before.has(id) && before.get(id) !== version).length
}

// Commande « Mettre à jour les extensions » : tout de suite, pour le profil
// de l'espace affiché, avec le résultat.
export async function updateWindowExtensions(window: Electron.BrowserWindow): Promise<void> {
  const profile = windowProfile(window)
  if (!profile) return
  const updated = await updateProfile(profile)
  if (window.isDestroyed()) return
  await dialog.showMessageBox(window, {
    type: 'info',
    message:
      updated === 0
        ? 'Les extensions sont à jour'
        : `${String(updated)} extension${updated > 1 ? 's' : ''} mise${updated > 1 ? 's' : ''} à jour`,
    noLink: true
  })
}

async function updateAllProfiles(): Promise<void> {
  for (const profile of profiles.values()) await updateProfile(profile)
}

// À appeler une seule fois au démarrage, avant les sessions des pages
// (setupWebSession).
export function setupExtensions(): void {
  loadFile()
  ipcMain.handle(IPC_CHANNELS.extensionsGetState, (event) => {
    const window = windowFromEvent(event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    return extensionsState(window)
  })
  // Mises à jour en arrière-plan, profil par profil.
  setTimeout(() => {
    void updateAllProfiles()
    setInterval(() => {
      void updateAllProfiles()
    }, UPDATE_INTERVAL_MS)
  }, FIRST_UPDATE_DELAY_MS)
}
