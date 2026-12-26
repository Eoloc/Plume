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
  isQuickNotePoint,
  isQuickNoteText,
  quickNoteHome,
  type QuickNoteOrigin,
  type QuickNoteRequest,
  type QuickNoteText
} from '../../shared/quick-note'
import { loadInterfacePage } from '../interface-page'
import { windowFromEvent } from '../ipc-guard'
import { startJot, type Jot } from '../notes'

export interface QuickCardHost {
  // Place de la carte, sans son ombre.
  move: (card: Bounds) => void
  // Échap, la croix ou « Fermer ».
  onClose: () => void
  // Refermée et arrivée : la note gardée, null si elle était vide.
  onLanded: (note: NoteId | null) => void
  // Il n'en reste rien à l'écran.
  onHidden: () => void
  onMouse: (mouse: PassedMouse) => void
  onMouseThrough: (isThrough: boolean) => void
  openLink: (url: string) => void
}

export interface QuickCardOpening {
  area: Bounds
  card: Bounds
  origin: QuickNoteOrigin
  passage: string
  keys: string
  isAlone: boolean
}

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
  #size = { width: 0, height: 0 }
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
      this.finish()
      if (page.isDestroyed()) return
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

  // Déplacement depuis sa place d'ouverture : elle suit ainsi le coin de la page.
  get offset(): Point {
    const home = quickNoteHome(this.#area)
    return { x: this.#rest.x - home.x, y: this.#rest.y - home.y }
  }

  open({ area, card, origin, passage, keys, isAlone }: QuickCardOpening): void {
    this.finish()
    this.#state = 'open'
    this.#openId += 1
    this.#kept = null
    this.#hasLanded = false
    this.#settle(area, card)
    this.#jot = startJot()
    this.#host.move(card)
    const openId = this.#openId
    this.#send({ type: 'open', openId, area, card, origin, passage, keys, isAlone })
  }

  add(passage: string): void {
    if (this.isOpen) this.#send({ type: 'add', passage })
  }

  // La page a changé de taille ou de place.
  place(area: Bounds, card: Bounds): void {
    if (!this.isOpen) return
    this.#settle(area, card)
    this.#host.move(card)
    this.#send({ type: 'place', area, card })
  }

  close(goal: Point | null): void {
    if (!this.isOpen) return
    this.#state = 'leaving'
    this.#send({ type: 'close', goal })
  }

  // Tout de suite et sans animation : la fenêtre se ferme, la page a planté,
  // ou la carte sert à nouveau avant la fin de son vol.
  finish(): void {
    this.#keep()
    this.#land()
    this.#state = 'idle'
    this.#waiting = []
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

  moved(at: Point, rest: Point): void {
    if (this.#state === 'idle') return
    if (this.isOpen) this.#rest = rest
    this.#host.move({ ...at, ...this.#size })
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

  #settle(area: Bounds, { x, y, width, height }: Bounds): void {
    this.#area = area
    this.#rest = { x, y }
    this.#size = { width, height }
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
    if (isQuickNotePoint(at) && isQuickNotePoint(rest)) card.moved(at, rest)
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
