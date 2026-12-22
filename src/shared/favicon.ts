// Icône du site affichée par un onglet (et enregistrée dans l'historique et
// les favoris) : laquelle garder d'une page à l'autre (PLU-80), lesquelles
// essayer pour une page (PLU-109). Le téléchargement est dans
// src/main/favicons.ts, la lecture des images dans favicon-image.ts.
//
// Chromium annonce les icônes d'une page (page-favicon-updated) seulement
// quand leur liste change. Une nouvelle page du même site qui a les mêmes
// icônes (recherche sur YouTube, page précédente, Ctrl+R…) n'en annonce donc
// aucune : l'icône du site doit rester affichée. Une page sans balise d'icône
// reçoit de Chromium l'adresse /favicon.ico du site.

import { isFaviconUrl, isSameSite, isWebUrl } from './address.ts'

// Une icône téléchargée pèse au plus 256 Ko. Enregistrée en adresse data:
// (base64, un tiers de plus), elle ne dépasse donc pas cette longueur.
export const MAX_FAVICON_BYTES = 256 * 1024
export const MAX_FAVICON_LENGTH = 360_000

// Icônes annoncées essayées au plus pour une page, en plus de /favicon.ico.
const MAX_CANDIDATES = 8
// Tailles idéales, en pixels : l'icône s'affiche en 16, donc en 32 à 48 sur
// un écran haute densité.
const MIN_IDEAL_SIZE = 32
const MAX_IDEAL_SIZE = 64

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

// Rang d'une icône d'après la taille écrite dans son adresse
// (« favicon-32x32.png ») : taille idéale, puis inconnue, puis trop grande
// (elle sera réduite), puis trop petite (elle serait floue).
function sizeRank(url: string): number {
  if (url.startsWith('data:')) return 1
  const size = Number(/(\d{2,4})x\1(?!\d)/i.exec(url)?.[1] ?? 0)
  if (size === 0) return 1
  if (size < MIN_IDEAL_SIZE) return 3
  return size <= MAX_IDEAL_SIZE ? 0 : 2
}

// Icônes à essayer pour une page, dans l'ordre, jusqu'à la première qui se
// charge : celles qu'elle annonce, les mieux dimensionnées d'abord, puis
// /favicon.ico. Electron les annonce par ordre alphabétique, pas dans celui
// de la page : à taille égale, cet ordre est gardé. Vide si la page n'en veut
// pas (« data:, ») : l'icône déjà affichée pour ce site reste.
export function faviconCandidates(pageUrl: string, announced: readonly string[]): string[] {
  const accepted = announced.filter(isFaviconUrl)
  if (accepted.length === 0) return []
  const candidates = [...new Set(accepted)]
    .sort((first, second) => sizeRank(first) - sizeRank(second))
    .slice(0, MAX_CANDIDATES)
  if (isWebUrl(pageUrl)) {
    const fallback = new URL('/favicon.ico', pageUrl).href
    if (!candidates.includes(fallback)) candidates.push(fallback)
  }
  return candidates
}

// Vrai si l'icône peut être demandée avec les cookies de la session : son
// hôte est celui de la page, ou l'un est un sous-domaine de l'autre. Ailleurs,
// une page pourrait sinon faire partir une requête connectée vers un autre
// site (<link rel="icon" href="https://banque.fr/…">). Plus strict que
// isSameSite(), qui confond deux sites en « .co.uk ».
export function sendsFaviconCredentials(pageUrl: string, iconUrl: string): boolean {
  if (!isWebUrl(pageUrl) || !isWebUrl(iconUrl)) return false
  const page = new URL(pageUrl).hostname
  const icon = new URL(iconUrl).hostname
  return page === icon || page.endsWith(`.${icon}`) || icon.endsWith(`.${page}`)
}
