// Pages d'erreur de Plume (PLU-74). Electron n'affiche pas les pages d'erreur
// de Chrome : une page qui ne se charge pas reste blanche, une page qui
// plante reste figée. Chaque page (celle d'un onglet, d'un aperçu, de Plume
// Mail) est donc suivie ici :
// - échec du chargement du document principal (did-fail-load, sauf une
//   navigation annulée) ou certificat invalide : la page d'erreur de Plume
//   s'affiche à sa place ;
// - page plantée (render-process-gone, sauf un arrêt normal) : « Cette page a
//   planté », avec Recharger. Plantée en arrière-plan, elle se recharge
//   d'elle-même quand on l'affiche, comme dans Chrome ; la barre le signale
//   en attendant (TabState.isCrashed) ;
// - page qui ne répond plus (unresponsive) : un bandeau discret en haut de la
//   page, qui disparaît quand elle repart (responsive).
// Pour Plume Mail, seul le plantage compte.
//
// La page d'erreur (error.html) est une interface à part, comme la barre de
// recherche (src/main/find-bar.ts) : une WebContentsView posée juste
// au-dessus de la page, isolée, avec le preload de l'interface. Elle n'est
// jamais chargée dans la page elle-même : l'historique de la page ne garde
// que l'adresse demandée, que Recharger réessaie. La vue n'existe que le
// temps de l'erreur, et seulement une fois la page affichée. Pendant ce
// temps, la page (un document vide) est masquée : sous elle, la carte du
// cadre, de la couleur de la page d'erreur, évite tout flash blanc.
//
// Un échec n'entre pas dans l'historique : Chromium ne signale pas la page
// d'erreur comme une nouvelle page (pas de did-navigate), et son titre
// (l'hôte) n'est pas enregistré (src/main/tabs.ts).

import { networkInterfaces } from 'node:os'
import { net, WebContentsView, type BrowserWindow } from 'electron'
import { searchUrl } from '../shared/address'
import { IPC_CHANNELS, type ErrorPageRequest } from '../shared/ipc'
import {
  UNRESPONSIVE_BANNER_GAP,
  UNRESPONSIVE_BANNER_HEIGHT,
  UNRESPONSIVE_BANNER_SHADOW_SIZE,
  UNRESPONSIVE_BANNER_WIDTH,
  type Bounds
} from '../shared/layout'
import {
  classifyCrash,
  classifyLoadError,
  dependsOnNetwork,
  errorCode,
  errorHost,
  networkSignature,
  pageErrorActions,
  type PageError
} from '../shared/page-errors'
import { acceptCertificate, canAcceptCertificate } from './certificates'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface } from './ipc-guard'
import { getPrivateSession } from './private-window'
import { getSettings } from './settings'

// Couleur de fond transparente (#RRGGBBAA) : la page d'erreur dessine son
// propre fond ; autour du bandeau, la page reste visible.
const TRANSPARENT = '#00000000'
// Page hors ligne : la connexion est revérifiée toutes les OFFLINE_CHECK_MS.
// Revenue, la page se recharge ; si elle échoue encore, le délai suivant
// double, jusqu'à OFFLINE_CHECK_MAX_MS (Windows peut se croire en ligne
// sans l'être).
const OFFLINE_CHECK_MS = 2000
const OFFLINE_CHECK_MAX_MS = 30_000
// Site introuvable, injoignable ou trop lent (PLU-113) : il attend peut-être
// un VPN. Tant que sa page d'erreur est affichée, les réseaux du PC sont
// relevés toutes les NETWORK_CHECK_MS (quelques millisecondes, sans requête).
const NETWORK_CHECK_MS = 3000
// Un réseau a changé : la page est réessayée après chacun de ces délais, tant
// qu'elle échoue. Un VPN met souvent quelques secondes à servir les noms et
// les routes de l'entreprise.
const NETWORK_RETRY_DELAYS_MS = [1000, 4000, 10_000, 20_000]

// Ce qui affiche la page : son onglet, ou l'aperçu d'un lien.
export interface PageErrorHost {
  // L'erreur de la page a changé (apparue, effacée) : l'hôte masque ou
  // réaffiche la page, et met à jour son état.
  onChange: () => void
  // Clic dans la page d'erreur : son onglet devient l'onglet actif (vue partagée).
  onActivate: () => void
  // Commande qui ferme ce qui affiche la page, quand elle n'a pas de page précédente.
  leave: 'tab.close' | 'preview.close'
  // Rayon des coins de la page en ce moment, que reprend la page d'erreur.
  radius: () => number
}

export class PageErrors {
  // Erreur affichée à la place de la page, null s'il n'y en a pas.
  error: PageError | null = null
  // La page ne répond plus (et n'a pas d'erreur) : le bandeau s'affiche.
  isUnresponsive = false
  // Fenêtre où est la page : elle peut en changer (moveTo).
  private window: BrowserWindow
  private readonly view: WebContentsView
  private readonly isMail: boolean
  private readonly onInterface: (webContents: Electron.WebContents) => void
  private host: PageErrorHost | null = null
  // Vue de la page d'erreur ou du bandeau, null quand il n'y a rien à montrer.
  private overlay: WebContentsView | null = null
  private isOverlayReady = false
  // Emplacement de la page dans la fenêtre, et si elle est affichée.
  private bounds: Bounds = { x: 0, y: 0, width: 0, height: 0 }
  private isShown = false
  // Plantée alors qu'elle n'était pas affichée : rechargée à son prochain affichage.
  private isCrashedHidden = false
  // Page qui ne répondait plus, arrêtée pour être rechargée (avec ou sans le
  // cache) : son arrêt n'est pas un plantage. null le reste du temps.
  private restart: { ignoreCache: boolean } | null = null
  private offlineTimer: NodeJS.Timeout | null = null
  private offlineDelay = OFFLINE_CHECK_MS
  private networkTimer: NodeJS.Timeout | null = null
  // Réseaux du PC au dernier relevé, et délais des essais qui restent depuis
  // leur dernier changement.
  private network = ''
  private networkRetries: number[] = []

  constructor(
    window: BrowserWindow,
    view: WebContentsView,
    isMail: boolean,
    onInterface: (webContents: Electron.WebContents) => void
  ) {
    this.window = window
    this.view = view
    this.isMail = isMail
    this.onInterface = onInterface
    this.watch()
  }

  private get page(): Electron.WebContents {
    return this.view.webContents
  }

  // Vrai quand la page d'erreur prend la place de la page.
  get coversPage(): boolean {
    return this.error !== null
  }

  // Vue de la page d'erreur ou du bandeau, null s'il n'y en a pas.
  get overlayView(): WebContentsView | null {
    return this.overlay
  }

  // Vrai quand la page a planté et n'a pas encore été rechargée.
  get isCrashed(): boolean {
    return this.error?.kind === 'crashed' || this.error?.kind === 'oom'
  }

  // Onglet ou aperçu qui affiche la page ; un aperçu devenu onglet change d'hôte.
  setHost(host: PageErrorHost): void {
    this.host = host
    if (this.overlay) {
      this.overlay.setBorderRadius(host.radius())
      this.send()
    }
  }

  // La page, masquée, passe dans une autre fenêtre (PLU-137) : ce qui est posé
  // sur elle est retiré de l'ancienne, et recréé dans la nouvelle à son affichage.
  moveTo(window: BrowserWindow): void {
    this.isShown = false
    this.stopNetworkCheck()
    this.removeOverlay()
    this.window = window
  }

  // Nouvel emplacement de la page dans la fenêtre.
  place(bounds: Bounds): void {
    this.bounds = bounds
    this.layout()
  }

  // La page est affichée ou masquée. Plantée en arrière-plan, elle se
  // recharge en s'affichant ; sinon sa page d'erreur apparaît avec elle.
  setShown(shown: boolean): void {
    if (shown && !this.isShown && this.isCrashedHidden) {
      this.isCrashedHidden = false
      this.error = null
      this.page.reload()
    }
    const isChange = shown !== this.isShown
    this.isShown = shown
    this.update()
    // Réaffichée, la page d'erreur regarde tout de suite si le réseau a changé.
    if (isChange && shown) this.checkNetwork()
    else if (isChange) this.stopNetworkCheck()
  }

  // Donne le clavier à la page d'erreur si elle couvre la page. Renvoie faux
  // sinon : le clavier va à la page.
  focus(): boolean {
    if (!this.overlay || !this.coversPage) return false
    this.overlay.webContents.focus()
    return true
  }

  // Vrai si la page d'erreur (ou le bandeau) a le clavier.
  get hasKeyboard(): boolean {
    const webContents = this.overlay?.webContents
    return webContents !== undefined && !webContents.isDestroyed() && webContents.isFocused()
  }

  // Recharger : une page qui ne répond plus est d'abord arrêtée (son process
  // est bloqué), puis rechargée dans un nouveau process une fois l'arrêt
  // confirmé (render-process-gone) : rechargée trop tôt, elle resterait vide.
  // ignoreCache : tous les fichiers de la page sont redemandés au serveur.
  reload(ignoreCache = false): void {
    if (!this.isUnresponsive) {
      reloadContents(this.page, ignoreCache)
      return
    }
    this.isUnresponsive = false
    this.restart = { ignoreCache }
    this.update()
    this.page.forcefullyCrashRenderer()
  }

  // « Rechercher « exemple.fr » » : le nom du site introuvable est cherché
  // avec le moteur des paramètres, dans la même page.
  searchAddress(): void {
    if (this.error?.kind !== 'notFound') return
    const url = searchUrl(errorHost(this.error.url), getSettings().searchEngine)
    this.page.loadURL(url).catch(() => undefined)
  }

  // « Continuer vers ce site (dangereux) » : le certificat refusé est accepté
  // pour cet hôte jusqu'à la fermeture de Plume, et la page se recharge.
  proceed(): void {
    if (this.error?.kind !== 'certificate' || this.isMail) return
    if (acceptCertificate(this.page, this.error.url)) this.page.reload()
  }

  // « Attendre » : le bandeau disparaît ; il reviendra si la page bloque encore.
  wait(): void {
    if (!this.isUnresponsive) return
    this.isUnresponsive = false
    this.update()
  }

  private watch(): void {
    const { page } = this
    page.on('did-fail-load', (_event, code, name, url, isMainFrame) => {
      if (this.isMail || !isMainFrame) return
      const kind = classifyLoadError(code, name, net.isOnline())
      if (kind) this.setError({ kind, url, code: errorCode(name) })
    })
    // Une nouvelle page s'affiche (lien, rechargement réussi, précédent…).
    page.on('did-navigate', () => {
      this.offlineDelay = OFFLINE_CHECK_MS
      if (this.error || this.isUnresponsive) {
        this.isUnresponsive = false
        this.setError(null)
      }
    })
    page.on('render-process-gone', (_event, details) => {
      if (this.restart) {
        const { ignoreCache } = this.restart
        this.restart = null
        reloadContents(page, ignoreCache)
        return
      }
      const kind = classifyCrash(details.reason)
      if (!kind) return
      this.isUnresponsive = false
      this.isCrashedHidden = !this.isShown
      this.setError({ kind, url: page.getURL(), code: null })
    })
    page.on('unresponsive', () => {
      if (this.isMail || this.error) return
      this.isUnresponsive = true
      this.update()
    })
    page.on('responsive', () => {
      if (!this.isUnresponsive) return
      this.isUnresponsive = false
      this.update()
    })
    page.once('destroyed', () => {
      this.stopOfflineCheck()
      this.stopNetworkCheck()
      this.removeOverlay()
    })
  }

  private setError(error: PageError | null): void {
    const previous = this.error
    this.error = error
    this.stopOfflineCheck()
    this.stopNetworkCheck()
    if (error?.kind === 'offline') this.checkOnline()
    if (error && dependsOnNetwork(error.kind)) {
      // Un essai de plus qui échoue garde les suivants ; une autre page repart
      // de zéro. « Hors ligne » juste avant : le réseau vient de changer
      // (Chromium coupe les chargements en cours quand un VPN se connecte).
      if (previous?.url !== error.url || !dependsOnNetwork(previous.kind)) {
        this.network = networkSignature(networkInterfaces())
        this.networkRetries =
          previous?.url === error.url && previous.kind === 'offline'
            ? [...NETWORK_RETRY_DELAYS_MS]
            : []
      }
      this.watchNetwork()
    }
    this.update()
    this.host?.onChange()
  }

  // Pas de connexion : la page se recharge toute seule quand elle revient,
  // comme dans Chrome (même en arrière-plan).
  private checkOnline(): void {
    this.offlineTimer = setTimeout(() => {
      this.offlineTimer = null
      if (this.error?.kind !== 'offline' || this.page.isDestroyed()) return
      if (!net.isOnline()) {
        this.checkOnline()
        return
      }
      this.offlineDelay = Math.min(this.offlineDelay * 2, OFFLINE_CHECK_MAX_MS)
      this.page.reload()
    }, this.offlineDelay)
  }

  private stopOfflineCheck(): void {
    if (this.offlineTimer) clearTimeout(this.offlineTimer)
    this.offlineTimer = null
  }

  // Prochain relevé des réseaux, ou prochain essai s'ils viennent de changer.
  private watchNetwork(): void {
    this.stopNetworkCheck()
    if (!this.isShown || !this.error || !dependsOnNetwork(this.error.kind)) return
    this.networkTimer = setTimeout(() => {
      this.networkTimer = null
      this.checkNetwork()
    }, this.networkRetries[0] ?? NETWORK_CHECK_MS)
  }

  // Le réseau a changé (VPN connecté) : la page est réessayée sans rien
  // toucher à la page d'erreur, qui ne disparaît que si le site répond.
  private checkNetwork(): void {
    if (!this.error || !dependsOnNetwork(this.error.kind) || this.page.isDestroyed()) return
    const network = networkSignature(networkInterfaces())
    if (network !== this.network) {
      this.network = network
      this.networkRetries = [...NETWORK_RETRY_DELAYS_MS]
    } else if (this.networkRetries.length > 0 && !this.page.isLoadingMainFrame()) {
      // Un chargement en cours (autre adresse saisie, Recharger) n'est jamais coupé.
      this.networkRetries.shift()
      this.page.reload()
    }
    this.watchNetwork()
  }

  private stopNetworkCheck(): void {
    if (this.networkTimer) clearTimeout(this.networkTimer)
    this.networkTimer = null
  }

  // Crée, met à jour ou retire la vue d'erreur selon ce qu'il y a à montrer.
  // Elle n'est créée qu'une fois la page affichée.
  private update(): void {
    const needed = this.error !== null || this.isUnresponsive
    if (!needed) {
      this.removeOverlay()
      return
    }
    if (!this.overlay) {
      if (this.isShown && !this.window.isDestroyed()) this.createOverlay()
      return
    }
    this.send()
    this.layout()
    this.refreshVisibility()
  }

  private createOverlay(): void {
    // Même isolation que les autres interfaces : la page d'erreur n'a accès
    // qu'à l'API du preload ; ses boutons passent par les commandes.
    const overlay = new WebContentsView({
      webPreferences: interfacePreferences(getPrivateSession(this.window))
    })
    this.overlay = overlay
    this.isOverlayReady = false
    overlay.setBackgroundColor(TRANSPARENT)
    overlay.setVisible(false)
    registerInterface(this.window, overlay.webContents)
    this.onInterface(overlay.webContents)
    // Vue partagée : un clic dans la page d'erreur de l'autre page en fait
    // l'onglet actif, comme un clic dans une page. Les commandes de ses
    // boutons agissent ensuite sur elle.
    overlay.webContents.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseDown') this.host?.onActivate()
    })
    overlay.webContents.once('did-finish-load', () => {
      if (this.overlay !== overlay) return
      this.isOverlayReady = true
      this.update()
      // Le clavier était dans la page (masquée) : il passe à la page d'erreur.
      if (this.page.isFocused() && this.coversPage) overlay.webContents.focus()
    })
    loadInterfacePage(overlay.webContents, 'error.html')
    this.layout()
  }

  private removeOverlay(): void {
    const overlay = this.overlay
    if (!overlay) return
    this.overlay = null
    this.isOverlayReady = false
    const hadKeyboard = !overlay.webContents.isDestroyed() && overlay.webContents.isFocused()
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(overlay)
    if (!overlay.webContents.isDestroyed()) overlay.webContents.close()
    if (hadKeyboard && !this.page.isDestroyed()) this.page.focus()
  }

  // La vue n'apparaît qu'une fois son contenu prêt, et avec la page.
  private refreshVisibility(): void {
    const { overlay } = this
    if (!overlay) return
    const visible = this.isShown && this.isOverlayReady
    if (visible) this.stackAbovePage(overlay)
    if (overlay.getVisible() !== visible) overlay.setVisible(visible)
  }

  // Juste au-dessus de la page : sous la barre, la palette et les autres
  // interfaces. Un aperçu devenu onglet change de place parmi les vues : la
  // page d'erreur suit.
  private stackAbovePage(overlay: WebContentsView): void {
    const { contentView } = this.window
    const { children } = contentView
    const index = children.indexOf(this.view)
    if (index === -1 || children.indexOf(overlay) === index + 1) return
    contentView.removeChildView(overlay)
    contentView.addChildView(overlay, contentView.children.indexOf(this.view) + 1)
  }

  // Page d'erreur : toute la place de la page, avec ses coins arrondis.
  // Bandeau : en haut au centre de la page, avec la place de son ombre.
  private layout(): void {
    const { overlay, bounds } = this
    if (!overlay) return
    if (this.error) {
      overlay.setBorderRadius(this.host?.radius() ?? 0)
      overlay.setBounds(bounds)
      return
    }
    overlay.setBorderRadius(0)
    const width = Math.min(
      UNRESPONSIVE_BANNER_WIDTH + 2 * UNRESPONSIVE_BANNER_SHADOW_SIZE,
      bounds.width
    )
    const height = Math.min(
      UNRESPONSIVE_BANNER_GAP + UNRESPONSIVE_BANNER_HEIGHT + UNRESPONSIVE_BANNER_SHADOW_SIZE,
      bounds.height
    )
    overlay.setBounds({
      x: bounds.x + Math.round((bounds.width - width) / 2),
      y: bounds.y,
      width,
      height
    })
  }

  private send(): void {
    const { overlay, host } = this
    if (!overlay || !this.isOverlayReady || overlay.webContents.isDestroyed()) return
    let request: ErrorPageRequest
    if (this.error) {
      const { error } = this
      const actions = pageErrorActions(
        error.kind,
        errorHost(error.url),
        this.page.navigationHistory.canGoBack(),
        host?.leave ?? 'tab.close'
      )
      const canProceed =
        error.kind === 'certificate' && !this.isMail && canAcceptCertificate(this.page, error.url)
      request = { type: 'error', view: { error, ...actions, canProceed } }
    } else {
      request = { type: 'unresponsive' }
    }
    overlay.webContents.send(IPC_CHANNELS.errorPageRequest, request)
  }
}

const pageErrors = new WeakMap<Electron.WebContents, PageErrors>()

// Suivi des erreurs d'une page, null pour une page qui n'est pas suivie.
export function getPageErrors(page: Electron.WebContents): PageErrors | null {
  return pageErrors.get(page) ?? null
}

// Vrai si la page affiche une page d'erreur à la place de son document.
export function hasPageError(page: Electron.WebContents): boolean {
  return getPageErrors(page)?.coversPage ?? false
}

function reloadContents(page: Electron.WebContents, ignoreCache: boolean): void {
  if (ignoreCache) page.reloadIgnoringCache()
  else page.reload()
}

// Recharge une page ; une page qui ne répond plus est d'abord arrêtée.
// ignoreCache : sans se servir du cache (Ctrl+Maj+R, PLU-115).
export function reloadPage(page: Electron.WebContents, ignoreCache = false): void {
  const errors = getPageErrors(page)
  if (errors) errors.reload(ignoreCache)
  else reloadContents(page, ignoreCache)
}

// Suit les erreurs de la page d'une vue (isMail : celle de Plume Mail, dont
// seul le plantage compte). onInterface est appelée pour chaque page
// d'erreur créée : de quoi y brancher les raccourcis clavier.
export function watchPageErrors(
  window: BrowserWindow,
  view: WebContentsView,
  isMail: boolean,
  onInterface: (webContents: Electron.WebContents) => void
): PageErrors {
  const errors = new PageErrors(window, view, isMail, onInterface)
  pageErrors.set(view.webContents, errors)
  return errors
}
