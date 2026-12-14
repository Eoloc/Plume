// Aperçu d'un lien, comme « Peek » dans Arc : le lien s'ouvre dans une carte
// flottante au-dessus de la page de l'onglet, sans créer d'onglet. Il s'ouvre
// par Maj+clic sur un lien, par « Aperçu du lien » dans le menu du clic droit,
// et pour les liens vers un autre site suivis depuis un onglet épinglé
// (src/main/tabs.ts). Échap, un clic à côté ou un changement d'onglet le
// ferment ; « Ouvrir l'aperçu dans un onglet » en fait un onglet normal, sans
// recharger sa page.
//
// La carte sort du lien cliqué et y retourne à la fermeture ; ouverte dans un
// onglet, elle s'étend jusqu'à la zone des pages (PLU-84). Pour ces deux
// sorties, la page est d'abord capturée : la capture prend sa place sur la
// carte, que le voile anime.
//
// Deux vues le composent :
// - le voile (preview.html), une interface transparente posée sur la zone des
//   pages : il les assombrit, dessine la carte pendant son apparition (animée
//   en CSS) et porte les boutons au-dessus d'elle. Comme la barre de
//   recherche, il est créé et chargé dès l'ouverture de la fenêtre, puis
//   simplement affiché ou masqué ;
// - la page de l'aperçu, une page web comme celle d'un onglet (créée par le
//   gestionnaire d'onglets, isolée et sandboxée), posée sur la carte une fois
//   celle-ci apparue et le document de la page prêt : ni page blanche, ni
//   vue qui grandit image par image.
//
// Les deux vues passent sous la barre (qui ressort par-dessus la page quand
// elle est masquée) et sous la palette, qui peut s'ouvrir par-dessus l'aperçu.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { formatDomain, isWebUrl } from '../shared/address'
import { faviconAfterNavigation, faviconAfterUpdate } from '../shared/favicon'
import { IPC_CHANNELS, type PreviewRequest, type TabId } from '../shared/ipc'
import { PREVIEW_RADIUS, previewCard, type Bounds } from '../shared/layout'
import { clampPoint, type Point } from '../shared/motion-origin'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { capturePage } from './page-capture'
import { getPageErrors } from './page-errors'
import { isPopup } from './popup-window'
import { getPrivateSession } from './private-window'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seuls le voile, la carte et ses
// boutons sont dessinés.
const TRANSPARENT = '#00000000'

// Aperçu ouvert.
interface OpenPreview {
  view: WebContentsView
  // Onglet au-dessus duquel il s'affiche : changer d'onglet ferme l'aperçu.
  tabId: TabId
  // Icône du site, reprise par l'onglet si l'aperçu en devient un.
  favicon: string | null
  // La carte a fini d'apparaître.
  isRevealed: boolean
  // Le document de la page est prêt (ou son chargement a échoué) : la page
  // peut s'afficher sans montrer une page blanche.
  isPageReady: boolean
  // Vrai dès qu'une page s'est affichée. Un lien qui ne mène qu'à un fichier
  // à télécharger n'affiche rien : l'aperçu se referme.
  hasShownPage: boolean
  // Retire les écouteurs posés sur la page par l'aperçu.
  unwatch: () => void
  // Point du clic sur le lien, en coordonnées du voile : la carte en sort
  // et y retourne. null si le lien a été suivi au clavier.
  origin: Point | null
}

// Page d'un aperçu qui part : fermé, elle reste sous la carte le temps que
// sa capture y soit posée ; ouvert dans un onglet, l'onglet reste caché le
// temps que la carte s'étende.
interface LeavingPreview {
  view: WebContentsView
  openId: number
  kind: 'close' | 'expand'
  // Onglet au-dessus duquel il s'affichait, et icône du site (expand).
  tabId: TabId
  favicon: string | null
  // L'onglet a été créé (expand).
  isAdopted: boolean
}

export class Preview {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly backdrop: WebContentsView
  private isReady = false
  private current: OpenPreview | null = null
  private leaving: LeavingPreview | null = null
  // Numéro de la dernière ouverture (voir PreviewRequest).
  private openId = 0

  constructor(window: BrowserWindow, tabs: TabManager) {
    this.window = window
    this.tabs = tabs
    // Même isolation que les autres interfaces : le voile n'a accès qu'à
    // l'API du preload. Il reste actif masqué, pour s'afficher sans attendre.
    this.backdrop = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false
      }
    })
    this.backdrop.setBackgroundColor(TRANSPARENT)
    this.backdrop.setVisible(false)
    window.contentView.addChildView(this.backdrop)
    registerInterface(window, this.backdrop.webContents)

    tabs.setPreviewOpener((url) => {
      this.open(url)
    })
    // Le voile et la carte suivent la zone des pages, même pendant les
    // animations de la barre.
    tabs.onPageBoundsChange(() => {
      this.layout()
    })
    // Changement d'onglet, onglet fermé : l'aperçu se ferme.
    tabs.onStateChange(() => {
      if (this.current && tabs.getActiveTab()?.id !== this.current.tabId) this.close()
    })

    // Comme les pages, les vues ne sont pas détruites avec la fenêtre.
    window.on('closed', () => {
      this.backdrop.webContents.close()
      this.current?.view.webContents.close()
    })

    this.backdrop.webContents.once('did-finish-load', () => {
      this.isReady = true
    })
    loadInterfacePage(this.backdrop.webContents, 'preview.html')
    this.layout()
  }

  get webContents(): Electron.WebContents {
    return this.backdrop.webContents
  }

  get isOpen(): boolean {
    return this.current !== null
  }

  // Ouvre le lien en aperçu au-dessus de l'onglet actif. Si un aperçu est
  // déjà ouvert, le lien s'y charge.
  open(url: string): void {
    if (!isWebUrl(url)) return
    if (this.current) {
      this.current.view.webContents.loadURL(url).catch(() => undefined)
      return
    }
    const tab = this.tabs.getActiveTab()
    if (!tab) return
    // L'aperçu précédent finit de partir d'un coup.
    this.finishLeaving()
    const area = this.tabs.getPageArea()
    const pointer = this.tabs.recentPointer()
    const origin = pointer ? toArea(clampPoint(pointer, area), area) : null

    const view = this.tabs.createPage()
    view.setBorderRadius(PREVIEW_RADIUS)
    // Juste au-dessus du voile, et donc sous la barre et la palette.
    const { contentView } = this.window
    contentView.addChildView(view, contentView.children.indexOf(this.backdrop) + 1)
    const current: OpenPreview = {
      view,
      tabId: tab.id,
      favicon: null,
      // Voile pas encore chargé (au démarrage) : rien à attendre.
      isRevealed: !this.isReady,
      isPageReady: false,
      hasShownPage: false,
      unwatch: () => undefined,
      origin
    }
    this.current = current
    current.unwatch = this.watch(current)
    // Page d'erreur de l'aperçu (src/main/page-errors.ts) : posée sur la
    // carte, elle masque la page tant qu'elle la couvre.
    getPageErrors(view.webContents)?.setHost({
      onChange: () => {
        if (this.current === current) this.showPage()
      },
      onActivate: () => undefined,
      leave: 'preview.close',
      radius: PREVIEW_RADIUS
    })
    this.layout()
    this.tabs.setPreview({
      page: view.webContents,
      focus: () => {
        this.focus()
      }
    })
    // Comme pour un onglet, un échec affiche la page d'erreur de Plume.
    view.webContents.loadURL(url).catch(() => undefined)

    this.openId += 1
    this.backdrop.setVisible(true)
    this.backdrop.webContents.focus()
    this.send({
      type: 'open',
      openId: this.openId,
      domain: formatDomain(url),
      card: previewCard(area),
      origin
    })
  }

  // Ferme l'aperçu : le clavier revient aussitôt à la page de l'onglet. La
  // page de l'aperçu est capturée, la capture prend sa place sur la carte,
  // qui retourne au lien pendant que le voile s'efface. Sans capture (page
  // pas encore affichée), la page disparaît tout de suite.
  close(): void {
    const current = this.current
    if (!current) return
    const { view } = current
    const { webContents } = view
    const hadKeyboard =
      webContents.isFocused() ||
      this.backdrop.webContents.isFocused() ||
      (getPageErrors(webContents)?.hasKeyboard ?? false)
    this.release(current)
    if (hadKeyboard) this.tabs.focusActive()
    const leaving: LeavingPreview = {
      view,
      openId: this.openId,
      kind: 'close',
      tabId: current.tabId,
      favicon: current.favicon,
      isAdopted: false
    }
    this.leaving = leaving
    void this.capture(view).then((image) => {
      if (this.leaving !== leaving) return
      this.send({ type: 'close', image, origin: current.origin })
      if (!image) this.finishLeaving()
    })
  }

  // L'aperçu devient un onglet, juste après celui au-dessus duquel il
  // s'affichait. Sa page passe telle quelle dans l'onglet : rien n'est
  // rechargé. Sa capture s'étend d'abord jusqu'à la zone des pages, puis
  // l'onglet apparaît à sa place.
  openInTab(): void {
    const current = this.current
    if (!current) return
    const { view, tabId, favicon } = current
    this.release(current)
    const leaving: LeavingPreview = {
      view,
      openId: this.openId,
      kind: 'expand',
      tabId,
      favicon,
      isAdopted: false
    }
    this.leaving = leaving
    void this.capture(view).then((image) => {
      if (this.leaving !== leaving || this.window.isDestroyed()) return
      if (image) {
        this.send({ type: 'expand', image })
        return
      }
      // Sans capture, l'onglet apparaît tout de suite.
      this.finishLeaving()
      this.send({ type: 'close', image: null, origin: null })
    })
  }

  // La capture est posée sur la carte. Fermeture : la page de l'aperçu
  // disparaît dessous. Ouverture dans un onglet : l'onglet est créé, caché
  // sous la carte qui s'étend, et prend le clavier.
  covered(openId: number): void {
    const leaving = this.leaving
    if (!leaving || openId !== leaving.openId) return
    if (leaving.kind === 'close') {
      this.finishLeaving()
      return
    }
    if (leaving.isAdopted) return
    leaving.isAdopted = true
    this.tabs.adopt(leaving.view, leaving.tabId, leaving.favicon)
    leaving.view.setVisible(false)
  }

  // Un téléchargement vient de partir de cette page : si c'est l'aperçu et
  // qu'il n'a rien affiché, il se referme (comme l'onglet vide d'un
  // téléchargement, src/main/tabs.ts).
  closeIfDownloadOnly(webContents: Electron.WebContents): void {
    if (this.current?.view.webContents === webContents && !this.current.hasShownPage) this.close()
  }

  // La carte a fini d'apparaître : la page y est posée. Ouverture dans un
  // onglet : la carte couvre la zone des pages, l'onglet apparaît dessous et
  // le voile s'efface.
  revealed(openId: number): void {
    const leaving = this.leaving
    if (leaving?.kind === 'expand' && openId === leaving.openId) {
      this.finishLeaving()
      this.send({ type: 'close', image: null, origin: null })
      return
    }
    if (!this.current || openId !== this.openId) return
    this.current.isRevealed = true
    this.showPage()
  }

  // Le voile est effacé : on masque sa vue, sauf s'il a été rouvert entre-temps.
  hidden(openId: number): void {
    if (this.current !== null || openId !== this.openId) return
    this.finishLeaving()
    this.backdrop.setVisible(false)
  }

  // Capture de la page de l'aperçu, si elle est affichée sur la carte.
  private capture(view: WebContentsView): Promise<Uint8Array | null> {
    return view.getVisible() ? capturePage(view.webContents) : Promise.resolve(null)
  }

  // L'aperçu qui part finit de partir d'un coup : fermé, sa page est
  // détruite ; ouvert dans un onglet, l'onglet est créé (ou réaffiché).
  private finishLeaving(): void {
    const leaving = this.leaving
    if (!leaving) return
    this.leaving = null
    const { view } = leaving
    if (leaving.kind === 'close') {
      this.window.contentView.removeChildView(view)
      view.webContents.close()
    } else if (!leaving.isAdopted) {
      this.tabs.adopt(view, leaving.tabId, leaving.favicon)
    } else if (this.tabs.getActiveTab()?.view === view) {
      view.setVisible(!(getPageErrors(view.webContents)?.coversPage ?? false))
    }
  }

  // Pose la page sur la carte, une fois celle-ci apparue et la page prête,
  // ou sa page d'erreur à sa place. Le clavier passe à la page (ou à sa page
  // d'erreur) s'il était sur le voile.
  private showPage(): void {
    const current = this.current
    if (!current?.isRevealed || !current.isPageReady) return
    const errors = getPageErrors(current.view.webContents)
    errors?.setShown(true)
    const isVisible = !(errors?.coversPage ?? false)
    if (current.view.getVisible() === isVisible) return
    current.view.setVisible(isVisible)
    if (!this.backdrop.webContents.isFocused()) return
    if (isVisible) current.view.webContents.focus()
    else errors?.focus()
  }

  private focus(): void {
    const view = this.current?.view
    if (view?.getVisible()) view.webContents.focus()
    else if (!(view && getPageErrors(view.webContents)?.focus())) this.backdrop.webContents.focus()
  }

  // L'aperçu n'est plus affiché (fermé, ou devenu un onglet) : sa page
  // n'est plus suivie. Le voile s'efface une fois la page capturée.
  private release(current: OpenPreview): void {
    current.unwatch()
    this.current = null
    this.tabs.setPreview(null)
  }

  // Suit la page de l'aperçu, et renvoie de quoi arrêter.
  private watch(current: OpenPreview): () => void {
    const { webContents } = current.view
    const onReady = (): void => {
      current.isPageReady = true
      this.showPage()
    }
    // Icône de la page, d'une page à l'autre, comme pour un onglet
    // (src/shared/favicon.ts) : elle le suit quand l'aperçu en devient un.
    let faviconPageUrl = ''
    const onNavigate = (_event: Electron.Event, url: string): void => {
      current.hasShownPage = true
      current.favicon = faviconAfterNavigation(current.favicon, faviconPageUrl, url)
      faviconPageUrl = url
    }
    const onFavicon = (_event: Electron.Event, favicons: string[]): void => {
      current.favicon = faviconAfterUpdate(current.favicon, favicons)
    }
    // Échap ferme l'aperçu, même quand sa page a le clavier.
    const onInput = (event: Electron.Event, input: Electron.Input): void => {
      if (input.type !== 'keyDown' || input.key !== 'Escape') return
      if (input.control || input.shift || input.alt || input.meta) return
      event.preventDefault()
      // Juste après l'événement, pour ne pas détruire la page pendant qu'elle le traite.
      setImmediate(() => {
        if (this.current === current) this.close()
      })
    }
    webContents.on('dom-ready', onReady)
    // Une page très lente s'affiche quand même une fois le chargement
    // arrêté ; une page en erreur, sa page d'erreur.
    webContents.on('did-stop-loading', onReady)
    webContents.on('did-navigate', onNavigate)
    webContents.on('page-favicon-updated', onFavicon)
    webContents.on('before-input-event', onInput)

    // Liens de l'aperçu qui demandent un nouvel onglet : un Ctrl+clic ouvre
    // un onglet en arrière-plan, une fenêtre surgissante (connexion à un
    // compte…) sa propre fenêtre, comme depuis un onglet
    // (src/main/popup-window.ts) ; les autres liens restent dans l'aperçu.
    // Un aperçu devenu onglet prend le comportement des onglets (src/main/tabs.ts).
    webContents.setWindowOpenHandler((details) => {
      const { url, disposition } = details
      if (!isWebUrl(url)) return { action: 'deny' }
      if (isPopup(details)) return { action: 'allow' }
      if (disposition === 'background-tab') {
        this.tabs.create({ url, activate: false, openerId: current.tabId })
      } else {
        webContents.loadURL(url).catch(() => undefined)
      }
      return { action: 'deny' }
    })

    return () => {
      webContents.off('dom-ready', onReady)
      webContents.off('did-stop-loading', onReady)
      webContents.off('did-navigate', onNavigate)
      webContents.off('page-favicon-updated', onFavicon)
      webContents.off('before-input-event', onInput)
    }
  }

  // Le voile couvre la zone des pages ; la page de l'aperçu, sa carte.
  private layout(): void {
    const area = this.tabs.getPageArea()
    this.backdrop.setBounds(area)
    if (!this.current) return
    const card = previewCard(area)
    const bounds = {
      x: area.x + card.x,
      y: area.y + card.y,
      width: card.width,
      height: card.height
    }
    this.current.view.setBounds(bounds)
    getPageErrors(this.current.view.webContents)?.place(bounds)
    this.send({ type: 'layout', card })
  }

  private send(request: PreviewRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.backdrop.webContents.send(IPC_CHANNELS.previewRequest, request)
    }
  }
}

// Point de la fenêtre, en coordonnées de la zone des pages (celles du voile).
function toArea({ x, y }: Point, area: Bounds): Point {
  return { x: x - area.x, y: y - area.y }
}

const previews = new WeakMap<Electron.BrowserWindow, Preview>()

// Aperçu d'une fenêtre, null si la fenêtre n'en a pas.
export function getPreview(window: Electron.BrowserWindow): Preview | null {
  return previews.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerPreview(): void {
  // Seul le voile lui-même peut dire où en est son affichage.
  const fromBackdrop = (event: Electron.IpcMainEvent, openId: unknown): Preview | null => {
    const window = windowFromEvent(event)
    const preview = window ? getPreview(window) : null
    return preview && event.sender === preview.webContents && Number.isSafeInteger(openId)
      ? preview
      : null
  }
  ipcMain.on(IPC_CHANNELS.previewRevealed, (event, openId: unknown) => {
    fromBackdrop(event, openId)?.revealed(openId as number)
  })
  ipcMain.on(IPC_CHANNELS.previewCovered, (event, openId: unknown) => {
    fromBackdrop(event, openId)?.covered(openId as number)
  })
  ipcMain.on(IPC_CHANNELS.previewHidden, (event, openId: unknown) => {
    fromBackdrop(event, openId)?.hidden(openId as number)
  })
}

// Crée l'aperçu d'une fenêtre, masqué. À créer avant la barre : celle-ci
// passe au-dessus quand elle ressort par-dessus la page.
export function attachPreview(window: BrowserWindow, tabs: TabManager): Preview {
  const preview = new Preview(window, tabs)
  previews.set(window, preview)
  return preview
}
