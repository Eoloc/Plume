// Impression et enregistrement en PDF de la page affichée (PLU-76) : ce que
// le main (src/main/print.ts) et la palette ont besoin de savoir sans
// Electron. Seule une page web s'imprime : ni un onglet vide, ni Plume Mail
// (« Imprimer un mail » viendra à part), ni le code source d'une page.

// Au-delà, le nom proposé pour le PDF est coupé (sans l'extension) : Windows
// refuse les chemins trop longs, et un nom court se lit mieux.
export const MAX_PDF_NAME_LENGTH = 100

// Nom proposé quand la page n'a ni titre ni site utilisable.
const FALLBACK_NAME = 'page'

// Caractères interdits dans un nom de fichier sous Windows (et « / » sous
// macOS) ; les caractères de contrôle et de mise en forme (\p{Cc}, \p{Cf})
// partent aussi : un caractère d'inversion du sens de lecture ferait passer
// « rapport[U+202E]fdp.exe » pour un PDF.
const FORBIDDEN_CHARACTERS = /[<>:"/\\|?*\p{Cc}\p{Cf}]/gu

// Noms réservés par Windows (CON, NUL, COM1…), même suivis d'une extension :
// « CON.txt.pdf » l'est aussi.
const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])\s*(\.|$)/i

// Vrai si la page à cette adresse peut être imprimée ou enregistrée en PDF :
// une page web (http, https), comme isWebUrl (src/shared/address.ts), qu'on
// n'importe pas pour que les tests tournent avec Node seul.
export function isPrintableUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

// Nom de fichier proposé pour enregistrer la page en PDF : son titre, nettoyé
// de ce que Windows refuse, sinon le nom de son site, suivi de « .pdf ».
export function pdfFilename(title: string, url: string): string {
  const name = cleanName(title) || cleanName(siteName(url)) || FALLBACK_NAME
  return `${RESERVED_NAMES.test(name) ? `${name} (page)` : name}.pdf`
}

// Titre sans caractère interdit, espaces regroupés, coupé à
// MAX_PDF_NAME_LENGTH caractères (sans couper un emoji en deux) ; ni point ni
// espace au début ou à la fin, que Windows retire ou cache.
function cleanName(text: string): string {
  const spaced = text.replace(FORBIDDEN_CHARACTERS, ' ').replace(/\s+/g, ' ')
  const short = Array.from(spaced).slice(0, MAX_PDF_NAME_LENGTH).join('')
  return short.replace(/^[\s.]+|[\s.]+$/g, '')
}

// Site de la page, sans « www. » : « exemple.fr ».
function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
