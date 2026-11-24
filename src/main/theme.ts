// Thème clair ou sombre. Par défaut, Plume suit le thème de Windows ; la
// commande « Changer de thème » impose l'autre thème, « Thème du système »
// revient au réglage de Windows. Le choix fait partie des réglages
// (settings.json, src/main/settings.ts).
//
// Le main n'a qu'à régler nativeTheme.themeSource : Chromium applique alors le
// thème à toutes les pages (interface, palette et sites web) via la requête
// média prefers-color-scheme, à laquelle répondent les design tokens (tokens.css).

import { nativeTheme } from 'electron'
import type { ThemeSetting } from '../shared/settings'
import { getSettings, updateSettings } from './settings'
import { updateWindowBackgrounds } from './space-color'

// À appeler une seule fois au démarrage, après les réglages et avant de créer
// la première fenêtre : applique le thème enregistré, puis garde le fond des
// fenêtres au bon thème.
export function setupTheme(): void {
  nativeTheme.themeSource = getSettings().theme
  // Changement de thème par Plume ou par Windows (en suivant le système).
  nativeTheme.on('updated', updateWindowBackgrounds)
}

// Passe au thème opposé à celui affiché, et ne suit plus Windows.
export function toggleTheme(): void {
  setTheme(nativeTheme.shouldUseDarkColors ? 'light' : 'dark')
}

// « system » revient au thème de Windows.
export function setTheme(theme: ThemeSetting): void {
  nativeTheme.themeSource = theme
  updateSettings({ theme })
}
