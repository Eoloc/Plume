// Contrat entre le main (src/main/adblock-lists.ts) et le thread qui prépare
// les moteurs du bloqueur (src/main/adblock-worker.ts). Ce fichier est lu par
// les deux : il ne doit rien importer d'Electron, absent du thread.

import type { Config } from '@ghostery/adblocker'
import type { AdblockCategory, BlockingLevel, FilterListId } from '../shared/adblock'

// Réglages du moteur, les mêmes à la construction et à l'usage : blocage
// des requêtes, règles CSP, et masquage des emplacements vides (règles
// cosmétiques, appliquées par le script des pages).
export const ENGINE_CONFIG: Partial<Config> = {
  loadNetworkFilters: true,
  loadCSPFilters: true,
  loadCosmeticFilters: true,
  loadGenericCosmeticsFilters: true,
  enableMutationObserver: true,
  // Une requête de type inconnu (« other ») est devinée d'après son adresse
  // (.js : un script…), pour que les règles limitées à un type s'appliquent.
  guessRequestTypeFromUrl: true,
  // Blocs « !#if env_firefox … !#endif » des listes : seules les règles
  // prévues pour l'environnement de Plume (ENGINE_ENV) sont retenues.
  loadPreprocessors: true
}

// Environnement décrit aux listes (blocs « !#if ») : Plume est un Chromium,
// et suit les listes de uBlock Origin. Il ne sait pas filtrer le HTML des
// réponses (cap_html_filtering) : les listes donnent alors pour YouTube des
// scriptlets à la place. Ce qui n'est pas cité vaut faux.
export const ENGINE_ENV: ReadonlyMap<string, boolean> = new Map([
  ['env_chromium', true],
  ['ext_ublock', true],
  ['cap_user_stylesheet', true]
])

// Ce que le main envoie au thread.
export interface WorkerInput {
  // Texte de chaque liste disponible, dans l'ordre du catalogue.
  lists: { id: FilterListId; category: AdblockCategory; text: string }[]
  // Listes cochées de chaque niveau.
  levels: Record<BlockingLevel, FilterListId[]>
  // Ressources de uBlock Origin (resources.json), null si indisponibles.
  resources: string | null
  resourcesChecksum: string
}

// Ce que le thread renvoie.
export interface WorkerOutput {
  // Moteur de chaque niveau, sérialisé ; null si le niveau n'a aucune liste.
  engines: Record<BlockingLevel, Uint8Array | null>
  // Identifiants (getId() >>> 0) des règles de traqueurs et de nuisances.
  trackers: Uint32Array
  annoyances: Uint32Array
}
