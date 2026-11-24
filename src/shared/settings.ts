// Réglages de Plume, enregistrés dans settings.json (src/main/settings.ts) et
// affichés dans la page des paramètres (Ctrl+,). Chaque réglage se modifie par
// une commande du registre : depuis la page des paramètres comme depuis la palette.

import { DEFAULT_TAB_POSITION, type TabPosition } from './layout'

export type SearchEngineId = 'google' | 'duckduckgo' | 'bing' | 'qwant' | 'ecosia'

export interface SearchEngine {
  // Nom affiché dans la palette et les paramètres.
  name: string
  // Adresse de recherche, à compléter par le texte cherché (encodé).
  url: string
}

export const SEARCH_ENGINES: Readonly<Record<SearchEngineId, SearchEngine>> = {
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  qwant: { name: 'Qwant', url: 'https://www.qwant.com/?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' }
}

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return typeof value === 'string' && Object.hasOwn(SEARCH_ENGINES, value)
}

// « system » : suivre le thème de Windows ; « light » ou « dark » : thème imposé.
export type ThemeSetting = 'system' | 'light' | 'dark'

export function isThemeSetting(value: unknown): value is ThemeSetting {
  return value === 'system' || value === 'light' || value === 'dark'
}

export interface Settings {
  // Moteur utilisé quand le texte saisi dans la palette n'est pas une adresse.
  searchEngine: SearchEngineId
  theme: ThemeSetting
  // Bord de la fenêtre où se trouvent les onglets.
  tabPosition: TabPosition
  // Vrai : les onglets de la dernière session sont rouverts au démarrage.
  restoreSession: boolean
  // Vrai : les pages visitées sont enregistrées dans l'historique.
  recordHistory: boolean
  // Dossier où sont enregistrés les téléchargements ; vide : le dossier
  // Téléchargements de Windows.
  downloadFolder: string
  // Vrai : chaque téléchargement demande où enregistrer le fichier.
  askDownloadLocation: boolean
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  searchEngine: 'google',
  theme: 'system',
  tabPosition: DEFAULT_TAB_POSITION,
  restoreSession: true,
  recordHistory: true,
  downloadFolder: '',
  askDownloadLocation: false
}
