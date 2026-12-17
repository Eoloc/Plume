// Autorisations des sites (src/shared/permissions.ts), côté main. Chromium
// interroge Plume de deux façons, branchées sur la session des pages web
// (src/main/web-session.ts) :
// - une demande (handlePermissionRequest), quand un site veut la caméra, la
//   position… : si aucun choix n'est mémorisé, elle attend la réponse de
//   l'utilisateur, affichée au-dessus de la page (src/main/permission-prompt.ts) ;
// - une vérification (checkPermission), immédiate, quand un site veut savoir
//   ce qu'il a le droit de faire (navigator.permissions, Notification.permission) :
//   seul ce qui est autorisé répond oui.
// Tout ce qui n'est pas explicitement autorisé est refusé, sauf ce que Chrome
// accorde sans rien demander (src/shared/permission-defaults.ts) : plein
// écran, bouton « Copier » et vidéos protégées (Widevine, PLU-94).
//
// Stockage : le fichier permissions.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows). Seuls les choix « Toujours autoriser » et
// « Refuser » y figurent ; « Autoriser une fois » ne vaut que pour la page
// affichée, jusqu'à ce qu'elle change (lien, rechargement, fermeture) :
//   { "version": 1, "sites": { "https://meet.jit.si": { "camera": "allow", "microphone": "allow" } } }
//
// Dans une fenêtre privée (src/main/private-window.ts), les choix mémorisés
// s'appliquent, mais aucun nouveau choix n'est enregistré : on y autorise
// une fois, ou on refuse cette fois.

import { BrowserWindow, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  formatSite,
  isPermissionKind,
  isSiteOrigin,
  siteOrigin,
  type PermissionAnswer,
  type PermissionDecision,
  type PermissionKind,
  type PermissionPromptState,
  type PermissionRequestId,
  type PermissionSetting,
  type SitePermissions
} from '../shared/permissions'
import { isGrantedWithoutAsking } from '../shared/permission-defaults'
import { isInterface, sendToInterfaces, windowFromEvent } from './ipc-guard'
import { isPrivateSession } from './private-window'
import { readSettings, writeSettings } from './settings-file'
import { getTabManager, type TabManager } from './tabs'

const PERMISSIONS_FILE = 'permissions.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const PERMISSIONS_VERSION = 1

// Nom donné par Chromium à chaque autorisation, sauf la caméra et le micro,
// qu'il regroupe sous « media ». Les autres permissions (MIDI, USB, verrouillage
// du pointeur…) ne sont jamais accordées.
const CHROMIUM_PERMISSIONS: Readonly<Record<string, PermissionKind>> = {
  geolocation: 'geolocation',
  notifications: 'notifications',
  'clipboard-read': 'clipboard',
  openExternal: 'openExternal'
}

type Decisions = Partial<Record<PermissionKind, PermissionDecision>>

// Accordée sans rien demander (src/shared/permission-defaults.ts), mais
// seulement aux pages web : jamais aux interfaces de Plume, qui utilisent la
// session de leurs pages dans une fenêtre privée (src/main/interface-page.ts).
function isGrantedToPage(page: Electron.WebContents | null, permission: string): boolean {
  return isGrantedWithoutAsking(permission) && (page === null || !isInterface(page))
}

// Réponse retenue dans une fenêtre privée, où rien n'est mémorisé.
const PRIVATE_ANSWERS: Readonly<Record<PermissionAnswer, PermissionAnswer>> = {
  once: 'once',
  always: 'once',
  deny: 'dismiss',
  dismiss: 'dismiss'
}

// Demande d'un site en attente de réponse.
interface PendingRequest {
  id: PermissionRequestId
  origin: string
  // Toutes les autorisations demandées ; celles déjà accordées ne sont plus
  // proposées à l'utilisateur (voir askedKinds).
  kinds: PermissionKind[]
  externalProtocol: string | null
  callback: (granted: boolean) => void
}

// Ce que Plume sait d'une page (la WebContents d'un onglet).
interface PageState {
  // Autorisations accordées une fois, par site, jusqu'à ce que la page change.
  once: Map<string, Set<PermissionKind>>
  // Demandes en attente, dans l'ordre d'arrivée : une seule est affichée à la fois.
  pending: PendingRequest[]
  usesCamera: boolean
  usesMicrophone: boolean
}

// Choix mémorisés de chaque site, dans l'ordre où ils ont été faits.
let sites = new Map<string, Decisions>()
const pages = new WeakMap<Electron.WebContents, PageState>()
// Pages qui ont des demandes en attente : un choix mémorisé peut y répondre.
const waitingPages = new Set<Electron.WebContents>()
// Appelées quand les demandes en attente changent (src/main/permission-prompt.ts).
const pendingListeners: (() => void)[] = []
let nextRequestId = 1

// Le fichier vient du disque (et a pu être modifié à la main) : un site, une
// autorisation ou un choix invalide est ignoré.
function loadSites(): Map<string, Decisions> {
  const data = readSettings(PERMISSIONS_FILE)
  const saved = data?.['version'] === PERMISSIONS_VERSION ? data['sites'] : null
  if (typeof saved !== 'object' || saved === null) return new Map()
  const loaded = new Map<string, Decisions>()
  for (const [origin, value] of Object.entries(saved)) {
    if (!isSiteOrigin(origin) || typeof value !== 'object' || value === null) continue
    const decisions: Decisions = {}
    for (const [kind, decision] of Object.entries(value as Record<string, unknown>)) {
      if (isPermissionKind(kind) && (decision === 'allow' || decision === 'deny')) {
        decisions[kind] = decision
      }
    }
    if (Object.keys(decisions).length > 0) loaded.set(origin, decisions)
  }
  return loaded
}

// Autorisations mémorisées, triées par site, telles que les paramètres les affichent.
function getState(): SitePermissions[] {
  return [...sites]
    .map(([origin, decisions]) => ({ origin, decisions: { ...decisions } }))
    .sort((a, b) => formatSite(a.origin).localeCompare(formatSite(b.origin)))
}

// Enregistre les choix et prévient les paramètres de toutes les fenêtres.
function saveSites(): void {
  writeSettings(
    PERMISSIONS_FILE,
    { version: PERMISSIONS_VERSION, sites: Object.fromEntries(sites) },
    true
  )
  const state = getState()
  for (const window of BrowserWindow.getAllWindows()) {
    sendToInterfaces(window, IPC_CHANNELS.permissionsStateChanged, state)
  }
}

// Gestionnaire d'onglets qui affiche une page, null si ce n'est pas la page
// d'un onglet (une interface de Plume, les outils de développement…).
function tabsOf(page: Electron.WebContents): TabManager | null {
  for (const window of BrowserWindow.getAllWindows()) {
    const tabs = getTabManager(window)
    if (tabs?.ownsPage(page)) return tabs
  }
  return null
}

function notifyPending(): void {
  for (const listener of pendingListeners) listener()
}

// Réponse à donner au site : autorisé, refusé, ou à demander à l'utilisateur.
function decide(
  page: Electron.WebContents,
  origin: string,
  kinds: readonly PermissionKind[]
): 'allow' | 'deny' | 'ask' {
  const decisions = sites.get(origin)
  const once = pages.get(page)?.once.get(origin)
  let mustAsk = false
  for (const kind of kinds) {
    const decision = decisions?.[kind]
    if (decision === 'deny') return 'deny'
    if (decision !== 'allow' && !once?.has(kind)) mustAsk = true
  }
  return mustAsk ? 'ask' : 'allow'
}

// Autorisations d'une demande qui attendent encore une réponse.
function askedKinds(page: Electron.WebContents, request: PendingRequest): PermissionKind[] {
  const decisions = sites.get(request.origin)
  const once = pages.get(page)?.once.get(request.origin)
  return request.kinds.filter((kind) => decisions?.[kind] !== 'allow' && !once?.has(kind))
}

// Le frame qui a fait la demande a pu disparaître entre-temps : Electron
// refuse alors la réponse, sans conséquence.
function respond(callback: (granted: boolean) => void, granted: boolean): void {
  try {
    callback(granted)
  } catch {
    // Page déjà fermée ou partie ailleurs.
  }
}

// Répond au site. Une page qui obtient la caméra ou le micro le signale dans
// la barre, jusqu'à ce qu'elle change.
function grant(
  page: Electron.WebContents,
  kinds: readonly PermissionKind[],
  callback: (granted: boolean) => void,
  granted: boolean
): void {
  respond(callback, granted)
  const state = pages.get(page)
  if (!granted || !state || page.isDestroyed()) return
  state.usesCamera ||= kinds.includes('camera')
  state.usesMicrophone ||= kinds.includes('microphone')
  tabsOf(page)?.setMediaAccess(page, state.usesCamera, state.usesMicrophone)
}

// État d'une page, créé à sa première demande. Quand la page change
// d'adresse ou se ferme, ses autorisations « une fois » sont oubliées et ses
// demandes en attente refusées.
function pageState(page: Electron.WebContents): PageState {
  const existing = pages.get(page)
  if (existing) return existing
  const state: PageState = {
    once: new Map(),
    pending: [],
    usesCamera: false,
    usesMicrophone: false
  }
  pages.set(page, state)

  const reset = (): void => {
    const pending = state.pending.splice(0)
    for (const request of pending) respond(request.callback, false)
    waitingPages.delete(page)
    state.once.clear()
    state.usesCamera = false
    state.usesMicrophone = false
    if (!page.isDestroyed()) tabsOf(page)?.setMediaAccess(page, false, false)
    if (pending.length > 0) notifyPending()
  }
  // Nouvelle page (lien, rechargement, précédent…) ; une navigation sans
  // rechargement (#section, sites en JavaScript) ne change rien.
  page.on('did-navigate', reset)
  page.once('destroyed', reset)
  return state
}

// Répond aux demandes en attente qu'un choix (mémorisé ou « une fois ») suffit
// désormais à trancher.
function settlePending(): void {
  let changed = false
  for (const page of waitingPages) {
    const state = pages.get(page)
    if (!state) continue
    const settled: PendingRequest[] = []
    for (const request of state.pending) {
      const decision = decide(page, request.origin, request.kinds)
      if (decision === 'ask') continue
      grant(page, request.kinds, request.callback, decision === 'allow')
      settled.push(request)
    }
    if (settled.length === 0) continue
    changed = true
    state.pending = state.pending.filter((request) => !settled.includes(request))
    if (state.pending.length === 0) waitingPages.delete(page)
  }
  if (changed) notifyPending()
}

// Autorisations d'une demande de Chromium, null si Plume ne l'accorde jamais.
function requestedKinds(
  permission: string,
  details: Electron.PermissionRequest | Electron.MediaAccessPermissionRequest
): PermissionKind[] | null {
  if (permission === 'media') {
    const mediaTypes = 'mediaTypes' in details ? (details.mediaTypes ?? []) : []
    const kinds: PermissionKind[] = []
    if (mediaTypes.includes('video')) kinds.push('camera')
    if (mediaTypes.includes('audio')) kinds.push('microphone')
    return kinds.length > 0 ? kinds : null
  }
  const kind = CHROMIUM_PERMISSIONS[permission]
  return kind ? [kind] : null
}

// Protocole d'un lien vers une application externe (« mailto », « zoommtg »).
function externalProtocol(details: Electron.OpenExternalPermissionRequest): string | null {
  try {
    return new URL(details.externalURL ?? '').protocol.replace(/:$/, '')
  } catch {
    return null
  }
}

// Demande d'un site (session.setPermissionRequestHandler).
export function handlePermissionRequest(
  page: Electron.WebContents,
  permission: string,
  callback: (granted: boolean) => void,
  details:
    | Electron.PermissionRequest
    | Electron.FilesystemPermissionRequest
    | Electron.MediaAccessPermissionRequest
    | Electron.OpenExternalPermissionRequest
): void {
  if (isGrantedToPage(page, permission)) {
    callback(true)
    return
  }
  const kinds = requestedKinds(permission, details)
  // Le site qui demande : celui du frame à l'origine de la demande (un
  // lecteur de visio intégré dans une autre page, par exemple).
  const origin =
    'securityOrigin' in details && details.securityOrigin
      ? siteOrigin(details.securityOrigin)
      : siteOrigin(details.requestingUrl)
  // Seules les pages des onglets peuvent obtenir une autorisation, jamais
  // les interfaces de Plume.
  if (!kinds || !origin || page.isDestroyed() || !tabsOf(page)) {
    callback(false)
    return
  }
  const state = pageState(page)
  const decision = decide(page, origin, kinds)
  if (decision !== 'ask') {
    grant(page, kinds, callback, decision === 'allow')
    return
  }
  state.pending.push({
    id: nextRequestId++,
    origin,
    kinds,
    externalProtocol: permission === 'openExternal' ? externalProtocol(details) : null,
    callback
  })
  waitingPages.add(page)
  notifyPending()
}

// Vérification d'un site (session.setPermissionCheckHandler) : oui seulement
// si c'est autorisé. Electron ne connaît pas l'état « à demander » : un site
// qui n'a pas encore de réponse lit « refusé », et la plupart demandent alors
// l'autorisation (getUserMedia, getCurrentPosition…).
export function checkPermission(
  page: Electron.WebContents | null,
  permission: string,
  requestingOrigin: string,
  details: Electron.PermissionCheckHandlerHandlerDetails
): boolean {
  if (isGrantedToPage(page, permission)) return true
  const kind =
    permission === 'media'
      ? details.mediaType === 'video'
        ? 'camera'
        : details.mediaType === 'audio'
          ? 'microphone'
          : undefined
      : CHROMIUM_PERMISSIONS[permission]
  const origin = siteOrigin(requestingOrigin)
  if (!kind || !origin) return false
  // Sans page (service worker d'un site), seul un choix mémorisé compte.
  if (!page) return sites.get(origin)?.[kind] === 'allow'
  return !page.isDestroyed() && tabsOf(page) !== null && decide(page, origin, [kind]) === 'allow'
}

// Demande à afficher pour une page : la plus ancienne en attente, null s'il n'y en a pas.
export function pendingPrompt(page: Electron.WebContents): PermissionPromptState | null {
  const request = pages.get(page)?.pending[0]
  if (!request) return null
  return {
    id: request.id,
    site: formatSite(request.origin),
    kinds: askedKinds(page, request),
    externalProtocol: request.externalProtocol,
    isPrivate: isPrivateSession(page.session)
  }
}

// Appelée à chaque changement des demandes en attente, dans toutes les fenêtres.
export function onPendingChange(listener: () => void): void {
  pendingListeners.push(listener)
}

// Réponse de l'utilisateur à une demande affichée sur une page. Sans effet si
// la demande n'est plus en attente (la page a changé entre-temps). Dans une
// fenêtre privée, rien n'est mémorisé : « Toujours autoriser » vaut une fois,
// « Refuser » refuse cette fois.
export function answerPermissionRequest(
  page: Electron.WebContents,
  id: PermissionRequestId,
  answer: PermissionAnswer
): void {
  const state = pages.get(page)
  const request = state?.pending.find((other) => other.id === id)
  if (!state || !request) return
  const kinds = askedKinds(page, request)
  const given = isPrivateSession(page.session) ? PRIVATE_ANSWERS[answer] : answer
  switch (given) {
    case 'once': {
      const once = state.once.get(request.origin) ?? new Set()
      for (const kind of kinds) once.add(kind)
      state.once.set(request.origin, once)
      break
    }
    case 'always':
    case 'deny': {
      const decisions = { ...sites.get(request.origin) }
      for (const kind of kinds) decisions[kind] = given === 'always' ? 'allow' : 'deny'
      sites.set(request.origin, decisions)
      saveSites()
      break
    }
    // Ignorée : refusée cette fois, sans rien mémoriser.
    case 'dismiss':
      state.pending.splice(state.pending.indexOf(request), 1)
      respond(request.callback, false)
      if (state.pending.length === 0) waitingPages.delete(page)
      notifyPending()
      return
  }
  // La réponse vaut aussi pour les autres demandes en attente qu'elle tranche
  // (le même site dans un autre onglet, par exemple).
  settlePending()
}

// Change une autorisation d'un site depuis les paramètres ; « ask » oublie le
// choix mémorisé. Une demande en attente que cela tranche reçoit sa réponse.
export function setSitePermission(
  origin: string,
  kind: PermissionKind,
  setting: PermissionSetting
): void {
  // Les autres choix du site, puis le nouveau.
  const decisions: Decisions = Object.fromEntries(
    Object.entries(sites.get(origin) ?? {}).filter(([other]) => other !== kind)
  )
  if (setting !== 'ask') decisions[kind] = setting
  if (decisions[kind] === sites.get(origin)?.[kind]) return
  if (Object.keys(decisions).length === 0) sites.delete(origin)
  else sites.set(origin, decisions)
  saveSites()
  settlePending()
}

// Oublie tous les choix mémorisés d'un site : il devra tout redemander.
export function forgetSite(origin: string): void {
  if (!sites.delete(origin)) return
  saveSites()
}

// À appeler une seule fois au démarrage, avant d'ouvrir les onglets.
export function setupPermissions(): void {
  sites = loadSites()
  ipcMain.handle(IPC_CHANNELS.permissionsGetState, (event) => {
    if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
    return getState()
  })
}
