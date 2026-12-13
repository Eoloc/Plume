// Panneau Plume Mail (PLU-82) : Plume Mail sort de son icône de la barre en
// grandissant jusqu'à la zone des pages, et y rentre quand on le range. La
// vue de Plume Mail et l'état affiché / masqué appartiennent au gestionnaire
// d'onglets (src/main/tabs.ts) ; ce module ne fait que l'animation.
//
// La page de Plume Mail est une WebContentsView native : le CSS ne peut ni
// la déplacer ni la redimensionner, et la redimensionner image par image
// (setBounds) serait coûteux. On utilise donc la technique du voile
// (docs/DA.md), comme l'aperçu d'un lien (src/main/preview.ts) :
// - un voile transparent (mail-panel.html), posé sur la zone des pages,
//   dessine une carte animée en CSS (transform et opacité seulement) ;
// - la carte montre une capture de la page de Plume Mail (prise à sa
//   dernière fermeture), ou, à la toute première ouverture, son fond et son
//   titre ;
// - à l'ouverture, la vraie vue est posée sous la carte une fois celle-ci
//   arrivée, puis la carte s'efface ; à la fermeture, la page est capturée,
//   la carte prend sa place, la vue est retirée et la carte rentre dans
//   l'icône, la page de l'onglet réapparaissant dessous.
//
// Un clic pendant l'animation l'inverse depuis l'endroit où elle en est
// (src/shared/mail-panel.ts, nextMailPanel). Le voile passe sous la barre
// (qui ressort par-dessus la page quand elle est masquée) et sous la palette.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type MailPanelRequest } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import {
  mailIconOrigin,
  nextMailPanel,
  type MailPanelEvent,
  type MailPanelPhase
} from '../shared/mail-panel'
import { getBar } from './bar'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession } from './private-window'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la carte est dessinée.
const TRANSPARENT = '#00000000'
// Qualité de la capture de Plume Mail (JPEG, de 0 à 100) : nette à pleine
// taille, rapide à encoder et à transmettre au voile.
const CAPTURE_QUALITY = 85

export class MailPanel {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly backdrop: WebContentsView
  private isReady = false
  private phase: MailPanelPhase = 'hidden'
  // Numéro de l'animation en cours : un signal du voile, ou une capture,
  // qui arrive après une autre demande est ignoré.
  private id = 0
  private page: Electron.WebContents | null = null
  // Dernière capture de la page de Plume Mail, que montre la carte à
  // l'ouverture suivante. null avant la première fermeture.
  private capture: Uint8Array | null = null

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

    tabs.setMailAnimator({
      open: (page, animate) => {
        this.request('open', page, animate)
      },
      close: (page, animate) => {
        this.request('close', page, animate)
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
    loadInterfacePage(this.backdrop.webContents, 'mail-panel.html')
    this.layout()
  }

  get webContents(): Electron.WebContents {
    return this.backdrop.webContents
  }

  // La carte couvre tout le voile : à la fin de l'ouverture, la vue de Plume
  // Mail est posée dessous ; au début de la fermeture, elle est retirée et la
  // page de l'onglet revient dessous.
  covered(id: number): void {
    if (id !== this.id) return
    if (this.phase === 'closing') this.tabs.placeMailView(false)
    else this.step('covered')
  }

  // Le voile s'est effacé : la fermeture est terminée, ou la carte s'est
  // effacée sur la page de Plume Mail. Sa vue est masquée.
  hidden(id: number): void {
    if (id !== this.id) return
    this.step('finished')
    if (this.phase === 'hidden' || this.phase === 'shown') this.backdrop.setVisible(false)
  }

  // Demande d'ouverture ou de fermeture du gestionnaire d'onglets. Sans
  // animation (au démarrage, ou voile pas encore chargé), Plume Mail est
  // posé ou retiré d'un coup.
  private request(event: 'open' | 'close', page: Electron.WebContents, animate: boolean): void {
    this.page = page
    if (animate && this.isReady) {
      this.step(event)
      return
    }
    this.id += 1
    this.send({ type: 'cancel', id: this.id })
    this.backdrop.setVisible(false)
    this.phase = event === 'open' ? 'shown' : 'hidden'
    this.tabs.placeMailView(event === 'open')
  }

  // Passe à l'étape suivante (src/shared/mail-panel.ts) et mène son action.
  private step(event: MailPanelEvent): void {
    const { phase, action } = nextMailPanel(this.phase, event)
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
          icon: this.icon(),
          image: action === 'grow' ? this.capture : null
        })
        break
      case 'shrinkBack':
        // La vue de Plume Mail n'a pas encore été posée : la page de
        // l'onglet est restée dessous.
        this.id += 1
        this.tabs.placeMailView(false)
        this.send({ type: 'close', id: this.id, icon: this.icon(), image: null })
        break
      case 'capture':
        this.id += 1
        void this.captureThenClose(this.id)
        break
      case 'keep':
        // Rouvert pendant la capture : Plume Mail n'a pas bougé.
        this.id += 1
        break
      case 'shrink':
        // Aucune capture (fenêtre réduite, page plantée) : rien à faire
        // rentrer dans l'icône, Plume Mail se range d'un coup.
        if (!this.capture) {
          this.phase = 'hidden'
          this.tabs.placeMailView(false)
          break
        }
        this.backdrop.setVisible(true)
        this.send({ type: 'close', id: this.id, icon: this.icon(), image: this.capture })
        break
      case 'reveal':
        this.tabs.placeMailView(true)
        this.send({ type: 'reveal', id: this.id })
        break
      case 'hide':
      case 'none':
        break
    }
  }

  // Capture la page de Plume Mail (encore affichée), puis la fait rentrer
  // dans l'icône. Une capture impossible garde la précédente.
  private async captureThenClose(id: number): Promise<void> {
    const page = this.page
    try {
      if (page && !page.isDestroyed()) {
        const image = (await page.capturePage()).toJPEG(CAPTURE_QUALITY)
        if (image.length > 0) this.capture = image
      }
    } catch {
      // La capture précédente (ou le fond de Plume Mail) fera l'affaire.
    }
    if (id === this.id && !this.window.isDestroyed()) this.step('captured')
  }

  // Icône Mail de la barre, en coordonnées du voile (src/shared/mail-panel.ts).
  private icon(): Bounds {
    return mailIconOrigin(getBar(this.window)?.getMailIcon() ?? null, this.tabs.getPageArea())
  }

  private layout(): void {
    this.backdrop.setBounds(this.tabs.getPageArea())
  }

  private send(request: MailPanelRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.backdrop.webContents.send(IPC_CHANNELS.mailPanelRequest, request)
    }
  }
}

const panels = new WeakMap<Electron.BrowserWindow, MailPanel>()

// Panneau Plume Mail d'une fenêtre, null si la fenêtre n'en a pas.
export function getMailPanel(window: Electron.BrowserWindow): MailPanel | null {
  return panels.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerMailPanel(): void {
  // Seul le voile lui-même peut dire où en est son animation.
  const fromBackdrop = (event: Electron.IpcMainEvent, id: unknown): MailPanel | null => {
    const window = windowFromEvent(event)
    const panel = window ? getMailPanel(window) : null
    return panel && event.sender === panel.webContents && Number.isSafeInteger(id) ? panel : null
  }
  ipcMain.on(IPC_CHANNELS.mailPanelCovered, (event, id: unknown) => {
    fromBackdrop(event, id)?.covered(id as number)
  })
  ipcMain.on(IPC_CHANNELS.mailPanelHidden, (event, id: unknown) => {
    fromBackdrop(event, id)?.hidden(id as number)
  })
}

// Crée le voile du panneau Plume Mail d'une fenêtre, masqué (même dans une
// fenêtre privée, où il ne sert jamais : Plume Mail n'y existe pas). À créer
// après l'aperçu et avant la barre : il passe au-dessus des pages et de
// l'aperçu, sous la barre.
export function attachMailPanel(window: BrowserWindow, tabs: TabManager): MailPanel {
  const panel = new MailPanel(window, tabs)
  panels.set(window, panel)
  return panel
}
