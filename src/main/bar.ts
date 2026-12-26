// Barre de la fenêtre : contrôles de la fenêtre, navigation, adresse et onglets.
// Elle s'affiche dans sa propre WebContentsView (bar.html), transparente, sur
// le bord choisi : à gauche (par défaut, comme Arc), à droite, en haut ou en
// bas. La page web de l'onglet actif occupe le reste de la fenêtre ; c'est ce
// module qui la place, puisque sa place dépend de la barre.
//
// Masquée (Ctrl+S), la barre sort de la fenêtre et la page prend toute la
// place ; au survol du bord, elle ressort en flottant par-dessus la page.
// Une marge reste autour de la page, sauf en plein écran (F11, vidéo) barre
// masquée : la page touche alors les bords de l'écran (PLU-126). Le plein
// écran ne masque jamais la barre lui-même : seul Ctrl+S le fait.
// Toutes ces transitions sont animées ici, côté main : à chaque image, la vue
// de la barre et celle de la page sont replacées. Déplacer une vue ne
// recharge rien : les pages restent telles quelles.
//
// La largeur et l'état affiché ou masqué sont enregistrés dans bar.json, la
// position dans les réglages (settings.json) ; tous sont appliqués dès
// l'ouverture de la fenêtre.

import { ipcMain, screen, systemPreferences, WebContentsView, type BrowserWindow } from 'electron'
import { contains } from '../shared/apps-bubble'
import { IPC_CHANNELS, type FrameState } from '../shared/ipc'
import {
  BAR_SHADOW_SIZE,
  CONTENT_INSET,
  isAtBarEdge,
  isVertical,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  TOPBAR_HEIGHT,
  type Bounds,
  type TabPosition
} from '../shared/layout'
import { DUREE_MOYEN, easePose } from '../shared/motion'
import { barEdgeOrigin, centerOf, type Point } from '../shared/motion-origin'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, sendToInterfaces, windowFromEvent } from './ipc-guard'
import { getPrivateSession, isPrivateWindow } from './private-window'
import { getSettings, updateSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { DEFAULT_SPACE_COLOR } from '../shared/space-colors'
import {
  previewedProfile,
  previewedSpace,
  setColorPreview,
  type ColorPreview
} from './color-preview'
import { updateWindowBackground } from './space-color'
import { hasMica } from './window-material'
import { getProfile, getProfiles, getSpaces } from './spaces'
import type { TabManager } from './tabs'
import { updateTrafficLights } from './window-controls'

const BAR_FILE = 'bar.json'
// Fond transparent (#RRGGBBAA) : le cadre teinté de la fenêtre reste visible
// derrière la barre affichée à côté de la page.
const TRANSPARENT = '#00000000'
// Intervalle entre deux images d'une animation : 60 images par seconde.
const FRAME_MS = 1000 / 60
// Pendant qu'on tire le bord de la barre, la largeur n'est enregistrée qu'une
// fois le geste terminé.
const SAVE_DELAY_MS = 500
// Attente maximale de la mise en page de la barre avant de l'afficher malgré
// tout : après un changement de position, puis au démarrage (chargement compris).
const APPLY_TIMEOUT_MS = 300
// Un bouton cliqué n'est l'origine du panneau qui s'ouvre que si celui-ci
// s'ouvre aussitôt (la commande lancée par le clic) : au-delà, c'est une
// autre action, et le panneau sort du bord de la barre.
const TRIGGER_TTL_MS = 1000
const STARTUP_APPLY_TIMEOUT_MS = 3000

interface BarSettings {
  position: TabPosition
  width: number
  isDocked: boolean
}

// Avancement de l'apparition de la barre, de 0 (rangée) à 1 (affichée).
interface BarReveal {
  // Partie visible de la barre.
  bar: number
  // Place réservée à la barre à côté de la page : 0 quand elle est masquée,
  // ou quand elle flotte par-dessus la page.
  page: number
}

interface Reveal extends BarReveal {
  // Marge autour de la page : 0 en plein écran, barre masquée ; 1 sinon.
  margin: number
}

interface Animation {
  timer: NodeJS.Timeout
  // Termine l'animation ; isComplete est faux si une autre la remplace.
  finish: (isComplete: boolean) => void
}

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, width)))
}

// Le fichier vient du disque : une valeur absente ou invalide reprend sa valeur par défaut.
function loadBarSettings(): BarSettings {
  const data = readSettings(BAR_FILE)
  const width = data?.['width']
  const isDocked = data?.['isDocked']
  return {
    position: getSettings().tabPosition,
    width:
      typeof width === 'number' && Number.isFinite(width)
        ? clampSidebarWidth(width)
        : SIDEBAR_DEFAULT_WIDTH,
    isDocked: typeof isDocked === 'boolean' ? isDocked : true
  }
}

function interpolate(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

export class Bar {
  private readonly window: BrowserWindow
  private readonly tabs: TabManager
  private readonly view: WebContentsView
  private settings: BarSettings
  private isPeeking = false
  private reveal: Reveal
  private animation: Animation | null = null
  // Chaque action (Ctrl+S, survol, position) prend un numéro : une action en
  // plusieurs étapes s'arrête si une plus récente l'a remplacée entre-temps.
  private action = 0
  // Numéro de l'état envoyé aux interfaces, et du dernier appliqué par la barre.
  private revision = 1
  // Dernier isEdgeToEdge envoyé aux interfaces.
  private wasEdgeToEdge = false
  // Une page de Plume (paramètres, historique…) est ouverte à la place des pages.
  private isPageCovered = false
  private appliedRevision = 0
  private applyWaiters: { revision: number; resolve: () => void }[] = []
  private saveTimer: NodeJS.Timeout | null = null
  // Emplacement du bouton Apps dans la barre (en coordonnées de la barre),
  // envoyé par la barre : la bulle et les applications en sortent et y
  // rentrent (src/main/apps-bubble.ts, src/main/app-panel.ts).
  private appsButton: Bounds | null = null
  // La bulle est ouverte : la barre ressortie ne se range pas (PLU-132).
  private isAppsOpen = false
  private isHideDue = false
  private readonly moveListeners: (() => void)[] = []
  // Emplacement de l'adresse dans la barre, d'où descend la palette, et
  // dernier bouton cliqué, d'où sort le panneau qu'il ouvre (PLU-84) ; en
  // coordonnées de la barre.
  private address: Bounds | null = null
  private trigger: { bounds: Bounds; at: number } | null = null

  constructor(window: BrowserWindow, tabs: TabManager) {
    this.window = window
    this.tabs = tabs
    this.settings = loadBarSettings()
    const shown = this.settings.isDocked ? 1 : 0
    this.reveal = { bar: shown, page: shown, margin: 1 }

    // Même isolation que les autres interfaces : la barre n'a accès qu'à
    // l'API du preload. Elle reste active masquée, pour ressortir sans attendre.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false
      }
    })
    this.view.setBackgroundColor(TRANSPARENT)
    window.contentView.addChildView(this.view)
    registerInterface(window, this.view.webContents)
    this.layout(true)

    window.on('resize', () => {
      this.refresh()
    })
    // La page prévient de son plein écran après le « resize » de la fenêtre,
    // ou sans lui si la fenêtre était déjà en plein écran.
    tabs.onFullScreenChange(() => {
      this.refresh()
    })
    // Pages au bord de l'écran : la bande du cadre qui fait ressortir la
    // barre est sous elles, on suit donc la souris au-dessus d'elles.
    tabs.onEdgeToEdgePointer((point) => {
      const [width = 0, height = 0] = window.getContentSize()
      if (isAtBarEdge(this.settings.position, point, { width, height })) this.peek(true)
    })
    // Autre espace affiché, ou liste des espaces modifiée : la barre et la
    // couleur du cadre suivent.
    tabs.onSpaceChange(() => {
      updateWindowBackground(window)
      this.notify()
    })
    // Comme les pages, la vue n'est pas détruite avec la fenêtre.
    window.on('closed', () => {
      this.animation?.finish(false)
      if (this.saveTimer) this.save()
      this.view.webContents.close()
    })

    loadInterfacePage(this.view.webContents, 'bar.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // Emplacement de la vue de la barre dans la fenêtre.
  get bounds(): Electron.Rectangle {
    return this.view.getBounds()
  }

  // Plein écran (fenêtre ou vidéo), barre masquée : aucune bordure autour des
  // pages. Une vidéo met toujours la fenêtre elle-même en plein écran.
  private get isEdgeToEdge(): boolean {
    return !this.settings.isDocked && this.window.isFullScreen()
  }

  setAppsButton({ x, y, width, height }: Bounds): void {
    this.appsButton = { x, y, width, height }
    this.notifyMove()
  }

  // Emplacement du bouton Apps dans la fenêtre, là où est la barre en ce
  // moment (hors de la fenêtre si elle est masquée) ; null si la barre ne
  // l'a pas encore donné.
  getAppsButton(): Bounds | null {
    if (!this.appsButton) return null
    const { x, y } = this.view.getBounds()
    return { ...this.appsButton, x: x + this.appsButton.x, y: y + this.appsButton.y }
  }

  get position(): TabPosition {
    return this.settings.position
  }

  // La barre, ou son bouton Apps, a pu changer de place.
  onMove(listener: () => void): void {
    this.moveListeners.push(listener)
  }

  private notifyMove(): void {
    for (const listener of this.moveListeners) listener()
  }

  // La bulle des applications s'ouvre ou se ferme (PLU-132) : le bouton le
  // montre, et la barre masquée reste sortie tant qu'elle est ouverte.
  setAppsOpen(isAppsOpen: boolean): void {
    if (isAppsOpen === this.isAppsOpen) return
    this.isAppsOpen = isAppsOpen
    this.notify()
    // La souris est partie pendant ce temps : la barre se range maintenant,
    // sauf si elle est revenue dessus.
    if (isAppsOpen || !this.isHideDue) return
    this.isHideDue = false
    const cursor = screen.getCursorScreenPoint()
    const { x, y } = this.window.getContentBounds()
    if (!contains(this.view.getBounds(), { x: cursor.x - x, y: cursor.y - y })) this.peek(false)
  }

  setAddress({ x, y, width, height }: Bounds): void {
    this.address = { x, y, width, height }
  }

  // Emplacement de l'adresse dans la fenêtre, d'où descend la palette ; null
  // si la barre est masquée (ni affichée, ni ressortie) : on ne la voit pas.
  getAddress(): Bounds | null {
    if (!this.address || (!this.settings.isDocked && !this.isPeeking)) return null
    const { x, y } = this.view.getBounds()
    return { ...this.address, x: x + this.address.x, y: y + this.address.y }
  }

  setTrigger({ x, y, width, height }: Bounds): void {
    this.trigger = { bounds: { x, y, width, height }, at: Date.now() }
  }

  // Point d'où sort un panneau qui s'ouvre (PLU-84, docs/DA.md) : le
  // milieu du bouton qu'on vient de cliquer dans la barre, sinon (raccourci,
  // palette) le bord de la barre tourné vers la page. Le bouton ne sert
  // qu'une fois. En coordonnées de la fenêtre.
  takeOrigin(): Point {
    const trigger = this.trigger
    this.trigger = null
    if (trigger && Date.now() - trigger.at <= TRIGGER_TTL_MS) {
      const { x, y } = this.view.getBounds()
      const center = centerOf(trigger.bounds)
      return { x: x + center.x, y: y + center.y }
    }
    return barEdgeOrigin(this.settings.position, this.tabs.getPageArea())
  }

  getState(): FrameState {
    const isPrivate = isPrivateWindow(this.window)
    const space = this.tabs.getSpace()
    return {
      bar: { ...this.settings, isPeeking: this.isPeeking },
      profiles: isPrivate
        ? []
        : getProfiles().map((profile) => previewedProfile(this.window, profile)),
      activeProfileId: space?.profileId ?? null,
      spaces: isPrivate ? [] : getSpaces().map((other) => previewedSpace(this.window, other)),
      activeSpaceId: space?.id ?? null,
      spaceColor: space ? previewedSpace(this.window, space).color : DEFAULT_SPACE_COLOR,
      savedColors: {
        space: space?.color ?? DEFAULT_SPACE_COLOR,
        profile: (space && getProfile(space.profileId)?.color) ?? DEFAULT_SPACE_COLOR
      },
      isPrivate,
      hasMica: hasMica(this.window),
      isEdgeToEdge: this.isEdgeToEdge,
      isPageCovered: this.isPageCovered,
      isAppsOpen: this.isAppsOpen,
      revision: this.revision
    }
  }

  // Une page de Plume s'ouvre à la place des pages, ou se ferme (PLU-128).
  setPageCovered(isPageCovered: boolean): void {
    if (isPageCovered === this.isPageCovered) return
    this.isPageCovered = isPageCovered
    this.notify()
  }

  // Aperçu d'une couleur de l'espace ou du profil (PLU-108), null pour
  // l'arrêter : le cadre et les pastilles de la fenêtre suivent.
  setColorPreview(preview: ColorPreview | null): void {
    if (!setColorPreview(this.window, preview)) return
    updateWindowBackground(this.window)
    this.notify()
  }

  // Résolue quand la barre a appliqué son premier état : la fenêtre peut s'afficher.
  whenReady(): Promise<void> {
    return this.waitApplied(STARTUP_APPLY_TIMEOUT_MS)
  }

  // La barre a appliqué l'état portant ce numéro.
  applied(revision: number): void {
    this.appliedRevision = Math.max(this.appliedRevision, revision)
    const ready = this.applyWaiters.filter((waiter) => waiter.revision <= revision)
    this.applyWaiters = this.applyWaiters.filter((waiter) => waiter.revision > revision)
    for (const { resolve } of ready) resolve()
  }

  // Ctrl+S : masque la barre, ou la réaffiche à côté de la page.
  toggle(): void {
    this.action += 1
    const isDocked = !this.settings.isDocked
    this.settings.isDocked = isDocked
    this.isPeeking = false
    this.save()
    this.notify()
    // Le clavier ne reste pas sur une barre qui disparaît.
    if (!isDocked && this.view.webContents.isFocused()) this.tabs.focusActive()
    const shown = isDocked ? 1 : 0
    void this.animate({ bar: shown, page: shown })
  }

  // Barre masquée : la fait ressortir par-dessus la page, ou la range. Elle
  // ne ressort pas sur une vidéo en plein écran : seul Ctrl+S la ramène.
  peek(isPeeking: boolean): void {
    if (this.settings.isDocked || isPeeking === this.isPeeking) return
    if (isPeeking && this.tabs.isPageCovering()) return
    this.isHideDue = !isPeeking && this.isAppsOpen
    if (this.isHideDue) return
    this.action += 1
    this.isPeeking = isPeeking
    this.notify()
    if (!isPeeking && this.view.webContents.isFocused()) this.tabs.focusActive()
    void this.animate({ bar: isPeeking ? 1 : 0, page: 0 })
  }

  // Nouvelle largeur de la barre latérale, quand on tire son bord.
  resize(width: number): void {
    if (!isVertical(this.settings.position) || !this.settings.isDocked) return
    const clamped = clampSidebarWidth(width)
    if (clamped === this.settings.width) return
    this.settings.width = clamped
    this.layout(true)
    this.notify()
    this.scheduleSave()
  }

  // Déplace la barre sur un autre bord : elle sort de la fenêtre, change de
  // disposition, puis entre par le nouveau bord.
  async setPosition(position: TabPosition): Promise<void> {
    if (position === this.settings.position) return
    this.action += 1
    const action = this.action
    this.isPeeking = false
    this.notify()
    if (this.view.webContents.isFocused()) this.tabs.focusActive()
    if (!(await this.animate({ bar: 0, page: 0 }))) return

    this.settings.position = position
    updateSettings({ tabPosition: position })
    this.notify()
    this.layout(true)
    // La barre prend sa nouvelle disposition avant d'apparaître.
    await this.waitApplied(APPLY_TIMEOUT_MS)
    if (action !== this.action || !this.settings.isDocked) return
    await this.animate({ bar: 1, page: 1 })
  }

  // Anime la barre et la page jusqu'à `target`. Résolue à vrai une fois
  // l'animation terminée, à faux si une autre l'a interrompue.
  private animate(target: BarReveal): Promise<boolean> {
    this.animation?.finish(false)
    const from = { ...this.reveal }
    // Apparition, disparition et changement de position de la barre (Ctrl+S,
    // survol du bord) : durée d'un panneau, courbe des arrivées (docs/DA.md).
    // Mouvements réduits demandés par Windows : la barre change d'un coup (une
    // vue native ne peut pas apparaître en fondu).
    const duration = systemPreferences.getAnimationSettings().prefersReducedMotion ? 0 : DUREE_MOYEN
    const start = performance.now()

    return new Promise((resolve) => {
      const step = (): void => {
        const elapsed = performance.now() - start
        const progress = duration === 0 ? 1 : Math.min(1, elapsed / duration)
        const eased = easePose(progress)
        this.reveal = {
          bar: interpolate(from.bar, target.bar, eased),
          page: interpolate(from.page, target.page, eased),
          margin: interpolate(from.margin, this.isEdgeToEdge ? 0 : 1, eased)
        }
        if (progress < 1) {
          // Pendant l'animation, seule la page affichée est redimensionnée.
          this.layout(false)
          animation.timer = setTimeout(step, FRAME_MS)
        } else {
          this.layout(true)
          animation.finish(true)
        }
      }
      const animation: Animation = {
        timer: setTimeout(step, 0),
        finish: (isComplete) => {
          clearTimeout(animation.timer)
          if (this.animation === animation) this.animation = null
          resolve(isComplete)
        }
      }
      this.animation = animation
    })
  }

  // La fenêtre a changé de taille, ou elle (ou une page) entre en plein écran
  // ou en sort : tout reprend sa place d'un coup.
  private refresh(): void {
    if (this.window.isDestroyed()) return
    if (this.isEdgeToEdge !== this.wasEdgeToEdge) this.notify()
    this.layout(true)
    // Ressortie au moment où la vidéo passe en plein écran, la barre se range.
    if (this.isPeeking && this.tabs.isPageCovering()) this.peek(false)
  }

  // Place la barre et la page selon la position et l'avancement des
  // animations. isFinal : faux pendant une animation (voir TabManager.setPageBounds).
  private layout(isFinal: boolean): void {
    if (this.window.isDestroyed()) return
    const [width = 0, height = 0] = this.window.getContentSize()
    const { position, isDocked } = this.settings
    const vertical = isVertical(position)
    const thickness = vertical ? this.settings.width : TOPBAR_HEIGHT

    // La page occupe la fenêtre, moins une marge sur chaque bord et la place
    // réservée à la barre (la marge de ce côté-là en fait partie). La marge
    // n'est animée que par Ctrl+S ; le plein écran la change d'un coup.
    const { isEdgeToEdge } = this
    if (!this.animation) this.reveal.margin = isEdgeToEdge ? 0 : 1
    const inset = Math.round(CONTENT_INSET * this.reveal.margin)
    const reserved = Math.round((thickness - CONTENT_INSET) * this.reveal.page)
    const page: Bounds = {
      x: inset + (position === 'left' ? reserved : 0),
      y: inset + (position === 'top' ? reserved : 0),
      width: Math.max(0, width - 2 * inset - (vertical ? reserved : 0)),
      height: Math.max(0, height - 2 * inset - (vertical ? 0 : reserved))
    }

    // La barre est collée à son bord, et sort de la fenêtre pour disparaître.
    // Quand elle flotte au-dessus de la page, sa vue s'élargit de la place de son ombre.
    const size = thickness + (isDocked ? 0 : BAR_SHADOW_SIZE)
    const hidden = Math.round(size * (1 - this.reveal.bar))
    const bar: Record<TabPosition, Bounds> = {
      left: { x: -hidden, y: 0, width: size, height },
      right: { x: width - size + hidden, y: 0, width: size, height },
      top: { x: 0, y: -hidden, width, height: size },
      bottom: { x: 0, y: height - size + hidden, width, height: size }
    }
    // Rangée, la vue reste hors de la fenêtre sans être masquée : elle reste
    // à jour et ressort sans délai.
    this.view.setBounds(bar[position])
    // Feux tricolores de macOS : seulement quand la barre est à sa place,
    // ni en mouvement, ni flottante.
    updateTrafficLights(
      this.window,
      position,
      isDocked && this.reveal.bar === 1 && this.reveal.page === 1
    )

    // Le gestionnaire d'onglets y place les pages (deux en vue partagée) et
    // en prévient l'interface de la fenêtre, qui dessine leur carte.
    this.tabs.setPageBounds(page, isFinal, isEdgeToEdge)
    this.notifyMove()
  }

  // Envoie le nouvel état aux interfaces de la fenêtre.
  private notify(): void {
    if (this.window.isDestroyed()) return
    this.revision += 1
    this.wasEdgeToEdge = this.isEdgeToEdge
    sendToInterfaces(this.window, IPC_CHANNELS.frameStateChanged, this.getState())
  }

  // Résolue quand la barre a appliqué l'état actuel, ou au bout de `timeout` ms.
  private waitApplied(timeout: number): Promise<void> {
    const revision = this.revision
    if (this.appliedRevision >= revision) return Promise.resolve()
    return new Promise((resolve) => {
      this.applyWaiters.push({ revision, resolve })
      setTimeout(resolve, timeout)
    })
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.save()
    }, SAVE_DELAY_MS)
  }

  private save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    const { width, isDocked } = this.settings
    writeSettings(BAR_FILE, { width, isDocked })
  }
}

// Un rectangle aux coordonnées finies, de taille positive (limitée à celle
// d'un écran : c'est une icône, l'adresse ou un bouton).
const MAX_ICON_SIZE = 10000

function isBounds(data: unknown): data is Bounds {
  if (typeof data !== 'object' || data === null) return false
  const { x, y, width, height } = data as Record<string, unknown>
  const isCoordinate = (value: unknown): boolean =>
    typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_ICON_SIZE
  const isSize = (value: unknown): boolean => isCoordinate(value) && (value as number) >= 0
  return isCoordinate(x) && isCoordinate(y) && isSize(width) && isSize(height)
}

const bars = new WeakMap<Electron.BrowserWindow, Bar>()

// Barre d'une fenêtre, null si la fenêtre n'en a pas.
export function getBar(window: Electron.BrowserWindow): Bar | null {
  return bars.get(window) ?? null
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les fenêtres.
export function registerBar(): void {
  ipcMain.handle(IPC_CHANNELS.frameGetState, (event) => {
    const window = windowFromEvent(event)
    const bar = window ? getBar(window) : null
    if (!bar) throw new Error('Émetteur IPC non autorisé')
    return bar.getState()
  })

  // Seule la barre elle-même donne l'emplacement de son bouton Apps.
  ipcMain.on(IPC_CHANNELS.frameAppsButton, (event, bounds: unknown) => {
    const window = windowFromEvent(event)
    const bar = window ? getBar(window) : null
    if (bar && event.sender === bar.webContents && isBounds(bounds)) bar.setAppsButton(bounds)
  })

  // Seule la barre elle-même donne l'emplacement de son adresse et du bouton cliqué.
  ipcMain.on(IPC_CHANNELS.frameAddress, (event, bounds: unknown) => {
    const window = windowFromEvent(event)
    const bar = window ? getBar(window) : null
    if (bar && event.sender === bar.webContents && isBounds(bounds)) bar.setAddress(bounds)
  })
  ipcMain.on(IPC_CHANNELS.frameTrigger, (event, bounds: unknown) => {
    const window = windowFromEvent(event)
    const bar = window ? getBar(window) : null
    if (bar && event.sender === bar.webContents && isBounds(bounds)) bar.setTrigger(bounds)
  })

  // Seule la barre elle-même peut dire qu'elle a appliqué un état.
  ipcMain.on(IPC_CHANNELS.frameApplied, (event, revision: unknown) => {
    const window = windowFromEvent(event)
    const bar = window ? getBar(window) : null
    if (bar && event.sender === bar.webContents && Number.isSafeInteger(revision)) {
      bar.applied(revision as number)
    }
  })
}

// Crée la barre d'une fenêtre et place la page de ses onglets.
export function attachBar(window: BrowserWindow, tabs: TabManager): Bar {
  const bar = new Bar(window, tabs)
  bars.set(window, bar)
  return bar
}
