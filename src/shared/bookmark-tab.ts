// Onglet à retrouver quand on clique sur un favori (PLU-111) : au lieu d'en
// ouvrir un second, Plume revient à celui qui est déjà ouvert dans l'espace
// affiché. Fonctions pures : le main (openBookmark, src/main/bookmarks.ts)
// leur donne les onglets, elles choisissent.

import { isSameSite, isWebUrl } from './address.ts'

// Ce qu'il faut savoir d'un onglet ouvert pour lui trouver un favori.
export interface BookmarkTab<Id> {
  id: Id
  // Adresse de sa page ; vide tant qu'elle n'est pas connue.
  url: string
  // Adresse du favori depuis lequel il a été ouvert, null sinon.
  bookmarkUrl: string | null
  // Dernière fois qu'il a été affiché (Date.now()) ; Infinity pour l'onglet actif.
  lastSeenAt: number
}

// À quel point un favori correspond à l'adresse d'un onglet. Entre les deux
// (0 et SAME_PAGE), l'onglet est sous l'adresse du favori : la longueur de
// celle-ci, plus grande pour un favori plus précis.
const NO_MATCH = 0
const SAME_PAGE = Number.MAX_SAFE_INTEGER
const SAME_ADDRESS = Infinity

// Adresse sans ce qui ne change pas de page : protocole (http ou https),
// « www. », « / » final et « #ancre ». null si ce n'est pas une page web.
function pageKey(address: string): string | null {
  if (!isWebUrl(address)) return null
  const { host, pathname, search } = new URL(address)
  return host.replace(/^www\./, '') + pathname.replace(/\/+$/, '') + search
}

// L'adresse doit continuer après un séparateur : « site.fr/pro » ne contient
// pas « site.fr/projets ».
function matchLevel(bookmarkUrl: string, tabUrl: string): number {
  if (bookmarkUrl === tabUrl) return SAME_ADDRESS
  const bookmark = pageKey(bookmarkUrl)
  const page = pageKey(tabUrl)
  if (bookmark === null || page === null) return NO_MATCH
  if (bookmark === page) return SAME_PAGE
  if (!page.startsWith(bookmark)) return NO_MATCH
  const separators = bookmark.includes('?') ? '&' : '/?'
  return separators.includes(page.charAt(bookmark.length)) ? bookmark.length : NO_MATCH
}

// Vrai si l'onglet a été ouvert depuis un favori et n'a pas quitté son site
// (ou n'y est pas encore arrivé).
export function isOnBookmarkSite({ url, bookmarkUrl }: BookmarkTab<unknown>): boolean {
  return bookmarkUrl !== null && (url === '' || isSameSite(url, bookmarkUrl))
}

function lastSeen<Tab extends BookmarkTab<unknown>>(tabs: readonly Tab[]): Tab | null {
  return tabs.reduce<Tab | null>(
    (latest, tab) => (latest === null || tab.lastSeenAt > latest.lastSeenAt ? tab : latest),
    null
  )
}

// Onglet où aller pour un favori, null s'il faut en ouvrir un :
// 1. celui ouvert depuis ce favori, où qu'il ait navigué dans le même site ;
// 2. celui qui affiche sa page (à l'ancre, au « www. »… près) ;
// 3. celui qui affiche une page sous son adresse (« mail.google.com » trouve
//    « mail.google.com/mail/u/0/ »).
// À égalité, le dernier affiché. En 2 et 3, un onglet auquel un autre favori
// (bookmarkUrls : les adresses de tous les favoris) correspond mieux est
// laissé à celui-ci.
export function findBookmarkTab<Tab extends BookmarkTab<unknown>>(
  bookmarkUrl: string,
  tabs: readonly Tab[],
  bookmarkUrls: readonly string[]
): Tab | null {
  const opened = lastSeen(
    tabs.filter((tab) => tab.bookmarkUrl === bookmarkUrl && isOnBookmarkSite(tab))
  )
  if (opened) return opened

  const matches = tabs
    .map((tab) => ({ tab, level: matchLevel(bookmarkUrl, tab.url) }))
    .filter(
      ({ tab, level }) =>
        level > NO_MATCH && !bookmarkUrls.some((other) => matchLevel(other, tab.url) > level)
    )
  const best = Math.max(...matches.map(({ level }) => level))
  return lastSeen(matches.filter(({ level }) => level === best).map(({ tab }) => tab))
}
