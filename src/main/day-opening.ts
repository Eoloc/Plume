// Accueil du matin (PLU-123) : à la première ouverture du jour, un ciel
// couvre la fenêtre quelques secondes, puis s'écarte sur Plume. Ce module
// décide de le jouer (src/shared/day-opening.ts), pose sa vue et la retire ;
// la scène est dessinée par src/renderer/day-opening.ts.
//
// C'est la technique du voile (docs/DA.md) : une WebContentsView transparente
// (day-opening.html), au-dessus de tout, barre et palette comprises. Elle
// n'est créée que lorsque l'accueil doit se jouer, puis détruite : le reste du
// temps, elle ne coûte ni mémoire ni démarrage.
//
// Il ne fait jamais attendre :
// - la fenêtre s'affiche sans lui s'il n'est pas prêt ; 200 ms après, on s'en
//   passe ce jour-là ;
// - dessous, les onglets se restaurent et se chargent comme d'habitude ;
// - le clavier reste à la page, ou à la palette : la vue le rend dès qu'elle
//   le reçoit. Une touche y arrive donc toujours, et termine l'accueil au
//   passage (watchShortcuts, src/main/commands.ts). Un clic ou la molette,
//   eux, tombent sur le ciel, qui se termine tout seul.
//
// Le jour et la phrase du dernier accueil sont dans day-opening.json. En
// développement, PLUME_ACCUEIL=1 le joue à chaque lancement sans rien
// enregistrer ; PLUME_ACCUEIL=aube, jour ou nuit choisit aussi l'heure.

import { app, ipcMain, WebContentsView } from 'electron'
import {
  dayKey,
  dayOpeningScene,
  DUREE_ACCUEIL,
  DUREE_ACCUEIL_SORTIE,
  isSkyMood,
  parseDayOpeningMemory,
  shouldPlayDayOpening,
  SKY_BACKDROPS,
  type DayOpeningScene,
  type SkyMood
} from '../shared/day-opening'
import { IPC_CHANNELS, type DayOpeningRequest } from '../shared/ipc'
import { DUREE_LONG_SORTIE } from '../shared/motion'
import { interfacePreferences, loadInterfacePage } from './interface-page'
import { registerInterface, sendToInterfaces, windowFromEvent } from './ipc-guard'
import { getPalette } from './palette'
import { getPrivateSession, isPrivateWindow } from './private-window'
import { getSettings } from './settings'
import { readSettings, writeSettings } from './settings-file'
import { getTabManager } from './tabs'
import { setWindowCovered } from './window-controls'

const MEMORY_FILE = 'day-opening.json'
// Couleur de fond transparente (#RRGGBBAA), au départ : le ciel s'efface sur
// la fenêtre.
const TRANSPARENT = '#00000000'
// Fenêtre affichée sans le ciel : au-delà, on s'en passe. Rejoué depuis la
// palette, il n'a personne à faire attendre.
const LATE_LIMIT_MS = 200
const REPLAY_LIMIT_MS = 3000
// Marge laissée à la scène pour annoncer sa fin avant de la retirer d'office :
// sur un ordinateur très chargé, elle prend un peu de retard.
const END_MARGIN_MS = 1500

// loading : la scène se prépare. ready : elle est dessinée, la fenêtre pas
// encore affichée. leaving : elle s'efface.
type Phase = 'loading' | 'ready' | 'playing' | 'leaving' | 'ended'

export class DayOpening {
  readonly scene: DayOpeningScene
  private readonly window: Electron.BrowserWindow
  private readonly view: WebContentsView
  private phase: Phase = 'loading'
  private isWindowShown = false
  // Enregistre le jour, une fois la fenêtre affichée ; null pour un essai.
  private readonly remember: (() => void) | null
  // À faire une fois le ciel parti (la mue de la barre, PLU-124).
  private readonly endListeners: (() => void)[] = []
  // Fin d'office : scène en retard, ou qui ne répond plus.
  private timer: NodeJS.Timeout | null = null

  constructor(
    window: Electron.BrowserWindow,
    scene: DayOpeningScene,
    remember: (() => void) | null
  ) {
    this.window = window
    this.scene = scene
    this.remember = remember
    // Même isolation que les autres interfaces : la scène n'a accès qu'à
    // l'API du preload. Son chargement ne prend pas le clavier.
    this.view = new WebContentsView({
      webPreferences: {
        ...interfacePreferences(getPrivateSession(window)),
        backgroundThrottling: false,
        focusOnNavigation: false
      }
    })
    this.view.setBackgroundColor(SKY_BACKDROPS[scene.mood])
    this.view.setVisible(false)
    this.layout()
    window.contentView.addChildView(this.view)
    setWindowCovered(window, true)
    const { webContents } = this.view
    registerInterface(window, webContents)
    window.on('resize', this.layout)
    window.on('closed', this.end)
    // Fenêtre réduite ou cachée : personne ne le regarde, il s'arrête là.
    window.on('minimize', this.end)
    window.on('hide', this.end)
    webContents.on('focus', this.releaseKeyboard)
    webContents.once('render-process-gone', this.end)
    loadInterfacePage(webContents, 'day-opening.html')
  }

  get webContents(): Electron.WebContents {
    return this.view.webContents
  }

  // La scène est dessinée : elle se joue dès que la fenêtre est affichée.
  ready(): void {
    if (this.phase !== 'loading') return
    this.phase = 'ready'
    this.view.setVisible(true)
    if (this.isWindowShown) this.play(true)
  }

  // La fenêtre vient de s'afficher : la scène commence, ou a encore un court
  // instant pour arriver.
  windowShown(limit = LATE_LIMIT_MS): void {
    this.isWindowShown = true
    // En retard, le ciel arrivera en fondu sur la fenêtre déjà affichée.
    if (this.phase === 'loading') this.view.setBackgroundColor(TRANSPARENT)
    if (this.phase === 'ready') this.play(false)
    else if (this.phase === 'loading') this.endIn(limit)
    this.remember?.()
  }

  // Termine l'accueil aussitôt (sortie de 280 ms) ; pas encore commencé, on
  // s'en passe.
  finish(): void {
    if (this.phase === 'loading' || this.phase === 'ready') {
      this.end()
      return
    }
    if (this.phase === 'ended') return
    this.send({ type: 'finish' })
    this.leaving(true)
  }

  // La scène commence à s'effacer, d'elle-même (isQuick faux) ou terminée par
  // un clic ou une touche. Les interfaces dessous se préparent : les onglets
  // de la barre arrivent en cascade, la plume de l'écran d'accueil est déjà posée.
  leaving(isQuick: boolean): void {
    if (this.phase === 'playing') {
      this.phase = 'leaving'
      this.view.setBackgroundColor(TRANSPARENT)
      sendToInterfaces(this.window, IPC_CHANNELS.dayOpeningReveal, !isQuick)
      setWindowCovered(this.window, false)
    }
    if (this.phase !== 'leaving') return
    this.endIn((isQuick ? DUREE_LONG_SORTIE : DUREE_ACCUEIL_SORTIE) + END_MARGIN_MS)
  }

  // Repasse au-dessus d'une vue posée entre-temps : la palette ouverte au
  // démarrage attend dessous. Une fois l'accueil terminé par une touche, ce
  // qu'elle ouvre passe au contraire devant le ciel qui s'efface.
  raise(): void {
    if (this.phase === 'leaving' || this.phase === 'ended') return
    this.window.contentView.addChildView(this.view)
  }

  onEnd(listener: () => void): void {
    this.endListeners.push(listener)
  }

  // Retire la vue et détruit sa page : sa mémoire est rendue.
  readonly end = (): void => {
    if (this.phase === 'ended') return
    this.phase = 'ended'
    if (this.timer) clearTimeout(this.timer)
    openings.delete(this.window)
    setWindowCovered(this.window, false)
    const { webContents } = this.view
    if (!this.window.isDestroyed()) {
      this.window.off('resize', this.layout)
      this.window.off('closed', this.end)
      this.window.off('minimize', this.end)
      this.window.off('hide', this.end)
      const hadKeyboard = !webContents.isDestroyed() && webContents.isFocused()
      this.window.contentView.removeChildView(this.view)
      if (hadKeyboard) this.releaseKeyboard()
    }
    if (!webContents.isDestroyed()) webContents.close()
    for (const listener of this.endListeners) listener()
  }

  // isLate : la fenêtre est déjà affichée, le ciel arrive en fondu.
  private play(isLate: boolean): void {
    this.phase = 'playing'
    this.send({ type: 'start', isLate })
    this.endIn(DUREE_ACCUEIL + DUREE_ACCUEIL_SORTIE + END_MARGIN_MS)
  }

  private endIn(delay: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(this.end, delay)
  }

  // Le clavier revient à la page, ou à la palette si elle est ouverte.
  private readonly releaseKeyboard = (): void => {
    setImmediate(() => {
      if (this.window.isDestroyed()) return
      getTabManager(this.window)?.focusActive()
      getPalette(this.window)?.refocus()
    })
  }

  private readonly layout = (): void => {
    if (this.window.isDestroyed()) return
    const [width = 0, height = 0] = this.window.getContentSize()
    this.view.setBounds({ x: 0, y: 0, width, height })
  }

  private send(request: DayOpeningRequest): void {
    const { webContents } = this.view
    if (!webContents.isDestroyed()) webContents.send(IPC_CHANNELS.dayOpeningRequest, request)
  }
}

const openings = new WeakMap<Electron.BrowserWindow, DayOpening>()

// Accueil en cours dans une fenêtre, null le reste du temps.
export function getDayOpening(window: Electron.BrowserWindow): DayOpening | null {
  return openings.get(window) ?? null
}

// Heure de chaque ambiance, pour l'essayer (PLUME_ACCUEIL).
const TRIAL_HOURS: Readonly<Record<SkyMood, number>> = { aube: 8, jour: 14, nuit: 21 }

// Dernière phrase montrée depuis le lancement : le rejouer en change.
let lastPhrase: string | null = null

function createDayOpening(
  window: Electron.BrowserWindow,
  now: Date,
  avoided: string | null,
  isRemembered: boolean
): DayOpening {
  const forced = forcedValue()
  const scene = dayOpeningScene(
    isSkyMood(forced) ? TRIAL_HOURS[forced] : now.getHours(),
    getSettings().firstName,
    avoided,
    Math.random()
  )
  lastPhrase = scene.phrase
  const remember = (): void => {
    writeSettings(MEMORY_FILE, { day: dayKey(now), phrase: scene.phrase })
  }
  const opening = new DayOpening(window, scene, isRemembered ? remember : null)
  openings.set(window, opening)
  return opening
}

function forcedValue(): string | null {
  return app.isPackaged ? null : process.env['PLUME_ACCUEIL'] || null
}

// À la création d'une fenêtre, une fois toutes ses vues posées : crée le ciel
// si l'accueil doit se jouer, sinon null.
export function attachDayOpening(
  window: Electron.BrowserWindow,
  launch: { isFirstWindow: boolean; hasLaunchUrls: boolean; isUpdateRestart: boolean }
): DayOpening | null {
  const now = new Date()
  const memory = parseDayOpeningMemory(readSettings(MEMORY_FILE), now)
  const isForced = forcedValue() !== null
  const isPlayed = shouldPlayDayOpening({
    ...launch,
    now,
    lastDay: isForced ? null : memory.day,
    isEnabled: isForced || getSettings().dayOpening,
    isPrivate: isPrivateWindow(window)
  })
  if (!isPlayed) return null
  return createDayOpening(window, now, memory.phrase, !isForced)
}

// Commande « Rejouer l'accueil du matin » : sans rien enregistrer, jamais en
// navigation privée. onCreate branche les raccourcis sur sa vue.
export function replayDayOpening(
  window: Electron.BrowserWindow,
  onCreate: (webContents: Electron.WebContents) => void
): void {
  if (isPrivateWindow(window) || getDayOpening(window)) return
  const opening = createDayOpening(window, new Date(), lastPhrase, false)
  onCreate(opening.webContents)
  opening.windowShown(REPLAY_LIMIT_MS)
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes les
// fenêtres. Seule la scène elle-même peut dire où elle en est.
export function registerDayOpening(): void {
  const fromScene = (
    event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent
  ): DayOpening | null => {
    const window = windowFromEvent(event)
    const opening = window ? getDayOpening(window) : null
    return opening && event.sender === opening.webContents ? opening : null
  }
  ipcMain.handle(IPC_CHANNELS.dayOpeningGetScene, (event) => {
    const opening = fromScene(event)
    if (!opening) throw new Error('Émetteur IPC non autorisé')
    return opening.scene
  })
  ipcMain.on(IPC_CHANNELS.dayOpeningReady, (event) => {
    fromScene(event)?.ready()
  })
  ipcMain.on(IPC_CHANNELS.dayOpeningLeaving, (event, isQuick: unknown) => {
    fromScene(event)?.leaving(isQuick === true)
  })
  ipcMain.on(IPC_CHANNELS.dayOpeningDone, (event) => {
    fromScene(event)?.end()
  })
}
