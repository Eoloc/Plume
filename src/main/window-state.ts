// Taille, position et état agrandi de la fenêtre, retrouvés d'un lancement à
// l'autre (window-state.json, dans le dossier de données de Plume). Toujours
// actif, indépendamment du réglage « Restaurer la session ».
//
// Seule la fenêtre normale principale enregistre son état ; une fenêtre
// privée n'écrit rien, et une nouvelle fenêtre s'ouvre décalée par rapport à
// celle déjà ouverte. Le calcul de l'emplacement selon les écrans branchés
// est dans window-bounds.ts.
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
  type DisplayArea,
  type SavedWindowState,
  type WindowPlacement
} from './window-bounds'
import { readSettings, writeSettings } from './settings-file'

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

// Emplacement de la fenêtre principale à son ouverture : celui de la
// dernière fermeture, ajusté aux écrans branchés maintenant (1200 × 800 au
// centre de l'écran principal au premier lancement).
export function savedWindowPlacement(): WindowPlacement {
  return restorePlacement(parseWindowState(readSettings(WINDOW_STATE_FILE)), currentDisplays())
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

// Enregistre l'état de la fenêtre principale à chaque changement et à sa fermeture.
export function watchWindowPlacement(window: BrowserWindow): void {
  let timer: NodeJS.Timeout | null = null
  // Dernier état connu hors réduction et plein écran : la fenêtre a sa taille
  // et sa position d'ouverture tant qu'aucun événement n'est arrivé.
  let state = readWindowState(window)
  // Contenu du dernier enregistrement : rien n'est réécrit s'il n'a pas changé.
  let lastSaved: string | null = null

  const save = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    state = readWindowState(window) ?? state
    if (!state) return
    const data = serializeWindowState(state)
    const content = JSON.stringify(data)
    if (content === lastSaved) return
    writeSettings(WINDOW_STATE_FILE, data)
    lastSaved = content
  }

  // L'état est relevé au moment de l'événement : si la fenêtre est réduite ou
  // passe en plein écran juste après, c'est celui d'avant qui est enregistré.
  const onChange = (): void => {
    state = readWindowState(window) ?? state
    timer ??= setTimeout(save, SAVE_DELAY_MS)
  }
  window.on('move', onChange)
  window.on('resize', onChange)
  window.on('maximize', onChange)
  window.on('unmaximize', onChange)
  window.on('restore', onChange)
  window.on('leave-full-screen', onChange)
  // « close » arrive avant la destruction de la fenêtre : son état se lit encore.
  window.on('close', save)
  window.on('closed', () => {
    if (timer) clearTimeout(timer)
  })
}
