// Page des paramètres côté main. C'est une page de l'interface de Plume
// (settings.html), pas un site : comme la palette, elle s'affiche dans sa
// propre WebContentsView, transparente, posée au-dessus des pages, et n'est
// jamais chargée dans un onglet. Les pages web n'ont donc aucun moyen
// d'atteindre son API.
//
// La vue est créée dès l'ouverture de la fenêtre puis simplement affichée ou
// masquée. Comme pour la palette, le main l'ouvre (Ctrl+,) et c'est elle qui
// se ferme (Échap, clic à côté) puis le prévient, une fois effacée.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS, type SettingsPanelRequest } from '../shared/ipc'
import { loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getTabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seuls le voile et le panneau
// sont dessinés.
const TRANSPARENT = '#00000000'

export class SettingsPanel {
  private readonly window: BrowserWindow
  private readonly view: WebContentsView
  private isReady = false
  private isPending = false
  // Numéro de la dernière ouverture (voir SettingsPanelRequest).
  private openId = 0
  private isOpen = false

  constructor(window: BrowserWindow) {
    this.window = window
    // Même isolation que les autres interfaces : la page n'a accès qu'à l'API du preload.
    this.view = new WebContentsView({
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false
      }
    })
    this.view.setBackgroundColor(TRANSPARENT)
    this.view.setVisible(false)
    this.layout()
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)

    // La page ne doit jamais quitter settings.html : aucun site ne peut
    // s'afficher dans une vue qui a accès au preload.
    this.view.webContents.on('will-navigate', (event) => {
      event.preventDefault()
    })
    this.view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    window.on('resize', () => {
      this.layout()
    })
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
      if (this.isPending) this.open()
    })
    loadInterfacePage(this.view.webContents, 'settings.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  open(): void {
    if (!this.isReady) {
      this.isPending = true
      return
    }
    this.isPending = false
    this.openId += 1
    this.isOpen = true
    // Au-dessus des pages et de la barre ; la palette, rouverte, repasse devant.
    this.window.contentView.addChildView(this.view)
    this.view.setVisible(true)
    // Tant qu'elle est ouverte, la page des paramètres garde le clavier à la
    // place de la page web (changement d'onglet, fermeture de la palette…).
    getTabManager(this.window)?.setCover(this.view.webContents)
    this.view.webContents.focus()
    this.send({ type: 'open', openId: this.openId })
  }

  // Ctrl+, : ouvre la page des paramètres, ou la ferme si elle est ouverte.
  toggle(): void {
    if (this.isOpen) this.requestClose()
    else this.open()
  }

  // Demande à la page de se fermer ; elle répond par close().
  requestClose(): void {
    this.isPending = false
    if (this.isOpen) this.send({ type: 'close' })
  }

  // La page s'est fermée : on la masque et le clavier revient à la page web,
  // sauf s'il est déjà ailleurs (la palette, ouverte entre-temps).
  close(openId: number): void {
    if (!this.isOpen || openId !== this.openId) return
    this.isOpen = false
    const hadFocus = this.view.webContents.isFocused()
    this.view.setVisible(false)
    const tabs = getTabManager(this.window)
    tabs?.setCover(null)
    if (hadFocus) tabs?.focusActive()
  }

  // La vue couvre toute la fenêtre : un clic à côté du panneau la ferme.
  private layout(): void {
    const [width = 0, height = 0] = this.window.getContentSize()
    this.view.setBounds({ x: 0, y: 0, width, height })
  }

  private send(request: SettingsPanelRequest): void {
    this.view.webContents.send(IPC_CHANNELS.settingsPanelRequest, request)
  }
}

const panels = new WeakMap<Electron.BrowserWindow, SettingsPanel>()

// Page des paramètres d'une fenêtre, null si la fenêtre n'en a pas.
export function getSettingsPanel(window: Electron.BrowserWindow): SettingsPanel | null {
  return panels.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerSettingsPanel(): void {
  ipcMain.on(IPC_CHANNELS.settingsPanelClose, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    const panel = window ? getSettingsPanel(window) : null
    // Seule la page des paramètres elle-même peut dire qu'elle s'est fermée.
    if (panel && event.sender === panel.webContents && Number.isSafeInteger(openId)) {
      panel.close(openId as number)
    }
  })
}

// Crée la page des paramètres d'une fenêtre, masquée.
export function attachSettingsPanel(window: BrowserWindow): SettingsPanel {
  const panel = new SettingsPanel(window)
  panels.set(window, panel)
  return panel
}
