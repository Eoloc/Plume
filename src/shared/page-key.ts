// Ce qui fait que deux adresses sont, pour la palette, la même page (PLU-130).
// Les moteurs ajoutent leurs propres paramètres à l'adresse d'une recherche
// (« &sei=… », « &sca_esv=… ») : chercher trois fois « g2a avis » laisse trois
// adresses différentes dans l'historique, que la palette ne montre qu'une fois.

import { SEARCH_ENGINES, type SearchEngineId } from './settings.ts'

interface SearchPage {
  id: SearchEngineId
  host: string
  pathname: string
}

const withoutWww = (hostname: string): string => hostname.replace(/^www\./, '')

const SEARCH_PAGES: readonly SearchPage[] = (Object.keys(SEARCH_ENGINES) as SearchEngineId[]).map(
  (id) => {
    const { hostname, pathname } = new URL(SEARCH_ENGINES[id].url)
    return { id, host: withoutWww(hostname), pathname }
  }
)

// Recherche faite à cette adresse : son moteur et son texte, sans majuscules
// ni espaces en trop. null si ce n'est pas la page de résultats d'un moteur.
export function searchKey(address: string): string | null {
  if (!URL.canParse(address)) return null
  const url = new URL(address)
  const host = withoutWww(url.hostname)
  const page = SEARCH_PAGES.find((known) => known.host === host && known.pathname === url.pathname)
  const text = url.searchParams.get('q')?.trim().replace(/\s+/g, ' ').toLowerCase() ?? ''
  return page && text !== '' ? `${page.id} ${text}` : null
}

// Deux adresses de même clé sont la même page : la même recherche, sinon la
// même adresse.
export function pageKey(address: string): string {
  return searchKey(address) ?? address
}

// Les premières pages, une seule par clé, sans lire la suite une fois le
// compte atteint.
export function takeDistinctPages<Page extends { url: string }>(
  pages: Iterable<Page>,
  count: number
): Page[] {
  const kept = new Map<string, Page>()
  for (const page of pages) {
    const key = pageKey(page.url)
    if (!kept.has(key)) kept.set(key, page)
    if (kept.size >= count) break
  }
  return [...kept.values()]
}
