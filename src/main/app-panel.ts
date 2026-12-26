// Panneau des applications de Plume (PLU-82, PLU-131) : Plume Mail sort de son
// icône de la barre (Notes, du bord de la barre) en grandissant jusqu'à la
// zone des pages, et y rentre quand on le range. Les vues des applications et
// celle qui est affichée appartiennent au gestionnaire d'onglets
// (src/main/tabs.ts) ; ce module ne fait que l'animation.
//
// La page d'une application est une WebContentsView native : le CSS ne peut ni
// la déplacer ni la redimensionner, et la redimensionner image par image
// (setBounds) serait coûteux. On utilise donc la technique du voile
// (docs/DA.md), comme l'aperçu d'un lien (src/main/preview.ts) :
// - un voile transparent (app-panel.html), posé sur la zone des pages,
//   dessine une carte animée en CSS (transform et opacité seulement) ;
// - la carte montre une capture de la page (prise à sa dernière fermeture),
//   ou, à la toute première ouverture, son fond et son titre ;
// - à l'ouverture, la vraie vue est posée sous la carte une fois celle-ci
//   arrivée, puis la carte s'efface ; à la fermeture, la page est capturée,
//   la carte prend sa place, la vue est retirée et la carte rentre dans
//   l'icône, la page de l'onglet réapparaissant dessous ;
// - d'une application à l'autre, la nouvelle carte sort par-dessus la page de
//   l'ancienne, qui reste en place jusque-là : l'onglet ne se montre pas.
//
// Un clic pendant l'animation l'inverse depuis l'endroit où elle en est
// (src/shared/app-panel.ts, nextAppPanel). Le voile passe sous la barre (qui
// ressort par-dessus la page quand elle est masquée) et sous la palette.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import {
  appOrigin,
  nextAppPanel,
  type AppPanelEvent,
  type AppPanelPhase
} from '../shared/app-panel'
import type { AppId } from '../shared/apps'
import { IPC_CHANNELS, type AppPanelRequest } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import { getBar } from './bar'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession } from './private-window'
import { getSettings } from './settings'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la carte est dessinée.
const TRANSPARENT = '#00000000'
// Qualité de la capture d'une page (JPEG, de 0 à 100) : nette à pleine
// taille, rapide à encoder et à transmettre au voile.
const CAPTURE_QUALITY = 85

export class AppPanel {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly backdrop: WebContentsView
  private isReady = false
  private phase: AppPanelPhase = 'hidden'
  // Numéro de l'animation en cours : un signal du voile, ou une capture,
  // qui arrive après une autre demande est ignoré.
  private id = 0
  // Application que montre la carte, et sa page.
  private app: AppId = 'mail'
  private page: Electron.WebContents | null = null
  // Dernière capture de la page de chaque application, que montre la carte à
  // l'ouverture suivante. Absente avant la première fermeture.
  private readonly captures = new Map<AppId, Uint8Array>()

  constructor(window: BrowserWindow, tabs: TabManager) {
    this.window = window
    this.tabs = tabs
    // Même isolation que les autres interfaces : le voile n'a accès qu'à
    // l'API du preload. Il reste actif masqué, pour s'animer sans attendre.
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

    tabs.setAppAnimator({
      open: (app, page, animate) => {
        const isOther = app !== this.app && this.phase !== 'hidden'
        // L'application qu'on quitte garde l'image de ce qu'elle montrait.
        if (isOther && this.phase === 'shown') void this.takeCapture(this.app, this.page)
        this.app = app
        this.page = page
        this.request(isOther ? 'switch' : 'open', animate)
      },
      close: (animate) => {
        this.request('close', animate)
      }
    })
    // Le voile suit la zone des pages, même pendant les animations de la barre.
    tabs.onPageBoundsChange(() => {
      this.layout()
    })
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.backdrop.webContents.close()
    })

    this.backdrop.webContents.once('did-finish-load', () => {
      this.isReady = true
    })
    loadInterfacePage(this.backdrop.webContents, 'app-panel.html')
    this.layout()
  }

  get webContents(): Electron.WebContents {
    return this.backdrop.webContents
  }

  // La carte couvre tout le voile : à la fin de l'ouverture, la vue de
  // l'application est posée dessous ; au début de la fermeture, elle est retirée et la
  // page de l'onglet revient dessous.
  covered(id: number): void {
    if (id !== this.id) return
    if (this.phase === 'closing') this.tabs.placeApp(null)
    else this.step('covered')
  }

  // Le voile s'est effacé : la fermeture est terminée, ou la carte s'est
  // effacée sur la page de l'application. Sa vue est masquée.
  hidden(id: number): void {
    if (id !== this.id) return
    this.step('finished')
    if (this.phase === 'hidden' || this.phase === 'shown') this.backdrop.setVisible(false)
  }

  // Demande du gestionnaire d'onglets. Sans animation (au démarrage, ou voile
  // pas encore chargé), l'application est posée ou retirée d'un coup.
  private request(event: 'open' | 'switch' | 'close', animate: boolean): void {
    if (animate && this.isReady) {
      this.step(event)
      return
    }
    this.id += 1
    this.send({ type: 'cancel', id: this.id })
    this.backdrop.setVisible(false)
    this.phase = event === 'close' ? 'hidden' : 'shown'
    this.tabs.placeApp(event === 'close' ? null : this.app)
  }

  // Passe à l'étape suivante (src/shared/app-panel.ts) et mène son action.
  private step(event: AppPanelEvent): void {
    const { phase, action } = nextAppPanel(this.phase, event)
    const capture = this.captures.get(this.app) ?? null
    this.phase = phase
    switch (action) {
      case 'grow':
      case 'growBack':
        // La carte part de l'icône avec la dernière capture ; si elle était
        // en train de rentrer, elle repart d'où elle en est.
        this.id += 1
        this.backdrop.setVisible(true)
        this.send({
          type: 'open',
          id: this.id,
          app: this.app,
          icon: this.icon(),
          image: action === 'grow' || event === 'switch' ? capture : null,
          isFresh: action === 'grow'
        })
        break
      case 'shrinkBack':
        // La vue de l'application n'a pas encore été posée : la page de
        // l'onglet est restée dessous (ou revient, à la place de
        // l'application que celle-ci remplaçait).
        this.id += 1
        this.tabs.placeApp(null)
        this.send({ type: 'close', id: this.id, app: this.app, icon: this.icon(), image: null })
        break
      case 'capture':
        this.id += 1
        void this.captureThenClose(this.id)
        break
      case 'keep':
        // Rouverte pendant la capture : l'application n'a pas bougé.
        this.id += 1
        break
      case 'shrink':
        // Aucune capture (fenêtre réduite, page plantée) : rien à faire
        // rentrer dans l'icône, l'application se range d'un coup.
        if (!capture) {
          this.phase = 'hidden'
          this.tabs.placeApp(null)
          break
        }
        this.backdrop.setVisible(true)
        this.send({ type: 'close', id: this.id, app: this.app, icon: this.icon(), image: capture })
        break
      case 'reveal':
        this.tabs.placeApp(this.app)
        this.send({ type: 'reveal', id: this.id })
        break
      case 'hide':
      case 'none':
        break
    }
  }

  // Capture la page (encore affichée), puis la fait rentrer dans l'icône.
  private async captureThenClose(id: number): Promise<void> {
    await this.takeCapture(this.app, this.page)
    if (id === this.id && !this.window.isDestroyed()) this.step('captured')
  }

  // Une capture impossible garde la précédente.
  private async takeCapture(app: AppId, page: Electron.WebContents | null): Promise<void> {
    try {
      if (!page || page.isDestroyed()) return
      const image = (await page.capturePage()).toJPEG(CAPTURE_QUALITY)
      if (image.length > 0) this.captures.set(app, image)
    } catch {
      // La capture précédente (ou le fond de l'application) fera l'affaire.
    }
  }

  // Départ de la carte, en coordonnées du voile (src/shared/app-panel.ts).
  private icon(): Bounds {
    const icon = getBar(this.window)?.getMailIcon() ?? null
    return appOrigin(this.app, icon, getSettings().tabPosition, this.tabs.getPageArea())
  }

  private layout(): void {
    this.backdrop.setBounds(this.tabs.getPageArea())
  }

  private send(request: AppPanelRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.backdrop.webContents.send(IPC_CHANNELS.appPanelRequest, request)
    }
  }
}

const panels = new WeakMap<Electron.BrowserWindow, AppPanel>()

// Panneau des applications d'une fenêtre, null si la fenêtre n'en a pas.
export function getAppPanel(window: Electron.BrowserWindow): AppPanel | null {
  return panels.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerAppPanel(): void {
  // Seul le voile lui-même peut dire où en est son animation.
  const fromBackdrop = (event: Electron.IpcMainEvent, id: unknown): AppPanel | null => {
    const window = windowFromEvent(event)
    const panel = window ? getAppPanel(window) : null
    return panel && event.sender === panel.webContents && Number.isSafeInteger(id) ? panel : null
  }
  ipcMain.on(IPC_CHANNELS.appPanelCovered, (event, id: unknown) => {
    fromBackdrop(event, id)?.covered(id as number)
  })
  ipcMain.on(IPC_CHANNELS.appPanelHidden, (event, id: unknown) => {
    fromBackdrop(event, id)?.hidden(id as number)
  })
}

// Crée le voile du panneau des applications d'une fenêtre, masqué (même dans
// une fenêtre privée, où il ne sert jamais : elles n'y existent pas). À créer
// après l'aperçu et avant la barre : il passe au-dessus des pages et de
// l'aperçu, sous la barre.
export function attachAppPanel(window: BrowserWindow, tabs: TabManager): AppPanel {
  const panel = new AppPanel(window, tabs)
  panels.set(window, panel)
  return panel
}
