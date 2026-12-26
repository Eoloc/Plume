// Couleur du cadre de la fenêtre : celle de l'espace qu'elle affiche
// (src/main/spaces.ts), choisie par la commande « Changer de couleur ». Les
// fenêtres privées ont leur propre teinte (src/main/private-window.ts).
//
// Le cadre est simplement le fond de la fenêtre : l'interface de la fenêtre
// est transparente autour de la page. Le fond est donc déjà de la bonne
// couleur avant le premier rendu de l'interface (pas de flash au démarrage) et
// pendant un redimensionnement rapide. Au changement d'espace, l'interface du
// cadre passe d'une teinte à l'autre en fondu (src/renderer/main.ts).
//
// Sous Windows 11, le fond est Mica (src/main/window-material.ts) : il reste
// transparent, et c'est l'interface du cadre qui pose la teinte, en
// semi-transparence.

import { BrowserWindow, nativeTheme } from 'electron'
import { tintOf } from '../shared/custom-color'
import { DEFAULT_SPACE_COLOR, PRIVATE_FRAME_COLOR } from '../shared/space-colors'
import { previewedSpace } from './color-preview'
import { isPrivateWindow } from './private-window'
import { getTabManager } from './tabs'
import { windowBackground } from './window-material'

// Couleur du cadre d'une fenêtre (normale ou privée) dans le thème affiché,
// aperçu compris (src/main/color-preview.ts).
export function frameColor(window: Electron.BrowserWindow): string {
  const space = getTabManager(window)?.getSpace()
  const color = isPrivateWindow(window)
    ? PRIVATE_FRAME_COLOR
    : tintOf(space ? previewedSpace(window, space).color : DEFAULT_SPACE_COLOR)
  return nativeTheme.shouldUseDarkColors ? color.dark : color.light
}

// Après un changement d'espace ou de couleur. Sous Mica (Windows 11), le fond
// reste transparent : c'est le cadre qui pose la teinte, en semi-transparence
// (src/main/window-material.ts).
export function updateWindowBackground(window: Electron.BrowserWindow): void {
  if (window.isDestroyed()) return
  window.setBackgroundColor(windowBackground(window, frameColor(window)))
}

// Après un changement de thème. La fenêtre de la note rapide (PLU-133), sans
// onglets, reste transparente.
export function updateWindowBackgrounds(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (getTabManager(window)) updateWindowBackground(window)
  }
}
