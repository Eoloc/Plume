// Dernières couleurs personnalisées choisies sur le cercle (PLU-118),
// proposées à nouveau dessous. Communes à toutes les fenêtres et à tous les
// profils, dans custom-colors.json (dossier de données de Plume) :
//   { "recent": [{ "hue": 210, "intensity": 0.6 }] }

import {
  addRecentColor,
  parseRecentColors,
  type CustomColor,
  type TintColor
} from '../shared/custom-color'
import { readSettings, writeSettings } from './settings-file'

const COLORS_FILE = 'custom-colors.json'

// Lues à la première ouverture du cercle.
let recent: CustomColor[] | null = null

export function getRecentColors(): CustomColor[] {
  recent ??= parseRecentColors(readSettings(COLORS_FILE)?.['recent'])
  return recent
}

// Une couleur prête est déjà dans la grille : elle n'est pas retenue.
export function rememberColor(color: TintColor): void {
  if (typeof color === 'string') return
  recent = addRecentColor(getRecentColors(), color)
  writeSettings(COLORS_FILE, { recent })
}
