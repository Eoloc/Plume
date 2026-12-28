// Taille, position et état agrandi de la fenêtre, retrouvés d'un lancement à
// l'autre (window-state.json, dans le dossier de données de Plume). Toujours
// actif, indépendamment du réglage « Restaurer la session ».
//
// Ce fichier est celui de la dernière fenêtre normale utilisée : il sert quand
// la session n'a pas la place de la fenêtre à ouvrir. Avec plusieurs fenêtres
// (PLU-137), chacune a aussi la sienne dans la session (savedStateOf,
// src/main/session-store.ts). Une fenêtre privée n'écrit rien, et une nouvelle
// fenêtre s'ouvre décalée par rapport à celle déjà ouverte. Le calcul de
// l'emplacement selon les écrans branchés est dans window-bounds.ts.
//
// Le fichier est réécrit peu après chaque déplacement, redimensionnement,
// agrandissement ou restauration, et une dernière fois à la fermeture : un
// plantage ou un arrêt brutal de Windows ne perd au plus que la dernière seconde.

import { screen, type BrowserWindow } from 'electron'
import {
  cascadePlacement,
  parseWindowState,
  restorePlacement,
  serializeWindowState,
  tornWindowBounds,
  type DisplayArea,
  type Offset,
  type Rect,
  type SavedWindowState,
  type WindowPlacement
} from './window-bounds'
import { readSettings, writeSettings } from './settings-file'
import { lastNormalWindow } from './windows'

const WINDOW_STATE_FILE = 'window-state.json'
// Délai entre un changement et son enregistrement : un déplacement à la
// souris déclenche des dizaines d'événements, enregistrés en une seule écriture.
const SAVE_DELAY_MS = 1000

function currentDisplays(): DisplayArea[] {
  const primaryId = screen.getPrimaryDisplay().id
  return screen
    .getAllDisplays()
    .map(({ id, workArea }) => ({ id, workArea, isPrimary: id === primaryId }))
}

// Emplacement d'une fenêtre à son ouverture : celui de la session (state),
// sinon celui de la dernière fermeture, ajusté aux écrans branchés maintenant (1200 × 800 au
// centre de l'écran principal au premier lancement).
export function savedWindowPlacement(state: SavedWindowState | null = null): WindowPlacement {
  return restorePlacement(
    state ?? parseWindowState(readSettings(WINDOW_STATE_FILE)),
    currentDisplays()
  )
}

// Bornes de la fenêtre d'un onglet lâché hors de Plume (PLU-137), sous la
// souris, sur l'écran où elle est. grab : où l'onglet a été saisi dans sa fenêtre.
export function tornPlacement(
  from: Electron.BrowserWindow,
  grab: Offset,
  cursor: Electron.Point
): Rect {
  const { workArea } = screen.getDisplayNearestPoint(cursor)
  return tornWindowBounds(cursor, grab, from.getNormalBounds(), workArea)
}

// Emplacement d'une fenêtre ouverte alors qu'une autre l'est déjà : même
// taille et même état que celle-ci, décalée en diagonale.
export function cascadeWindowPlacement(from: Electron.BrowserWindow): WindowPlacement {
  const placement = { bounds: from.getNormalBounds(), isMaximized: from.isMaximized() }
  return cascadePlacement(placement, currentDisplays())
}

// État de la fenêtre à enregistrer, null si elle est réduite ou en plein
// écran : on garde alors celui d'avant, pour qu'elle ne se rouvre ni réduite
// ni en plein écran. getNormalBounds donne les bornes de la fenêtre non
// agrandie, celles où la ramène le bouton Restaurer ; l'écran est celui où
// elle est affichée (agrandie, c'est celui qu'elle occupe).
function readWindowState(window: BrowserWindow): SavedWindowState | null {
  if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return null
  const { id, workArea } = screen.getDisplayMatching(window.getBounds())
  return {
    bounds: window.getNormalBounds(),
    isMaximized: window.isMaximized(),
    display: { id, workArea }
  }
}

// Dernier état connu de chaque fenêtre suivie, hors réduction et plein écran.
const states = new WeakMap<Electron.BrowserWindow, SavedWindowState>()

// Place d'une fenêtre à enregistrer avec la session, null si on ne l'a pas suivie.
export function savedStateOf(window: Electron.BrowserWindow): SavedWindowState | null {
  return states.get(window) ?? null
}

// Suit la place d'une fenêtre normale. onChange : elle a changé, la session
// est à enregistrer.
export function watchWindowPlacement(window: BrowserWindow, onChange: () => void): void {
  let timer: NodeJS.Timeout | null = null
  // La fenêtre a sa taille et sa position d'ouverture tant qu'aucun événement
  // n'est arrivé.
  const read = (): void => {
    const state = readWindowState(window)
    if (state) states.set(window, state)
  }
  read()
  // Contenu du dernier enregistrement : rien n'est réécrit s'il n'a pas changé.
  let lastSaved: string | null = null

  const save = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    read()
    const state = states.get(window)
    // Une autre fenêtre a servi depuis : c'est la sienne qui compte.
    const last = lastNormalWindow()
    if (!state || (last !== null && last !== window)) return
    const data = serializeWindowState(state)
    const content = JSON.stringify(data)
    if (content === lastSaved) return
    writeSettings(WINDOW_STATE_FILE, data)
    lastSaved = content
  }

  // L'état est relevé au moment de l'événement : si la fenêtre est réduite ou
  // passe en plein écran juste après, c'est celui d'avant qui est enregistré.
  const changed = (): void => {
    read()
    timer ??= setTimeout(save, SAVE_DELAY_MS)
    onChange()
  }
  window.on('move', changed)
  window.on('resize', changed)
  window.on('maximize', changed)
  window.on('unmaximize', changed)
  window.on('restore', changed)
  window.on('leave-full-screen', changed)
  // « close » arrive avant la destruction de la fenêtre : son état se lit encore.
  window.on('close', save)
  window.on('closed', () => {
    if (timer) clearTimeout(timer)
  })
}
