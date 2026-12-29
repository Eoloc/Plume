// Actions des commandes du registre (src/shared/commands.ts). Une commande se
// lance de deux façons, qui aboutissent toutes deux à runCommand :
// - par son raccourci clavier, intercepté ici avant d'atteindre la page ou
//   l'interface (ou par Ctrl+molette sur une page, pour le zoom) ;
// - depuis l'interface, par IPC (boutons, palette).
//
// Une commande agit dans la fenêtre d'où elle part : dans une fenêtre privée,
// le zoom n'est retenu qu'en mémoire et les téléchargements sont ceux de la
// fenêtre (src/main/private-window.ts).

import { app, BrowserWindow, dialog, ipcMain, Menu, screen } from 'electron'
import {
  adblockSiteOf,
  isAdblockLevel,
  isAdblockSite,
  isBlockingLevel,
  isFilterListId,
  type AdblockLevel
} from '../shared/adblock'
import type { ArchivedTabId } from '../shared/archive'
import {
  MAX_BOOKMARK_TITLE_LENGTH,
  type BookmarkId,
  type BookmarkParent
} from '../shared/bookmarks'
import { isImportContent, MAX_IMPORT_SOURCE_ID_LENGTH } from '../shared/browser-import'
import {
  colorCommands,
  COMMANDS,
  isCommandId,
  type CommandArgs,
  type CommandId
} from '../shared/commands'
import type { DownloadId } from '../shared/downloads'
import type { Bounds, DevToolsDock } from '../shared/layout'
import {
  extensionIdFromStore,
  isExtensionId,
  MAX_STORE_ADDRESS_LENGTH,
  WEB_STORE_URL
} from '../shared/extensions'
import { appOfCommand, appOfUrl } from '../shared/apps'
import type { HistoryEntryId } from '../shared/history'
import { callDeviceLabel } from '../shared/media-call'
import { repeatLabel, shuffleLabel } from '../shared/media-modes'
import {
  isMailAccountColor,
  isMailAccountId,
  isMailAccountName,
  isMailClientValue,
  isSignatureInput,
  type MailPageCommand
} from '../shared/mail'
import { isPassword, isPasswordId, isPasswordPromptAnswer, isUsername } from '../shared/passwords'
import {
  type ColorWheelRequest,
  IPC_CHANNELS,
  MAX_ADDRESS_LENGTH,
  MAX_FIND_TEXT_LENGTH,
  type MediaMenuState,
  type TabId
} from '../shared/ipc'
import { formatDomain, isWebUrl, resolveAddress, searchUrl } from '../shared/address'
import {
  isPermissionAnswer,
  isPermissionKind,
  isPermissionSetting,
  isSiteOrigin,
  siteOrigin
} from '../shared/permissions'
import { isNoteId } from '../shared/notes'
import { isPassage } from '../shared/quick-note'
import { isQuickShortcut } from '../shared/quick-shortcut'
import { isFirstName, type SleepDelay, type TidyDelay } from '../shared/settings'
import { isTintColor, parseTintColor, tintOf, type TintColor } from '../shared/custom-color'
import {
  sessionKey,
  SPACE_SHORTCUT_COUNT,
  type ProfileId,
  type SpaceId,
  type SpaceState
} from '../shared/spaces'
import type { SpaceProtection } from '../shared/tab-sleep'
import { isTabSendArg } from '../shared/tab-transfer'
import { muteToggleLabel, TAB_VOLUME_COMMAND_STEP } from '../shared/tab-audio'
import { RELEASES_URL, releaseUrl, upcomingVersion } from '../shared/updates'
import { DEFAULT_ZOOM, nextZoom } from '../shared/zoom'
import {
  refreshAdblockPages,
  resetAdblockLists,
  setAdblockList,
  setSiteAdblockLevel,
  toggleSiteAdblock,
  updateAdblock
} from './adblock'
import { takeArchivedTab } from './archive'
import { getAppsBubble } from './apps-bubble'
import { getBar, type Bar } from './bar'
import {
  addBookmark,
  confirmClearGrid,
  createBookmarkFolder,
  deleteBookmarkFolder,
  findBookmark,
  findPinnedBookmark,
  getBookmark,
  getBookmarkFolder,
  groupBookmarks,
  isInGrid,
  moveBookmark,
  openBookmark,
  openBookmarkFolder,
  openBookmarkInNewTab,
  removeBookmark,
  tidyGridBySite,
  togglePinnedBookmark,
  updateBookmark
} from './bookmarks'
import { importFromBrowser, tidyImportedBookmarks } from './browser-import'
import {
  checkDownloadFiles,
  chooseDownloadFolder,
  clearDownloads,
  downloadOnce,
  openDownloadFolder,
  removeDownload,
  runDownloadAction
} from './downloads'
import {
  activateExtension,
  installExtensionFrom,
  openExtensionOptions,
  removeExtension,
  removeProfileExtensions,
  setExtensionEnabled,
  setExtensionPinned,
  updateWindowExtensions
} from './extensions'
import { openExtensionLog } from './extension-log'
import { getDayOpening, replayDayOpening } from './day-opening'
import { getDefaultBrowserState, makeDefaultBrowser } from './default-browser'
import type { DevToolsPanel } from './devtools'
import { getFindBar, type FindBar } from './find-bar'
import { clearHistory, deleteHistoryEntry } from './history'
import { windowFromEvent } from './ipc-guard'
import {
  getMailAccounts,
  setMailClient,
  setMailSignature,
  setOutlookClient,
  updateMailAccount
} from './mail/accounts'
import {
  clearMailStorage,
  connectMailAccount,
  forgetMailImageSenders,
  goBackInMail,
  importGmailSignature,
  openMailBox,
  openMailCompose,
  openAddAccount,
  removeMailAccountWithConfirm,
  requestMailRefresh,
  runMailPageCommand,
  setMailGrouping,
  setMailRemoteImages
} from './mail'
import type { MailCategory } from '../shared/mail-categories'
import { openMailLog } from './mail/mail-log'
import { getPageErrors, reloadPage } from './page-errors'
import { windowOf } from './page-window'
import { getPalette, type Palette } from './palette'
import { getPanels, type Panels } from './panels'
import {
  allowSite,
  chooseAutofill,
  copyPassword,
  editPassword,
  exportPasswordsCsv,
  fillActivePage,
  importPasswordsCsv,
  removePassword
} from './passwords'
import { getPermissionPrompt, type PermissionPrompt } from './permission-prompt'
import { forgetSite, setSitePermission } from './permissions'
import { getPreview, type Preview } from './preview'
import { printPage, savePageAsPdf } from './print'
import { isPrivateWindow } from './private-window'
import { getQuickNotes } from './quick-note'
import { isRecordingShortcut, setQuickShortcut } from './quick-note/shortcut'
import { getRecentColors, rememberColor } from './recent-colors'
import { getSettings, updateSettings } from './settings'
import { matchShortcut } from './shortcuts'
import { spaceDotImage } from './space-dot'
import { deleteVault } from './password-vault'
import {
  createProfile,
  createSpace,
  deleteProfile,
  deleteSpace,
  getProfiles,
  getProfileSpaces,
  getSpace,
  getSpaces,
  isLastSpaceOfProfile,
  isProfileId,
  isProfileName,
  isSpaceId,
  isSpaceName,
  moveSpace,
  updateProfile,
  updateSpace
} from './spaces'
import { moveToNewWindow, moveToOtherWindow } from './tab-windows'
import { getTabManager, type TabManager } from './tabs'
import { setTheme, toggleTheme } from './theme'
import { chooseAppsFolder } from './apps-folder'
import { openNewNote, openNote } from './notes'
import { openNewTask } from './tasks'
import { checkForUpdates, getUpdateState, installUpdate, latestManualUpdate } from './updates'
import { toggleUserVerification } from './user-verification'
import { clearProfileSession, clearSiteCache } from './web-session'
import { setSiteZoom } from './zoom'
import { getZoomBubble, type ZoomBubble } from './zoom-bubble'

// Ce sur quoi agissent les commandes dans une fenêtre.
interface CommandContext {
  window: Electron.BrowserWindow
  tabs: TabManager
  palette: Palette
  bar: Bar
  panels: Panels
  findBar: FindBar
  zoomBubble: ZoomBubble
  permissionPrompt: PermissionPrompt
  preview: Preview
  // La commande montre un onglet ou un espace, même déjà affiché : la page de
  // Plume ouverte par-dessus (paramètres, historique…) se ferme (PLU-128).
  // Sans effet quand la commande vient de cette page elle-même.
  uncoverPage: () => void
  // Lance l'entrée choisie dans un menu natif. Ouvert depuis la barre, il
  // ferme aussi cette page, comme un clic sur un bouton de la barre.
  runFromMenu: (id: CommandId, arg?: unknown) => void
}

interface CommandHandler<Arg> {
  // Vérifie l'argument reçu : il peut venir de l'interface, à qui le main ne
  // fait pas confiance aveuglément.
  isValidArg: (arg: unknown) => arg is Arg
  run: (context: CommandContext, arg: Arg) => void
}

function isNothing(arg: unknown): arg is undefined {
  return arg === undefined
}

function isBoolean(arg: unknown): arg is boolean {
  return typeof arg === 'boolean'
}

// Une largeur (ou une hauteur) en pixels ; la barre ou les outils de
// développement la ramènent ensuite entre leurs limites.
function isWidth(arg: unknown): arg is number {
  return typeof arg === 'number' && Number.isFinite(arg)
}

// Une part de largeur entre 0 et 1 ; la vue partagée la ramène ensuite entre ses limites.
function isRatio(arg: unknown): arg is number {
  return typeof arg === 'number' && arg >= 0 && arg <= 1
}

function isAddress(arg: unknown): arg is string {
  return typeof arg === 'string' && arg.length <= MAX_ADDRESS_LENGTH
}

// Un identifiant d'onglet valide est un entier positif ; le gestionnaire
// vérifie ensuite qu'il désigne bien un onglet de la fenêtre.
function isTabId(arg: unknown): arg is TabId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// De même pour un onglet archivé.
function isArchivedTabId(arg: unknown): arg is ArchivedTabId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// De même pour une page de l'historique.
function isHistoryEntryId(arg: unknown): arg is HistoryEntryId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// De même pour un favori.
function isBookmarkId(arg: unknown): arg is BookmarkId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// De même pour un téléchargement.
function isDownloadId(arg: unknown): arg is DownloadId {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

// Position dans une liste (onglets, favoris) : un entier positif ou nul ; une
// position trop grande est ramenée à la fin de la liste.
function isIndex(arg: unknown): arg is number {
  return Number.isSafeInteger(arg) && (arg as number) >= 0
}

// Adresse d'une page web : un lien ne doit pas ouvrir file:, javascript:…
function isWebAddress(arg: unknown): arg is string {
  return isAddress(arg) && isWebUrl(arg)
}

function isFindText(arg: unknown): arg is string {
  return typeof arg === 'string' && arg.length <= MAX_FIND_TEXT_LENGTH
}

// Point de la page, en pixels depuis son coin supérieur gauche.
function isPoint(arg: unknown): arg is { x: number; y: number } {
  if (typeof arg !== 'object' || arg === null) return false
  const { x, y } = arg as Record<string, unknown>
  return Number.isSafeInteger(x) && Number.isSafeInteger(y)
}

// Menu d'un espace : l'espace, et le point du clic dans la vue de la barre.
function isSpaceMenuArg(arg: unknown): arg is CommandArgs['space.menu'] {
  return isPoint(arg) && isSpaceId((arg as Record<string, unknown>)['id'])
}

// Notice des onglets rangés (TidyNotice.id).
function isTidyNoticeId(arg: unknown): arg is number {
  return Number.isSafeInteger(arg) && (arg as number) > 0
}

function isPermissionAnswerArg(arg: unknown): arg is CommandArgs['permissions.answer'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, answer } = arg as Record<string, unknown>
  return Number.isSafeInteger(id) && (id as number) > 0 && isPermissionAnswer(answer)
}

function isPermissionSetArg(arg: unknown): arg is CommandArgs['permissions.set'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { origin, kind, setting } = arg as Record<string, unknown>
  return isSiteOrigin(origin) && isPermissionKind(kind) && isPermissionSetting(setting)
}

function isAdblockSiteArg(arg: unknown): arg is CommandArgs['adblock.setSite'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { site, level } = arg as Record<string, unknown>
  return isAdblockSite(site) && (level === null || isAdblockLevel(level))
}

function isAdblockListArg(arg: unknown): arg is CommandArgs['adblock.setList'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { level, list, enabled } = arg as Record<string, unknown>
  return isBlockingLevel(level) && isFilterListId(list) && typeof enabled === 'boolean'
}

function isExtensionEnabledArg(arg: unknown): arg is CommandArgs['extensions.setEnabled'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, enabled } = arg as Record<string, unknown>
  return isExtensionId(id) && typeof enabled === 'boolean'
}

function isExtensionPinnedArg(arg: unknown): arg is CommandArgs['extensions.setPinned'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, pinned } = arg as Record<string, unknown>
  return isExtensionId(id) && typeof pinned === 'boolean'
}

function isStoreAddress(arg: unknown): arg is string {
  return typeof arg === 'string' && arg.length <= MAX_STORE_ADDRESS_LENGTH
}

function isAutofillChoice(arg: unknown): arg is CommandArgs['passwords.autofill'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, choice } = arg as Record<string, unknown>
  return Number.isSafeInteger(id) && (id as number) > 0 && (choice === null || isPasswordId(choice))
}

function isPasswordUpdate(arg: unknown): arg is CommandArgs['passwords.update'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, username, password } = arg as Record<string, unknown>
  return isPasswordId(id) && isUsername(username) && isPassword(password)
}

function isPasswordAnswer(arg: unknown): arg is CommandArgs['passwords.answer'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, answer } = arg as Record<string, unknown>
  return Number.isSafeInteger(id) && (id as number) > 0 && isPasswordPromptAnswer(answer)
}

function isTabMove(arg: unknown): arg is CommandArgs['tab.move'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, index, pinned, leaveSplit } = arg as Record<string, unknown>
  return isTabId(id) && isIndex(index) && isBoolean(pinned) && optional(isBoolean)(leaveSplit)
}

// Moment où aller dans une piste du mini-lecteur : un nombre de secondes, et
// l'onglet de la piste s'il est donné.
// Un volume de 0 à 1, ou un pas de −1 à 1, pas les deux.
function isVolumeChange(arg: unknown): arg is CommandArgs['tab.setVolume'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, volume, delta } = arg as Record<string, unknown>
  if (!optional(isTabId)(id)) return false
  const isBetween = (value: unknown, min: number, max: number): boolean =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
  return volume === undefined
    ? isBetween(delta, -1, 1)
    : delta === undefined && isBetween(volume, 0, 1)
}

function isMediaSeek(arg: unknown): arg is CommandArgs['media.seek'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, time } = arg as Record<string, unknown>
  return optional(isTabId)(id) && typeof time === 'number' && Number.isFinite(time) && time >= 0
}

function isSplitMerge(arg: unknown): arg is CommandArgs['split.merge'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, target, side } = arg as Record<string, unknown>
  return isTabId(id) && isTabId(target) && (side === undefined || side === 0 || side === 1)
}

function isBookmarkAdd(arg: unknown): arg is CommandArgs['bookmark.add'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { tabId, index, folder } = arg as Record<string, unknown>
  return isTabId(tabId) && isIndex(index) && optional(isBookmarkId)(folder)
}

function isBookmarkGroup(arg: unknown): arg is CommandArgs['bookmark.group'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, target } = arg as Record<string, unknown>
  return isBookmarkId(id) && isBookmarkId(target)
}

// Place d'une tuile dans la vue de la barre : des nombres finis, une taille positive.
function isAnchor(arg: unknown): arg is Bounds {
  if (typeof arg !== 'object' || arg === null) return false
  const { x, y, width, height } = arg as Record<string, unknown>
  return (
    [x, y, width, height].every(Number.isFinite) &&
    (width as number) >= 0 &&
    (height as number) >= 0
  )
}

function isShowFolder(arg: unknown): arg is CommandArgs['bookmark.showFolder'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, anchor } = arg as Record<string, unknown>
  return isBookmarkId(id) && isAnchor(anchor)
}

// Domaine d'un site de la grille (le main vérifie qu'il en a assez de favoris), ou null : tous.
function isSiteDomain(arg: unknown): arg is string | null {
  return arg === null || (typeof arg === 'string' && arg.length <= MAX_ADDRESS_LENGTH)
}

// La grille, la racine des favoris (null) ou un dossier ; le main vérifie
// ensuite que le dossier existe.
function isBookmarkParent(arg: unknown): arg is BookmarkParent {
  return arg === 'grid' || arg === null || isBookmarkId(arg)
}

function isBookmarkMove(arg: unknown): arg is CommandArgs['bookmark.move'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, parent, index } = arg as Record<string, unknown>
  return isBookmarkId(id) && isBookmarkParent(parent) && isIndex(index)
}

function isImportSourceId(arg: unknown): arg is string {
  return typeof arg === 'string' && arg.length <= MAX_IMPORT_SOURCE_ID_LENGTH
}

function isMailRename(arg: unknown): arg is CommandArgs['mail.renameAccount'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, name } = arg as Record<string, unknown>
  return isMailAccountId(id) && isMailAccountName(name)
}

function isMailColor(arg: unknown): arg is CommandArgs['mail.colorAccount'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, color } = arg as Record<string, unknown>
  return isMailAccountId(id) && isMailAccountColor(color)
}

function isMailSignatureArg(arg: unknown): arg is CommandArgs['mail.setSignature'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, html, withReplies } = arg as Record<string, unknown>
  return isMailAccountId(id) && isSignatureInput(html) && typeof withReplies === 'boolean'
}

function isMailClient(arg: unknown): arg is CommandArgs['mail.setClient'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { clientId, clientSecret } = arg as Record<string, unknown>
  return isMailClientValue(clientId) && isMailClientValue(clientSecret)
}

function isOutlookClient(arg: unknown): arg is CommandArgs['mail.setOutlookClient'] {
  if (typeof arg !== 'object' || arg === null) return false
  return isMailClientValue((arg as Record<string, unknown>)['clientId'])
}

// Identifiants enregistrés chiffrés ; sinon (pas de chiffrement du système),
// une fenêtre le dit.
function warnUnsaved(window: Electron.BrowserWindow, isSaved: boolean): void {
  if (isSaved || window.isDestroyed()) return
  void dialog.showMessageBox(window, {
    type: 'warning',
    message: 'Identifiants non enregistrés',
    detail:
      'Le chiffrement du système est indisponible : Plume refuse de les enregistrer en clair.',
    buttons: ['OK'],
    noLink: true
  })
}

// Commande de la page de Plume Mail (archiver, répondre…) : la page affichée
// l'applique au fil choisi. Rien dans une fenêtre privée, qui n'a pas Plume Mail.
function mailPageCommand(command: MailPageCommand): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: ({ window }) => {
      if (!isPrivateWindow(window)) runMailPageCommand(window, command)
    }
  }
}

// L'une des quatre boîtes de Plume Mail (PLU-136) ; sans compte connecté, Plume
// Mail s'ouvre sur son accueil.
function mailBoxCommand(box: MailCategory): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: ({ window, tabs, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      if (!openMailBox(window, box)) tabs.showMail()
    }
  }
}

// Un nouveau nom, ou une nouvelle adresse qui doit être une page web.
function isBookmarkUpdate(arg: unknown): arg is CommandArgs['bookmark.update'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, title, url } = arg as Record<string, unknown>
  if (!isBookmarkId(id)) return false
  if (title !== undefined) {
    return (
      url === undefined && typeof title === 'string' && title.length <= MAX_BOOKMARK_TITLE_LENGTH
    )
  }
  return isAddress(url) && isWebUrl(url)
}

// Un profil d'un autre navigateur : le main vérifie ensuite qu'il l'a bien trouvé.
function isImportRun(arg: unknown): arg is CommandArgs['import.run'] {
  if (typeof arg !== 'object' || arg === null) return false
  const { sourceId, content } = arg as Record<string, unknown>
  return isImportSourceId(sourceId) && isImportContent(content)
}

// Nouvelle place des outils de développement : les outils ouverts dans
// chaque fenêtre la prennent tout de suite.
function setDevToolsDock(dock: DevToolsDock): void {
  updateSettings({ devToolsDock: dock })
  for (const window of BrowserWindow.getAllWindows()) getTabManager(window)?.applyDevToolsDock()
}

// Favori visé par une commande : celui donné, sinon celui de la page affichée.
function targetBookmark(tabs: TabManager, id: BookmarkId | undefined): BookmarkId | null {
  if (id !== undefined) return getBookmark(id)?.id ?? null
  const url = tabs.getTabState()?.url
  return url ? (findBookmark(url)?.id ?? null) : null
}

// Zoome la page affichée (celle de l'onglet actif, ou de l'aperçu ouvert)
// d'un palier (direction 1 ou -1), ou la remet à 100 % (0). Le zoom est
// mémorisé pour son site : tous les onglets ouverts sur ce site le prennent,
// dans toutes les fenêtres (dans une fenêtre privée, seulement dans celle-ci).
// La bulle montre le pourcentage, même déjà au bout des paliers (PLU-116).
function zoomActivePage({ tabs, zoomBubble }: CommandContext, direction: 1 | -1 | 0): void {
  const page = tabs.getShownPage()
  if (!page) return
  const zoom = Math.round(page.getZoomFactor() * 100)
  const next = direction === 0 ? DEFAULT_ZOOM : nextZoom(zoom, direction)
  if (next !== zoom) {
    if (!setSiteZoom(page.getURL(), next, page.session)) return
    for (const window of BrowserWindow.getAllWindows()) getTabManager(window)?.applySiteZoom()
  }
  zoomBubble.show(page, next)
}

// Site de la page affichée, tel que le bloqueur de publicités le retient ;
// null pour une page qui n'est pas un site web.
function shownAdblockSite(tabs: TabManager): string | null {
  const page = tabs.getShownPage()
  return page ? adblockSiteOf(page.getURL()) : null
}

// Le bloqueur a changé de niveau : la page affichée se recharge pour le
// prendre en compte (comme dans Dia), si elle est sur ce site (ou, sans site
// précisé, quel que soit son site).
function reloadShownPage(tabs: TabManager, site: string | null = null): void {
  const page = tabs.getShownPage()
  const pageSite = page ? adblockSiteOf(page.getURL()) : null
  if (!page || pageSite === null) return
  if (site === null || pageSite === site || pageSite.endsWith(`.${site}`)) page.reload()
}

// Installe une extension du store ; déjà installée, les paramètres la montrent.
async function installFromStore(window: Electron.BrowserWindow, address: string): Promise<void> {
  const result = await installExtensionFrom(window, address)
  if (result === 'alreadyInstalled' && !window.isDestroyed()) {
    getPanels(window)?.open('settings', null, 'extensions')
  }
}

// Nouveau niveau global du bloqueur.
function setAdblockLevel(tabs: TabManager, level: AdblockLevel): void {
  if (getSettings().adblockLevel === level) return
  updateSettings({ adblockLevel: level })
  refreshAdblockPages()
  reloadShownPage(tabs)
}

// Affiche un autre espace de la fenêtre (pas dans une fenêtre privée, qui
// n'en a pas), au besoin avec son profil. Un aperçu ouvert se ferme : il
// appartient à l'espace qu'on quitte. Comme au démarrage, un espace sans page
// ouvre la palette.
function showSpace(context: CommandContext, id: SpaceId): void {
  const { tabs, palette, preview } = context
  const current = tabs.getSpace()
  if (!current || !getSpace(id)) return
  context.uncoverPage()
  if (current.id === id) return
  preview.close()
  tabs.switchSpace(id)
  if (!tabs.isShowingPage()) palette.open('search')
}

// Affiche l'onglet d'une piste du mini-lecteur (PLU-90), par défaut celle
// qu'il affiche : son espace d'abord s'il n'est pas affiché (la barre joue
// l'animation du changement d'espace), puis l'onglet lui-même.
function showMediaTab(context: CommandContext, id: TabId | undefined): void {
  const { tabs, preview } = context
  const track = tabs.getMediaTrack(id)
  if (!track) return
  const current = tabs.getSpace()
  if (track.spaceId !== null && current && track.spaceId !== current.id) {
    preview.close()
    tabs.switchSpace(track.spaceId)
  }
  tabs.activate(track.tabId)
}

// Vide le cache du site d'une page, dans la session de celle-ci (donc de son
// profil), puis la recharge sans le cache (PLU-115). Un échec n'annonce rien :
// la page est quand même redemandée en entier au serveur.
async function clearCacheAndReload(tabs: TabManager, page: Electron.WebContents): Promise<void> {
  const url = page.getURL()
  if (!isWebUrl(url)) return
  try {
    await clearSiteCache(page.session, url)
    tabs.showCacheNotice(formatDomain(url))
  } catch (error) {
    console.error('Plume : impossible de vider le cache du site', error)
  }
  if (!page.isDestroyed()) reloadPage(page, true)
}

// Affiche un autre profil, sur le dernier espace qu'on y a affiché.
function showProfile(context: CommandContext, id: ProfileId): void {
  const current = context.tabs.getProfile()
  const space = getProfileSpaces(id)[0]
  if (!current || !space) return
  context.uncoverPage()
  if (current.id === id) return
  context.preview.close()
  context.tabs.switchProfile(id)
  if (!context.tabs.isShowingPage()) context.palette.open('search')
}

// Espaces du profil affiché, dans l'ordre de la barre.
function shownProfileSpaces(tabs: TabManager): SpaceState[] {
  const profile = tabs.getProfile()
  return profile ? getProfileSpaces(profile.id) : []
}

// Ctrl+1 à Ctrl+9 : l'espace du profil affiché à cette place, s'il existe.
function goToSpace(position: number): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: (context) => {
      const space = shownProfileSpaces(context.tabs)[position - 1]
      if (space) showSpace(context, space.id)
    }
  }
}

// Espace voisin de l'espace affiché dans son profil (step : 1 pour le
// suivant, -1 pour le précédent). On ne fait pas le tour et on ne passe
// jamais à un autre profil : comme le glissement à deux doigts, qui bute sur
// le premier et le dernier espace du profil.
function goToNeighborSpace(step: 1 | -1): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: (context) => {
      const current = context.tabs.getSpace()
      if (!current) return
      const spaces = shownProfileSpaces(context.tabs)
      const neighbor = spaces[spaces.findIndex(({ id }) => id === current.id) + step]
      if (neighbor) showSpace(context, neighbor.id)
    }
  }
}

// Profil voisin du profil affiché dans l'ordre de la barre, sans faire le tour.
function goToNeighborProfile(step: 1 | -1): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: (context) => {
      const current = context.tabs.getProfile()
      if (!current) return
      const profiles = getProfiles()
      const neighbor = profiles[profiles.findIndex(({ id }) => id === current.id) + step]
      if (neighbor) showProfile(context, neighbor.id)
    }
  }
}

// Nouvelle couleur de l'espace affiché (la teinte du cadre).
// Un espace encore sans page (qu'on vient de créer) ouvre ensuite la palette,
// pour y saisir la première adresse.
// Délais des onglets inactifs (PLU-93), communs à toutes les fenêtres.
function setSleepDelay(sleepDelay: SleepDelay): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ sleepDelay })
    }
  }
}

function setTidyDelay(tidyDelay: TidyDelay): CommandHandler<undefined> {
  return {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ tidyDelay })
    }
  }
}

// Protection d'un espace (PLU-93), par défaut de l'espace affiché ;
// enregistrée dans spaces.json, commune à toutes les fenêtres.
function protectSpace(protection: SpaceProtection): CommandHandler<SpaceId | undefined> {
  return {
    isValidArg: optional(isSpaceId),
    run: ({ tabs }, id) => {
      const target = id ?? tabs.getSpace()?.id
      if (target !== undefined) updateSpace(target, { protection })
    }
  }
}

// Couleur à montrer en aperçu, null pour arrêter l'aperçu.
function isPreviewColor(arg: unknown): arg is TintColor | null {
  return arg === null || isTintColor(arg)
}

// Couleur choisie sur le cercle, avec l'espace ou le profil à colorer (leurs
// identifiants ont la même forme).
function isColorArg(arg: unknown): arg is { id: SpaceId; color: TintColor } {
  if (typeof arg !== 'object' || arg === null) return false
  const { id, color } = arg as Record<string, unknown>
  return isSpaceId(id) && isTintColor(color)
}

// Nouvelle couleur de l'espace affiché. Un espace encore vide ouvre ensuite la
// palette, pour y saisir la première adresse.
function colorSpace({ tabs, bar, palette }: CommandContext, color: TintColor): void {
  const space = tabs.getSpace()
  if (!space) return
  updateSpace(space.id, { color })
  // L'aperçu s'arrête une fois la couleur enregistrée, sans clignoter.
  bar.setColorPreview(null)
  if (!tabs.isShowingPage()) palette.open('search')
}

// Nouvelle couleur du profil affiché (sa pastille), de même.
function colorProfile({ tabs, bar, palette }: CommandContext, color: TintColor): void {
  const profile = tabs.getProfile()
  if (!profile) return
  updateProfile(profile.id, { color })
  bar.setColorPreview(null)
  if (!tabs.isShowingPage()) palette.open('search')
}

// Ouvre le cercle de couleurs (PLU-118).
function openColorWheel(panels: Panels, request: Omit<ColorWheelRequest, 'recent'>): void {
  panels.open('colorWheel', null, null, null, { ...request, recent: getRecentColors() })
}

// Supprime le profil affiché, après confirmation (boîte de dialogue native) :
// ses espaces disparaissent, leurs onglets rejoignent les onglets archivés
// (src/main/tabs.ts), puis ses données de connexion sont effacées du disque.
// Le dernier profil reste.
async function deleteShownProfile({ window, tabs }: CommandContext): Promise<void> {
  const profile = tabs.getProfile()
  if (!profile || getProfiles().length < 2) return
  const spaces = getProfileSpaces(profile.id).map(({ name }) => `« ${name} »`)
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: `Supprimer le profil « ${profile.name} » ?`,
    detail:
      `${spaces.length > 1 ? 'Ses espaces' : 'Son espace'} ${spaces.join(', ')} ` +
      `${spaces.length > 1 ? 'disparaissent' : 'disparaît'} : les onglets rejoignent les ` +
      'onglets archivés.\n\nSes données de connexion sont effacées de cet ordinateur : ' +
      'cookies et comptes connectés, stockage des sites, mots de passe enregistrés et ' +
      'extensions.\n\nLes favoris et l’historique, communs à tous les profils, restent.',
    buttons: ['Annuler', 'Supprimer le profil'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  if (response !== 1) return
  const deleted = deleteProfile(profile.id)
  if (!deleted) return
  const key = sessionKey(deleted.session)
  await Promise.all([
    clearProfileSession(deleted.session),
    deleteVault(key),
    removeProfileExtensions(key)
  ]).catch((error: unknown) => {
    console.error('Plume : données du profil supprimé non effacées', error)
  })
}

// Onglet à envoyer vers l'espace que la palette va proposer (commande
// tab.moveToSpace, PLU-106), par fenêtre.
const paletteTabs = new WeakMap<Electron.BrowserWindow, TabId>()

// Entrée « Envoyer vers l'espace » du menu d'un onglet (PLU-106) : les autres
// espaces du profil affiché, dans l'ordre de la barre, avec leur pastille et
// leur raccourci (Ctrl+1…), puis les autres profils, chacun avec ses espaces,
// où la page se rouvre avec les connexions de ce profil. Maj enfoncée au
// clic : on suit l'onglet. Rien s'il n'y a aucun autre espace.
function sendToSpaceItems(
  { tabs, runFromMenu }: CommandContext,
  id: TabId
): Electron.MenuItemConstructorOptions[] {
  const current = tabs.getSpace()
  if (!current) return []
  const spaceItem = (
    space: SpaceState,
    position: number | null
  ): Electron.MenuItemConstructorOptions => {
    const command = position === null ? '' : `space.go${String(position + 1)}`
    const shortcut =
      position !== null && position < SPACE_SHORTCUT_COUNT && isCommandId(command)
        ? COMMANDS[command].shortcuts[0]
        : undefined
    return {
      label: space.name,
      icon: spaceDotImage(tintOf(space.color).swatch, true),
      // Le raccourci est seulement rappelé : il affiche l'espace.
      ...(shortcut ? { accelerator: shortcut, registerAccelerator: false } : {}),
      click: (_item, _window, event) => {
        runFromMenu('tab.sendToSpace', { id, spaceId: space.id, go: event.shiftKey })
      }
    }
  }
  const own = getProfileSpaces(current.profileId).flatMap((space, position) =>
    space.id === current.id ? [] : [spaceItem(space, position)]
  )
  const others = getProfiles().flatMap((profile): Electron.MenuItemConstructorOptions[] => {
    const spaces = getProfileSpaces(profile.id)
    if (profile.id === current.profileId || spaces.length === 0) return []
    return [
      {
        label: profile.name,
        icon: spaceDotImage(tintOf(profile.color).swatch, false),
        submenu: [
          { label: `Rouvre la page avec les connexions de ${profile.name}`, enabled: false },
          { type: 'separator' },
          ...spaces.map((space) => spaceItem(space, null))
        ]
      }
    ]
  })
  if (own.length === 0 && others.length === 0) return []
  const separator: Electron.MenuItemConstructorOptions[] =
    own.length > 0 && others.length > 0 ? [{ type: 'separator' }] : []
  return [{ label: COMMANDS['tab.sendToSpace'].label, submenu: [...own, ...separator, ...others] }]
}

// Entrées du menu d'un onglet pour en changer la fenêtre (PLU-137) : dans une
// nouvelle, sauf s'il est seul dans la sienne ; dans l'autre, s'il y en a une.
function moveToWindowItems(
  { tabs, runFromMenu }: CommandContext,
  id: TabId
): Electron.MenuItemConstructorOptions[] {
  const { canTearOff, hasOtherWindow } = tabs.getState()
  const commandIds = [
    ...(canTearOff ? (['tab.moveToNewWindow'] as const) : []),
    ...(hasOtherWindow ? (['tab.moveToOtherWindow'] as const) : [])
  ]
  return commandIds.map((commandId) => ({
    label: COMMANDS[commandId].label,
    click: () => {
      runFromMenu(commandId, id)
    }
  }))
}

// Ouvre une nouvelle fenêtre privée : fournie au démarrage par
// src/main/index.ts, qui crée les fenêtres (registerCommands).
let openPrivateWindow: () => void = () => undefined

// Rend un argument facultatif : undefined est aussi accepté.
function optional<T>(isValid: (arg: unknown) => arg is T) {
  return (arg: unknown): arg is T | undefined => arg === undefined || isValid(arg)
}

// Actualiser, quand une application est affichée à la place d'une page.
function refreshApp(window: Electron.BrowserWindow, tabs: TabManager): void {
  if (tabs.getShownApp() === 'mail') requestMailRefresh(window)
}

// L'action de chaque commande. TypeScript exige une entrée par commande du
// registre : on ne peut pas déclarer une commande et oublier son action.
const HANDLERS: { [Id in CommandId]: CommandHandler<CommandArgs[Id]> } = {
  'tab.new': {
    isValidArg: optional(isAddress),
    run: ({ tabs, palette }, address) => {
      // plume://mail affiche Plume Mail, plume://notes affiche Notes.
      const app = address === undefined ? null : appOfUrl(address.trim())
      if (app !== null) {
        tabs.showApp(app)
        return
      }
      // Sans adresse, pas d'onglet vide : la palette s'ouvre, et l'onglet n'est
      // créé qu'une fois l'adresse ou la recherche choisie (comme dans Arc).
      const url = address === undefined ? null : resolveAddress(address, getSettings().searchEngine)
      if (url === null) palette.toggle('newTab')
      else tabs.create({ url, activate: true, openerId: null })
    }
  },
  // Sans onglet précisé (Ctrl+W), un aperçu ouvert se ferme avant l'onglet,
  // et l'application affichée se range (ce n'est pas un onglet).
  'tab.close': {
    isValidArg: optional(isTabId),
    run: ({ tabs, preview }, id) => {
      if (id === undefined && preview.isOpen) {
        preview.close()
        return
      }
      if (id === undefined && tabs.getShownApp() !== null) {
        tabs.hideApp()
        return
      }
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.close(target)
    }
  },
  'tab.reopenClosed': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.reopenClosed(id)
    }
  },
  'tab.activate': {
    isValidArg: isTabId,
    run: ({ tabs, uncoverPage }, id) => {
      uncoverPage()
      tabs.activate(id)
    }
  },
  'tab.next': {
    isValidArg: isNothing,
    run: ({ tabs, uncoverPage }) => {
      uncoverPage()
      tabs.activateRelative(1)
    }
  },
  'tab.previous': {
    isValidArg: isNothing,
    run: ({ tabs, uncoverPage }) => {
      uncoverPage()
      tabs.activateRelative(-1)
    }
  },
  'tab.move': {
    isValidArg: isTabMove,
    run: ({ tabs }, { id, index, pinned, leaveSplit }) => {
      tabs.move(id, index, pinned, leaveSplit)
    }
  },
  // Menu natif, comme celui d'un favori : il s'affiche par-dessus les pages.
  'tab.menu': {
    isValidArg: isTabId,
    run: (context, id) => {
      const { window, tabs, runFromMenu } = context
      const state = tabs.getTabState(id)
      if (!state) return
      const entry = (
        commandId:
          | 'split.swap'
          | 'split.close'
          | 'tab.togglePin'
          | 'tab.toggleMute'
          | 'tab.muteOthers'
          | 'tab.volumeUp'
          | 'tab.volumeDown'
          | 'tab.close',
        label = COMMANDS[commandId].label
      ): Electron.MenuItemConstructorOptions => ({
        label,
        click: () => {
          runFromMenu(commandId, id)
        }
      })
      // « Inverser les pages » et « Quitter la vue partagée » seulement sur un
      // onglet d'une vue partagée.
      const split: Electron.MenuItemConstructorOptions[] = tabs.isInSplit(id)
        ? [entry('split.swap'), entry('split.close'), { type: 'separator' }]
        : []
      // « Couper le son des autres onglets » seulement si un autre onglet en
      // joue ; monter ou baisser le son seulement s'il reste de la marge (un
      // onglet coupé peut toujours : son son revient).
      const audio: Electron.MenuItemConstructorOptions[] = [
        entry('tab.toggleMute', muteToggleLabel(state.isMuted)),
        ...(state.isMuted || state.volume < 1 ? [entry('tab.volumeUp')] : []),
        ...(state.isMuted || state.volume > 0 ? [entry('tab.volumeDown')] : []),
        ...(tabs.hasOtherAudibleTabs(id) ? [entry('tab.muteOthers')] : [])
      ]
      Menu.buildFromTemplate([
        ...split,
        entry('tab.togglePin'),
        ...sendToSpaceItems(context, id),
        ...moveToWindowItems(context, id),
        ...audio,
        { type: 'separator' },
        entry('tab.close')
      ]).popup({ window })
    }
  },
  'tab.togglePin': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.togglePin(target)
    }
  },
  // Il faut un autre espace où l'envoyer : une fenêtre privée n'en a aucun.
  'tab.moveToSpace': {
    isValidArg: optional(isTabId),
    run: ({ window, tabs, palette }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target === undefined || !tabs.getSpace() || getSpaces().length < 2) return
      paletteTabs.set(window, target)
      palette.toggle('tabSpace')
    }
  },
  // Les trois chemins (pastille, menu, palette) passent par ici. Un aperçu
  // ouvert se ferme : il appartient à la page de l'onglet affiché.
  'tab.sendToSpace': {
    isValidArg: isTabSendArg,
    run: ({ window, tabs, preview }, { id, spaceId, go = false, split = false }) => {
      const target = id ?? paletteTabs.get(window) ?? tabs.getActiveTab()?.id
      paletteTabs.delete(window)
      if (target === undefined) return
      preview.close()
      tabs.sendToSpace(target, spaceId, go, split)
    }
  },
  'tab.reveal': {
    isValidArg: isTabId,
    run: ({ tabs, preview }, id) => {
      preview.close()
      tabs.reveal(id)
    }
  },
  // Glissé hors de la barre, l'onglet prend le même chemin (src/main/tab-tear.ts).
  'tab.moveToNewWindow': {
    isValidArg: optional(isTabId),
    run: ({ window, tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) void moveToNewWindow(window, target, false)
    }
  },
  'tab.moveToOtherWindow': {
    isValidArg: optional(isTabId),
    run: ({ window, tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) void moveToOtherWindow(window, target, false)
    }
  },
  'tab.toggleMute': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.toggleMute(target)
    }
  },
  'tab.muteOthers': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.muteOthers(id ?? tabs.getActiveTab()?.id ?? null)
    }
  },
  'tab.volumeUp': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.setVolume(target, { delta: TAB_VOLUME_COMMAND_STEP })
    }
  },
  'tab.volumeDown': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.setVolume(target, { delta: -TAB_VOLUME_COMMAND_STEP })
    }
  },
  'tab.setVolume': {
    isValidArg: isVolumeChange,
    run: ({ tabs }, { id, ...change }) => {
      const target = id ?? tabs.getActiveTab()?.id
      if (target !== undefined) tabs.setVolume(target, change)
    }
  },
  'media.playPause': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.controlMedia(id, 'playPause')
    }
  },
  'media.previous': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.controlMedia(id, 'previous')
    }
  },
  'media.next': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.controlMedia(id, 'next')
    }
  },
  'media.showTab': {
    isValidArg: optional(isTabId),
    run: (context, id) => {
      showMediaTab(context, id)
    }
  },
  'media.dismiss': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.dismissMedia(id)
    }
  },
  'media.promote': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.promoteMedia(id)
    }
  },
  'media.seek': {
    isValidArg: isMediaSeek,
    run: ({ tabs }, { id, time }) => {
      tabs.seekMedia(id, time)
    }
  },
  'media.restart': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.seekMedia(undefined, 'restart')
    }
  },
  'media.seekBackward': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.seekMedia(undefined, 'backward')
    }
  },
  'media.seekForward': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.seekMedia(undefined, 'forward')
    }
  },
  'media.shuffle': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.toggleMediaMode(id, 'shuffle')
    }
  },
  'media.repeat': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.toggleMediaMode(id, 'repeat')
    }
  },
  // Menu natif d'une piste du lecteur (PLU-103), comme celui d'un onglet :
  // lecture aléatoire et répétition (cochées si actives, avec leur état),
  // quand le site les a, ou le micro, la caméra et « Quitter la réunion »
  // d'une réunion (PLU-104), puis la mise en grand d'une piste de la liste
  // (PLU-105), l'onglet et le retrait de la piste. La barre est prévenue de
  // son ouverture et de sa fermeture : la liste du lecteur ne se replie pas
  // tant qu'il est ouvert (PLU-112).
  'media.menu': {
    isValidArg: optional(isTabId),
    run: ({ window, tabs, bar, runFromMenu }, id) => {
      const track = tabs.getMediaTrack(id)
      if (!track) return
      const entry = (
        commandId:
          | 'media.shuffle'
          | 'media.repeat'
          | 'media.showTab'
          | 'media.dismiss'
          | 'media.promote'
          | 'media.toggleMicrophone'
          | 'media.toggleCamera'
          | 'media.hangUp',
        options: Electron.MenuItemConstructorOptions = {}
      ): Electron.MenuItemConstructorOptions => ({
        label: COMMANDS[commandId].label,
        ...options,
        click: () => {
          runFromMenu(commandId, track.tabId)
        }
      })
      const modes: Electron.MenuItemConstructorOptions[] = []
      if (track.shuffle !== null) {
        modes.push(
          entry('media.shuffle', {
            label: shuffleLabel(track.shuffle).state,
            type: 'checkbox',
            checked: track.shuffle !== 'off'
          })
        )
      }
      if (track.repeat !== null) {
        modes.push(
          entry('media.repeat', {
            label: repeatLabel(track.repeat).state,
            type: 'checkbox',
            checked: track.repeat !== 'off'
          })
        )
      }
      if (track.microphone !== null) {
        modes.push(
          entry('media.toggleMicrophone', {
            label: callDeviceLabel('microphone', track.microphone, false).action
          })
        )
      }
      if (track.camera !== null) {
        modes.push(
          entry('media.toggleCamera', {
            label: callDeviceLabel('camera', track.camera, false).action
          })
        )
      }
      if (track.canHangUp) modes.push(entry('media.hangUp'))
      // « Mettre en grand » : seulement pour une piste de la liste (PLU-105).
      const isShown = tabs.getMediaTrack()?.tabId === track.tabId
      const notifyBar = (isOpen: boolean): void => {
        if (window.isDestroyed() || bar.webContents.isDestroyed()) return
        const cursor = screen.getCursorScreenPoint()
        const content = window.getContentBounds()
        const { x, y } = bar.bounds
        const menu: MediaMenuState = {
          isOpen,
          cursor: { x: cursor.x - content.x - x, y: cursor.y - content.y - y }
        }
        bar.webContents.send(IPC_CHANNELS.tabsMediaMenu, menu)
      }
      notifyBar(true)
      Menu.buildFromTemplate([
        ...modes,
        ...(modes.length > 0 ? [{ type: 'separator' as const }] : []),
        ...(isShown ? [] : [entry('media.promote', { label: 'Mettre en grand' })]),
        entry('media.showTab'),
        // Ce qui joue reste dans le lecteur : on le met d'abord en pause ;
        // une réunion aussi, tant qu'elle dure.
        ...(track.isPlaying || track.callSince !== null ? [] : [entry('media.dismiss')])
      ]).popup({
        window,
        callback: () => {
          notifyBar(false)
        }
      })
    }
  },
  'media.toggleMicrophone': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.controlCall(id, 'microphone')
    }
  },
  'media.toggleCamera': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.controlCall(id, 'camera')
    }
  },
  'media.hangUp': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.controlCall(id, 'hangup')
    }
  },
  'archive.list': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('archivedTabs')
    }
  },
  // Les onglets archivés sont communs à toutes les fenêtres : celui-ci se
  // rouvre dans la fenêtre d'où part la commande, dans son espace d'origine
  // s'il existe encore, et quitte la liste.
  'archive.open': {
    isValidArg: isArchivedTabId,
    run: ({ tabs, preview }, id) => {
      const archived = takeArchivedTab(id)
      if (!archived) return
      preview.close()
      tabs.openArchived(archived)
    }
  },
  'archive.undoTidy': {
    isValidArg: isTidyNoticeId,
    run: ({ tabs }, id) => {
      tabs.undoTidy(id)
    }
  },
  'archive.cleanTabs': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.archiveAll()
    }
  },
  // Les délais de mise en veille et de rangement des onglets inactifs
  // (PLU-93) sont communs à toutes les fenêtres.
  'archive.delay': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('tidyDelay')
    }
  },
  'archive.delay6h': setTidyDelay('6h'),
  'archive.delay12h': setTidyDelay('12h'),
  'archive.delay24h': setTidyDelay('24h'),
  'archive.delay3d': setTidyDelay('3d'),
  'archive.delay7d': setTidyDelay('7d'),
  'archive.delay14d': setTidyDelay('14d'),
  'archive.delay30d': setTidyDelay('30d'),
  'archive.delayNever': setTidyDelay('never'),
  'sleep.delay': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('sleepDelay')
    }
  },
  'sleep.delay1h': setSleepDelay('1h'),
  'sleep.delay3h': setSleepDelay('3h'),
  'sleep.delay6h': setSleepDelay('6h'),
  'sleep.delay12h': setSleepDelay('12h'),
  'sleep.delay24h': setSleepDelay('24h'),
  'sleep.delay3d': setSleepDelay('3d'),
  'sleep.delayNever': setSleepDelay('never'),
  'tab.openLink': {
    isValidArg: isWebAddress,
    run: ({ tabs }, url) => {
      tabs.create({ url, activate: false, openerId: tabs.getActiveTab()?.id ?? null })
    }
  },
  'tab.openNext': {
    isValidArg: isAddress,
    run: ({ tabs }, address) => {
      const app = appOfUrl(address.trim())
      if (app !== null) {
        tabs.showApp(app)
        return
      }
      const url = resolveAddress(address, getSettings().searchEngine)
      if (url !== null)
        tabs.create({ url, activate: true, openerId: tabs.getActiveTab()?.id ?? null })
    }
  },
  'preview.open': {
    isValidArg: isWebAddress,
    run: ({ preview }, url) => {
      preview.open(url)
    }
  },
  'preview.openInTab': {
    isValidArg: isNothing,
    run: ({ preview }) => {
      preview.openInTab()
    }
  },
  'preview.close': {
    isValidArg: isNothing,
    run: ({ preview }) => {
      preview.close()
    }
  },
  // Vue partagée : l'onglet à afficher à côté se choisit dans la palette.
  'split.with': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('splitWith')
    }
  },
  'split.open': {
    isValidArg: isTabId,
    run: ({ tabs }, id) => {
      tabs.openSplit(id)
    }
  },
  'split.merge': {
    isValidArg: isSplitMerge,
    run: ({ tabs }, { id, target, side }) => {
      tabs.mergeSplit(id, target, side)
    }
  },
  'split.close': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.closeSplit(id)
    }
  },
  'split.swap': {
    isValidArg: optional(isTabId),
    run: ({ tabs }, id) => {
      tabs.swapSplit(id)
    }
  },
  'split.focusLeft': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.focusSplitSide(0)
    }
  },
  'split.focusRight': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.focusSplitSide(1)
    }
  },
  'split.resize': {
    isValidArg: isRatio,
    run: ({ tabs }, ratio) => {
      tabs.resizeSplit(ratio)
    }
  },
  'window.newPrivate': {
    isValidArg: isNothing,
    run: () => {
      openPrivateWindow()
    }
  },
  // L'adresse saisie s'ouvre dans l'onglet actif : un aperçu ouvert se ferme.
  'navigation.go': {
    isValidArg: isAddress,
    run: ({ tabs, preview }, input) => {
      preview.close()
      tabs.go(input)
    }
  },
  // La navigation agit sur la page affichée : celle de l'onglet actif, ou
  // celle de l'aperçu s'il est ouvert.
  // Dans Plume Mail, après un lien entre un transfert et son original
  // (PLU-67), c'est la conversation précédente qui revient.
  'navigation.back': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const page = tabs.getShownPage()
      if (page && goBackInMail(page)) return
      page?.navigationHistory.goBack()
    }
  },
  'navigation.forward': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.getShownPage()?.navigationHistory.goForward()
    }
  },
  // Une page qui ne répond plus est d'abord arrêtée (src/main/page-errors.ts).
  // Plume Mail affiché : « Plume Mail : actualiser » (la page reste en place).
  // Notes : rien, elle suit son dossier toute seule.
  'navigation.reload': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview }) => {
      if (!preview.isOpen && tabs.getShownApp() !== null) {
        refreshApp(window, tabs)
        return
      }
      const page = tabs.getShownPage()
      if (page) reloadPage(page)
    }
  },
  // De même, sans le cache (PLU-115). Une page interne de Plume ouverte
  // (paramètres, historique…) : rien, la page web est dessous.
  'navigation.reloadHard': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview, panels }) => {
      if (panels.coversPage) return
      if (!preview.isOpen && tabs.getShownApp() !== null) {
        refreshApp(window, tabs)
        return
      }
      const page = tabs.getShownPage()
      if (page) reloadPage(page, true)
    }
  },
  // Seulement sur une page web : Plume Mail n'a pas de cache de site.
  'navigation.clearSiteCache': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const page = tabs.getShownPage()
      if (page) void clearCacheAndReload(tabs, page)
    }
  },
  // Menu natif, comme celui d'un onglet. Plume Mail n'en a pas besoin : son
  // bouton ne fait qu'actualiser la boîte.
  'navigation.reloadMenu': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview, runFromMenu }) => {
      if (!preview.isOpen && tabs.getShownApp() !== null) return
      const page = tabs.getShownPage()
      if (!page) return
      const entry = (
        commandId: 'navigation.reload' | 'navigation.reloadHard' | 'navigation.clearSiteCache',
        options: Electron.MenuItemConstructorOptions = {}
      ): Electron.MenuItemConstructorOptions => ({
        label: COMMANDS[commandId].label,
        ...options,
        click: () => {
          runFromMenu(commandId)
        }
      })
      Menu.buildFromTemplate([
        entry('navigation.reload', { label: 'Recharger' }),
        entry('navigation.reloadHard'),
        entry('navigation.clearSiteCache', { enabled: isWebUrl(page.getURL()) })
      ]).popup({ window })
    }
  },
  'navigation.stop': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.getShownPage()?.stop()
    }
  },
  // Boutons de la page d'erreur : sans erreur de ce type sur la page
  // affichée, rien ne se passe.
  'page.searchAddress': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const page = tabs.getShownPage()
      if (page) getPageErrors(page)?.searchAddress()
    }
  },
  'page.proceedUnsafe': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const page = tabs.getShownPage()
      if (page) getPageErrors(page)?.proceed()
    }
  },
  'page.waitUnresponsive': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const page = tabs.getShownPage()
      if (page) getPageErrors(page)?.wait()
    }
  },
  // Le code source de la page affichée s'ouvre dans un onglet à part
  // (adresse « view-source: »), juste après l'onglet actif, qu'on retrouve en le fermant.
  'page.viewSource': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const tab = tabs.getActiveTab()
      const url = tabs.getShownPage()?.getURL() ?? ''
      if (tab && isWebUrl(url)) {
        tabs.create({ url: `view-source:${url}`, activate: true, openerId: tab.id })
      }
    }
  },
  // Impression et PDF (src/main/print.ts) : la page affichée, celle de
  // l'onglet actif (en vue partagée, celle qui a le clavier) ou de l'aperçu.
  // Sans page web (onglet vide, Plume Mail), rien ne se passe.
  'page.print': {
    isValidArg: isNothing,
    run: ({ window, tabs }) => {
      const page = tabs.getShownPage()
      if (page) printPage(window, page)
    }
  },
  'page.savePdf': {
    isValidArg: isNothing,
    run: ({ window, tabs }) => {
      const page = tabs.getShownPage()
      if (page) void savePageAsPdf(window, page)
    }
  },
  // Les outils de développement agissent sur la page affichée : ceux de
  // l'onglet actif s'ancrent à côté de sa page (src/main/devtools.ts), ceux
  // d'un aperçu s'ouvrent dans une fenêtre à part.
  'page.inspect': {
    isValidArg: optional(isPoint),
    run: ({ tabs }, point) => {
      if (point) tabs.inspectElement(point.x, point.y)
      else tabs.toggleDevTools()
    }
  },
  'devtools.console': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.showDevTools('console')
    }
  },
  'devtools.inspectElement': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      tabs.showDevTools('pick')
    }
  },
  'devtools.dock': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('devToolsDock')
    }
  },
  'devtools.dockRight': {
    isValidArg: isNothing,
    run: () => {
      setDevToolsDock('right')
    }
  },
  'devtools.dockBottom': {
    isValidArg: isNothing,
    run: () => {
      setDevToolsDock('bottom')
    }
  },
  'devtools.dockWindow': {
    isValidArg: isNothing,
    run: () => {
      setDevToolsDock('window')
    }
  },
  'devtools.resize': {
    isValidArg: isWidth,
    run: ({ tabs }, size) => {
      tabs.resizeDevTools(size)
    }
  },
  // La recherche agit sur la page de l'onglet actif. La barre ne passe pas
  // au-dessus de la palette ni des panneaux : ceux-ci se ferment pour la
  // laisser voir. Elle ne cherche pas dans un aperçu, qui la recouvrirait :
  // il faut d'abord l'ouvrir dans un onglet.
  'find.open': {
    isValidArg: isNothing,
    run: ({ palette, panels, findBar, zoomBubble, preview }) => {
      if (preview.isOpen) return
      palette.requestClose()
      panels.requestClose()
      findBar.open()
      // La bulle du zoom, si elle est là, laisse la place à la barre.
      zoomBubble.layout()
    }
  },
  'find.next': {
    isValidArg: isNothing,
    run: ({ findBar }) => {
      findBar.step(true)
    }
  },
  'find.previous': {
    isValidArg: isNothing,
    run: ({ findBar }) => {
      findBar.step(false)
    }
  },
  'find.query': {
    isValidArg: isFindText,
    run: ({ findBar }, text) => {
      findBar.query(text)
    }
  },
  'find.close': {
    isValidArg: isNothing,
    run: ({ findBar }) => {
      findBar.close()
    }
  },
  'zoom.in': {
    isValidArg: isNothing,
    run: (context) => {
      zoomActivePage(context, 1)
    }
  },
  'zoom.out': {
    isValidArg: isNothing,
    run: (context) => {
      zoomActivePage(context, -1)
    }
  },
  'zoom.reset': {
    isValidArg: isNothing,
    run: (context) => {
      zoomActivePage(context, 0)
    }
  },
  'palette.open': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('search')
    }
  },
  'palette.openAddress': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('address')
    }
  },
  // Commun à toutes les fenêtres, comme les autres réglages.
  'palette.enter': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('paletteEnter')
    }
  },
  'palette.enterNewTab': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ paletteEnter: 'newTab' })
    }
  },
  'palette.enterCurrentTab': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ paletteEnter: 'current' })
    }
  },
  'settings.open': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.toggle('settings')
    }
  },
  'shortcuts.show': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'shortcuts')
    }
  },
  'settings.setFirstName': {
    isValidArg: isFirstName,
    run: (_context, firstName) => {
      updateSettings({ firstName: firstName.trim() })
    }
  },
  'dayOpening.toggle': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ dayOpening: !getSettings().dayOpening })
    }
  },
  'dayOpening.replay': {
    isValidArg: isNothing,
    run: ({ window, palette, panels }) => {
      palette.requestClose()
      panels.requestClose()
      replayDayOpening(window, (webContents) => {
        watchShortcuts(window, webContents)
      })
    }
  },
  'app.about': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'about')
    }
  },
  'update.check': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'about')
      checkForUpdates()
    }
  },
  // Mise à jour à installer soi-même, une fois vérifié qu'il n'y a pas plus
  // récent (PLU-138) : macOS télécharge l'image disque (PLU-143) ; le .deb, ou
  // une image absente, ouvre la page de la release. Release incomplète
  // (sans latest.yml) : la page des releases, pour installer Plume à la main.
  // Rien d'annoncé : on vérifie.
  'update.install': {
    isValidArg: isNothing,
    run: ({ window, tabs, palette, panels }) => {
      const { method, status } = getUpdateState()
      const isManual = method === 'download' || method === 'link'
      const open = (url: string): void => {
        palette.requestClose()
        panels.requestClose()
        tabs.create({ url, activate: true, openerId: null })
      }
      if (status.type === 'failed' && status.reason === 'incomplete') {
        open(RELEASES_URL)
      } else if (isManual && status.type === 'available') {
        void latestManualUpdate().then((update) => {
          // La fenêtre a pu être fermée pendant la vérification.
          if (update === null || window.isDestroyed()) return
          if (update.type === 'page') {
            open(update.url)
            return
          }
          palette.requestClose()
          downloadOnce(window, tabs.getWebSession(), update.url)
        })
      } else if (status.type === 'ready' || status.type === 'available') {
        installUpdate()
      } else {
        checkForUpdates()
      }
    }
  },
  // La version vient toujours d'ici, jamais de l'interface.
  'update.notes': {
    isValidArg: optional((arg): arg is 'upcoming' => arg === 'upcoming'),
    run: ({ tabs, palette, panels }, target) => {
      const version = target ? upcomingVersion(getUpdateState().status) : app.getVersion()
      if (version === null) return
      palette.requestClose()
      panels.requestClose()
      tabs.create({ url: releaseUrl(version), activate: true, openerId: null })
    }
  },
  // Menu natif, comme celui d'un onglet : il s'affiche par-dessus les pages.
  // Pendant le téléchargement, il n'y a rien de plus à installer.
  'update.menu': {
    isValidArg: isNothing,
    run: ({ window, runFromMenu }) => {
      const { method, status } = getUpdateState()
      if (upcomingVersion(status) === null) return
      const install: Electron.MenuItemConstructorOptions = {
        label:
          method === 'download'
            ? 'Télécharger la mise à jour de Plume'
            : COMMANDS['update.install'].label,
        click: () => {
          runFromMenu('update.install')
        }
      }
      Menu.buildFromTemplate([
        ...(status.type === 'downloading' ? [] : [install]),
        {
          label: 'Voir ce qui change',
          click: () => {
            runFromMenu('update.notes', 'upcoming')
          }
        }
      ]).popup({ window })
    }
  },
  'update.toggleAutoInstall': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ autoInstallUpdates: !getSettings().autoInstallUpdates })
    }
  },
  // Le thème est commun à toutes les fenêtres.
  'theme.toggle': {
    isValidArg: isNothing,
    run: () => {
      toggleTheme()
    }
  },
  'theme.choose': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('theme')
    }
  },
  'theme.light': {
    isValidArg: isNothing,
    run: () => {
      setTheme('light')
    }
  },
  'theme.dark': {
    isValidArg: isNothing,
    run: () => {
      setTheme('dark')
    }
  },
  'theme.system': {
    isValidArg: isNothing,
    run: () => {
      setTheme('system')
    }
  },
  // Le style des contrôles de la fenêtre est commun à toutes les fenêtres.
  'windowControls.style': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('windowControlsStyle')
    }
  },
  'windowControls.styleAuto': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ windowControlsStyle: 'auto' })
    }
  },
  'windowControls.styleWindows': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ windowControlsStyle: 'windows' })
    }
  },
  'windowControls.styleMacos': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ windowControlsStyle: 'macos' })
    }
  },
  'windowControls.styleLinux': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ windowControlsStyle: 'linux' })
    }
  },
  // Le moteur de recherche est commun à toutes les fenêtres.
  'search.engine': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('searchEngine')
    }
  },
  'search.engineGoogle': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'google' })
    }
  },
  'search.engineDuckDuckGo': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'duckduckgo' })
    }
  },
  'search.engineBing': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'bing' })
    }
  },
  'search.engineQwant': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'qwant' })
    }
  },
  'search.engineEcosia': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ searchEngine: 'ecosia' })
    }
  },
  // Toujours une recherche, même pour « exemple.fr » : c'est ce qu'annonce le
  // menu du clic droit. L'onglet s'ouvre juste après la page.
  'search.text': {
    isValidArg: isAddress,
    run: ({ tabs }, text) => {
      const query = text.trim()
      if (query === '') return
      tabs.create({
        url: searchUrl(query, getSettings().searchEngine),
        activate: true,
        openerId: tabs.getActiveTab()?.id ?? null
      })
    }
  },
  // Pris en compte au prochain démarrage (src/main/index.ts).
  'session.toggleRestore': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ restoreSession: !getSettings().restoreSession })
    }
  },
  // Lu par src/main/haptics.ts à chaque retour demandé.
  'trackpad.toggleHaptics': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ trackpadHaptics: !getSettings().trackpadHaptics })
    }
  },
  'defaultBrowser.set': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      if (getDefaultBrowserState() === 'notDefault') makeDefaultBrowser()
      else panels.open('settings', null, 'general')
    }
  },
  'history.open': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.toggle('history')
    }
  },
  'history.clear': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('historyClear')
    }
  },
  // L'historique est commun à toutes les fenêtres.
  'history.clearHour': {
    isValidArg: isNothing,
    run: () => {
      clearHistory('hour')
    }
  },
  'history.clearToday': {
    isValidArg: isNothing,
    run: () => {
      clearHistory('today')
    }
  },
  'history.clearAll': {
    isValidArg: isNothing,
    run: () => {
      clearHistory('all')
    }
  },
  'history.deleteEntry': {
    isValidArg: isHistoryEntryId,
    run: (_context, id) => {
      deleteHistoryEntry(id)
    }
  },
  'history.toggleRecording': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ recordHistory: !getSettings().recordHistory })
    }
  },
  // Les favoris sont communs à toutes les fenêtres. Ctrl+D ne touche qu'à la
  // grille : une page déjà rangée dans un dossier y reste.
  'bookmark.toggle': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const page = tabs.getTabState()
      if (!page) return
      const existing = findPinnedBookmark(page.url)
      if (existing) removeBookmark(existing.id)
      else addBookmark(page)
    }
  },
  'bookmark.list': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.toggle('bookmarks')
    }
  },
  'bookmark.open': {
    isValidArg: isBookmarkId,
    run: ({ tabs }, id) => {
      openBookmark(tabs, id)
    }
  },
  'bookmark.openNewTab': {
    isValidArg: isBookmarkId,
    run: ({ tabs }, id) => {
      openBookmarkInNewTab(tabs, id)
    }
  },
  'bookmark.add': {
    isValidArg: isBookmarkAdd,
    run: ({ tabs }, { tabId, index, folder }) => {
      const page = tabs.getTabState(tabId)
      if (page) addBookmark(page, folder ?? 'grid', index)
    }
  },
  'bookmark.move': {
    isValidArg: isBookmarkMove,
    run: (_context, { id, parent, index }) => {
      moveBookmark(id, parent, index)
    }
  },
  'bookmark.togglePin': {
    isValidArg: isBookmarkId,
    run: (_context, id) => {
      togglePinnedBookmark(id)
    }
  },
  'bookmark.remove': {
    isValidArg: optional(isBookmarkId),
    run: ({ tabs }, id) => {
      const target = targetBookmark(tabs, id)
      if (target !== null) removeBookmark(target)
    }
  },
  // Le nouveau nom et la nouvelle adresse se saisissent dans la palette.
  'bookmark.rename': {
    isValidArg: optional(isBookmarkId),
    run: ({ tabs, palette }, id) => {
      const target = targetBookmark(tabs, id)
      if (target !== null) palette.open('bookmarkTitle', target)
    }
  },
  'bookmark.editUrl': {
    isValidArg: optional(isBookmarkId),
    run: ({ tabs, palette }, id) => {
      const target = targetBookmark(tabs, id)
      if (target !== null) palette.open('bookmarkUrl', target)
    }
  },
  'bookmark.update': {
    isValidArg: isBookmarkUpdate,
    run: (_context, { id, ...changes }) => {
      updateBookmark(id, changes)
    }
  },
  // Menu natif de Windows : il s'affiche par-dessus les pages, là où un menu
  // dessiné dans la barre serait coupé par les bords de sa vue (barre
  // horizontale). Chaque entrée lance une commande du registre. Celui d'un
  // dossier a ses propres entrées. Épingler ou retirer de la grille dit ce
  // qu'il fera : un dossier retiré de la grille part à la racine du panneau
  // Favoris, avec son contenu ; « Supprimer » le supprime avec son contenu,
  // après confirmation.
  'bookmark.menu': {
    isValidArg: isBookmarkId,
    run: ({ window, runFromMenu }, id) => {
      const entry = (
        commandId:
          | 'bookmark.rename'
          | 'bookmark.editUrl'
          | 'bookmark.togglePin'
          | 'bookmark.remove'
          | 'bookmark.openFolder'
          | 'bookmark.renameFolder'
          | 'bookmark.deleteFolder',
        label: string = COMMANDS[commandId].label
      ): Electron.MenuItemConstructorOptions => ({
        label,
        click: () => {
          runFromMenu(commandId, id)
        }
      })
      const pinLabel = isInGrid(id) ? 'Retirer de la grille' : 'Épingler dans la grille'
      if (getBookmarkFolder(id)) {
        Menu.buildFromTemplate([
          entry('bookmark.openFolder'),
          entry('bookmark.renameFolder'),
          entry(
            'bookmark.togglePin',
            isInGrid(id) ? pinLabel : COMMANDS['bookmark.pinFolder'].label
          ),
          { type: 'separator' },
          entry('bookmark.deleteFolder', 'Supprimer avec son contenu')
        ]).popup({ window })
        return
      }
      if (!getBookmark(id)) return
      Menu.buildFromTemplate([
        entry('bookmark.rename'),
        entry('bookmark.editUrl'),
        entry('bookmark.togglePin', pinLabel),
        { type: 'separator' },
        entry('bookmark.remove')
      ]).popup({ window })
    }
  },
  // Comme pour un nouvel espace, la palette demande tout de suite son nom.
  'bookmark.newFolder': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      const id = createBookmarkFolder(null)
      if (id !== null) palette.open('bookmarkTitle', id)
    }
  },
  'bookmark.createFolder': {
    isValidArg: isBookmarkParent,
    run: (_context, parent) => {
      createBookmarkFolder(parent)
    }
  },
  'bookmark.newGridFolder': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      const id = createBookmarkFolder('grid')
      if (id !== null) palette.open('bookmarkTitle', id)
    }
  },
  'bookmark.pinFolder': {
    isValidArg: optional(isBookmarkId),
    run: ({ palette }, id) => {
      if (id === undefined) palette.toggle('bookmarkPinFolders')
      else if (getBookmarkFolder(id) && !isInGrid(id)) togglePinnedBookmark(id)
    }
  },
  // La barre renomme le nouveau dossier sur place dès qu'il arrive.
  'bookmark.group': {
    isValidArg: isBookmarkGroup,
    run: (_context, { id, target }) => {
      groupBookmarks(id, target)
    }
  },
  // Barre horizontale : le dossier s'ouvre dans un panneau, sous sa tuile
  // (au-dessus si la barre est en bas). La place de la tuile est donnée
  // dans la vue de la barre : on la ramène à la fenêtre.
  'bookmark.showFolder': {
    isValidArg: isShowFolder,
    run: ({ bar, panels }, { id, anchor }) => {
      if (!getBookmarkFolder(id)) return
      const { x, y } = bar.bounds
      panels.open('folder', null, null, {
        id,
        anchor: { ...anchor, x: anchor.x + x, y: anchor.y + y }
      })
    }
  },
  'bookmark.tidyBySite': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      panels.requestClose()
      palette.toggle('gridSites')
    }
  },
  'bookmark.groupBySite': {
    isValidArg: isSiteDomain,
    run: (_context, domain) => {
      tidyGridBySite(domain)
    }
  },
  'bookmark.renameFolder': {
    isValidArg: isBookmarkId,
    run: ({ palette }, id) => {
      if (getBookmarkFolder(id)) palette.open('bookmarkTitle', id)
    }
  },
  'bookmark.deleteFolder': {
    isValidArg: isBookmarkId,
    run: ({ window }, id) => {
      void deleteBookmarkFolder(window, id)
    }
  },
  'bookmark.openFolder': {
    isValidArg: optional(isBookmarkId),
    run: ({ window, tabs, palette, panels }, id) => {
      if (id === undefined) {
        palette.toggle('bookmarkFolders')
        return
      }
      panels.requestClose()
      void openBookmarkFolder(window, tabs, id)
    }
  },
  'bookmark.tidyImported': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('tidySources')
    }
  },
  // Le panneau Favoris s'ouvre ensuite, sur les favoris rangés.
  'bookmark.tidyFrom': {
    isValidArg: isImportSourceId,
    run: ({ window }, sourceId) => {
      void tidyImportedBookmarks(sourceId).then((count) => {
        if (count > 0 && !window.isDestroyed()) getPanels(window)?.open('bookmarks')
      })
    }
  },
  'bookmark.clearGrid': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void confirmClearGrid(window).then((isCleared) => {
        if (isCleared && !window.isDestroyed()) getPanels(window)?.open('bookmarks')
      })
    }
  },
  'import.browser': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('importSources')
    }
  },
  // Les favoris importés vont dans un dossier du panneau Favoris, et
  // l'historique ne se voit pas : une fois l'import fini, le panneau Favoris
  // s'ouvre sur les favoris importés, ou la page historique sur les pages de
  // l'autre navigateur.
  'import.run': {
    isValidArg: isImportRun,
    run: ({ window }, { sourceId, content }) => {
      void importFromBrowser(sourceId, content).then((result) => {
        if (window.isDestroyed()) return
        if (result.bookmarks > 0) getPanels(window)?.open('bookmarks')
        else if (result.history) getPanels(window)?.open('history')
      })
    }
  },
  // Les téléchargements sont communs aux fenêtres normales ; une fenêtre
  // privée n'a que les siens. La page des téléchargements relit à son
  // ouverture quels fichiers sont toujours là.
  'download.list': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      checkDownloadFiles()
      panels.toggle('downloads')
    }
  },
  'download.open': {
    isValidArg: optional(isDownloadId),
    run: ({ window }, id) => {
      runDownloadAction(window, 'open', id)
    }
  },
  'download.showInFolder': {
    isValidArg: optional(isDownloadId),
    run: ({ window }, id) => {
      runDownloadAction(window, 'showInFolder', id)
    }
  },
  'download.pause': {
    isValidArg: optional(isDownloadId),
    run: ({ window }, id) => {
      runDownloadAction(window, 'pause', id)
    }
  },
  'download.resume': {
    isValidArg: optional(isDownloadId),
    run: ({ window }, id) => {
      runDownloadAction(window, 'resume', id)
    }
  },
  'download.cancel': {
    isValidArg: optional(isDownloadId),
    run: ({ window }, id) => {
      runDownloadAction(window, 'cancel', id)
    }
  },
  'download.remove': {
    isValidArg: isDownloadId,
    run: ({ window }, id) => {
      removeDownload(window, id)
    }
  },
  'download.clearList': {
    isValidArg: isNothing,
    run: ({ window }) => {
      clearDownloads(window)
    }
  },
  'download.openFolder': {
    isValidArg: isNothing,
    run: () => {
      openDownloadFolder()
    }
  },
  'download.chooseFolder': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void chooseDownloadFolder(window)
    }
  },
  'download.toggleAsk': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ askDownloadLocation: !getSettings().askDownloadLocation })
    }
  },
  // Les autorisations sont communes à toutes les fenêtres. Sans page web
  // affichée, la commande ouvre simplement les paramètres.
  'permissions.site': {
    isValidArg: isNothing,
    run: ({ tabs, palette, panels }) => {
      palette.requestClose()
      panels.open('settings', siteOrigin(tabs.getTabState()?.url ?? ''))
    }
  },
  'permissions.answer': {
    isValidArg: isPermissionAnswerArg,
    run: ({ permissionPrompt }, { id, answer }) => {
      permissionPrompt.answer(id, answer)
    }
  },
  'permissions.set': {
    isValidArg: isPermissionSetArg,
    run: (_context, { origin, kind, setting }) => {
      setSitePermission(origin, kind, setting)
    }
  },
  'permissions.forgetSite': {
    isValidArg: isSiteOrigin,
    run: (_context, origin) => {
      forgetSite(origin)
    }
  },
  // Le bloqueur de publicités est commun à toutes les fenêtres. Sans site
  // web affiché, son panneau laisse la place aux paramètres.
  'adblock.site': {
    isValidArg: isNothing,
    run: ({ tabs, palette, panels }) => {
      palette.requestClose()
      const site = shownAdblockSite(tabs)
      if (site) panels.open('adblock', site)
      else panels.open('settings', null, 'privacy')
    }
  },
  'adblock.toggleSite': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const site = shownAdblockSite(tabs)
      if (site && toggleSiteAdblock(site)) reloadShownPage(tabs, site)
    }
  },
  'adblock.setSite': {
    isValidArg: isAdblockSiteArg,
    run: ({ tabs }, { site, level }) => {
      if (setSiteAdblockLevel(site, level)) reloadShownPage(tabs, site)
    }
  },
  'adblock.level': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('adblockLevel')
    }
  },
  'adblock.levelOff': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      setAdblockLevel(tabs, 'off')
    }
  },
  'adblock.levelStandard': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      setAdblockLevel(tabs, 'standard')
    }
  },
  'adblock.levelStrict': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      setAdblockLevel(tabs, 'strict')
    }
  },
  'adblock.setList': {
    isValidArg: isAdblockListArg,
    run: (_context, { level, list, enabled }) => {
      setAdblockList(level, list, enabled)
    }
  },
  'adblock.resetLists': {
    isValidArg: isNothing,
    run: () => {
      resetAdblockLists()
    }
  },
  'adblock.updateLists': {
    isValidArg: isNothing,
    run: () => {
      updateAdblock()
    }
  },
  'adblock.settings': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'privacy')
    }
  },
  // Les coffres de mots de passe sont communs à toutes les fenêtres : chaque
  // commande agit sur celui du profil de l'espace affiché.
  'passwords.open': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'passwords')
    }
  },
  'passwords.keychain': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'passwords')
    }
  },
  'passwords.site': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('sitePasswords')
    }
  },
  'passwords.fill': {
    isValidArg: isPasswordId,
    run: ({ window }, id) => {
      void fillActivePage(window, id)
    }
  },
  'passwords.autofill': {
    isValidArg: isAutofillChoice,
    run: ({ window }, { id, choice }) => {
      void chooseAutofill(window, id, choice)
    }
  },
  'passwords.copy': {
    isValidArg: isPasswordId,
    run: ({ window }, id) => {
      void copyPassword(window, id)
    }
  },
  'passwords.update': {
    isValidArg: isPasswordUpdate,
    run: ({ window }, { id, username, password }) => {
      void editPassword(window, id, username, password)
    }
  },
  'passwords.delete': {
    isValidArg: isPasswordId,
    run: ({ window }, id) => {
      removePassword(window, id)
    }
  },
  'passwords.answer': {
    isValidArg: isPasswordAnswer,
    run: ({ permissionPrompt }, { id, answer }) => {
      permissionPrompt.answerPassword(id, answer)
    }
  },
  'passwords.allowSite': {
    isValidArg: isSiteOrigin,
    run: ({ window }, origin) => {
      void allowSite(window, origin)
    }
  },
  'passwords.import': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void importPasswordsCsv(window)
    }
  },
  'passwords.export': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void exportPasswordsCsv(window)
    }
  },
  // La désactiver demande de s'identifier (src/main/user-verification.ts).
  'passwords.toggleVerification': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void toggleUserVerification(window)
    }
  },
  // Les extensions sont celles du profil de l'espace affiché (src/main/extensions.ts).
  'extensions.open': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.open('settings', null, 'extensions')
    }
  },
  'extensions.menu': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      palette.requestClose()
      panels.toggle('extensions')
    }
  },
  // La popup s'ouvre au coin de la page, là où se tenait le menu, qui se ferme.
  'extensions.activate': {
    isValidArg: isExtensionId,
    run: ({ window, palette, panels }, id) => {
      palette.requestClose()
      panels.requestClose()
      activateExtension(window, id)
    }
  },
  'extensions.setEnabled': {
    isValidArg: isExtensionEnabledArg,
    run: ({ window }, { id, enabled }) => {
      void setExtensionEnabled(window, id, enabled)
    }
  },
  'extensions.setPinned': {
    isValidArg: isExtensionPinnedArg,
    run: ({ window }, { id, pinned }) => {
      setExtensionPinned(window, id, pinned)
    }
  },
  'extensions.options': {
    isValidArg: isExtensionId,
    run: ({ window, panels }, id) => {
      panels.requestClose()
      openExtensionOptions(window, id)
    }
  },
  'extensions.remove': {
    isValidArg: isExtensionId,
    run: ({ window }, id) => {
      void removeExtension(window, id)
    }
  },
  'extensions.install': {
    isValidArg: isNothing,
    run: ({ palette, panels }) => {
      panels.requestClose()
      palette.toggle('extensionInstall')
    }
  },
  'extensions.installFrom': {
    isValidArg: isStoreAddress,
    run: ({ window }, address) => {
      void installFromStore(window, address)
    }
  },
  'extensions.installThis': {
    isValidArg: isNothing,
    run: ({ window, tabs }) => {
      const url = tabs.getShownPage()?.getURL() ?? ''
      if (extensionIdFromStore(url) !== null) void installFromStore(window, url)
    }
  },
  'extensions.store': {
    isValidArg: isNothing,
    run: ({ tabs, palette, panels }) => {
      palette.requestClose()
      panels.requestClose()
      tabs.create({ url: WEB_STORE_URL, activate: true, openerId: null })
    }
  },
  'extensions.update': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void updateWindowExtensions(window)
    }
  },
  'extensions.openLog': {
    isValidArg: isNothing,
    run: () => {
      void openExtensionLog()
    }
  },
  'bar.toggle': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      bar.toggle()
    }
  },
  'bar.resize': {
    isValidArg: isWidth,
    run: ({ bar }, width) => {
      bar.resize(width)
    }
  },
  'bar.peek': {
    isValidArg: isBoolean,
    run: ({ bar }, isPeeking) => {
      bar.peek(isPeeking)
    }
  },
  'bar.position': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('tabPosition')
    }
  },
  'bar.positionLeft': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('left')
    }
  },
  'bar.positionRight': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('right')
    }
  },
  'bar.positionTop': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('top')
    }
  },
  'bar.positionBottom': {
    isValidArg: isNothing,
    run: ({ bar }) => {
      void bar.setPosition('bottom')
    }
  },
  // Les profils et leurs espaces sont communs à toutes les fenêtres ; chacune
  // affiche le sien. « Nouvel espace » demande d'abord son nom : rien n'est
  // créé si on ferme la palette.
  'space.new': {
    isValidArg: isNothing,
    run: ({ tabs, palette }) => {
      if (tabs.getSpace()) palette.toggle('spaceNew')
    }
  },
  // Le nouvel espace rejoint le profil affiché et s'affiche tout de suite. La
  // palette propose ensuite sa couleur : celle choisie d'office est
  // présélectionnée, Entrée suffit. Une fois la couleur choisie, elle se
  // rouvre pour la première adresse (colorSpace).
  'space.create': {
    isValidArg: isSpaceName,
    run: (context, name) => {
      const profile = context.tabs.getProfile()
      const space = profile ? createSpace(profile.id, name) : null
      if (!space) return
      showSpace(context, space.id)
      context.palette.open('spaceColor')
    }
  },
  'space.list': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('spaces')
    }
  },
  'space.activate': {
    isValidArg: isSpaceId,
    run: (context, id) => {
      showSpace(context, id)
    }
  },
  'space.next': goToNeighborSpace(1),
  'space.previous': goToNeighborSpace(-1),
  'space.go1': goToSpace(1),
  'space.go2': goToSpace(2),
  'space.go3': goToSpace(3),
  'space.go4': goToSpace(4),
  'space.go5': goToSpace(5),
  'space.go6': goToSpace(6),
  'space.go7': goToSpace(7),
  'space.go8': goToSpace(8),
  'space.go9': goToSpace(9),
  'space.rename': {
    isValidArg: isNothing,
    run: ({ tabs, palette }) => {
      if (tabs.getSpace()) palette.toggle('spaceName')
    }
  },
  // Un espace qu'on vient de nommer et qui n'a encore aucune page ouvre la
  // palette, pour y saisir la première adresse.
  'space.setName': {
    isValidArg: isSpaceName,
    run: ({ tabs, palette }, name) => {
      const space = tabs.getSpace()
      if (!space) return
      updateSpace(space.id, { name: name.trim() })
      if (!tabs.isShowingPage()) palette.open('search')
    }
  },
  // Il faut un autre profil, et que l'espace ne soit pas le dernier du sien.
  'space.moveToProfile': {
    isValidArg: isNothing,
    run: ({ tabs, palette }) => {
      const space = tabs.getSpace()
      if (space && !isLastSpaceOfProfile(space) && getProfiles().length > 1) {
        palette.toggle('spaceMove')
      }
    }
  },
  // L'espace reste affiché : la fenêtre passe avec lui dans l'autre profil,
  // et ses pages se rouvrent dans la session de celui-ci (src/main/tabs.ts).
  'space.move': {
    isValidArg: isProfileId,
    run: ({ tabs }, profileId) => {
      const space = tabs.getSpace()
      if (space) moveSpace(space.id, profileId)
    }
  },
  'space.delete': {
    isValidArg: isNothing,
    run: ({ tabs }) => {
      const space = tabs.getSpace()
      if (space) deleteSpace(space.id)
    }
  },
  // La couleur de l'espace affiché teinte le cadre de la fenêtre.
  'space.color': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('spaceColor')
    }
  },
  // Envoyée par la palette à chaque pastille choisie, puis avec null si elle
  // se ferme sans choix.
  'space.previewColor': {
    isValidArg: isPreviewColor,
    run: ({ tabs, bar }, color) => {
      const space = tabs.getSpace()
      bar.setColorPreview(space && color ? { target: 'space', id: space.id, color } : null)
    }
  },
  // Le cercle de couleurs (PLU-118) reçoit la couleur enregistrée : l'aperçu
  // de la palette, qui vient de se fermer, ne compte pas.
  'space.customColor': {
    isValidArg: isNothing,
    run: ({ tabs, panels }) => {
      const space = tabs.getSpace()
      if (!space) return
      const { id, name, color } = space
      openColorWheel(panels, { target: 'space', id, name, color, frame: color })
    }
  },
  // La couleur choisie est pour l'espace sur lequel le cercle s'est ouvert,
  // même si la fenêtre en affiche déjà un autre.
  'space.setColor': {
    isValidArg: isColorArg,
    run: (context, { id, color: received }) => {
      const color = parseTintColor(received)
      rememberColor(color)
      if (context.tabs.getSpace()?.id === id) colorSpace(context, color)
      else updateSpace(id, { color })
    }
  },
  ...colorCommands('space', (color): CommandHandler<undefined> => ({
    isValidArg: isNothing,
    run: (context) => {
      colorSpace(context, color)
    }
  })),
  'space.protection': {
    isValidArg: isNothing,
    run: ({ tabs, palette }) => {
      if (tabs.getSpace()) palette.toggle('spaceProtection')
    }
  },
  'space.protectionNormal': protectSpace('normal'),
  'space.protectionNoTidy': protectSpace('noTidy'),
  'space.protectionNoSleep': protectSpace('noSleep'),
  // Menu natif, comme celui des profils : il s'affiche par-dessus les pages.
  // La protection de l'espace (PLU-93), cochée à sa valeur actuelle.
  'space.menu': {
    isValidArg: isSpaceMenuArg,
    run: ({ window, bar, palette, runFromMenu }, { id, x, y }) => {
      const space = getSpace(id)
      if (!space) return
      palette.requestClose()
      const entry = (
        commandId: 'space.protectionNormal' | 'space.protectionNoTidy' | 'space.protectionNoSleep'
      ): Electron.MenuItemConstructorOptions => {
        const { label, choice } = COMMANDS[commandId]
        return {
          label,
          type: 'radio',
          checked: choice?.value === space.protection,
          click: () => {
            runFromMenu(commandId, id)
          }
        }
      }
      // Le point est donné dans la vue de la barre.
      const origin = bar.bounds
      Menu.buildFromTemplate([
        { label: space.name, enabled: false },
        { type: 'separator' },
        entry('space.protectionNormal'),
        entry('space.protectionNoTidy'),
        entry('space.protectionNoSleep')
      ]).popup({ window, x: Math.round(origin.x + x), y: Math.round(origin.y + y) })
    }
  },
  // « Nouveau profil » demande d'abord son nom : rien n'est créé si on ferme
  // la palette.
  'profile.new': {
    isValidArg: isNothing,
    run: ({ tabs, palette }) => {
      if (tabs.getSpace()) palette.toggle('profileNew')
    }
  },
  // Le nouveau profil a ses propres connexions et un premier espace ; il
  // s'affiche tout de suite, puis la palette propose sa couleur, comme pour
  // un nouvel espace (colorProfile).
  'profile.create': {
    isValidArg: isProfileName,
    run: (context, name) => {
      if (!context.tabs.getSpace()) return
      showSpace(context, createProfile(name).space.id)
      context.palette.open('profileColor')
    }
  },
  'profile.list': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('profiles')
    }
  },
  // Menu natif, comme celui des favoris : il s'affiche par-dessus les pages,
  // là où un menu dessiné dans la barre serait coupé par les bords de sa vue.
  // Les profils, avec leur pastille, puis de quoi les gérer.
  'profile.menu': {
    isValidArg: optional(isPoint),
    run: ({ window, tabs, bar, palette, runFromMenu }, point) => {
      const current = tabs.getProfile()
      if (!current) return
      palette.requestClose()
      const entry = (
        commandId: 'profile.new' | 'profile.rename' | 'profile.settings'
      ): Electron.MenuItemConstructorOptions => ({
        label: COMMANDS[commandId].label,
        click: () => {
          runFromMenu(commandId)
        }
      })
      const profiles = getProfiles().map((profile): Electron.MenuItemConstructorOptions => ({
        label: profile.name,
        icon: spaceDotImage(tintOf(profile.color).swatch, profile.id === current.id),
        click: () => {
          runFromMenu('profile.activate', profile.id)
        }
      }))
      // Sous le nom du profil : le point est donné dans la vue de la barre.
      const origin = bar.bounds
      Menu.buildFromTemplate([
        ...profiles,
        { type: 'separator' },
        entry('profile.new'),
        entry('profile.rename'),
        { type: 'separator' },
        entry('profile.settings')
      ]).popup(
        point
          ? {
              window,
              x: Math.round(origin.x + point.x),
              y: Math.round(origin.y + point.y)
            }
          : { window }
      )
    }
  },
  'profile.activate': {
    isValidArg: isProfileId,
    run: (context, id) => {
      showProfile(context, id)
    }
  },
  'profile.next': goToNeighborProfile(1),
  'profile.previous': goToNeighborProfile(-1),
  'profile.rename': {
    isValidArg: isNothing,
    run: ({ tabs, palette }) => {
      if (tabs.getSpace()) palette.toggle('profileName')
    }
  },
  // Seul le nom affiché change : la session du profil, et donc ses données
  // sur le disque, restent les mêmes.
  'profile.setName': {
    isValidArg: isProfileName,
    run: ({ tabs, palette }, name) => {
      const profile = tabs.getProfile()
      if (!profile) return
      updateProfile(profile.id, { name: name.trim() })
      if (!tabs.isShowingPage()) palette.open('search')
    }
  },
  'profile.color': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('profileColor')
    }
  },
  'profile.previewColor': {
    isValidArg: isPreviewColor,
    run: ({ tabs, bar }, color) => {
      const profile = tabs.getProfile()
      bar.setColorPreview(profile && color ? { target: 'profile', id: profile.id, color } : null)
    }
  },
  'profile.customColor': {
    isValidArg: isNothing,
    run: ({ tabs, panels }) => {
      const space = tabs.getSpace()
      const profile = tabs.getProfile()
      if (!space || !profile) return
      const { id, name, color } = profile
      openColorWheel(panels, { target: 'profile', id, name, color, frame: space.color })
    }
  },
  'profile.setColor': {
    isValidArg: isColorArg,
    run: (context, { id, color: received }) => {
      const color = parseTintColor(received)
      rememberColor(color)
      if (context.tabs.getProfile()?.id === id) colorProfile(context, color)
      else updateProfile(id, { color })
    }
  },
  ...colorCommands('profile', (color): CommandHandler<undefined> => ({
    isValidArg: isNothing,
    run: (context) => {
      colorProfile(context, color)
    }
  })),
  'profile.delete': {
    isValidArg: isNothing,
    run: (context) => {
      context.palette.requestClose()
      void deleteShownProfile(context)
    }
  },
  // Pas d'applications dans une fenêtre privée : la bulle ne s'y ouvre pas.
  'apps.open': {
    isValidArg: isNothing,
    run: ({ window, preview }) => {
      preview.close()
      getAppsBubble(window)?.toggle()
    }
  },
  // Comme Plume Mail, Notes n'existe pas dans une fenêtre privée.
  'notes.open': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      tabs.toggleApp('notes')
    }
  },
  'notes.new': {
    isValidArg: isNothing,
    run: ({ window, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      openNewNote(window)
    }
  },
  'notes.chooseFolder': {
    isValidArg: isNothing,
    run: ({ window }) => {
      if (!isPrivateWindow(window)) void chooseAppsFolder(window)
    }
  },
  'tasks.open': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      tabs.toggleApp('tasks')
    }
  },
  'tasks.new': {
    isValidArg: isNothing,
    run: ({ window, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      openNewTask(window)
    }
  },
  // Note rapide (PLU-133), src/main/quick-note : rien dans une fenêtre privée.
  'notes.quick': {
    isValidArg: (arg): arg is 'apps' | undefined => arg === undefined || arg === 'apps',
    run: ({ window }, from) => {
      if (from === 'apps') getQuickNotes(window)?.open('apps')
      else getQuickNotes(window)?.toggle()
    }
  },
  // À côté de la page (PLU-134).
  'notes.split': {
    isValidArg: isNothing,
    run: ({ window }) => {
      getQuickNotes(window)?.openBeside()
    }
  },
  'notes.detach': {
    isValidArg: isNothing,
    run: ({ window }) => {
      getQuickNotes(window)?.detach()
    }
  },
  'notes.keep': {
    isValidArg: isPassage,
    run: ({ window }, passage) => {
      getQuickNotes(window)?.open('corner', passage)
    }
  },
  'notes.show': {
    isValidArg: isNoteId,
    run: ({ window, tabs, preview }, id) => {
      if (isPrivateWindow(window)) return
      tabs.showKeptNotice(null)
      preview.close()
      openNote(window, id)
    }
  },
  'notes.setQuickShortcut': {
    isValidArg: isQuickShortcut,
    run: ({ window }, shortcut) => {
      if (!isPrivateWindow(window)) setQuickShortcut(shortcut)
    }
  },
  // Plume Mail n'existe pas dans une fenêtre privée : ses commandes n'y font rien.
  // La bulle du bouton Apps et Ctrl+Maj+M affichent Plume Mail, ou le rangent
  // dans le bouton s'il est déjà affiché (PLU-82, PLU-132).
  'mail.open': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      tabs.toggleApp('mail')
    }
  },
  'mail.connect': {
    isValidArg: isNothing,
    run: ({ window, preview }) => {
      preview.close()
      openAddAccount(window)
    }
  },
  'mail.addAccount': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void connectMailAccount(window, null, 'gmail')
    }
  },
  'mail.addOutlookAccount': {
    isValidArg: isNothing,
    run: ({ window }) => {
      void connectMailAccount(window, null, 'outlook')
    }
  },
  'mail.reconnect': {
    isValidArg: isMailAccountId,
    run: ({ window }, id) => {
      void connectMailAccount(window, id)
    }
  },
  // Sans compte précisé : le seul compte, ou la palette pour le choisir.
  'mail.removeAccount': {
    isValidArg: optional(isMailAccountId),
    run: ({ window, palette }, id) => {
      if (isPrivateWindow(window)) return
      const accounts = getMailAccounts()
      const target = id ?? (accounts.length === 1 ? accounts[0]?.id : undefined)
      if (target !== undefined) void removeMailAccountWithConfirm(window, target)
      else if (accounts.length > 1) palette.open('mailAccounts')
    }
  },
  'mail.renameAccount': {
    isValidArg: isMailRename,
    run: ({ window }, { id, name }) => {
      if (!isPrivateWindow(window)) updateMailAccount(id, { name })
    }
  },
  'mail.colorAccount': {
    isValidArg: isMailColor,
    run: ({ window }, { id, color }) => {
      if (!isPrivateWindow(window)) updateMailAccount(id, { color })
    }
  },
  'mail.signature': {
    isValidArg: isNothing,
    run: ({ window, panels }) => {
      if (!isPrivateWindow(window)) panels.open('settings', null, 'mail')
    }
  },
  'mail.setSignature': {
    isValidArg: isMailSignatureArg,
    run: ({ window }, { id, html, withReplies }) => {
      if (!isPrivateWindow(window)) setMailSignature(id, { html, withReplies })
    }
  },
  'mail.importGmailSignature': {
    isValidArg: isMailAccountId,
    run: ({ window }, id) => {
      if (!isPrivateWindow(window)) void importGmailSignature(window, id)
    }
  },
  'mail.refresh': {
    isValidArg: isNothing,
    run: ({ window }) => {
      requestMailRefresh(window)
    }
  },
  'mail.remoteImages': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('mailRemoteImages')
    }
  },
  'mail.remoteImagesKnown': {
    isValidArg: isNothing,
    run: () => {
      setMailRemoteImages('known')
    }
  },
  'mail.remoteImagesAlways': {
    isValidArg: isNothing,
    run: () => {
      setMailRemoteImages('always')
    }
  },
  'mail.remoteImagesAsk': {
    isValidArg: isNothing,
    run: () => {
      setMailRemoteImages('ask')
    }
  },
  'mail.forgetImageSenders': {
    isValidArg: isNothing,
    run: () => {
      forgetMailImageSenders()
    }
  },
  'mail.grouping': {
    isValidArg: isNothing,
    run: ({ palette }) => {
      palette.toggle('mailGrouping')
    }
  },
  'mail.groupBySubject': {
    isValidArg: isNothing,
    run: () => {
      setMailGrouping('subject')
    }
  },
  'mail.groupByPeople': {
    isValidArg: isNothing,
    run: () => {
      setMailGrouping('people')
    }
  },
  'mail.toggleSound': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ mailSound: !getSettings().mailSound })
    }
  },
  'mail.toggleNewsletterSound': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ mailNewsletterSound: !getSettings().mailNewsletterSound })
    }
  },
  'mail.toggleNotifications': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ mailNotifications: !getSettings().mailNotifications })
    }
  },
  'mail.toggleBarIcon': {
    isValidArg: isNothing,
    run: () => {
      updateSettings({ mailBarIcon: !getSettings().mailBarIcon })
    }
  },
  'mail.settings': {
    isValidArg: isNothing,
    run: ({ window, panels }) => {
      if (!isPrivateWindow(window)) panels.open('settings', null, 'mail')
    }
  },
  'mail.openLog': {
    isValidArg: isNothing,
    run: () => {
      void openMailLog()
    }
  },
  'mail.clearCache': {
    isValidArg: isNothing,
    run: ({ window }) => {
      if (isPrivateWindow(window)) return
      void clearMailStorage().catch((error: unknown) => {
        console.error('Plume : impossible de vider le cache de Plume Mail', error)
      })
    }
  },
  'mail.setClient': {
    isValidArg: isMailClient,
    run: ({ window }, client) => {
      if (isPrivateWindow(window)) return
      void setMailClient(client).then((isSaved) => {
        warnUnsaved(window, isSaved)
      })
    }
  },
  'mail.setOutlookClient': {
    isValidArg: isOutlookClient,
    run: ({ window }, { clientId }) => {
      if (isPrivateWindow(window)) return
      void setOutlookClient(clientId).then((isSaved) => {
        warnUnsaved(window, isSaved)
      })
    }
  },
  'mail.openPrimary': mailBoxCommand('primary'),
  'mail.openPromotions': mailBoxCommand('promotions'),
  'mail.openSocial': mailBoxCommand('social'),
  'mail.openUpdates': mailBoxCommand('updates'),
  // Sans compte connecté, Plume Mail s'ouvre sur son accueil.
  'mail.compose': {
    isValidArg: isNothing,
    run: ({ window, tabs, preview }) => {
      if (isPrivateWindow(window)) return
      preview.close()
      if (!openMailCompose(window, null)) tabs.showMail()
    }
  },
  'mail.archive': mailPageCommand('archive'),
  'mail.trash': mailPageCommand('trash'),
  'mail.restore': mailPageCommand('restore'),
  'mail.toggleRead': mailPageCommand('toggleRead'),
  'mail.toggleStar': mailPageCommand('toggleStar'),
  'mail.reply': mailPageCommand('reply'),
  'mail.replyAll': mailPageCommand('replyAll'),
  'mail.forward': mailPageCommand('forward'),
  'mail.fileTo': mailPageCommand('fileTo'),
  'mail.unsubscribe': mailPageCommand('unsubscribe'),
  'mail.toggleNav': mailPageCommand('toggleNav'),
  'profile.settings': {
    isValidArg: isNothing,
    run: ({ tabs, palette, panels }) => {
      if (!tabs.getSpace()) return
      palette.requestClose()
      panels.open('settings', null, 'profiles')
    }
  }
}

// Ce que montre la fenêtre : l'espace, et l'onglet actif ou l'application.
function shownView(tabs: TabManager): string {
  return [tabs.getSpace()?.id, tabs.getActiveTab()?.id, tabs.getShownApp()].join()
}

// Lance une commande dans une fenêtre, si son argument est valide. sender :
// l'interface qui la demande, null pour un raccourci ou un menu.
// Le paramètre Id relie la commande à son action : TypeScript sait ainsi que
// l'argument validé est bien celui qu'attend cette action-là.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function runCommand<Id extends CommandId>(
  window: Electron.BrowserWindow,
  id: Id,
  arg: unknown,
  sender: Electron.WebContents | null = null
): void {
  const tabs = getTabManager(window)
  const palette = getPalette(window)
  const bar = getBar(window)
  const panels = getPanels(window)
  const findBar = getFindBar(window)
  const zoomBubble = getZoomBubble(window)
  const permissionPrompt = getPermissionPrompt(window)
  const preview = getPreview(window)
  const handler: CommandHandler<CommandArgs[Id]> = HANDLERS[id]
  if (
    tabs &&
    palette &&
    bar &&
    panels &&
    findBar &&
    zoomBubble &&
    permissionPrompt &&
    preview &&
    handler.isValidArg(arg)
  ) {
    // Une page de Plume garde sa place quand la commande vient d'elle
    // (afficher un espace depuis la liste des profils, par exemple).
    const isFromPanel = sender !== null && panels.fromWebContents(sender) !== null
    const uncoverPage = (): void => {
      if (!isFromPanel) panels.uncoverPage()
    }
    const runFromMenu = (menuId: CommandId, menuArg?: unknown): void => {
      if (window.isDestroyed()) return
      if (sender === bar.webContents) panels.uncoverPage()
      runCommand(window, menuId, menuArg)
    }
    const viewBefore = shownView(tabs)
    // Toute autre action ferme la bulle des applications (PLU-132) ; la barre
    // masquée qui demande à se ranger attend, elle, que la bulle se ferme.
    if (id !== 'apps.open' && id !== 'bar.peek' && appOfCommand(id) === null) {
      getAppsBubble(window)?.close()
    }
    handler.run(
      {
        window,
        tabs,
        palette,
        bar,
        panels,
        findBar,
        zoomBubble,
        permissionPrompt,
        preview,
        uncoverPage,
        runFromMenu
      },
      arg
    )
    // Onglet fermé ou rouvert, Plume Mail, favori… : ce qui vient d'apparaître
    // se voit aussi.
    if (shownView(tabs) !== viewBefore) uncoverPage()
  }
}

// Intercepte les raccourcis du registre avant qu'ils n'atteignent la page ou
// l'interface : ils fonctionnent ainsi quel que soit l'endroit qui a le focus.
// L'action est lancée juste après l'événement : Ctrl+W ferme ainsi la page dont
// il provient sans la détruire en plein traitement. Si la palette est ouverte,
// elle garde ensuite le clavier : Ctrl+Tab change d'onglet sans la fermer.
// Une page a pu changer de fenêtre depuis (PLU-137) : ses raccourcis agissent
// dans celle où elle est.
export function watchShortcuts(
  home: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  webContents.on('before-input-event', (event, input) => {
    const window = windowOf(webContents, home)
    // On choisit un raccourci dans les Paramètres (PLU-133) : il leur arrive.
    if (isRecordingShortcut(webContents)) return
    // Accueil du matin (PLU-123) : n'importe quelle touche le termine, et fait
    // quand même ce qu'elle doit faire (une lettre arrive à la page ou à la
    // palette, un raccourci s'exécute).
    if (input.type === 'keyDown' && !input.isAutoRepeat) getDayOpening(window)?.finish()
    const id = matchShortcut(input)
    if (!id) return
    // Même ignorée, une répétition est bloquée : sinon le menu par défaut
    // d'Electron (invisible) la traiterait, et Ctrl+W fermerait la fenêtre.
    event.preventDefault()
    if (input.isAutoRepeat && !COMMANDS[id].repeatable) return
    setImmediate(() => {
      if (window.isDestroyed()) return
      runCommand(window, id, undefined)
      getPalette(window)?.refocus()
    })
  })
}

// Raccourcis que les outils de développement gardent pour eux quand ils ont
// le clavier, comme dans Chrome : rechercher (Ctrl+F, F3), zoomer leur
// propre interface, effacer la console (Ctrl+L), changer de panneau (Cmd+[
// et Cmd+] sous macOS) ou déplacer le curseur (Alt+flèche).
const DEVTOOLS_OWN_COMMANDS: ReadonlySet<CommandId> = new Set<CommandId>([
  'find.open',
  'find.next',
  'find.previous',
  'zoom.in',
  'zoom.out',
  'zoom.reset',
  'palette.openAddress',
  'navigation.back',
  'navigation.forward'
])

// Raccourcis des outils de développement pressés dans les outils : ils
// agissent sur ces outils-là, même dans une fenêtre à part.
const DEVTOOLS_ACTIONS: Partial<Record<CommandId, 'toggle' | DevToolsPanel>> = {
  'page.inspect': 'toggle',
  'devtools.console': 'console',
  'devtools.inspectElement': 'pick'
}

// Outils de développement d'une page : ancrés dans la fenêtre, les
// raccourcis de Plume y marchent comme dans la page (Ctrl+T, Ctrl+W…), sauf
// ceux qu'ils gardent pour eux. Dans une fenêtre à part, seuls les leurs
// agissent ; les autres restent aux outils.
export function watchDevToolsShortcuts(
  home: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  webContents.on('before-input-event', (event, input) => {
    const window = windowOf(webContents, home)
    const id = matchShortcut(input)
    if (!id || DEVTOOLS_OWN_COMMANDS.has(id)) return
    const tabs = getTabManager(window)
    const action = DEVTOOLS_ACTIONS[id]
    if (!tabs || (!action && !tabs.isDockedDevTools(webContents))) return
    event.preventDefault()
    if (input.isAutoRepeat && !COMMANDS[id].repeatable) return
    setImmediate(() => {
      if (window.isDestroyed()) return
      if (action) {
        tabs.runInDevTools(webContents, action)
        return
      }
      runCommand(window, id, undefined)
      getPalette(window)?.refocus()
    })
  })
}

// Ctrl+molette sur une page : Chromium ne zoome pas tout seul, il le signale
// (zoom-changed) et la commande de zoom fait le reste, comme au clavier.
export function watchZoomWheel(
  home: Electron.BrowserWindow,
  webContents: Electron.WebContents
): void {
  webContents.on('zoom-changed', (_event, direction) => {
    const window = windowOf(webContents, home)
    if (window.isDestroyed()) return
    runCommand(window, direction === 'in' ? 'zoom.in' : 'zoom.out', undefined)
  })
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les
// fenêtres. onNewPrivateWindow ouvre une fenêtre privée.
export function registerCommands(onNewPrivateWindow: () => void): void {
  openPrivateWindow = onNewPrivateWindow
  ipcMain.on(IPC_CHANNELS.commandsRun, (event, id: unknown, arg: unknown) => {
    const window = windowFromEvent(event)
    if (window && isCommandId(id)) runCommand(window, id, arg, event.sender)
  })
}
