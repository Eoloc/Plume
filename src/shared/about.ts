// Section « À propos » des paramètres : versions de Plume, d'Electron et de
// Chromium, et si Electron est à jour (src/main/about.ts).

import type { ElectronCheck } from './electron-releases'

// Comparaison aux versions publiées d'Electron, faite à l'ouverture des
// paramètres (au plus une fois par heure) : en cours, impossible (hors
// ligne…), ou terminée.
export type AboutCheck =
  | { status: 'checking' }
  | { status: 'failed' }
  | {
      status: 'done'
      electron: ElectronCheck | null
      // Date de sortie du Chromium utilisé (AAAA-MM-JJ) : celle de la
      // première version d'Electron qui l'embarque.
      chromiumDate: string | null
    }

export interface AboutState {
  plume: string
  electron: string
  chromium: string
  check: AboutCheck
  // Éléments bloqués par le bloqueur de publicités ce mois-ci, hors
  // navigation privée (PLU-86, src/main/adblock-stats.ts).
  blockedThisMonth: number
}
