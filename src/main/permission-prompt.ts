// Demande d'autorisation d'un site, côté main. Elle s'affiche dans sa propre
// WebContentsView (permission.html), petite et transparente, posée en haut à
// gauche de la page : elle flotte au-dessus sans la décaler. Comme la barre de
// recherche, la vue est créée et chargée dès l'ouverture de la fenêtre, puis
// simplement affichée ou masquée.
//
// Les demandes en attente sont gardées par page (src/main/permissions.ts) :
// la vue montre celle de l'onglet affiché et suit les changements d'onglet.
// Elle ne prend pas le clavier : une touche frappée dans la page au moment où
// la demande apparaît ne peut pas y répondre par erreur.
//
// La même vue affiche l'invite « Enregistrer le mot de passe ? » qui suit une
// connexion (src/main/passwords.ts), une fois les demandes d'autorisation de
// la page traitées : une seule carte à la fois, au même endroit.

import { ipcMain, WebContentsView, type BrowserWindow } from 'electron'
import { IPC_CHANNELS, type PermissionPromptRequest } from '../shared/ipc'
import {
  PERMISSION_PROMPT_GAP,
  PERMISSION_PROMPT_HEIGHT,
  PERMISSION_PROMPT_SHADOW_SIZE,
  PERMISSION_PROMPT_WIDTH,
  type Bounds
} from '../shared/layout'
import type { PasswordPromptAnswer } from '../shared/passwords'
import type { PermissionAnswer, PermissionRequestId } from '../shared/permissions'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, windowFromEvent } from './ipc-guard'
import { answerPasswordPrompt, onPasswordPromptChange, pendingPasswordPrompt } from './passwords'
import { getPrivateSession } from './private-window'
import { answerPermissionRequest, onPendingChange, pendingPrompt } from './permissions'
import type { TabManager } from './tabs'

// Couleur de fond transparente (#RRGGBBAA) : seule la demande est dessinée.
const TRANSPARENT = '#00000000'

export class PermissionPrompt {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly view: WebContentsView
  private isReady = false
  // Demande (permission) ou invite d'un mot de passe (password) affichée,
  // null quand la vue est vide.
  private shown: {
    page: Electron.WebContents
    type: 'permission' | 'password'
    id: number
  } | null = null
  // Numéro de la dernière ouverture (voir PermissionPromptRequest).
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

    // La demande reste accrochée au coin de la page, même pendant les
    // animations de la barre latérale.
    tabs.onPageBoundsChange((bounds) => {
      this.layout(bounds)
    })
    // Changement d'onglet : la demande suit l'onglet affiché, sans animation.
    tabs.onStateChange(() => {
      this.sync(false)
    })
    // Nouvelle demande, demande traitée : apparition ou disparition animée.
    onPendingChange(() => {
      if (!this.window.isDestroyed()) this.sync(true)
    })
    onPasswordPromptChange(() => {
      if (!this.window.isDestroyed()) this.sync(true)
    })

    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.view.webContents.close()
    })

    this.view.webContents.once('did-finish-load', () => {
      this.isReady = true
      // Demande arrivée avant la fin du chargement (au démarrage).
      this.shown = null
      this.sync(true)
    })
    loadInterfacePage(this.view.webContents, 'permission.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Réponse de l'utilisateur à la demande affichée. Si le clic lui avait
  // donné le clavier, il retourne à la page.
  answer(id: PermissionRequestId, answer: PermissionAnswer): void {
    if (this.shown?.type !== 'permission' || this.shown.id !== id) return
    const hadKeyboard = this.view.webContents.isFocused()
    answerPermissionRequest(this.shown.page, id, answer)
    if (hadKeyboard) this.tabs.focusActive()
  }

  // Réponse à l'invite d'un mot de passe affichée.
  answerPassword(id: number, answer: PasswordPromptAnswer): void {
    if (this.shown?.type !== 'password' || this.shown.id !== id) return
    const hadKeyboard = this.view.webContents.isFocused()
    answerPasswordPrompt(this.shown.page, id, answer)
    if (hadKeyboard) this.tabs.focusActive()
  }

  // La demande est effacée : on masque la vue, sauf si une autre s'y affiche
  // déjà.
  hidden(openId: number): void {
    if (this.shown === null && openId === this.openId) this.view.setVisible(false)
  }

  // Affiche la demande en attente de l'onglet actif s'il en a une, sinon son
  // invite d'un mot de passe, et efface la vue s'il n'a ni l'une ni l'autre.
  private sync(animate: boolean): void {
    const tab = this.tabs.getActiveTab()
    const page = tab?.hasPage ? tab.view.webContents : null
    const prompt = page ? pendingPrompt(page) : null
    const passwordPrompt = page && !prompt ? pendingPasswordPrompt(page) : null
    if (page && prompt) {
      if (this.shown?.type === 'permission' && prompt.id === this.shown.id) return
      this.shown = { page, type: 'permission', id: prompt.id }
      this.openId += 1
      this.view.setVisible(true)
      this.send({ type: 'open', openId: this.openId, prompt, animate })
    } else if (page && passwordPrompt) {
      if (this.shown?.type === 'password' && passwordPrompt.id === this.shown.id) return
      this.shown = { page, type: 'password', id: passwordPrompt.id }
      this.openId += 1
      this.view.setVisible(true)
      this.send({ type: 'openPassword', openId: this.openId, prompt: passwordPrompt, animate })
    } else if (this.shown) {
      const hadKeyboard = this.view.webContents.isFocused()
      this.shown = null
      this.send({ type: 'close', animate })
      if (hadKeyboard) this.tabs.focusActive()
    }
  }

  // En haut à gauche de la page ; la vue s'étend à droite et en bas pour
  // laisser la place à l'ombre de la demande.
  private layout(page: Bounds): void {
    const width = Math.min(
      PERMISSION_PROMPT_GAP + PERMISSION_PROMPT_WIDTH + PERMISSION_PROMPT_SHADOW_SIZE,
      page.width
    )
    const height = Math.min(
      PERMISSION_PROMPT_GAP + PERMISSION_PROMPT_HEIGHT + PERMISSION_PROMPT_SHADOW_SIZE,
      page.height
    )
    this.view.setBounds({ x: page.x, y: page.y, width, height })
  }

  private send(request: PermissionPromptRequest): void {
    if (this.isReady && !this.window.isDestroyed()) {
      this.view.webContents.send(IPC_CHANNELS.permissionPromptRequest, request)
    }
  }
}

const prompts = new WeakMap<Electron.BrowserWindow, PermissionPrompt>()

// Demande d'autorisation d'une fenêtre, null si la fenêtre n'en a pas.
export function getPermissionPrompt(window: Electron.BrowserWindow): PermissionPrompt | null {
  return prompts.get(window) ?? null
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les fenêtres.
export function registerPermissionPrompt(): void {
  ipcMain.on(IPC_CHANNELS.permissionPromptHidden, (event, openId: unknown) => {
    const window = windowFromEvent(event)
    const prompt = window ? getPermissionPrompt(window) : null
    // Seule la vue elle-même peut dire qu'elle est effacée.
    if (prompt && event.sender === prompt.webContents && Number.isSafeInteger(openId)) {
      prompt.hidden(openId as number)
    }
  })
}

// Crée la vue des demandes d'autorisation d'une fenêtre, masquée. À créer
// avant la barre latérale : celle-ci passe au-dessus quand elle ressort
// par-dessus la page.
export function attachPermissionPrompt(window: BrowserWindow, tabs: TabManager): PermissionPrompt {
  const prompt = new PermissionPrompt(window, tabs)
  prompts.set(window, prompt)
  return prompt
}
