// Section « À propos » des paramètres : versions de Plume, d'Electron (celui
// de castlabs, avec Widevine), de Chromium et de Widevine, et si Electron est
// à jour (src/main/about.ts).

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

// Module Widevine des vidéos protégées (PLU-94, src/main/widevine.ts) : en
// cours d'installation (ou de vérification), prêt, ou pas installé (pas de
// réseau au premier lancement : nouvel essai plus tard).
export type WidevineState =
  { status: 'installing' } | { status: 'ready'; version: string | null } | { status: 'failed' }

export interface AboutState {
  plume: string
  electron: string
  chromium: string
  widevine: WidevineState
  check: AboutCheck
  // Éléments bloqués par le bloqueur de publicités ce mois-ci, hors
  // navigation privée (PLU-86, src/main/adblock-stats.ts).
  blockedThisMonth: number
}
