// Thème clair ou sombre. Par défaut, Plume suit le thème de Windows ; la
// commande « Changer de thème » impose l'autre thème, « Thème du système »
// revient au réglage de Windows. Le choix est enregistré dans le fichier
// theme.json du dossier de données de Plume (%APPDATA%\plume sous Windows).
//
// Le main n'a qu'à régler nativeTheme.themeSource : Chromium applique alors le
// thème à toutes les pages (interface, palette et sites web) via la requête
// média prefers-color-scheme, à laquelle répondent les design tokens (tokens.css).

import { app, BrowserWindow, nativeTheme } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// « system » : suivre Windows ; « light » ou « dark » : thème imposé.
type ThemeSource = typeof nativeTheme.themeSource

// Couleurs de fond de la fenêtre, affichées avant le premier rendu de
// l'interface : elles évitent le flash blanc au démarrage. Le main ne peut pas
// lire les variables CSS : ces valeurs doivent rester alignées avec --color-bg
// (src/renderer/styles/tokens.css).
const BACKGROUND_COLOR = { dark: '#16161a', light: '#f7f7f8' }

function themePath(): string {
  return join(app.getPath('userData'), 'theme.json')
}

function isThemeSource(value: unknown): value is ThemeSource {
  return value === 'system' || value === 'light' || value === 'dark'
}

// Couleur de fond correspondant au thème affiché.
export function backgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? BACKGROUND_COLOR.dark : BACKGROUND_COLOR.light
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre :
// applique le thème enregistré, puis garde le fond des fenêtres au bon thème.
export function setupTheme(): void {
  nativeTheme.themeSource = loadThemeSource()
  // Changement de thème par Plume ou par Windows (en suivant le système).
  nativeTheme.on('updated', () => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.setBackgroundColor(backgroundColor())
    }
  })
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
  writeThemeSource(source)
}

// Le fichier vient du disque : une valeur inconnue ou un fichier illisible
// ramène au thème du système.
function loadThemeSource(): ThemeSource {
  try {
    const data: unknown = JSON.parse(readFileSync(themePath(), 'utf8'))
    const source =
      typeof data === 'object' && data !== null ? (data as Record<string, unknown>)['source'] : null
    return isThemeSource(source) ? source : 'system'
  } catch {
    return 'system'
  }
}

// Même écriture que la session (session-store.ts) : un fichier temporaire
// renommé ensuite, pour ne jamais laisser un fichier à moitié écrit.
function writeThemeSource(source: ThemeSource): void {
  const path = themePath()
  const temporaryPath = `${path}.tmp`
  try {
    writeFileSync(temporaryPath, JSON.stringify({ source }), 'utf8')
    renameSync(temporaryPath, path)
  } catch (error) {
    console.error("Plume : impossible d'enregistrer le thème", error)
  }
}
