// Mouvement des pages de la vue partagée (PLU-84) : la former, inverser ses
// pages, la quitter. Les pages sont des WebContentsView natives : les
// redimensionner image par image (setBounds) serait coûteux, et le CSS ne
// peut pas les déplacer. On utilise donc la technique du voile (docs/DA.md),
// comme l'aperçu d'un lien et Plume Mail :
// 1. les pages affichées sont capturées, à leur place ;
// 2. le voile (page-motion.html), transparent, posé sur la zone des pages,
//    montre ces captures exactement à leur place (start, puis covered) ;
// 3. les pages prennent leur nouvelle place, cachées, pendant que les
//    captures y vont (play, puis done) ;
// 4. les pages réapparaissent sous les captures, qui s'effacent (clear,
//    puis hidden).
// Une autre action pendant l'animation l'arrête (src/main/tabs.ts,
// finishPageMotion) : le voile s'efface d'un coup et les pages sont à leur
// place. Avec « Réduire les animations » (Windows), les pages sont posées
// tout de suite et seules les captures de celles qui ont bougé s'effacent.

import { ipcMain, systemPreferences, WebContentsView, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type PageMotionRequest } from '../shared/ipc'
import { fadePageMotion, planPageMotion, type PageMotionCard } from '../shared/page-motion'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { capturePage } from './page-capture'
import { getPrivateSession } from './private-window'
import type { PageMotionRun, TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seules les captures sont dessinées.
const TRANSPARENT = '#00000000'

// Animation en cours, de la capture à l'effacement du voile.
interface Running {
  id: number
  run: PageMotionRun
  cards: PageMotionCard[]
}

export class PageMotion {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly backdrop: WebContentsView
  private isReady = false
  // Numéro de la dernière animation : un signal du voile, ou une capture,
  // qui arrive après une autre demande est ignoré.
  private id = 0
  private running: Running | null = null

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

    tabs.setPageAnimator({
      start: (run) => {
        void this.start(run)
      },
      cancel: () => {
        this.cancel()
      }
    })
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.backdrop.webContents.close()
    })

    this.backdrop.webContents.once('did-finish-load', () => {
      this.isReady = true
    })
    loadInterfacePage(this.backdrop.webContents, 'page-motion.html')
  }

  get webContents(): Electron.WebContents {
    return this.backdrop.webContents
  }

  // Les captures sont posées à la place des pages : celles-ci prennent leur
  // nouvelle place, cachées sous les cartes qui y vont (aucune en mouvements
  // réduits : elles sont posées visibles, sous les captures qui s'effacent).
  covered(id: number): void {
    const running = this.running
    if (!running || id !== running.id) return
    const hidden = running.cards.filter((card) => card.kind !== 'leave').map((card) => card.id)
    running.run.apply(hidden)
    this.send({ type: 'play', id })
  }

  // Les cartes sont arrivées : les pages réapparaissent dessous, puis le
  // voile s'efface.
  done(id: number): void {
    const running = this.running
    if (!running || id !== running.id) return
    running.run.reveal()
    this.send({ type: 'clear', id })
  }

  // Le voile est effacé : sa vue est masquée, sauf si une autre animation l'a rouvert.
  hidden(id: number): void {
    if (id !== this.id) return
    this.running = null
    this.backdrop.setVisible(false)
  }

  private async start(run: PageMotionRun): Promise<void> {
    this.id += 1
    const id = this.id
    this.running = null
    const area = this.tabs.getPageArea()
    let cards = planPageMotion(run.before, run.after, area, run.activeId)
    if (systemPreferences.getAnimationSettings().prefersReducedMotion) {
      cards = fadePageMotion(cards)
    }
    // Rien à animer, voile pas encore chargé ou fenêtre cachée : les pages
    // sont posées d'un coup.
    const isHidden = !this.window.isVisible() || this.window.isMinimized()
    if (cards.length === 0 || !this.isReady || isHidden) {
      run.apply([])
      return
    }
    const images = await Promise.all(
      cards.map((card) => {
        const page = run.pageOf(card.id)
        return page ? capturePage(page) : Promise.resolve(null)
      })
    )
    // Arrêtée pendant la capture : les pages ont déjà été posées.
    if (id !== this.id || this.window.isDestroyed()) return
    this.running = { id, run, cards }
    this.backdrop.setBounds(area)
    this.backdrop.setVisible(true)
    this.send({ type: 'start', id, cards, images })
  }

  private cancel(): void {
    this.id += 1
    if (!this.running) return
    this.running = null
    this.send({ type: 'cancel', id: this.id })
  }

  private send(request: PageMotionRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.backdrop.webContents.send(IPC_CHANNELS.pageMotionRequest, request)
    }
  }
}

const motions = new WeakMap<Electron.BrowserWindow, PageMotion>()

export function getPageMotion(window: Electron.BrowserWindow): PageMotion | null {
  return motions.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerPageMotion(): void {
  // Seul le voile lui-même peut dire où en est son animation.
  const fromBackdrop = (event: Electron.IpcMainEvent, id: unknown): PageMotion | null => {
    const window = windowFromEvent(event)
    const motion = window ? getPageMotion(window) : null
    return motion && event.sender === motion.webContents && Number.isSafeInteger(id) ? motion : null
  }
  ipcMain.on(IPC_CHANNELS.pageMotionCovered, (event, id: unknown) => {
    fromBackdrop(event, id)?.covered(id as number)
  })
  ipcMain.on(IPC_CHANNELS.pageMotionDone, (event, id: unknown) => {
    fromBackdrop(event, id)?.done(id as number)
  })
  ipcMain.on(IPC_CHANNELS.pageMotionHidden, (event, id: unknown) => {
    fromBackdrop(event, id)?.hidden(id as number)
  })
}

// Crée le voile des pages d'une fenêtre, masqué. À créer juste après les
// onglets : il passe au-dessus des pages, sous tout le reste (recherche dans
// la page, aperçu, barre, palette, panneaux).
export function attachPageMotion(window: BrowserWindow, tabs: TabManager): PageMotion {
  const motion = new PageMotion(window, tabs)
  motions.set(window, motion)
  return motion
}
