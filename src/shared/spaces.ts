// Profils et espaces, comme dans Arc. Un profil est une personne : son nom, sa
// couleur et ses connexions aux sites (cookies, cache, stockage des sites,
// mots de passe, extensions), rangées dans sa propre session. Il contient un
// ou plusieurs espaces : des groupes d'onglets séparés (Perso, Projets,
// Lecture…), chacun avec ses onglets épinglés et sa couleur. Les espaces d'un
// même profil partagent donc ses connexions.
//
// Une couleur est l'une de celles de src/shared/space-colors.ts, ou
// personnalisée (src/shared/custom-color.ts).
//
// Le main les enregistre (src/main/spaces.ts) ; l'interface les reçoit avec
// l'état du cadre (FrameState) pour les afficher dans la barre et la palette.

import type { TintColor } from './custom-color'
import { fold } from './fold.ts'
import type { SpaceProtection } from './tab-sleep'

// Identifiants d'un espace et d'un profil, enregistrés avec eux : ils ne
// changent jamais.
export type SpaceId = number
export type ProfileId = number

// Nombre d'espaces du profil affiché joignables au clavier (Ctrl+1 à Ctrl+9).
export const SPACE_SHORTCUT_COUNT = 9

// Longueurs maximales d'un nom d'espace et d'un nom de profil (vérifiées côté main).
export const MAX_SPACE_NAME_LENGTH = 40
export const MAX_PROFILE_NAME_LENGTH = 40

export interface ProfileState {
  id: ProfileId
  // Nom affiché ; le renommer ne change ni sa session ni ses données.
  name: string
  color: TintColor
  // Nom de la session du profil, fixé à sa création : sa clé (profileKey)
  // nomme ses données sur le disque (persist:<clé>, passwords-<clé>.vault,
  // dossier de ses extensions). null : la session par défaut de Plume
  // (passwords.vault), celle des espaces créés avant les profils.
  session: string | null
}

export interface SpaceState {
  id: SpaceId
  name: string
  color: TintColor
  // Profil de l'espace : ses pages utilisent la session de ce profil.
  profileId: ProfileId
  // Onglets inactifs (PLU-93, src/shared/tab-sleep.ts) : « normal », ou
  // espace protégé, dont les onglets ne sont jamais rangés (« noTidy »), ou
  // ni mis en veille ni rangés (« noSleep »).
  protection: SpaceProtection
}

// Clé d'un nom de session : sans accents ni majuscules, réduit aux lettres,
// chiffres et tirets. Elle nomme la session sur le disque (persist:<clé>) :
// « Travail » et « travail » sont la même session. Vide si le nom ne contient
// aucune lettre ni aucun chiffre.
export function profileKey(name: string): string {
  return fold(name.trim())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Clé de la session d'un profil : '' pour la session par défaut.
export function sessionKey(session: string | null): string {
  return session === null ? '' : profileKey(session)
}

// Espaces d'un profil, dans l'ordre de la barre.
export function spacesOfProfile(
  spaces: readonly SpaceState[],
  profileId: ProfileId | null
): SpaceState[] {
  return spaces.filter((space) => space.profileId === profileId)
}
