// Espaces, comme dans Arc : des groupes d'onglets séparés (Perso, Travail…),
// chacun avec ses onglets épinglés, sa couleur et, au besoin, son profil. Le
// main les enregistre (src/main/spaces.ts) ; l'interface les reçoit avec
// l'état du cadre (FrameState) pour les afficher dans la barre et la palette.

import { fold } from './fold'
import type { SpaceColorId } from './space-colors'

// Identifiant d'un espace, enregistré avec lui : il ne change jamais.
export type SpaceId = number

// Nombre d'espaces joignables au clavier (Ctrl+1 à Ctrl+9).
export const SPACE_SHORTCUT_COUNT = 9

// Longueurs maximales d'un nom d'espace et d'un nom de profil (vérifiées côté main).
export const MAX_SPACE_NAME_LENGTH = 40
export const MAX_PROFILE_NAME_LENGTH = 40

export interface SpaceState {
  id: SpaceId
  name: string
  color: SpaceColorId
  // Profil de l'espace : son nom, tel qu'il a été saisi ; null pour le profil
  // commun, celui des espaces sans profil. Deux espaces du même profil
  // partagent leurs cookies et donc leurs connexions aux sites.
  profile: string | null
}

// Clé d'un profil : son nom sans accents ni majuscules, réduit aux lettres,
// chiffres et tirets. Elle sert de nom à la session du profil sur le disque
// (persist:<clé>) : « Travail » et « travail » sont le même profil. Vide si
// le nom ne contient aucune lettre ni aucun chiffre.
export function profileKey(name: string): string {
  return fold(name.trim())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Vrai si deux profils (null : le profil commun) sont le même.
export function isSameProfile(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : profileKey(a) === profileKey(b)
}
