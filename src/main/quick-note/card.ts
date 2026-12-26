// Une carte de la note rapide (PLU-133), côté main : ce qui est ouvert, ce qui
// y est écrit, où elle est. Qu'elle soit dans une vue de Plume (window-notes.ts)
// ou dans sa propre fenêtre (alone.ts), c'est la même page et les mêmes
// messages.
//
// Le texte arrive ici à chaque frappe et part aussitôt vers son fichier
// (src/main/notes) : une page qui plante ou une fenêtre fermée ne perd rien.

import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc'
import type { Bounds } from '../../shared/layout'
import type { Point } from '../../shared/motion-origin'
import { isNoteLink } from '../../shared/notes-inline'
import type { NoteId } from '../../shared/notes'
import { isPassedMouse, type PassedMouse } from '../../shared/pass-mouse'
import {
  isQuickNoteBox,
  isQuickNotePoint,
  isQuickNoteText,
  quickNoteHome,
  type QuickNoteBox,
  type QuickNoteOrigin,
  type QuickNoteRequest,
  type QuickNoteText
} from '../../shared/quick-note'
import { loadInterfacePage } from '../interface-page'
import { windowFromEvent } from '../ipc-guard'
import { startJot, type Jot } from '../notes'

export interface QuickCardHost {
  // Place de la carte, sans son ombre. docked : de 0 (elle flotte) à 1.
  move: (card: Bounds, docked: number) => void
  // Échap, la croix ou « Fermer ».
  onClose: () => void
  // Refermée et arrivée : la note gardée, null si elle était vide.
  onLanded: (note: NoteId | null) => void
  // Il n'en reste rien à l'écran.
  onHidden: () => void
  onMouse: (mouse: PassedMouse) => void
  onMouseThrough: (isThrough: boolean) => void
  openLink: (url: string) => void
  // Seulement dans une fenêtre de Plume, à côté de la page (PLU-134).
  side?: QuickCardSide
}

export interface QuickCardSide {
  // Tenue par son ciel : la souris est là, dans la fenêtre.
  onDrag: (pointer: Point) => void
  // Lâchée là ; null : geste interrompu.
  onDrop: (pointer: Point | null) => void
  // Arrivée à sa place à côté de la page.
  onDocked: () => void
  // « Détacher » (null), ou tirée par son ciel (la souris, dans sa vue).
  onUndock: (pointer: Point | null) => void
  // Posée à côté de la page, elle ne peut plus rester : sa note vient d'être
  // supprimée dans Notes (isRemoved), ou sa page a planté.
  onLost: (isRemoved: boolean) => void
}

export interface QuickCardOpening {
  area: Bounds
  card: Bounds
  origin: QuickNoteOrigin
  passage: string
  keys: string
  isAlone: boolean
  // Note à reprendre, déjà posée à côté de la page (dans card).
  docked?: NoteId
}

const same = (a: Bounds, b: Bounds): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

const cards = new WeakMap<Electron.WebContents, QuickCard>()

export class QuickCard {
  readonly #page: Electron.WebContents
  readonly #host: QuickCardHost
  #state: 'idle' | 'open' | 'leaving' = 'idle'
  #isReady = false
  #openId = 0
  // Page (ou écran) où elle est, et là où elle se pose.
  #area: Bounds = { x: 0, y: 0, width: 0, height: 0 }
  #rest: Point = { x: 0, y: 0 }
  // Sa place à côté de la page, null si elle flotte.
  #dock: Bounds | null = null
  // Elle y va : c'est la page qui la déplace, image par image.
  #isDocking = false
  #jot: Jot | null = null
  // Note gardée, annoncée à son arrivée.
  #kept: NoteId | null = null
  #hasLanded = true
  // Ce qui attend que la page soit chargée.
  #waiting: QuickNoteRequest[] = []

  constructor(page: Electron.WebContents, host: QuickCardHost) {
    this.#page = page
    this.#host = host
    cards.set(page, this)
    page.on('render-process-gone', () => {
      this.#isReady = false
      const wasDocked = this.#dock !== null && this.isOpen
      if (wasDocked) this.suspend()
      else this.finish()
      if (page.isDestroyed()) return
      if (wasDocked) {
        this.#host.side?.onLost(false)
        return
      }
      this.#host.onHidden()
      loadInterfacePage(page, 'quick-note.html')
    })
    loadInterfacePage(page, 'quick-note.html')
  }

  get isOpen(): boolean {
    return this.#state === 'open'
  }

  get isIdle(): boolean {
    return this.#state === 'idle'
  }

  get noteId(): NoteId | null {
    return this.#jot?.id ?? null
  }

  // Déplacement depuis sa place d'ouverture : elle suit ainsi le coin de la page.
  get offset(): Point {
    const home = quickNoteHome(this.#area)
    return { x: this.#rest.x - home.x, y: this.#rest.y - home.y }
  }

  open({ area, card, origin, passage, keys, isAlone, docked }: QuickCardOpening): void {
    this.finish()
    const isDocked = docked !== undefined
    this.#state = 'open'
    this.#openId += 1
    this.#kept = null
    this.#hasLanded = false
    this.#settle(area, card)
    this.#dock = isDocked ? card : null
    this.#jot = startJot({
      ...(isDocked && { id: docked }),
      onText: (text) => {
        this.#send({ type: 'text', text })
      },
      onRemoved: () => {
        if (this.#dock) this.#host.side?.onLost(true)
      }
    })
    this.#host.move(card, isDocked ? 1 : 0)
    this.#send({
      type: 'open',
      openId: this.#openId,
      area,
      card,
      origin,
      passage,
      keys,
      isAlone,
      isDocked,
      text: isDocked ? (this.#jot?.text ?? null) : null
    })
  }

  add(passage: string): void {
    if (this.isOpen) this.#send({ type: 'add', passage })
  }

  // La page a changé de taille ou de place.
  place(area: Bounds, card: Bounds): void {
    if (!this.isOpen || same(area, this.#area)) return
    this.#settle(area, card)
    this.#host.move(card, 0)
    this.#send({ type: 'place', area, card })
  }

  // Elle grandit jusqu'à sa place à côté de la page. isNew : elle s'ouvre là.
  dock(to: Bounds, isNew: boolean): void {
    if (!this.isOpen) return
    this.#dock = to
    this.#isDocking = true
    this.#send({ type: 'dock', to, isNew })
  }

  // Sa place à côté de la page a changé : la suit directement.
  placeDocked(to: Bounds): void {
    if (!this.isOpen || !this.#dock || (this.#isDocking && same(to, this.#dock))) return
    this.#dock = to
    if (this.#isDocking) this.#send({ type: 'settle' })
    this.#isDocking = false
    this.#host.move(to, 1)
  }

  docked(openId: number): void {
    if (openId !== this.#openId || !this.isOpen || !this.#dock || !this.#isDocking) return
    this.#isDocking = false
    this.#host.move(this.#dock, 1)
    this.#host.side?.onDocked()
  }

  // Elle redevient une carte qui flotte. isHeld : elle suit la souris.
  undock(area: Bounds, card: Bounds, isHeld: boolean): void {
    const from = this.#dock
    if (!this.isOpen || !from) return
    this.#dock = null
    this.#isDocking = false
    this.#settle(area, card)
    this.#send({ type: 'undock', area, card, from, isHeld })
  }

  near(isNear: boolean): void {
    if (this.isOpen) this.#send({ type: 'near', isNear })
  }

  close(goal: Point | null): void {
    if (!this.isOpen) return
    this.#state = 'leaving'
    this.#send({ type: 'close', goal, from: this.#dock })
    this.#dock = null
    this.#isDocking = false
  }

  // Tout de suite et sans animation : la fenêtre se ferme, la page a planté,
  // ou la carte sert à nouveau avant la fin de son vol.
  finish(): void {
    this.#keep()
    this.#land()
    this.#state = 'idle'
    this.#dock = null
    this.#isDocking = false
    this.#waiting = []
  }

  // La note reste celle de son onglet, qui n'est plus affiché : rien à
  // annoncer, la carte se libère.
  suspend(): void {
    this.#hasLanded = true
    this.finish()
  }

  ready(): void {
    this.#isReady = true
    for (const request of this.#waiting.splice(0)) this.#send(request)
  }

  draft({ openId, title, body }: QuickNoteText): void {
    if (openId === this.#openId) this.#jot?.write(title, body)
  }

  closing(text: QuickNoteText): void {
    if (text.openId !== this.#openId || this.#state !== 'leaving') return
    this.draft(text)
    this.#keep()
  }

  moved({ docked, ...card }: QuickNoteBox, rest: Point): void {
    // Posée à côté de la page, c'est le main qui la place.
    if (this.#state === 'idle' || (this.#dock && !this.#isDocking)) return
    if (this.isOpen && !this.#dock) this.#rest = rest
    this.#host.move(card, docked)
  }

  onDrag(pointer: Point): void {
    if (this.isOpen && !this.#dock) this.#host.side?.onDrag(pointer)
  }

  onDrop(pointer: Point | null): void {
    if (this.isOpen && !this.#dock) this.#host.side?.onDrop(pointer)
  }

  onUndock(pointer: Point | null): void {
    if (this.isOpen && this.#dock) this.#host.side?.onUndock(pointer)
  }

  landed(openId: number): void {
    if (openId === this.#openId && this.#state === 'leaving') this.#land()
  }

  hidden(openId: number): void {
    if (openId !== this.#openId || this.#state !== 'leaving') return
    this.#land()
    this.#state = 'idle'
    this.#host.onHidden()
  }

  onClose(): void {
    if (this.isOpen) this.#host.onClose()
  }

  onMouse(mouse: PassedMouse): void {
    this.#host.onMouse(mouse)
  }

  onMouseThrough(isThrough: boolean): void {
    if (this.isOpen) this.#host.onMouseThrough(isThrough)
  }

  openLink(url: string): void {
    this.#host.openLink(url)
  }

  #settle(area: Bounds, { x, y }: Bounds): void {
    this.#area = area
    this.#rest = { x, y }
  }

  #keep(): void {
    if (!this.#jot) return
    this.#kept = this.#jot.finish()
    this.#jot = null
  }

  #land(): void {
    if (this.#hasLanded) return
    this.#hasLanded = true
    this.#host.onLanded(this.#kept)
  }

  #send(request: QuickNoteRequest): void {
    if (this.#page.isDestroyed()) return
    if (this.#isReady) this.#page.send(IPC_CHANNELS.quickNoteRequest, request)
    else this.#waiting.push(request)
  }
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les
// cartes. Seule la page d'une carte peut parler d'elle.
export function registerQuickCards(): void {
  const listen = (channel: string, run: (card: QuickCard, ...args: unknown[]) => void): void => {
    ipcMain.on(channel, (event, ...args: unknown[]) => {
      const card = windowFromEvent(event) ? cards.get(event.sender) : undefined
      if (card) run(card, ...args)
    })
  }
  listen(IPC_CHANNELS.quickNoteReady, (card) => {
    card.ready()
  })
  listen(IPC_CHANNELS.quickNoteDraft, (card, text) => {
    if (isQuickNoteText(text)) card.draft(text)
  })
  listen(IPC_CHANNELS.quickNoteClose, (card) => {
    card.onClose()
  })
  listen(IPC_CHANNELS.quickNoteClosing, (card, text) => {
    if (isQuickNoteText(text)) card.closing(text)
  })
  listen(IPC_CHANNELS.quickNoteMove, (card, at, rest) => {
    if (isQuickNoteBox(at) && isQuickNotePoint(rest)) card.moved(at, rest)
  })
  listen(IPC_CHANNELS.quickNoteDrag, (card, pointer) => {
    if (isQuickNotePoint(pointer)) card.onDrag(pointer)
  })
  listen(IPC_CHANNELS.quickNoteDrop, (card, pointer) => {
    if (pointer === null || isQuickNotePoint(pointer)) card.onDrop(pointer)
  })
  listen(IPC_CHANNELS.quickNoteDocked, (card, openId) => {
    if (Number.isSafeInteger(openId)) card.docked(openId as number)
  })
  listen(IPC_CHANNELS.quickNoteUndock, (card, pointer) => {
    if (pointer === null || isQuickNotePoint(pointer)) card.onUndock(pointer)
  })
  listen(IPC_CHANNELS.quickNoteLanded, (card, openId) => {
    if (Number.isSafeInteger(openId)) card.landed(openId as number)
  })
  listen(IPC_CHANNELS.quickNoteHidden, (card, openId) => {
    if (Number.isSafeInteger(openId)) card.hidden(openId as number)
  })
  listen(IPC_CHANNELS.quickNoteMouse, (card, mouse) => {
    if (isPassedMouse(mouse)) card.onMouse(mouse)
  })
  listen(IPC_CHANNELS.quickNoteMouseThrough, (card, isThrough) => {
    if (typeof isThrough === 'boolean') card.onMouseThrough(isThrough)
  })
  listen(IPC_CHANNELS.quickNoteOpenLink, (card, url) => {
    if (typeof url === 'string' && isNoteLink(url)) card.openLink(url)
  })
}
