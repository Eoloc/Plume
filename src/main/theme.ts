// Thème clair ou sombre. Par défaut, Plume suit le thème de Windows ; la
// commande « Changer de thème » impose l'autre thème, « Thème du système »
// revient au réglage de Windows. Le choix est enregistré dans le fichier
// theme.json du dossier de données de Plume (%APPDATA%\plume sous Windows).
//
// Le main n'a qu'à régler nativeTheme.themeSource : Chromium applique alors le
// thème à toutes les pages (interface, palette et sites web) via la requête
// média prefers-color-scheme, à laquelle répondent les design tokens (tokens.css).

import { nativeTheme } from 'electron'
import { readSettings, writeSettings } from './settings-file'
import { updateWindowBackgrounds } from './space-color'

const THEME_FILE = 'theme.json'

// « system » : suivre Windows ; « light » ou « dark » : thème imposé.
type ThemeSource = typeof nativeTheme.themeSource

function isThemeSource(value: unknown): value is ThemeSource {
  return value === 'system' || value === 'light' || value === 'dark'
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre :
// applique le thème enregistré, puis garde le fond des fenêtres au bon thème.
export function setupTheme(): void {
  const source = readSettings(THEME_FILE)?.['source']
  // Une valeur inconnue ou un fichier illisible ramène au thème du système.
  nativeTheme.themeSource = isThemeSource(source) ? source : 'system'
  // Changement de thème par Plume ou par Windows (en suivant le système).
  nativeTheme.on('updated', updateWindowBackgrounds)
}

// Passe au thème opposé à celui affiché, et ne suit plus Windows.
export function toggleTheme(): void {
  setThemeSource(nativeTheme.shouldUseDarkColors ? 'light' : 'dark')
}

// Revient au thème de Windows.
export function useSystemTheme(): void {
  setThemeSource('system')
}

function setThemeSource(source: ThemeSource): void {
  nativeTheme.themeSource = source
  writeSettings(THEME_FILE, { source })
}
