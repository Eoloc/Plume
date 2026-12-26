// La note rapide dans une fenêtre de Plume (PLU-133) : une petite carte en bas
// à droite de la page, par-dessus l'onglet ou l'application, sous la barre.
//
// Elle a sa propre WebContentsView, chargée d'avance et cachée : Ctrl+E n'a
// plus qu'à la montrer et lui donner le clavier. Refermée, la note se plie et
// file dans le bouton Apps pendant que la page a déjà le clavier ; pour qu'on
// puisse en rouvrir une sans attendre, il y a deux vues, qui se relaient. La
// seconde n'est créée qu'après une première note.
//
// Pour ne rien recouvrir d'autre qu'elle, c'est la vue elle-même qui se
// déplace, image par image (src/renderer/quick-note.ts), au lieu d'un voile
// sur toute la page.

import { WebContentsView, type BrowserWindow } from 'electron'
import { isWebUrl } from '../../shared/address'
import { commandShortcuts } from '../../shared/commands'
import { centerOf } from '../../shared/motion-origin'
import type { PassedMouse } from '../../shared/pass-mouse'
import { passageBody, placeQuickNote, quickNoteView, type Passage } from '../../shared/quick-note'
import { formatShortcut } from '../../shared/shortcuts'
import { getAppsBubble } from '../apps-bubble'
import type { Bar } from '../bar'
import { interfacePreferences } from '../interface-page'
import { registerInterface } from '../ipc-guard'
import { openMailto } from '../mail/mailto'
import { hasNotesFolder } from '../notes'
import { getPalette } from '../palette'
import { getPanels } from '../panels'
import { passMouseTo, viewUnder } from '../pass-mouse'
import { isPrivateWindow } from '../private-window'
import type { TabManager } from '../tabs'
import { QuickCard } from './card'
import { QuickCorner } from './corner'

// Couleur de fond transparente (#RRGGBBAA) : seule la carte est dessinée.
const TRANSPARENT = '#00000000'
// Fenêtre affichée et au repos : la carte se charge, sans rien retarder.
const PRELOAD_DELAY_MS = 1500
const IS_MAC = process.platform === 'darwin'

interface Slot {
  view: WebContentsView
  card: QuickCard
}

export interface QuickNotesOptions {
  window: BrowserWindow
  tabs: TabManager
  bar: Bar
  // La carte s'affiche juste au-dessus de cette vue, sous la barre.
  floor: Electron.WebContents
  // Raccourcis et outils de développement de chaque vue créée.
  onCreate: (webContents: Electron.WebContents) => void
}

export class QuickNotes {
  readonly #options: QuickNotesOptions
  readonly #corner: QuickCorner
  #slots: Slot[] = []

  constructor(options: QuickNotesOptions) {
    this.#options = options
    const { window, tabs } = options
    this.#corner = new QuickCorner({
      window,
      tabs,
      isBusy: () => this.#open() !== null,
      onClick: () => {
        this.open('corner')
      }
    })
    tabs.onPageBoundsChange(() => {
      const slot = this.#open()
      if (slot) this.#place(slot)
    })
    let timer: NodeJS.Timeout | undefined
    if (!isPrivateWindow(window)) {
      window.once('show', () => {
        timer = setTimeout(() => {
          if (hasNotesFolder() && this.#slots.length === 0) this.#create()
        }, PRELOAD_DELAY_MS)
      })
    }
    window.on('closed', () => {
      clearTimeout(timer)
      // Ce qui est écrit est gardé.
      for (const { card, view } of this.#slots) {
        card.finish()
        view.webContents.close()
      }
      this.#slots = []
    })
  }

  // Une page web ou une application de la fenêtre, où la souris peut aller
  // dans le coin.
  watchCorner(webContents: Electron.WebContents): void {
    this.#corner.watch(webContents)
  }

  // Ctrl+E : ouvre une note, ou referme celle qui est ouverte.
  toggle(): void {
    if (this.#open()) this.close()
    else this.open('corner')
  }

  // from : du coin de la page, ou du bouton Apps. passage : gardé d'une page.
  open(from: 'corner' | 'apps', passage: Passage | null = null): void {
    const { window, tabs, bar } = this.#options
    if (isPrivateWindow(window)) return
    // Pas encore de dossier : Notes propose d'en choisir un.
    if (!hasNotesFolder()) {
      tabs.showApp('notes')
      return
    }
    getAppsBubble(window)?.close()
    getPalette(window)?.requestClose()
    getPanels(window)?.uncoverPage()
    getPanels(window)?.requestClose()
    this.#corner.lower()

    const text = passage ? passageBody(passage) : ''
    const current = this.#open()
    if (current) {
      if (text !== '') current.card.add(text)
      this.#focus(current)
      return
    }
    const [shortcut] = commandShortcuts('notes.quick', IS_MAC)
    const slot = this.#free()
    const area = tabs.getPageArea()
    const button = from === 'apps' ? bar.getAppsButton() : null
    this.#raise(slot, false)
    slot.card.open({
      area,
      card: placeQuickNote(area),
      origin: button ? centerOf(button) : 'corner',
      passage: text,
      keys: shortcut ? formatShortcut(shortcut, IS_MAC) : '',
      isAlone: false
    })
    slot.view.setVisible(true)
    this.#focus(slot)
  }

  // La page a le clavier tout de suite ; la note s'envole par-dessus la barre.
  close(): void {
    const slot = this.#open()
    if (!slot) return
    const { tabs, bar } = this.#options
    const { view, card } = slot
    const hadKeyboard = view.webContents.isFocused()
    tabs.releaseCover(view.webContents)
    if (hadKeyboard) tabs.focusActive()
    this.#raise(slot, true)
    const button = bar.getAppsButton()
    card.close(button && centerOf(button))
    // Une suivante peut venir pendant le vol : sa vue se prépare.
    if (this.#slots.length < 2)
      setTimeout(() => {
        if (this.#slots.length === 1) this.#create()
      }, PRELOAD_DELAY_MS)
  }

  #open(): Slot | null {
    return this.#slots.find(({ card }) => card.isOpen) ?? null
  }

  // Une carte au repos ; toutes en vol, la plus ancienne finit d'un coup.
  #free(): Slot {
    const idle = this.#slots.find(({ card }) => card.isIdle)
    if (idle) return idle
    if (this.#slots.length < 2) return this.#create()
    const [oldest, ...others] = this.#slots
    if (!oldest) return this.#create()
    this.#slots = [...others, oldest]
    return oldest
  }

  #create(): Slot {
    const { window, tabs, onCreate } = this.#options
    // Même isolation que les autres interfaces : la carte n'a accès qu'à
    // l'API du preload.
    const view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(null),
        backgroundThrottling: false,
        focusOnNavigation: false
      }
    })
    view.setBackgroundColor(TRANSPARENT)
    view.setVisible(false)
    const { webContents } = view
    registerInterface(window, webContents)
    onCreate(webContents)
    // Tant qu'on y écrit, elle garde le clavier (changement d'onglet, palette
    // refermée) ; un clic dans la page le rend à la page.
    webContents.on('focus', () => {
      if (slot.card.isOpen) tabs.setCover(webContents)
    })
    webContents.on('blur', () => {
      tabs.releaseCover(webContents)
    })
    // Vue à qui rendre un appui commencé sur l'ombre, jusqu'au relâchement.
    let pressed: WebContentsView | null = null
    const pass = (mouse: PassedMouse): void => {
      const { x, y } = view.getBounds()
      const point = { x: x + mouse.x, y: y + mouse.y }
      const under = (): WebContentsView | null => viewUnder(window, point, [view])
      if (mouse.type === 'wheel') {
        passMouseTo(under(), mouse, point)
        return
      }
      if (mouse.type === 'down') {
        pressed = under()
        ;(pressed?.webContents ?? window.webContents).focus()
      }
      passMouseTo(pressed, mouse, point)
      if (mouse.type === 'up') pressed = null
    }
    const card = new QuickCard(webContents, {
      move: (bounds) => {
        if (!window.isDestroyed()) view.setBounds(quickNoteView(bounds))
      },
      onClose: () => {
        this.close()
      },
      onLanded: (note) => {
        if (note !== null && !window.isDestroyed()) tabs.showKeptNotice(note)
      },
      onHidden: () => {
        if (!window.isDestroyed()) view.setVisible(false)
      },
      onMouse: pass,
      onMouseThrough: () => undefined,
      openLink: (url) => {
        if (isWebUrl(url)) tabs.openFromApp(url)
        else openMailto(window, url)
      }
    })
    const slot: Slot = { view, card }
    this.#slots.push(slot)
    this.#raise(slot, false)
    return slot
  }

  #focus({ view }: Slot): void {
    this.#options.tabs.setCover(view.webContents)
    view.webContents.focus()
  }

  // Au-dessus de la page et sous la barre ; en vol, devant tout.
  #raise({ view }: Slot, isFlying: boolean): void {
    const { window, floor } = this.#options
    const { contentView } = window
    if (isFlying) {
      contentView.addChildView(view)
      return
    }
    const { children } = contentView
    const base = children.findIndex(
      (child) => child instanceof WebContentsView && child.webContents === floor
    )
    // Déjà plus bas dans la liste, la vue la raccourcit en la quittant.
    const own = children.indexOf(view)
    contentView.addChildView(view, own >= 0 && own < base ? base : base + 1)
  }

  // La carte suit le coin de la page, là où on l'a mise.
  #place({ card }: Slot): void {
    const area = this.#options.tabs.getPageArea()
    card.place(area, placeQuickNote(area, card.offset))
  }
}

const windowNotes = new WeakMap<Electron.BrowserWindow, QuickNotes>()

// Notes rapides d'une fenêtre, null si la fenêtre n'en a pas.
export function getQuickNotes(window: Electron.BrowserWindow): QuickNotes | null {
  return windowNotes.get(window) ?? null
}

export function attachQuickNotes(options: QuickNotesOptions): QuickNotes {
  const notes = new QuickNotes(options)
  windowNotes.set(options.window, notes)
  return notes
}
