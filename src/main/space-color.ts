// Couleur du cadre de la fenêtre : celle de l'espace qu'elle affiche
// (src/main/spaces.ts), choisie par la commande « Changer de couleur ». Les
// fenêtres privées ont leur propre teinte (src/main/private-window.ts).
//
// Le cadre est simplement le fond de la fenêtre : l'interface de la fenêtre
// est transparente autour de la page. Le fond est donc déjà de la bonne couleur
// avant le premier rendu de l'interface (pas de flash au démarrage) et pendant
// un redimensionnement rapide. Au changement d'espace, l'interface du cadre
// passe d'une teinte à l'autre en fondu (src/renderer/main.ts).

import { BrowserWindow, nativeTheme } from 'electron'
import { DEFAULT_SPACE_COLOR, PRIVATE_FRAME_COLOR, SPACE_COLORS } from '../shared/space-colors'
import { isPrivateWindow } from './private-window'
import { getTabManager } from './tabs'

// Couleur du cadre d'une fenêtre (normale ou privée) dans le thème affiché.
export function frameColor(window: Electron.BrowserWindow): string {
  const space = getTabManager(window)?.getSpace()
  const color = isPrivateWindow(window)
    ? PRIVATE_FRAME_COLOR
    : SPACE_COLORS[space?.color ?? DEFAULT_SPACE_COLOR]
  return nativeTheme.shouldUseDarkColors ? color.dark : color.light
}

// Après un changement d'espace ou de couleur.
export function updateWindowBackground(window: Electron.BrowserWindow): void {
  if (!window.isDestroyed()) window.setBackgroundColor(frameColor(window))
}

// Après un changement de thème.
export function updateWindowBackgrounds(): void {
  for (const window of BrowserWindow.getAllWindows()) updateWindowBackground(window)
}
