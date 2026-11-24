// Recherche dans la page (Ctrl+F) côté main. La barre de recherche s'affiche
// dans sa propre WebContentsView (find.html), petite et transparente, posée en
// haut à droite de la page : elle flotte au-dessus sans la décaler. Comme la
// palette, la vue est créée et chargée dès l'ouverture de la fenêtre, puis
// simplement affichée ou masquée.
//
// La recherche elle-même est faite par Chromium : webContents.findInPage()
// surligne les résultats dans la page et l'événement found-in-page donne leur
// nombre. La barre est propre à chaque onglet : chaque page garde son texte et
// son résultat, et la barre suit l'onglet affiché. Elle se ferme quand la page
// change d'adresse (lien, rechargement, saisie d'une adresse…).

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS, type FindRequest, type FindResult } from '../shared/ipc'
import {
  FIND_BAR_GAP,
  FIND_BAR_HEIGHT,
  FIND_BAR_SHADOW_SIZE,
  FIND_BAR_WIDTH,
  type Bounds
} from '../shared/layout'
import { loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la barre est dessinée.
const TRANSPARENT = '#00000000'

// Recherche en cours dans une page, tant que sa barre est ouverte.
interface FindSession {
  text: string
  result: FindResult | null
  // Numéro de la dernière demande à Chromium : les réponses plus anciennes
  // sont ignorées. 0 : aucune recherche en cours.
  requestId: number
  // Adresse de la page à l'ouverture, sans ancre (#section) : la barre se
  // ferme quand elle change.
  url: string
  // Vrai si le clavier était dans la barre plutôt que dans la page : on l'y
  // remet en revenant sur l'onglet ou en fermant la palette.
  hasKeyboard: boolean
}

function withoutHash(url: string): string {
  return url.split('#')[0] ?? url
}

export class FindBar {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly view: WebContentsView
  private isReady = false
  // Barre ouverte de chaque page ; une page absente n'en a pas.
  private readonly sessions = new WeakMap<Electron.WebContents, FindSession>()
  // Pages dont les événements sont déjà suivis.
  private readonly watchedPages = new WeakSet<Electron.WebContents>()
  // Page dont la barre est affichée, null quand la barre est fermée.
  private shownPage: Electron.WebContents | null = null
  // Numéro de la dernière ouverture (voir FindRequest).
  private openId = 0
  // Dernier texte cherché dans la fenêtre : Ctrl+F repart de lui.
  private lastText = ''

  constructor(window: BrowserWindow, tabs: TabManager) {
    this.window = window
    this.tabs = tabs
    // Même isolation que les autres interfaces : la barre n'a accès qu'à
    // l'API du preload. Elle reste active masquée, pour s'afficher sans attendre.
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
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)

    // La page ne doit jamais quitter son fichier : aucun site ne peut
    // s'afficher dans une vue qui a accès au preload.
    this.view.webContents.on('will-navigate', (event) => {
      event.preventDefault()
    })
    this.view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    // La barre reste accrochée au coin de la page, même pendant les animations
    // de la barre latérale.
    tabs.onPageBoundsChange((bounds) => {
      this.layout(bounds)
    })
    // Changement d'onglet, onglet fermé : la barre suit l'onglet affiché.
    tabs.onStateChange(() => {
      this.sync()
    })
    // En revenant sur un onglet, le clavier retourne dans sa barre s'il y était.
    tabs.setPageFocusTarget((page) =>
      this.sessions.get(page)?.hasKeyboard ? this.view.webContents : null
    )
    // L'onglet actif, et non la page affichée : au changement d'onglet, le
    // clavier arrive dans la barre juste avant qu'elle ne passe au nouvel onglet.
    this.view.webContents.on('focus', () => {
      const page = this.activePage()
      const session = page ? this.sessions.get(page) : undefined
      if (session) session.hasKeyboard = true
    })

    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
      // Ctrl+F pressé avant la fin du chargement (au démarrage).
      const session = this.shownPage ? this.sessions.get(this.shownPage) : undefined
      if (session) this.sendOpen(session, true)
    })
    loadInterfacePage(this.view.webContents, 'find.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Ctrl+F : ouvre la barre sur la page affichée, avec le dernier texte
  // cherché (déjà sélectionné : il suffit de taper pour le remplacer). Si elle
  // est déjà ouverte, le clavier y retourne et son texte est sélectionné.
  open(): void {
    const page = this.activePage()
    if (!page) return
    const existing = this.sessions.get(page)
    if (existing) {
      existing.hasKeyboard = true
      this.view.webContents.focus()
      this.send({ type: 'focus' })
      return
    }
    this.watch(page)
    const session: FindSession = {
      text: this.lastText,
      result: null,
      requestId: 0,
      url: withoutHash(page.getURL()),
      hasKeyboard: true
    }
    this.sessions.set(page, session)
    this.show(page, session, true)
    this.view.webContents.focus()
    this.search(page, session)
  }

  // Texte saisi dans la barre : la recherche repart du début de la page.
  query(text: string): void {
    const page = this.shownPage
    const session = page ? this.sessions.get(page) : undefined
    if (!page || !session) return
    session.text = text
    this.lastText = text
    this.search(page, session)
  }

  // Entrée, Maj+Entrée, F3, Maj+F3 : résultat suivant ou précédent. Sans
  // barre ouverte, F3 l'ouvre (avec le dernier texte cherché).
  step(forward: boolean): void {
    const page = this.activePage()
    if (!page) return
    const session = this.sessions.get(page)
    if (!session) {
      this.open()
      return
    }
    if (session.text === '') return
    session.requestId = page.findInPage(session.text, { forward, findNext: false })
  }

  // Échap : ferme la barre de l'onglet affiché. Le résultat affiché reste
  // sélectionné dans la page, comme dans Chrome, et le clavier y retourne.
  close(): void {
    const page = this.shownPage
    if (!page) return
    const hadKeyboard = this.view.webContents.isFocused()
    this.end(page, 'keepSelection')
    if (hadKeyboard) this.tabs.focusActive()
  }

  // La barre est effacée : on masque sa vue, sauf si elle a été rouverte entre-temps.
  hidden(openId: number): void {
    if (this.shownPage === null && openId === this.openId) this.view.setVisible(false)
  }

  // Page de l'onglet actif, null pour un onglet vide.
  private activePage(): Electron.WebContents | null {
    return this.tabs.getActiveTab()?.hasPage ? this.tabs.getActivePage() : null
  }

  // Lance la recherche du texte depuis le début ; un texte vide efface le surlignage.
  private search(page: Electron.WebContents, session: FindSession): void {
    if (session.text === '') {
      session.requestId = 0
      page.stopFindInPage('clearSelection')
      this.setResult(page, session, null)
      return
    }
    session.requestId = page.findInPage(session.text, { findNext: true })
  }

  private setResult(
    page: Electron.WebContents,
    session: FindSession,
    result: FindResult | null
  ): void {
    session.result = result
    if (page === this.shownPage) this.send({ type: 'result', result })
  }

  // Ferme la barre d'une page, affichée ou non, et retire le surlignage.
  private end(page: Electron.WebContents, action: 'clearSelection' | 'keepSelection'): void {
    if (!this.sessions.has(page)) return
    this.sessions.delete(page)
    if (!page.isDestroyed()) page.stopFindInPage(action)
    if (page === this.shownPage) {
      this.shownPage = null
      this.send({ type: 'close', animate: true })
    }
  }

  // Affiche la barre de l'onglet actif s'il en a une, la masque sinon. Un
  // changement d'onglet est instantané : la barre change sans animation.
  private sync(): void {
    const page = this.activePage()
    const session = page ? this.sessions.get(page) : undefined
    if (page && session) {
      if (page !== this.shownPage) this.show(page, session, false)
    } else if (this.shownPage) {
      this.shownPage = null
      this.send({ type: 'close', animate: false })
    }
  }

  private show(page: Electron.WebContents, session: FindSession, animate: boolean): void {
    this.shownPage = page
    this.openId += 1
    this.view.setVisible(true)
    this.sendOpen(session, animate)
  }

  private sendOpen(session: FindSession, animate: boolean): void {
    const { text, result } = session
    this.send({ type: 'open', openId: this.openId, text, result, animate })
  }

  // Suit les résultats de la recherche et les changements d'adresse de la page.
  private watch(page: Electron.WebContents): void {
    if (this.watchedPages.has(page)) return
    this.watchedPages.add(page)

    // Chromium envoie le résultat en plusieurs fois sur une longue page : le
    // nombre de résultats se complète au fil de la recherche.
    page.on('found-in-page', (_event, result) => {
      const session = this.sessions.get(page)
      if (!session || result.requestId !== session.requestId) return
      this.setResult(page, session, {
        active: result.matches === 0 ? 0 : result.activeMatchOrdinal,
        total: result.matches
      })
    })
    // Nouvelle page (lien, rechargement, précédent…) : les résultats n'ont
    // plus de sens, la barre se ferme.
    page.on('did-navigate', () => {
      this.closeForNavigation(page)
    })
    // Navigation sans rechargement : seule une autre adresse ferme la barre,
    // pas le passage d'une ancre à l'autre (#section).
    page.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      const session = this.sessions.get(page)
      if (isMainFrame && session && withoutHash(url) !== session.url) {
        this.closeForNavigation(page)
      }
    })
    // Un clic dans la page y prend le clavier.
    page.on('focus', () => {
      const session = this.sessions.get(page)
      if (session) session.hasKeyboard = false
    })
  }

  private closeForNavigation(page: Electron.WebContents): void {
    const hadKeyboard = page === this.shownPage && this.view.webContents.isFocused()
    this.end(page, 'clearSelection')
    if (hadKeyboard) this.tabs.focusActive()
  }

  // En haut à droite de la page ; la vue s'étend à gauche et en bas pour
  // laisser la place à l'ombre de la barre.
  private layout(page: Bounds): void {
    const width = Math.min(FIND_BAR_SHADOW_SIZE + FIND_BAR_WIDTH + FIND_BAR_GAP, page.width)
    const height = Math.min(FIND_BAR_GAP + FIND_BAR_HEIGHT + FIND_BAR_SHADOW_SIZE, page.height)
    this.view.setBounds({ x: page.x + page.width - width, y: page.y, width, height })
  }

  private send(request: FindRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.view.webContents.send(IPC_CHANNELS.findRequest, request)
    }
  }
}

const findBars = new WeakMap<Electron.BrowserWindow, FindBar>()

// Barre de recherche d'une fenêtre, null si la fenêtre n'en a pas.
export function getFindBar(window: Electron.BrowserWindow): FindBar | null {
  return findBars.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerFindBar(): void {
  ipcMain.on(IPC_CHANNELS.findHidden, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    const findBar = window ? getFindBar(window) : null
    // Seule la barre elle-même peut dire qu'elle est effacée.
    if (findBar && event.sender === findBar.webContents && Number.isSafeInteger(openId)) {
      findBar.hidden(openId as number)
    }
  })
}

// Crée la barre de recherche d'une fenêtre, masquée. À créer avant la barre
// latérale : celle-ci passe au-dessus quand elle ressort par-dessus la page.
export function attachFindBar(window: BrowserWindow, tabs: TabManager): FindBar {
  const findBar = new FindBar(window, tabs)
  findBars.set(window, findBar)
  return findBar
}
