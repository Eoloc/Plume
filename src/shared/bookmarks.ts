// Favoris : les sites gardés en grille d'icônes en haut de la barre, comme
// dans Arc. Le main les enregistre (src/main/bookmarks.ts) ; la barre les
// affiche (src/renderer/favorites.ts) et la palette les propose en priorité.

import { formatDomain } from './address'

// Identifiant d'un favori, unique pendant toute la vie de l'application (il
// n'est pas enregistré : le fichier ne garde que l'ordre des favoris).
export type BookmarkId = number

export interface Bookmark {
  id: BookmarkId
  url: string
  // Nom choisi pour le favori, à défaut le titre de la page ; vide si elle n'en a pas.
  title: string
  // Adresse de l'icône du site (http, https ou data), null si elle n'est pas connue.
  favicon: string | null
}

// Longueur maximale du nom d'un favori (vérifiée côté main).
export const MAX_BOOKMARK_TITLE_LENGTH = 1000

// Nom affiché d'un favori : son titre, ou à défaut le domaine du site.
export function bookmarkName(bookmark: Bookmark): string {
  return bookmark.title || formatDomain(bookmark.url)
}
