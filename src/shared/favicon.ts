// Icône du site affichée par un onglet (et enregistrée dans l'historique et
// les favoris), d'une page à l'autre (PLU-80).
//
// Chromium annonce les icônes d'une page (page-favicon-updated) seulement
// quand leur liste change. Une nouvelle page du même site qui a les mêmes
// icônes (recherche sur YouTube, page précédente, Ctrl+R…) n'en annonce donc
// aucune : l'icône du site doit rester affichée. Une page sans balise d'icône
// reçoit de Chromium l'adresse /favicon.ico du site.

import { isFaviconUrl, isSameSite } from './address.ts'

// Icône gardée par une nouvelle page (did-navigate) : celle de la page
// précédente si elle est du même site ; sinon aucune, en attendant celle du
// nouveau site.
export function faviconAfterNavigation(
  favicon: string | null,
  previousUrl: string,
  url: string
): string | null {
  return isSameSite(previousUrl, url) ? favicon : null
}

// Icône une fois annoncées celles de la page : la première adresse acceptée.
// Sans adresse acceptée (liste vide, « data:, » qui signifie « pas
// d'icône »…), l'icône déjà affichée pour ce site reste.
export function faviconAfterUpdate(
  favicon: string | null,
  candidates: readonly string[]
): string | null {
  return candidates.find(isFaviconUrl) ?? favicon
}
