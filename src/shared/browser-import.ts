// Import depuis un autre navigateur : les favoris et l'historique de Chrome,
// Edge, Brave ou Arc installés sur le PC. Le main détecte les profils et lit
// leurs fichiers (src/main/browser-import.ts) ; la palette les propose
// (commande « Importer depuis un autre navigateur »).

export type BrowserId = 'chrome' | 'edge' | 'brave' | 'arc'

// Profil d'un navigateur trouvé sur le PC.
export interface ImportSource {
  // Identifiant du profil (navigateur et dossier du profil). Le main ne
  // reçoit que lui : il retrouve lui-même les fichiers à lire.
  id: string
  browser: BrowserId
  // Nom du navigateur (« Google Chrome ») et du profil (« Personne 1 »).
  browserName: string
  profileName: string
  // Nombre de favoris qui ne sont pas encore dans Plume (les mêmes adresses
  // ne sont pas importées deux fois).
  newBookmarkCount: number
  // Nombre de favoris de la grille de Plume que ce profil range dans ses
  // dossiers : la commande « Ranger les favoris importés » les y range aussi.
  gridBookmarkCount: number
  // Vrai si le profil a un historique.
  hasHistory: boolean
}

// Ce qu'on importe d'un profil.
export type ImportContent = 'all' | 'bookmarks' | 'history'

// Longueur maximale d'un identifiant de profil (vérifiée côté main).
export const MAX_IMPORT_SOURCE_ID_LENGTH = 512

export function isImportContent(value: unknown): value is ImportContent {
  return value === 'all' || value === 'bookmarks' || value === 'history'
}
