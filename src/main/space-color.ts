// Couleur de l'espace : la teinte du cadre de la fenêtre, choisie par la
// commande « Changer de couleur » et enregistrée dans space.json. Elle est
// commune à toutes les fenêtres, sauf les fenêtres privées, qui ont leur
// propre teinte (src/main/private-window.ts).
//
// Le cadre est simplement le fond de la fenêtre : l'interface de la fenêtre
// est transparente autour de la page. Le fond est donc déjà de la bonne couleur
// avant le premier rendu de l'interface (pas de flash au démarrage) et pendant
// un redimensionnement rapide.

import { BrowserWindow, nativeTheme } from 'electron'
import {
  DEFAULT_SPACE_COLOR,
  isSpaceColorId,
  PRIVATE_FRAME_COLOR,
  SPACE_COLORS,
  type SpaceColorId
} from '../shared/space-colors'
import { isPrivateWindow } from './private-window'
import { readSettings, writeSettings } from './settings-file'

const SPACE_FILE = 'space.json'

let spaceColor: SpaceColorId = DEFAULT_SPACE_COLOR
const listeners = new Set<() => void>()

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupSpaceColor(): void {
  const color = readSettings(SPACE_FILE)?.['color']
  spaceColor = isSpaceColorId(color) ? color : DEFAULT_SPACE_COLOR
}

export function getSpaceColor(): SpaceColorId {
  return spaceColor
}

export function setSpaceColor(color: SpaceColorId): void {
  if (color === spaceColor) return
  spaceColor = color
  writeSettings(SPACE_FILE, { color })
  updateWindowBackgrounds()
  for (const listener of listeners) listener()
}

// Appelée à chaque changement de couleur ; renvoie la fonction de désabonnement.
export function onSpaceColorChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// Couleur du cadre d'une fenêtre (normale ou privée) dans le thème affiché.
export function frameColor(isPrivate: boolean): string {
  const color = isPrivate ? PRIVATE_FRAME_COLOR : SPACE_COLORS[spaceColor]
  return nativeTheme.shouldUseDarkColors ? color.dark : color.light
}

// Après un changement de couleur ou de thème.
export function updateWindowBackgrounds(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.setBackgroundColor(frameColor(isPrivateWindow(window)))
  }
}
