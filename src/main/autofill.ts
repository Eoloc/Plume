// Liste des comptes d'un site, côté main : elle s'affiche dans sa propre
// WebContentsView (autofill.html), petite et transparente, posée sous le champ
// identifiant ou mot de passe où l'on vient de cliquer. Comme la demande
// d'autorisation, la vue est créée et chargée dès l'ouverture de la fenêtre,
// puis simplement affichée ou masquée.
//
// La liste ne contient que les identifiants : le mot de passe d'un compte ne
// quitte le main que pour la page de son site, une fois le compte choisi
// (src/main/passwords.ts). Elle ne prend pas le clavier d'elle-même : on
// continue de taper dans le champ, et elle disparaît. ↓ dans le champ le lui
// donne. Elle disparaît aussi quand l'onglet change, que la page bouge ou
// qu'elle change d'adresse.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type AutofillRequest } from '../shared/ipc'
import {
  AUTOFILL_GAP,
  AUTOFILL_MAX_ACCOUNTS,
  AUTOFILL_MAX_WIDTH,
  AUTOFILL_MIN_WIDTH,
  AUTOFILL_PADDING,
  AUTOFILL_ROW_HEIGHT,
  AUTOFILL_SHADOW_SIZE
} from '../shared/layout'
import type { AutofillState, PasswordId } from '../shared/passwords'
import { formatSite } from '../shared/permissions'
import type { FieldRect } from '../shared/web-page'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { getPrivateSession } from './private-window'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la liste est dessinée.
const TRANSPARENT = '#00000000'

// Ce qu'il faut afficher : les comptes du site et, sur un champ de création de
// compte, un mot de passe fort.
export interface AutofillContent {
  page: Electron.WebContents
  origin: string
  // Coffre des comptes (clé du profil de la page).
  vault: string
  field: FieldRect
  accounts: { id: PasswordId; username: string }[]
  suggestion: string | null
  // La liste prend le clavier (↓ dans le champ).
  focus: boolean
}

// Liste affichée, telle que le main la retrouve au choix de l'utilisateur.
export interface ShownAutofill {
  id: number
  page: Electron.WebContents
  origin: string
  vault: string
  accountIds: PasswordId[]
  suggestion: string | null
}

export class Autofill {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly view: WebContentsView
  private isReady = false
  private shown: ShownAutofill | null = null
  // Numéro de la dernière ouverture (voir AutofillRequest).
  private openId = 0

  constructor(window: BrowserWindow, tabs: TabManager) {
    this.window = window
    this.tabs = tabs
    // Même isolation que les autres interfaces : la vue n'a accès qu'à l'API
    // du preload. Elle reste active masquée, pour s'afficher sans attendre.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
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

    // Autre onglet affiché, page déplacée (barre animée, fenêtre
    // redimensionnée) : le champ n'est plus là, la liste disparaît.
    tabs.onStateChange(() => {
      if (this.shown && !tabs.getShownPageBounds(this.shown.page)) this.hide()
    })
    tabs.onPageBoundsChange(() => {
      this.hide()
    })
    // Un clic ailleurs que dans la liste, qui avait le clavier.
    this.view.webContents.on('blur', () => {
      this.hide()
    })

    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
    })
    loadInterfacePage(this.view.webContents, 'autofill.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Affiche la liste sous le champ (au-dessus s'il n'y a pas la place en
  // dessous), à la largeur du champ, dans les limites de la page.
  show(content: AutofillContent): void {
    const page = this.tabs.getShownPageBounds(content.page)
    if (!this.isReady || !page || this.window.isDestroyed()) return
    // Le champ est en pixels CSS : la page peut être zoomée.
    const zoom = content.page.getZoomFactor()
    const field = {
      x: page.x + content.field.x * zoom,
      y: page.y + content.field.y * zoom,
      width: content.field.width * zoom,
      height: content.field.height * zoom
    }
    // Champ sorti de la page (défilé hors de vue) : rien à montrer.
    if (field.y + field.height < page.y || field.y > page.y + page.height) {
      this.hide()
      return
    }
    const isInsecure = content.origin.startsWith('http:')
    // Avertissement, comptes (au plus AUTOFILL_MAX_ACCOUNTS visibles),
    // suggestion, puis « Gérer les mots de passe ».
    const rows =
      Number(isInsecure) +
      Math.min(content.accounts.length, AUTOFILL_MAX_ACCOUNTS) +
      Number(content.suggestion !== null) +
      1
    const height = rows * AUTOFILL_ROW_HEIGHT + 2 * AUTOFILL_PADDING
    const width = Math.min(
      Math.max(field.width, AUTOFILL_MIN_WIDTH),
      AUTOFILL_MAX_WIDTH,
      page.width
    )
    const x = Math.min(Math.max(field.x, page.x), page.x + page.width - width)
    const below = field.y + field.height + AUTOFILL_GAP
    const above = field.y - AUTOFILL_GAP - height
    const y = below + height > page.y + page.height && above >= page.y ? above : below

    this.openId += 1
    this.shown = {
      id: this.openId,
      page: content.page,
      origin: content.origin,
      vault: content.vault,
      accountIds: content.accounts.map(({ id }) => id),
      suggestion: content.suggestion
    }
    this.view.setBounds({
      x: Math.round(x - AUTOFILL_SHADOW_SIZE),
      y: Math.round(y - AUTOFILL_SHADOW_SIZE),
      width: Math.round(width + 2 * AUTOFILL_SHADOW_SIZE),
      height: Math.round(height + 2 * AUTOFILL_SHADOW_SIZE)
    })
    this.view.setVisible(true)
    const autofill: AutofillState = {
      id: this.openId,
      site: formatSite(content.origin),
      isInsecure,
      accounts: content.accounts,
      suggestion: content.suggestion
    }
    this.send({ type: 'open', openId: this.openId, autofill, focus: content.focus })
    if (content.focus) this.view.webContents.focus()
  }

  // Efface la liste ; le clavier revient à la page s'il était dans la liste.
  hide(): void {
    if (!this.shown) return
    const hadKeyboard = this.view.webContents.isFocused()
    this.shown = null
    this.send({ type: 'close' })
    if (hadKeyboard) this.tabs.focusActive()
  }

  // Efface la liste si elle est affichée sous un champ de cette page.
  hideFor(page: Electron.WebContents): void {
    if (this.shown?.page === page) this.hide()
  }

  // Choix de l'utilisateur dans la liste numérotée id : la liste disparaît et
  // le main reçoit de quoi remplir le formulaire ; null si ce n'est plus la
  // liste affichée.
  take(id: number): ShownAutofill | null {
    const shown = this.shown
    if (shown?.id !== id) return null
    this.hide()
    return shown
  }

  // Échap dans la liste.
  dismiss(openId: number): void {
    if (this.shown?.id === openId) this.hide()
  }

  // La liste est effacée : on masque la vue, sauf si une autre s'y affiche déjà.
  hidden(openId: number): void {
    if (this.shown === null && openId === this.openId) this.view.setVisible(false)
  }

  private send(request: AutofillRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.view.webContents.send(IPC_CHANNELS.autofillRequest, request)
    }
  }
}

const lists = new WeakMap<Electron.BrowserWindow, Autofill>()

// Liste des comptes d'une fenêtre, null si la fenêtre n'en a pas.
export function getAutofill(window: Electron.BrowserWindow): Autofill | null {
  return lists.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerAutofill(): void {
  // Seule la vue elle-même peut dire qu'elle est fermée ou effacée.
  const fromList = (event: Electron.IpcMainEvent, openId: unknown): Autofill | null => {
    const window = windowFromEvent(event)
    const autofill = window ? getAutofill(window) : null
    return autofill && event.sender === autofill.webContents && Number.isSafeInteger(openId)
      ? autofill
      : null
  }
  ipcMain.on(IPC_CHANNELS.autofillDismiss, (event, openId: unknown) => {
    fromList(event, openId)?.dismiss(openId as number)
  })
  ipcMain.on(IPC_CHANNELS.autofillHidden, (event, openId: unknown) => {
    fromList(event, openId)?.hidden(openId as number)
  })
}

// Crée la liste des comptes d'une fenêtre, masquée. À créer avant la barre
// latérale : celle-ci passe au-dessus quand elle ressort par-dessus la page.
export function attachAutofill(window: BrowserWindow, tabs: TabManager): Autofill {
  const autofill = new Autofill(window, tabs)
  lists.set(window, autofill)
  return autofill
}
