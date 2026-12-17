// Onglets archivés (comme dans Arc) : un onglet en veille qu'on n'a pas
// regardé depuis longtemps (réglage « tidyDelay », src/shared/tab-sleep.ts)
// est fermé et rangé ici, de même que ceux rangés d'un coup par « Nettoyer
// les onglets ». On les retrouve dans la palette, qui les rouvre avec leur
// historique, dans leur espace d'origine. La liste est commune à toutes les
// fenêtres (src/main/archive.ts).

import type { SpaceId } from './spaces'

// Identifiant d'un onglet archivé, unique pendant toute la vie de l'application.
export type ArchivedTabId = number

// Onglet archivé, tel que le main l'envoie à l'interface.
export interface ArchivedTab {
  id: ArchivedTabId
  // Titre et adresse de la page affichée au moment de l'archivage.
  title: string
  url: string
  favicon: string | null
  // Espace d'où vient l'onglet (PLU-93), où il se rouvre ; null s'il est
  // inconnu (archivé avant PLU-93) ou s'il n'existe plus.
  spaceId: SpaceId | null
  // Moment de l'archivage, en millisecondes depuis le 1er janvier 1970 (Date.now()).
  archivedAt: number
}
