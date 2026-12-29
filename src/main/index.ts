import { once } from 'node:events'
import { app, BrowserWindow } from 'electron'
import { setupAbout } from './about'
import { setupAdblock } from './adblock'
import { setupAppMenu } from './app-menu'
import { setupArchive } from './archive'
import { attachAutofill, registerAutofill } from './autofill'
import { attachAppsBubble, registerAppsBubble } from './apps-bubble'
import { attachBar, registerBar } from './bar'
import { setupCertificates } from './certificates'
import { attachDayOpening, getDayOpening, registerDayOpening } from './day-opening'
import { setupDefaultBrowser } from './default-browser'
import { setupExtensions, watchExtensionsWindow } from './extensions'
import { setupBookmarks } from './bookmarks'
import { setupBrowserImport } from './browser-import'
import { setupDownloads } from './downloads'
import {
  registerCommands,
  watchDevToolsShortcuts,
  watchShortcuts,
  watchZoomWheel
} from './commands'
import { watchContextMenu, watchNoteMenu } from './context-menu'
import { attachFindBar, registerFindBar } from './find-bar'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, sendToInterfaces } from './ipc-guard'
import { attachPalette, getPalette, registerPalette } from './palette'
import { pinnedWindow, type SavedWindow } from './session-format'
import {
  isQuitting,
  loadSession,
  saveSoon,
  setWaitingWindows,
  takeWaitingWindow,
  watchSession
} from './session-store'
import { getSettings, setupSettings } from './settings'
import { registerHaptics } from './haptics'
import { setupHistory } from './history'
import { attachPageDrop, registerPageDrop } from './page-drop'
import { setupMail } from './mail'
import { setupNotes } from './notes'
import { setupTasks } from './tasks'
import { registerAppScheme, setupAppBackground } from './app-pages'
import { attachAppPanel, registerAppPanel } from './app-panel'
import { registerMedia } from './media'
import { attachPanels, getPanels, registerPanels } from './panels'
import { setupPasswords, watchPasswords } from './passwords'
import { attachPermissionPrompt, registerPermissionPrompt } from './permission-prompt'
import { setupPermissions } from './permissions'
import { attachPageMotion, registerPageMotion } from './page-motion'
import { attachPreview, registerPreview } from './preview'
import { markPrivateWindow } from './private-window'
import { attachQuickNotes, getQuickNotes, releaseQuickNote, setupQuickNote } from './quick-note'
import { destroyTabGhost, registerTabGhost } from './tab-ghost'
import { registerTabTear } from './tab-tear'
import { handOverTabs, setupTabWindows, type TornWindowRequest } from './tab-windows'
import { attachTabs, getTabManager, registerTabs, windowName } from './tabs'
import { consumeMolt, consumeUpdateRestart, installUpdateOnStart, setupUpdates } from './updates'
import { setupUserVerification } from './user-verification'
import { IPC_CHANNELS } from '../shared/ipc'
import { extractLaunchUrls, parseLaunchUrl } from '../shared/launch-urls'
import { updateWindowBackground } from './space-color'
import { setupSpaces } from './spaces'
import { setupSpelling } from './spelling'
import { setupTheme } from './theme'
import { setupWidevine } from './widevine'
import {
  createPrivateSession,
  endPrivateSession,
  prepareExtensionSessions,
  setupWebSession
} from './web-session'
import {
  registerWindowControls,
  setMaximizedOnShow,
  showWindow,
  watchWindowState,
  windowFrameOptions
} from './window-controls'
import { MIN_WINDOW_SIZE, type WindowPlacement } from './window-bounds'
import { watchWindowMaterial, windowMaterialOptions } from './window-material'
import { cascadeWindowPlacement, savedWindowPlacement, watchWindowPlacement } from './window-state'
import { addNormalWindow, lastNormalWindow } from './windows'
import { setupZoom } from './zoom'
import { attachZoomBubble, registerZoomBubble } from './zoom-bubble'

// Identifiant de Plume pour Windows (celui de electron-builder.yml) : il relie
// la fenêtre et ses notifications au raccourci posé par l'installeur. macOS
// le lit dans l'application elle-même (Info.plist), pas besoin de le donner.
const APP_ID = 'com.eoloc.plume'

// Hors version installée (npm run dev, npm run preview), Plume range ses
// données à part : %APPDATA%\Plume-dev au lieu de %APPDATA%\Plume (sous
// macOS, ~/Library/Application Support/Plume-dev). Les deux peuvent tourner
// en même temps sans se disputer leurs fichiers, et les cookies, chiffrés
// par la version installée (fuse enableCookieEncryption), restent lisibles
// par elle seule. À faire avant tout accès aux données.
if (!app.isPackaged) {
  app.setPath('userData', `${app.getPath('userData')}-dev`)
} else if (process.platform === 'win32') {
  // Méthode propre à Windows : elle n'existe pas sous macOS.
  app.setAppUserModelId(APP_ID)
}

// Protocole plume: de Plume Mail (plume://mail) : il se déclare avant que
// l'application ne soit prête (src/main/mail/session.ts).
registerAppScheme()

// Un seul Plume à la fois sur un même dossier de données : relancer Plume
// (raccourci, menu Démarrer) ramène la fenêtre déjà ouverte au premier plan.
const isFirstInstance = app.requestSingleInstanceLock()
if (!isFirstInstance) app.quit()

// Liens cliqués ailleurs (PLU-75) et pas encore ouverts : celui qui a lancé
// Plume (process.argv), ou ceux reçus pendant le démarrage. La première
// fenêtre les ouvre après avoir restauré la session (createWindow).
const pendingUrls: string[] = isFirstInstance ? extractLaunchUrls(process.argv) : []

// macOS ne passe pas les liens par la ligne de commande : il les envoie par
// open-url, dès le lancement, avant même que Plume ne soit prêt.
app.on('open-url', (event, url) => {
  event.preventDefault()
  const address = parseLaunchUrl(url)
  if (address !== null) openExternalUrls([address])
})

// Hors version installée, Maj+F12 ouvre les outils de développement de
// l'interface qui a le clavier (cadre de la fenêtre, barre, palette,
// recherche…) dans une fenêtre séparée : la console permet d'essayer l'API
// window.plume. Ce n'est pas une fonctionnalité de Plume, juste une aide au
// développement ; F12 seul ouvre ceux de la page (commande page.inspect).
function watchDevToolsKey(webContents: Electron.WebContents): void {
  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F12' || !input.shift) return
    event.preventDefault()
    if (webContents.isDevToolsOpened()) webContents.closeDevTools()
    else webContents.openDevTools({ mode: 'detach' })
  })
}

// Faux pendant le démarrage, qui ouvre lui-même la première fenêtre. Ensuite,
// Plume relancé alors qu'il tourne déjà ramène la fenêtre normale au premier
// plan, ou l'ouvre s'il ne reste que des fenêtres privées.
let isStarted = false
// Vrai au redémarrage qui suit l'installation d'une mise à jour : la première
// fenêtre rouvre tous les onglets, même sans restauration de session (comme
// Chrome après une mise à jour).
let isUpdateRestart = false
// Vrai au premier lancement dans une nouvelle version (PLU-124) : la barre de
// la première fenêtre l'annonce, une fois affichée.
let isMolting = false
// Fenêtres de Plume ouvertes, normales et privées, de la plus ancienne à la
// plus récente.
const openWindows = new Set<Electron.BrowserWindow>()

// Emplacement d'une nouvelle fenêtre : décalée par rapport à la fenêtre au
// premier plan (ou à la dernière normale utilisée, ou à la dernière ouverte) s'il y en a une,
// sinon celui enregistré à la dernière fermeture.
function newWindowPlacement(): WindowPlacement {
  const focused = BrowserWindow.getFocusedWindow()
  const reference =
    (focused && openWindows.has(focused) ? focused : null) ??
    lastNormalWindow() ??
    [...openWindows].at(-1)
  return reference ? cascadeWindowPlacement(reference) : savedWindowPlacement()
}

// La mue de la barre (PLU-124), une seule fois ; sous le ciel de l'accueil du
// matin, personne ne la verrait : elle attend qu'il soit parti.
function announceMolt(window: BrowserWindow): void {
  if (!isMolting) return
  isMolting = false
  const announce = (): void => {
    if (!window.isDestroyed()) {
      sendToInterfaces(window, IPC_CHANNELS.updatesMolt, app.getVersion())
    }
  }
  const opening = getDayOpening(window)
  if (opening) opening.onEnd(announce)
  else announce()
}

// Ce qu'une nouvelle fenêtre contient à son ouverture :
// - private : rien. Une fenêtre privée (Ctrl+Maj+N) reçoit sa propre session,
//   en mémoire seulement, vidée à sa fermeture ; elle ne rouvre ni
//   n'enregistre aucun onglet ;
// - session : une fenêtre de la dernière session (saved ; null sans session).
//   front : elle s'ouvre derrière celle-ci, sans lui prendre le clavier ;
// - torn : un onglet venu d'une autre fenêtre (PLU-137), qui arrive juste avant
//   qu'elle ne s'affiche.
type WindowContent =
  | { type: 'private' }
  | { type: 'session'; saved: SavedWindow | null; front: BrowserWindow | null }
  | { type: 'torn'; request: TornWindowRequest }

// Taille et position d'une fenêtre à sa création.
function placementFor(content: WindowContent): WindowPlacement {
  if (content.type === 'torn') return { bounds: content.request.bounds, isMaximized: false }
  const state = content.type === 'session' ? (content.saved?.placement ?? null) : null
  return state ? savedWindowPlacement(state) : newWindowPlacement()
}

function createWindow(content: WindowContent): BrowserWindow {
  const isPrivate = content.type === 'private'
  const privateSession = isPrivate ? createPrivateSession() : null
  // Taille et position de la dernière fermeture (ou décalées par rapport à la
  // fenêtre déjà ouverte) : la fenêtre est créée directement à sa place, sans
  // passer par le centre de l'écran. Rouverte agrandie, elle est créée à ses
  // bornes normales et agrandie à son affichage.
  const placement = placementFor(content)
  const window = new BrowserWindow({
    title: windowName(isPrivate),
    ...placement.bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    // Le fond de la fenêtre est le cadre teinté autour de la page (couleur de
    // l'espace, ou teinte privée, dans le thème affiché) : il est posé avant
    // que la fenêtre ne s'affiche, sans flash.
    show: false,
    // Sans barre de titre : ses boutons sont dessinés dans la barre de Plume,
    // ou, sous macOS, ce sont les feux tricolores du système.
    ...windowFrameOptions(),
    // Sous Windows 11, fond Mica sous la teinte de l'espace (PLU-86).
    ...windowMaterialOptions(),
    webPreferences: interfacePreferences(privateSession)
  })
  watchWindowMaterial(window)
  if (privateSession) markPrivateWindow(window, privateSession)
  // Écrans à mises à l'échelle différentes (100 % et 150 %…) : Windows peut
  // ajuster la taille donnée à la création d'une fenêtre posée sur un écran
  // autre que le principal ; on la repose alors telle qu'enregistrée.
  const created = window.getBounds()
  const { x, y, width, height } = placement.bounds
  if (created.x !== x || created.y !== y || created.width !== width || created.height !== height) {
    window.setBounds(placement.bounds)
  }
  if (placement.isMaximized) setMaximizedOnShow(window)
  openWindows.add(window)
  window.on('closed', () => {
    openWindows.delete(window)
    // Leurs petites fenêtres, cachées, garderaient Plume ouvert (PLU-133, PLU-137).
    if (openWindows.size === 0) {
      releaseQuickNote()
      destroyTabGhost()
    }
  })
  // Chaque interface (une dizaine de vues) et le gestionnaire d'onglets
  // suivent la fermeture de la fenêtre : plus que la limite d'avertissement
  // par défaut de Node (10 abonnés), sans qu'il y ait de fuite.
  window.setMaxListeners(32)

  registerInterface(window, window.webContents)
  watchWindowState(window)
  // Les raccourcis du registre de commandes marchent dans les interfaces
  // (cadre, barre, palette, pages d'erreur) comme dans les pages (Plume Mail
  // compris), et en partie dans les outils de développement des pages. Le
  // menu du clic droit et le zoom à la molette ne concernent que les pages
  // web, pas le cadre de la fenêtre ni Plume Mail.
  const tabs = attachTabs(window, (webContents, kind) => {
    if (kind === 'devtools') {
      watchDevToolsShortcuts(window, webContents)
      return
    }
    // Venue d'une autre fenêtre, la page garde ses raccourcis (PLU-137).
    if (kind !== 'arrival') watchShortcuts(window, webContents)
    // Le coin en bas à droite de la page, d'où sort la note rapide (PLU-133).
    getQuickNotes(window)?.watchCorner(webContents)
    if (kind === 'page') {
      watchContextMenu(window, webContents)
      watchZoomWheel(window, webContents)
    }
    // Notes a son petit menu, dans ses champs seulement (PLU-144).
    if (kind === 'notes') watchNoteMenu(window, webContents)
  })
  // Fenêtre privée : une fois ses pages fermées (par le gestionnaire
  // d'onglets, abonné juste avant), sa session est vidée.
  if (privateSession) {
    window.on('closed', () => {
      endPrivateSession(privateSession)
    })
  }
  // Le voile qui anime les pages de la vue partagée (PLU-84) : juste
  // au-dessus des pages, sous tout le reste. Il ne prend jamais le clavier.
  attachPageMotion(window, tabs)
  // La recherche dans la page flotte au-dessus des pages, sous la barre (qui
  // ressort par-dessus la page quand elle est masquée). La barre place les
  // pages ; la palette, créée ensuite, reste au-dessus d'elle.
  const findBar = attachFindBar(window, tabs)
  watchShortcuts(window, findBar.webContents)
  // Les demandes d'autorisation des sites flottent elles aussi au-dessus des
  // pages, sous la barre.
  const permissionPrompt = attachPermissionPrompt(window, tabs)
  watchShortcuts(window, permissionPrompt.webContents)
  // La liste des comptes d'un site, posée sous le champ de connexion où l'on
  // a cliqué.
  const autofill = attachAutofill(window, tabs)
  watchShortcuts(window, autofill.webContents)
  watchPasswords(window)
  watchExtensionsWindow(window)
  // L'aperçu d'un lien (Maj+clic) flotte au-dessus des pages et de ces deux
  // interfaces, qui concernent la page de l'onglet, mais sous la barre.
  const preview = attachPreview(window, tabs)
  watchShortcuts(window, preview.webContents)
  // La bulle du zoom (« 125 % ») flotte au-dessus de la page zoomée, celle
  // d'un aperçu comprise, sous la barre. Ctrl+molette sur la bulle elle-même
  // zoome aussi : elle peut naître sous la souris.
  const zoomBubble = attachZoomBubble(window, tabs, findBar, preview)
  watchShortcuts(window, zoomBubble.webContents)
  watchZoomWheel(window, zoomBubble.webContents)
  // Le voile qui fait sortir Plume Mail, Notes et Tâches du bouton Apps de la barre
  // (PLU-82, PLU-131) : au-dessus des pages, des applications et de l'aperçu,
  // sous la barre.
  const appPanel = attachAppPanel(window, tabs)
  watchShortcuts(window, appPanel.webContents)
  // Le voile qui montre où ira un onglet glissé de la barre sur la page :
  // au-dessus des pages et de l'aperçu, sous la barre. Il ne prend jamais le
  // clavier.
  const pageDrop = attachPageDrop(window, tabs)
  const bar = attachBar(window, tabs)
  watchShortcuts(window, bar.webContents)
  // La bulle du bouton Apps (PLU-132) dépasse de la barre sur la page :
  // au-dessus des deux, sous la palette.
  const appsBubble = attachAppsBubble(window, tabs, bar)
  watchShortcuts(window, appsBubble.webContents)
  // La note rapide (PLU-133) : une petite carte par-dessus la page ou
  // l'application, sous la barre. Ses vues ne sont créées qu'ensuite.
  const quickNotes = attachQuickNotes({
    window,
    tabs,
    bar,
    floor: appPanel.webContents,
    onCreate: (webContents) => {
      watchShortcuts(window, webContents)
      watchNoteMenu(window, webContents)
      if (!app.isPackaged) watchDevToolsKey(webContents)
    }
  })
  // Sans onglet, la page est l'écran d'accueil, dans la fenêtre elle-même.
  quickNotes.watchCorner(window.webContents)
  const palette = attachPalette(window)
  watchShortcuts(window, palette.webContents)
  // Paramètres, historique, favoris et téléchargements s'ouvrent sous la
  // barre et sous le voile de dépôt (PLU-128) ; les petits panneaux, au-dessus
  // de tout, sauf de la palette, qui repasse devant à chaque ouverture.
  const panels = attachPanels(window, pageDrop.webContents)
  for (const webContents of panels.webContents) watchShortcuts(window, webContents)

  // On rouvre les onglets de chaque espace de la fenêtre sur l'espace affiché
  // la dernière fois, puis on enregistre chaque changement. Une fenêtre
  // privée part toujours vide et n'enregistre rien.
  const isBehind = content.type === 'session' && content.front !== null
  const launch = {
    isFirstWindow: !isStarted,
    hasLaunchUrls: pendingUrls.length > 0,
    isUpdateRestart
  }
  // Fenêtre normale : elle compte, et s'enregistre, dès qu'elle a ses onglets.
  const register = (): void => {
    addNormalWindow(window, isBehind)
    watchWindowPlacement(window, saveSoon)
    watchSession(window, tabs, (heir) => {
      handOverTabs(window, tabs, heir)
    })
  }
  if (content.type === 'session') {
    if (content.saved) tabs.restore(content.saved)
    // Liens cliqués ailleurs : un nouvel onglet chacun, dans l'espace
    // affiché, en plus des onglets restaurés.
    if (!isBehind) {
      for (const url of pendingUrls.splice(0)) {
        tabs.create({ url, activate: true, openerId: null })
      }
    }
    register()
  } else if (content.type === 'torn' && content.request.spaceId !== null) {
    tabs.switchSpace(content.request.spaceId)
  }
  updateWindowBackground(window)
  // Sans onglet à rouvrir (ou si l'onglet actif est vide), la palette attend
  // la première adresse ; pas si Plume Mail se rouvre affiché, ni dans une
  // fenêtre qui s'ouvre derrière une autre ou pour un onglet.
  if (!tabs.isShowingPage() && content.type !== 'torn' && !isBehind) palette.open('search')

  // On n'affiche la fenêtre qu'une fois le cadre et la barre dessinés, la barre
  // dans sa disposition enregistrée : ni écran blanc, ni barre qui change de place.
  // Rouverte agrandie, elle s'affiche directement agrandie.
  void Promise.all([once(window, 'ready-to-show'), bar.whenReady()]).then(() => {
    if (content.type === 'torn') {
      const { fill, onSettled } = content.request
      // L'onglet arrive dans une fenêtre déjà dessinée : elle s'affiche avec lui.
      const isFilled = !window.isDestroyed() && !isQuitting() && fill(tabs)
      if (isFilled) {
        register()
        showWindow(window)
        window.focus()
        tabs.focusActive()
      } else if (!window.isDestroyed()) window.destroy()
      onSettled()
      return
    }
    if (window.isDestroyed()) return
    if (content.type === 'session' && content.front) {
      showBehind(window, content.front)
      window.once('focus', () => {
        tabs.focusActive()
      })
      openWaitingWindow(content.front)
      return
    }
    showWindow(window)
    // Le ciel ne retarde jamais l'affichage : prêt, il commence ; sinon, il a
    // 200 ms pour arriver.
    getDayOpening(window)?.windowShown()
    announceMolt(window)
    // Le clavier va à la page de l'onglet actif, ou à la palette si elle est ouverte.
    tabs.focusActive()
    palette.refocus()
    // Les autres fenêtres de la session, une à une, une fois celle-ci à l'écran
    // et l'accueil du matin terminé : le démarrage n'attend qu'une fenêtre.
    if (content.type !== 'session') return
    const openOthers = (): void => {
      openWaitingWindow(window)
    }
    const sky = getDayOpening(window)
    if (sky) sky.onEnd(openOthers)
    else openOthers()
  })

  if (!app.isPackaged) {
    watchDevToolsKey(window.webContents)
    watchDevToolsKey(bar.webContents)
    watchDevToolsKey(appsBubble.webContents)
    watchDevToolsKey(findBar.webContents)
    watchDevToolsKey(zoomBubble.webContents)
    watchDevToolsKey(permissionPrompt.webContents)
    watchDevToolsKey(autofill.webContents)
    watchDevToolsKey(preview.webContents)
    watchDevToolsKey(appPanel.webContents)
    watchDevToolsKey(pageDrop.webContents)
    watchDevToolsKey(palette.webContents)
    for (const webContents of panels.webContents) watchDevToolsKey(webContents)
  }

  loadInterfacePage(window.webContents, 'index.html')

  // Première ouverture du jour (PLU-123) : un ciel au-dessus de tout, le temps
  // d'une courte animation ; null le reste du temps. Créé après tout ce que
  // la fenêtre attend pour s'afficher, pour ne pas la retarder.
  const opening = attachDayOpening(window, launch)
  if (opening) {
    watchShortcuts(window, opening.webContents)
    if (!app.isPackaged) watchDevToolsKey(opening.webContents)
  }
  return window
}

// Affiche une fenêtre derrière celle où l'on est, qui garde le clavier.
// Agrandir une fenêtre la met au premier plan : l'autre y revient ensuite.
function showBehind(window: BrowserWindow, front: BrowserWindow): void {
  const hadFocus = !front.isDestroyed() && front.isFocused()
  showWindow(window, true)
  if (front.isDestroyed() || !front.isVisible() || front.isMinimized()) return
  front.moveTop()
  if (hadFocus) front.focus()
}

// Rouvre la prochaine fenêtre de la session, derrière celle-ci.
function openWaitingWindow(front: BrowserWindow): void {
  if (isQuitting()) return
  const saved = takeWaitingWindow()
  if (saved) createWindow({ type: 'session', saved, front })
}

// Ouvre Plume sur la dernière session : la fenêtre utilisée en dernier, puis
// les autres derrière elle (openWaitingWindow). Si le réglage ne le permet pas,
// seulement les onglets épinglés, dans une seule fenêtre.
function openSession(): BrowserWindow {
  const session = loadSession()
  const restoreAll = getSettings().restoreSession || isUpdateRestart
  const [saved = null, ...others] =
    session === null ? [] : restoreAll ? session.windows : [pinnedWindow(session)]
  setWaitingWindows(others.filter((window) => window !== null))
  const window = createWindow({ type: 'session', saved, front: null })
  isUpdateRestart = false
  return window
}

// Filet de sécurité pour toutes les pages, y compris celles créées par les
// bibliothèques d'extensions : aucune ne peut embarquer de balise <webview>
// (désactivée par défaut, et dépréciée), qui pourrait recevoir ses propres
// préférences, moins sûres.
app.on('web-contents-created', (_event, webContents) => {
  webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
})

// Liens cliqués ailleurs (PLU-75) : chacun dans un nouvel onglet actif de la
// dernière fenêtre normale utilisée, dans l'espace affiché, fenêtre restaurée et au premier
// plan. Sans fenêtre normale (seulement des privées, ou aucune sous macOS),
// une nouvelle s'ouvre et les reçoit après sa session ; pendant le démarrage,
// ils attendent la première fenêtre. Sans lien, la fenêtre revient seulement
// au premier plan.
function openExternalUrls(urls: readonly string[]): void {
  const window = lastNormalWindow()
  if (!isStarted || !window) {
    pendingUrls.push(...urls)
    if (isStarted) openSession()
    return
  }
  const tabs = getTabManager(window)
  if (tabs && urls.length > 0) {
    // Un lien pendant l'accueil du matin : la page d'abord.
    getDayOpening(window)?.finish()
    // La palette ou un panneau ouverts (paramètres…) masqueraient la page.
    getPalette(window)?.requestClose()
    getPanels(window)?.requestClose()
    for (const url of urls) tabs.create({ url, activate: true, openerId: null })
  }
  if (window.isMinimized()) window.restore()
  window.focus()
}

// Sous Windows, la commande inscrite par l'installeur relance Plume.exe avec
// le lien (« Plume.exe -- "%1" ») : cette seconde instance se ferme aussitôt
// et sa ligne de commande arrive ici.
app.on('second-instance', (_event, argv) => {
  openExternalUrls(extractLaunchUrls(argv))
})

void app.whenReady().then(async () => {
  // Une autre instance tourne déjà : celle-ci se ferme sans rien ouvrir.
  if (!isFirstInstance) return
  setupSettings()
  // Une mise à jour attendait ce démarrage (PLU-139) : l'installeur remplace
  // Plume, puis le rouvre avec le lien qui l'avait lancé. exit, et non quit :
  // rien n'est encore ouvert, et l'installeur attend que Plume soit fermé.
  const update = await installUpdateOnStart(() => pendingUrls)
  if (update.isInstalling) {
    app.exit(0)
    return
  }
  pendingUrls.unshift(...update.urls)
  // Widevine (vidéos protégées) s'installe ou se vérifie en parallèle du
  // démarrage, sans le retarder : lancé le plus tôt possible.
  setupWidevine()
  isUpdateRestart = consumeUpdateRestart()
  // Avant toute autre session : chacune naît dans la langue du clavier.
  setupSpelling()
  isMolting = consumeMolt(isUpdateRestart)
  setupAbout()
  setupUpdates()
  setupHistory()
  setupBookmarks()
  setupBrowserImport()
  setupArchive()
  setupZoom()
  setupPermissions()
  setupAdblock()
  setupExtensions()
  setupWebSession()
  setupCertificates()
  setupDefaultBrowser()
  setupPasswords()
  setupUserVerification()
  setupDownloads()
  setupSpaces()
  setupTheme()
  setupAppBackground()
  setupMail()
  setupNotes()
  setupTasks()
  registerWindowControls()
  registerHaptics()
  registerTabs()
  registerMedia()
  registerBar()
  registerAppsBubble()
  registerPalette()
  registerPanels()
  registerFindBar()
  registerZoomBubble()
  registerPermissionPrompt()
  registerAutofill()
  registerPreview()
  registerAppPanel()
  registerPageMotion()
  registerPageDrop()
  registerDayOpening()
  registerTabGhost()
  registerTabTear()
  setupTabWindows((request) => {
    createWindow({ type: 'torn', request })
  })
  setupQuickNote(lastNormalWindow)
  registerCommands(() => {
    createWindow({ type: 'private' })
  })
  // Menus de macOS : leurs entrées agissent sur la fenêtre au premier plan,
  // ou en rouvrent une s'il n'y en a plus.
  setupAppMenu(() => {
    const focused = BrowserWindow.getFocusedWindow()
    return (
      (focused && openWindows.has(focused) ? focused : null) ?? lastNormalWindow() ?? openSession()
    )
  })
  // Les extensions installées se chargent avant la première fenêtre : ses
  // pages les reçoivent dès leur ouverture.
  await prepareExtensionSessions()
  openSession()
  isStarted = true

  // macOS (sans effet sous Windows) : un clic sur l'icône du Dock, quand
  // aucune fenêtre n'est ouverte, en rouvre une avec les onglets de la
  // session, enregistrée à la fermeture de la précédente.
  app.on('activate', () => {
    if (openWindows.size === 0) openSession()
  })
})

// Sous Windows, fermer la dernière fenêtre quitte l'application. Sous macOS,
// Plume reste ouvert, dans le Dock et la barre des menus, comme les autres
// applications du Mac : Cmd+Q le quitte.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
