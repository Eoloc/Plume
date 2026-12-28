// Outils de développement d'une page web (F12), comme dans Chrome ou Arc :
// ancrés dans la fenêtre de Plume, à droite ou en bas de la page, ou dans une
// fenêtre à part (réglage devToolsDock).
//
// Electron sait ancrer les outils dans une BrowserWindow, pas à côté d'une
// page posée dans une WebContentsView. On leur donne donc notre propre vue
// (setDevToolsWebContents) avant de les ouvrir : le gestionnaire d'onglets
// (src/main/tabs.ts) la place lui-même à côté de la page, et l'écart entre
// les deux se tire comme celui de la vue partagée. Dans une fenêtre à part,
// la même vue est posée dans une BaseWindow : passer de l'un à l'autre ne
// recharge pas les outils.
//
// Une vue d'outils ne sert qu'une fois : Electron ne sait pas y rouvrir les
// outils après les avoir fermés. Chaque ouverture en crée donc une nouvelle,
// détruite à la fermeture.
//
// La taille des outils ancrés (largeur à droite, hauteur en bas) est commune
// à toutes les pages et enregistrée dans devtools.json.

import { BaseWindow, nativeTheme, WebContentsView } from 'electron'
import {
  CONTENT_RADIUS,
  DEVTOOLS_DEFAULT_HEIGHT,
  DEVTOOLS_DEFAULT_WIDTH,
  DEVTOOLS_MAX_SIZE,
  DEVTOOLS_MIN_SIZE,
  type DevToolsDock
} from '../shared/layout'
import { readSettings, writeSettings } from './settings-file'

const DEVTOOLS_FILE = 'devtools.json'
// Pendant qu'on tire l'écart, la taille n'est enregistrée qu'une fois le geste terminé.
const SAVE_DELAY_MS = 500
// Fenêtre à part : taille à l'ouverture.
const WINDOW_WIDTH = 960
const WINDOW_HEIGHT = 720
// Fond des outils tant qu'ils se chargent (celui de leurs thèmes clair et
// sombre) : pas de flash blanc en thème sombre.
const LIGHT_BACKGROUND = '#ffffff'
const DARK_BACKGROUND = '#282828'

// Ce qu'on demande aux outils une fois ouverts : passer sur la console, ou
// partir à la sélection d'un élément de la page (comme Ctrl+Maj+C dans Chrome).
export type DevToolsPanel = 'console' | 'pick'

// Fonctions de l'interface des outils (DevToolsAPI, devtools_compatibility.js
// de Chromium), celles qu'appelle Chrome pour ces mêmes raccourcis.
const PANEL_SCRIPTS: Readonly<Record<DevToolsPanel, string>> = {
  console: "DevToolsAPI.showPanel('console')",
  pick: 'DevToolsAPI.enterInspectElementMode()'
}

interface DevToolsSizes {
  width: number
  height: number
}

let sizes: DevToolsSizes | null = null
let saveTimer: NodeJS.Timeout | null = null

function clampSize(size: number): number {
  return Math.round(Math.min(DEVTOOLS_MAX_SIZE, Math.max(DEVTOOLS_MIN_SIZE, size)))
}

// Le fichier vient du disque : une valeur absente ou invalide reprend sa valeur par défaut.
function loadSizes(): DevToolsSizes {
  const data = readSettings(DEVTOOLS_FILE)
  const read = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? clampSize(value) : fallback
  return {
    width: read(data?.['width'], DEVTOOLS_DEFAULT_WIDTH),
    height: read(data?.['height'], DEVTOOLS_DEFAULT_HEIGHT)
  }
}

function getSizes(): DevToolsSizes {
  sizes ??= loadSizes()
  return sizes
}

// Taille retenue des outils ancrés à droite (largeur) ou en bas (hauteur).
export function devToolsSize(dock: Exclude<DevToolsDock, 'window'>): number {
  const { width, height } = getSizes()
  return dock === 'right' ? width : height
}

// Nouvelle taille des outils ancrés à droite ou en bas ; faux si elle n'a pas changé.
export function setDevToolsSize(dock: Exclude<DevToolsDock, 'window'>, size: number): boolean {
  const current = getSizes()
  const clamped = clampSize(size)
  const key = dock === 'right' ? 'width' : 'height'
  if (current[key] === clamped) return false
  current[key] = clamped
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    writeSettings(DEVTOOLS_FILE, getSizes())
  }, SAVE_DELAY_MS)
  return true
}

// Outils de développement ouverts pour une page. Ancrés, leur vue est posée
// dans la fenêtre de Plume (window), et c'est le gestionnaire d'onglets qui la
// place et l'affiche ; sinon elle est seule dans sa propre fenêtre.
export class DevTools {
  readonly view: WebContentsView
  // Page des outils, gardée à part : la vue ne la rend plus une fois détruite.
  readonly webContents: Electron.WebContents
  private readonly page: Electron.WebContents
  private window: Electron.BaseWindow
  private readonly onClose: () => void
  private dockValue: DevToolsDock
  private separateWindow: BaseWindow | null = null
  // Vrai une fois l'interface des outils chargée : avant, on ne peut rien lui demander.
  private isLoaded = false
  private pendingPanel: DevToolsPanel | null = null
  private isClosed = false
  private readonly stopWatching: () => void

  // Ouvre les outils de la page. onClose est appelée une fois, quand ils se
  // ferment, d'eux-mêmes ou par close().
  constructor(
    page: Electron.WebContents,
    window: Electron.BaseWindow,
    dock: DevToolsDock,
    onClose: () => void
  ) {
    this.page = page
    this.window = window
    this.dockValue = dock
    this.onClose = onClose
    // Même session que la page : en navigation privée, rien des outils
    // n'est gardé sur le disque. L'interface des outils (devtools://) n'a pas
    // accès à Node.
    this.view = new WebContentsView({ webPreferences: { session: page.session } })
    this.view.setBackgroundColor(
      nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND : LIGHT_BACKGROUND
    )
    this.view.setVisible(false)
    this.webContents = this.view.webContents

    const onOpened = (): void => {
      this.isLoaded = true
      if (this.pendingPanel) this.show(this.pendingPanel)
      this.pendingPanel = null
    }
    const onClosed = (): void => {
      this.close()
    }
    const onTitle = (): void => {
      this.updateTitle()
    }
    page.on('devtools-opened', onOpened)
    page.on('devtools-closed', onClosed)
    page.on('page-title-updated', onTitle)
    this.webContents.on('render-process-gone', onClosed)
    this.stopWatching = () => {
      if (page.isDestroyed()) return
      page.off('devtools-opened', onOpened)
      page.off('devtools-closed', onClosed)
      page.off('page-title-updated', onTitle)
    }

    this.place()
    page.setDevToolsWebContents(this.webContents)
    // « detach » : Electron n'essaie pas de les ancrer lui-même. Ils
    // s'affichent dans notre vue, sans ouvrir de fenêtre.
    page.openDevTools({ mode: 'detach' })
  }

  get dock(): DevToolsDock {
    return this.dockValue
  }

  get isDocked(): boolean {
    return this.dockValue !== 'window'
  }

  // Passe sur la console ou part à la sélection d'un élément, dès que
  // l'interface des outils est chargée.
  show(panel: DevToolsPanel): void {
    if (this.isClosed) return
    if (!this.isLoaded) {
      this.pendingPanel = panel
      return
    }
    this.webContents.executeJavaScript(PANEL_SCRIPTS[panel]).catch(() => undefined)
    this.focus()
  }

  // Donne le clavier aux outils (et, dans une fenêtre à part, la fait passer au premier plan).
  focus(): void {
    if (this.isClosed) return
    this.separateWindow?.focus()
    this.webContents.focus()
  }

  // Change la place des outils : la vue passe de la fenêtre de Plume à une
  // fenêtre à part, ou l'inverse, sans recharger les outils.
  setDock(dock: DevToolsDock): void {
    if (this.isClosed || dock === this.dockValue) return
    const wasDocked = this.isDocked
    this.dockValue = dock
    if (wasDocked !== this.isDocked) this.place()
  }

  // Leur page passe dans une autre fenêtre de Plume (PLU-137) : ancrés, les
  // outils la suivent sans se recharger ; dans leur propre fenêtre, ils y restent.
  moveTo(window: Electron.BaseWindow): void {
    if (this.isClosed) return
    if (this.isDocked && !this.window.isDestroyed()) {
      this.window.contentView.removeChildView(this.view)
    }
    this.window = window
    if (this.isDocked) this.place()
  }

  // Ferme les outils. La page peut déjà être détruite (onglet fermé).
  close(): void {
    if (this.isClosed) return
    this.isClosed = true
    this.stopWatching()
    if (!this.page.isDestroyed()) this.page.closeDevTools()
    this.detach()
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(this.view)
    if (!this.webContents.isDestroyed()) this.webContents.close()
    this.onClose()
  }

  // Pose la vue dans la fenêtre de Plume (outils ancrés, sous la barre et la
  // palette, comme les pages) ou dans une fenêtre à part.
  private place(): void {
    if (this.isDocked) {
      this.detach()
      this.view.setVisible(false)
      this.view.setBorderRadius(CONTENT_RADIUS)
      if (!this.window.isDestroyed()) this.window.contentView.addChildView(this.view, 0)
      return
    }
    if (!this.window.isDestroyed()) this.window.contentView.removeChildView(this.view)
    const separate = new BaseWindow({
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
      backgroundColor: nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND : LIGHT_BACKGROUND,
      autoHideMenuBar: true
    })
    this.separateWindow = separate
    this.view.setBorderRadius(0)
    this.view.setVisible(true)
    separate.contentView.addChildView(this.view)
    const fit = (): void => {
      const [width = 0, height = 0] = separate.getContentSize()
      this.view.setBounds({ x: 0, y: 0, width, height })
    }
    fit()
    separate.on('resize', fit)
    // Fermer la fenêtre ferme les outils, sauf si elle ne sert plus (ancrés entre-temps).
    separate.on('closed', () => {
      if (this.separateWindow !== separate) return
      this.separateWindow = null
      this.close()
    })
    this.updateTitle()
    this.webContents.focus()
  }

  // Ferme la fenêtre à part, si les outils y étaient, sans fermer les outils.
  private detach(): void {
    const separate = this.separateWindow
    if (!separate) return
    this.separateWindow = null
    if (separate.isDestroyed()) return
    separate.contentView.removeChildView(this.view)
    separate.destroy()
  }

  private updateTitle(): void {
    if (!this.separateWindow || this.page.isDestroyed()) return
    const title = this.page.getTitle()
    this.separateWindow.setTitle(
      title ? `Outils de développement — ${title}` : 'Outils de développement'
    )
  }
}

// Outils d'une page qui n'est pas un onglet (l'aperçu d'un lien) : Electron
// les ouvre lui-même, dans une fenêtre à part. panel : voir DevTools.show.
export function openWindowDevTools(page: Electron.WebContents, panel?: DevToolsPanel): void {
  const show = (): void => {
    const devtools = page.devToolsWebContents
    if (!panel || !devtools) return
    devtools.executeJavaScript(PANEL_SCRIPTS[panel]).catch(() => undefined)
    devtools.focus()
  }
  if (page.isDevToolsOpened()) {
    show()
    return
  }
  page.once('devtools-opened', show)
  page.openDevTools({ mode: 'detach' })
}

export function toggleWindowDevTools(page: Electron.WebContents): void {
  if (page.isDevToolsOpened()) page.closeDevTools()
  else openWindowDevTools(page)
}
