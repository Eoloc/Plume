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
//
// À côté de la page (PLU-134) : lâchée près d'un bord, la carte prend une part
// de la place de l'onglet. C'est la même vue, avec le même texte et le même
// curseur : elle change seulement de taille. L'onglet garde la note
// (Tab.sideNote) et décide des places ; ici, sync() montre la vue de la note de
// l'onglet affiché et cache les autres. Après un redémarrage, la vue d'une note
// n'est créée que quand son onglet s'affiche.

import { WebContentsView, type BrowserWindow } from 'electron'
import { isWebUrl } from '../../shared/address'
import { commandShortcuts } from '../../shared/commands'
import { centerOf } from '../../shared/motion-origin'
import type { Point } from '../../shared/motion-origin'
import type { NoteId } from '../../shared/notes'
import type { PassedMouse } from '../../shared/pass-mouse'
import {
  passageBody,
  placeQuickNote,
  QUICK_NOTE_GRIP,
  quickNoteView,
  type Passage,
  type QuickNoteOrigin
} from '../../shared/quick-note'
import { formatShortcut } from '../../shared/shortcuts'
import { edgeAt, type Side } from '../../shared/side-note'
import { getAppsBubble } from '../apps-bubble'
import type { Bar } from '../bar'
import { interfacePreferences } from '../interface-page'
import { registerInterface } from '../ipc-guard'
import { openMailto } from '../mail/mailto'
import { hasNotesFolder, whenNoteReady } from '../notes'
import { getPageDrop } from '../page-drop'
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

// Cartes qui flottent ou s'envolent, au plus ; celles posées à côté d'une page
// ont chacune la leur en plus.
const MAX_FLOATING = 2

interface Slot {
  view: WebContentsView
  card: QuickCard
  // Note posée à côté d'une page (PLU-134), null pour une carte qui flotte.
  noteId: NoteId | null
  // À côté de la page : elle a le clavier, ou le retrouvera avec son onglet.
  hasKeyboard: boolean
  // Tenue par son ciel : le bord près duquel elle est.
  near: Side | null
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
  // Note à côté de la page affichée, qui attend d'être lue pour s'ouvrir.
  #opening: { id: NoteId; stop: () => void; passage: string; hasKeyboard: boolean } | null = null

  constructor(options: QuickNotesOptions) {
    this.#options = options
    const { window, tabs } = options
    this.#corner = new QuickCorner({
      window,
      tabs,
      isBusy: () => this.#open() !== null || tabs.getShownSideNote() !== null,
      onClick: () => {
        this.open('corner')
      }
    })
    tabs.onPageBoundsChange(() => {
      const slot = this.#open()
      if (slot) this.#place(slot)
      this.#sync()
    })
    tabs.onStateChange(() => {
      this.#sync()
    })
    tabs.setSideNoteFocus(({ id }) => {
      const slot = this.#slotOf(id)
      return slot?.hasKeyboard ? slot.view.webContents : null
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
      this.#opening?.stop()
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

  // Ctrl+E : ouvre une note, ou referme celle qui est ouverte : celle où l'on
  // écrit, sinon celle qui flotte, sinon celle à côté de la page.
  toggle(): void {
    const shown = this.#options.tabs.getShownSideNote()
    const beside = shown && this.#slotOf(shown.note.id)
    if (this.#open() && !beside?.view.webContents.isFocused()) this.close()
    else if (shown) this.#closeBeside(shown.note.id)
    else this.open('corner')
  }

  // from : du coin de la page, ou du bouton Apps. passage : gardé d'une page.
  open(from: 'corner' | 'apps', passage: Passage | null = null): void {
    const { window, tabs, bar } = this.#options
    if (isPrivateWindow(window)) return
    if (!this.#prepare()) return
    const text = passage ? passageBody(passage) : ''
    const current = this.#open()
    if (current) {
      if (text !== '') current.card.add(text)
      this.#focus(current)
      return
    }
    // L'onglet a déjà sa note à côté de lui : c'est là qu'on écrit. Derrière
    // une application, il revient avec elle.
    const beside = tabs.getSelectedSideNote()
    if (beside) {
      this.#writeBeside(beside.id, text)
      return
    }
    const button = from === 'apps' ? bar.getAppsButton() : null
    this.#focus(this.#openFloating(button ? centerOf(button) : 'corner', text))
  }

  // « Écrire une note à côté de la page » (PLU-134) : la carte qui flotte s'y
  // pose, sinon une note neuve s'y ouvre. Pas la place : elle flotte.
  openBeside(): void {
    const { window, tabs } = this.#options
    if (isPrivateWindow(window) || !this.#prepare()) return
    const shown = tabs.getShownSideNote()
    if (shown) {
      this.#writeBeside(shown.note.id, '')
      return
    }
    const current = this.#open()
    const slot = current ?? this.#openFloating('corner', '')
    this.#dock(slot, tabs.getNoteSide(), current === null)
    this.#focus(slot)
  }

  // « Détacher » : la note à côté de la page redevient une carte qui flotte.
  detach(): void {
    const shown = this.#options.tabs.getShownSideNote()
    const slot = shown && this.#slotOf(shown.note.id)
    if (slot) this.#undock(slot, null)
  }

  // L'onglet de cette note part dans une autre fenêtre (PLU-137) : sa carte se
  // libère sans s'envoler. La note, enregistrée, se rouvre là-bas à côté de lui.
  release(id: NoteId): void {
    if (this.#opening?.id === id) {
      this.#opening.stop()
      this.#opening = null
    }
    const slot = this.#slotOf(id)
    if (slot) this.#destroy(slot)
  }

  // Ferme ce qui recouvre la page. Faux sans dossier où garder les notes :
  // Notes propose alors d'en choisir un.
  #prepare(): boolean {
    const { window, tabs } = this.#options
    if (!hasNotesFolder()) {
      tabs.showApp('notes')
      return false
    }
    getAppsBubble(window)?.close()
    getPalette(window)?.requestClose()
    getPanels(window)?.uncoverPage()
    getPanels(window)?.requestClose()
    this.#corner.lower()
    return true
  }

  #openFloating(origin: QuickNoteOrigin, passage: string): Slot {
    const slot = this.#free()
    const area = this.#options.tabs.getPageArea()
    this.#raise(slot, 'page')
    const card = placeQuickNote(area)
    slot.card.open({ area, card, origin, passage, keys: this.#keys(), isAlone: false })
    slot.view.setVisible(true)
    return slot
  }

  #keys(): string {
    const [shortcut] = commandShortcuts('notes.quick', IS_MAC)
    return shortcut ? formatShortcut(shortcut, IS_MAC) : ''
  }

  // La page a le clavier tout de suite ; la note s'envole par-dessus la barre.
  close(): void {
    const slot = this.#open()
    if (!slot) return
    const { tabs } = this.#options
    const hadKeyboard = slot.view.webContents.isFocused()
    tabs.releaseCover(slot.view.webContents)
    if (hadKeyboard) tabs.focusActive()
    this.#fly(slot)
  }

  #fly(slot: Slot): void {
    this.#hint(slot, null)
    this.#raise(slot, 'all')
    const button = this.#options.bar.getAppsButton()
    slot.card.close(button && centerOf(button))
    // Une suivante peut venir pendant le vol : sa vue se prépare.
    if (this.#floating().length < MAX_FLOATING)
      setTimeout(() => {
        if (this.#floating().length === 1) this.#create()
      }, PRELOAD_DELAY_MS)
  }

  // Cartes qui ne sont pas à côté d'une page.
  #floating(): Slot[] {
    return this.#slots.filter(({ noteId }) => noteId === null)
  }

  // Celle qui flotte, ouverte.
  #open(): Slot | null {
    return this.#floating().find(({ card }) => card.isOpen) ?? null
  }

  #slotOf(id: NoteId): Slot | null {
    return this.#slots.find(({ noteId }) => noteId === id) ?? null
  }

  // Une carte au repos ; toutes en vol, la plus ancienne finit d'un coup.
  #free(): Slot {
    const floating = this.#floating()
    const idle = floating.find(({ card }) => card.isIdle)
    if (idle) return idle
    const [oldest] = floating
    if (!oldest || floating.length < MAX_FLOATING) return this.#create()
    this.#slots = [...this.#slots.filter((slot) => slot !== oldest), oldest]
    return oldest
  }

  // ----- À côté de la page (PLU-134) -----

  // Montre la note de l'onglet affiché, à sa place, et cache les autres. Celle
  // qui n'est plus à aucun onglet (onglet fermé, place prise) part dans Notes.
  #sync(): void {
    const { window, tabs } = this.#options
    if (window.isDestroyed()) return
    const notes = tabs.getSideNotes()
    const shown = tabs.getShownSideNote()
    for (const slot of [...this.#slots]) {
      if (slot.noteId === null) continue
      const own = notes.find(({ note }) => note.id === slot.noteId)
      if (!own) {
        const hadKeyboard = slot.view.webContents.isFocused()
        this.#dismiss(slot)
        if (hadKeyboard) tabs.focusActive()
      } else if (own.note.id === shown?.note.id) {
        slot.card.placeDocked(shown.bounds)
        if (!slot.view.getVisible()) {
          this.#lower(slot)
          slot.view.setVisible(true)
        }
      } else if (own.isAsleep) this.#destroy(slot)
      else if (slot.view.getVisible()) slot.view.setVisible(false)
    }
    if (shown && !this.#slotOf(shown.note.id)) this.#openBeside(shown.note.id)
  }

  // Ouvre à côté de sa page une note qu'elle avait déjà, une fois lue.
  #openBeside(id: NoteId): void {
    if (this.#opening?.id === id) return
    this.#opening?.stop()
    const opening = { id, stop: (): void => undefined, passage: '', hasKeyboard: false }
    this.#opening = opening
    opening.stop = whenNoteReady(id, () => {
      if (this.#opening !== opening) return
      this.#opening = null
      const { window, tabs } = this.#options
      if (window.isDestroyed()) return
      // Plus de dossier : la page reprend toute la place.
      if (!hasNotesFolder()) {
        tabs.detachNote(id)
        return
      }
      const shown = tabs.getShownSideNote()
      if (shown?.note.id !== id || this.#slotOf(id)) return
      const slot = this.#free()
      slot.noteId = id
      slot.hasKeyboard = opening.hasKeyboard
      this.#lower(slot)
      slot.card.open({
        area: tabs.getPageArea(),
        card: shown.bounds,
        origin: 'corner',
        passage: opening.passage,
        keys: this.#keys(),
        isAlone: false,
        docked: id
      })
      slot.view.setVisible(true)
      if (slot.hasKeyboard) slot.view.webContents.focus()
    })
  }

  // Donne le clavier à la note à côté de la page, avec un passage à y ajouter.
  #writeBeside(id: NoteId, passage: string): void {
    const { tabs } = this.#options
    const slot = this.#slotOf(id)
    if (slot) {
      slot.hasKeyboard = true
      if (passage !== '') slot.card.add(passage)
    }
    // Elle revient avec son onglet, et prend le clavier (setSideNoteFocus).
    tabs.hideApp()
    if (slot) {
      tabs.focusActive()
      return
    }
    this.#openBeside(id)
    if (this.#opening?.id === id) {
      this.#opening.hasKeyboard = true
      this.#opening.passage += passage
    } else this.#slotOf(id)?.view.webContents.focus()
  }

  // Pose une carte ouverte de ce côté de la page ; sans effet si elle ne peut
  // pas la recevoir. isNew : elle s'y ouvre.
  #dock(slot: Slot, side: Side, isNew: boolean): void {
    const { tabs } = this.#options
    const { view, card } = slot
    const id = card.noteId
    if (id === null) return
    slot.noteId = id
    if (!tabs.attachNote(id, side)) {
      slot.noteId = null
      return
    }
    slot.hasKeyboard = view.webContents.isFocused()
    tabs.releaseCover(view.webContents)
    const shown = tabs.getShownSideNote()
    if (shown) card.dock(shown.bounds, isNew)
    // Celle dont elle prend la place s'envole tout de suite.
    this.#sync()
  }

  // Elle redevient une carte qui flotte : à sa place d'ouverture, ou sous la
  // souris qui la tire (pointer, dans sa vue).
  #undock(slot: Slot, pointer: Point | null): void {
    const { tabs } = this.#options
    const { view, card, noteId } = slot
    if (noteId === null) return
    // Une seule carte flotte à la fois.
    this.close()
    const area = tabs.getPageArea()
    const place = placeQuickNote(area)
    if (pointer) {
      const { x, y } = view.getBounds()
      place.x = Math.round(x + pointer.x - place.width / 2)
      place.y = Math.round(y + pointer.y - QUICK_NOTE_GRIP)
    }
    slot.noteId = null
    this.#raise(slot, 'page')
    card.undock(area, place, pointer !== null)
    tabs.detachNote(noteId)
    this.#focus(slot)
  }

  #closeBeside(id: NoteId): void {
    const { tabs } = this.#options
    const slot = this.#slotOf(id)
    const hadKeyboard = slot?.view.webContents.isFocused() ?? false
    if (slot) this.#dismiss(slot)
    tabs.detachNote(id)
    if (hadKeyboard) tabs.focusActive()
  }

  // Elle n'est plus à côté d'une page : elle s'envole si on la voit.
  #dismiss(slot: Slot): void {
    slot.noteId = null
    slot.hasKeyboard = false
    if (slot.view.getVisible()) {
      this.#fly(slot)
      return
    }
    slot.card.finish()
    this.#destroy(slot)
  }

  #destroy(slot: Slot): void {
    const { window, tabs } = this.#options
    const { view, card } = slot
    this.#slots = this.#slots.filter((other) => other !== slot)
    card.suspend()
    tabs.releaseCover(view.webContents)
    window.contentView.removeChildView(view)
    view.webContents.close()
  }

  // Bord près duquel elle est tenue : la place qu'elle prendrait s'allume.
  #hint(slot: Slot, side: Side | null): void {
    if (side === slot.near) return
    const { window, tabs } = this.#options
    if (slot.near === null) this.#raise(slot, 'hint')
    slot.near = side
    getPageDrop(window)?.hintNote(side === null ? null : tabs.getNoteZone(side))
    slot.card.near(side !== null)
  }

  // Bord de la page où elle se poserait, null si elle ne le peut pas.
  #sideAt(pointer: Point | null): Side | null {
    const { tabs } = this.#options
    const side = pointer && edgeAt(pointer, tabs.getPageArea())
    return side !== null && tabs.getNoteZone(side) ? side : null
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
      if (slot.noteId !== null) slot.hasKeyboard = true
      else if (slot.card.isOpen) tabs.setCover(webContents)
    })
    webContents.on('blur', () => {
      tabs.releaseCover(webContents)
      // À côté de la page, elle ne le perd que pour cette page ; un autre
      // onglet affiché, elle le retrouvera avec le sien.
      if (slot.noteId === null) return
      setImmediate(() => {
        if (window.isDestroyed() || slot.noteId === null) return
        const isShown = tabs.getShownSideNote()?.note.id === slot.noteId
        if (isShown && tabs.getActivePage()?.isFocused()) slot.hasKeyboard = false
      })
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
      move: (bounds, docked) => {
        if (!window.isDestroyed()) view.setBounds(quickNoteView(bounds, docked))
      },
      onClose: () => {
        if (slot.noteId === null) this.close()
        else this.#closeBeside(slot.noteId)
      },
      onLanded: (note) => {
        if (note !== null && !window.isDestroyed()) tabs.showKeptNotice(note)
      },
      onHidden: () => {
        if (window.isDestroyed()) return
        view.setVisible(false)
        if (this.#floating().length > MAX_FLOATING) this.#destroy(slot)
      },
      onMouse: pass,
      onMouseThrough: () => undefined,
      openLink: (url) => {
        if (isWebUrl(url)) tabs.openFromApp(url)
        else openMailto(window, url)
      },
      side: {
        onDrag: (pointer) => {
          this.#hint(slot, this.#sideAt(pointer))
        },
        onDrop: (pointer) => {
          const side = this.#sideAt(pointer)
          this.#hint(slot, null)
          this.#raise(slot, 'page')
          if (side !== null) this.#dock(slot, side, false)
        },
        onDocked: () => {
          this.#lower(slot)
        },
        onUndock: (pointer) => {
          this.#undock(slot, pointer)
        },
        onLost: (isRemoved) => {
          const { noteId } = slot
          setImmediate(() => {
            if (window.isDestroyed() || noteId === null) return
            this.#destroy(slot)
            if (isRemoved) tabs.detachNote(noteId)
            else this.#sync()
          })
        }
      }
    })
    const slot: Slot = { view, card, noteId: null, hasKeyboard: false, near: null }
    this.#slots.push(slot)
    this.#raise(slot, 'page')
    return slot
  }

  // À côté de la page, elle ne couvre rien : c'est l'onglet qui la retrouve.
  #focus({ view, noteId }: Slot): void {
    if (noteId === null) this.#options.tabs.setCover(view.webContents)
    view.webContents.focus()
  }

  // Au-dessus de la page et sous la barre ('page') ; tenue près d'un bord,
  // devant la place qui s'y allume ('hint') ; en vol, devant tout ('all').
  #raise({ view }: Slot, above: 'page' | 'hint' | 'all'): void {
    const { window, floor } = this.#options
    const { contentView } = window
    if (above === 'all') {
      contentView.addChildView(view)
      return
    }
    const under = above === 'hint' ? (getPageDrop(window)?.webContents ?? floor) : floor
    const { children } = contentView
    const base = children.findIndex(
      (child) => child instanceof WebContentsView && child.webContents === under
    )
    // Déjà plus bas dans la liste, la vue la raccourcit en la quittant.
    const own = children.indexOf(view)
    contentView.addChildView(view, own >= 0 && own < base ? base : base + 1)
  }

  // Posée à côté de la page : au même étage qu'elle, sous tout le reste.
  #lower({ view }: Slot): void {
    this.#options.window.contentView.addChildView(view, 0)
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
