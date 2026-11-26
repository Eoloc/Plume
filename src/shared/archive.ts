// Onglets archivés (comme dans Arc) : un onglet non épinglé qu'on n'a pas
// regardé depuis un certain temps (réglage « archiveDelay ») est fermé et
// rangé ici, de même que ceux rangés d'un coup par « Nettoyer les onglets ».
// On les retrouve dans la palette, qui les rouvre avec leur historique. La
// liste est commune à toutes les fenêtres (src/main/archive.ts).

// Identifiant d'un onglet archivé, unique pendant toute la vie de l'application.
export type ArchivedTabId = number

// Onglet archivé, tel que le main l'envoie à l'interface.
export interface ArchivedTab {
  id: ArchivedTabId
  // Titre et adresse de la page affichée au moment de l'archivage.
  title: string
  url: string
  favicon: string | null
  // Moment de l'archivage, en millisecondes depuis le 1er janvier 1970 (Date.now()).
  archivedAt: number
}
