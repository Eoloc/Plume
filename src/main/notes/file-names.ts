// Noms des fichiers et des dossiers de Notes (PLU-131) : le titre d'une note
// est le nom de son fichier. Les mêmes règles partout (celles de Windows, les
// plus strictes), puisque le dossier voyage entre un PC et un Mac. Sans
// Electron ni disque, testé par file-names.test.ts.

export const UNTITLED = 'Sans titre'

// Assez court pour qu'un chemin de Windows (260 caractères) tienne.
const MAX_NAME_LENGTH = 100
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i
const COPY_SUFFIX = / \(\d+\)$/

// Nom de fichier (sans « .md ») ou de dossier pour ce titre.
export function fileNameFor(title: string): string {
  const name = title
    .normalize('NFC')
    .replace(/\p{Cc}|\p{Cf}/gu, ' ')
    .replace(/[<>"?*]/g, '')
    .replace(/[:/\\|]/g, '-')
    .replace(/\s+/g, ' ')
  const cut = Array.from(name.trim()).slice(0, MAX_NAME_LENGTH).join('')
  // Un nom qui commence par un point est caché sur un Mac ; Windows refuse
  // celui qui finit par un point ou une espace.
  const clean = cut.replace(/^[.\s~]+/, '').replace(/[.\s]+$/, '')
  if (clean === '') return UNTITLED
  return RESERVED.test(clean) ? `${clean.replace('.', '-')}_` : clean
}

// Deux noms que Windows et macOS prennent pour le même fichier.
export function nameKey(name: string): string {
  return name.normalize('NFC').toLowerCase()
}

// Premier nom libre : « Courses », « Courses (2) », « Courses (3) »…
export function uniqueName(name: string, isTaken: (name: string) => boolean): string {
  if (!isTaken(name)) return name
  for (let count = 2; ; count++) {
    const candidate = `${name} (${String(count)})`
    if (!isTaken(candidate)) return candidate
  }
}

// Titre d'un fichier. L'en-tête garde le titre exact quand le nom ne peut pas
// l'écrire (« Quoi ? », seconde note du même titre) ; il ne vaut plus si le
// fichier a été renommé ailleurs.
export function titleOf(name: string, headerTitle: string | null): string {
  const base = name.replace(COPY_SUFFIX, '')
  if (headerTitle !== null) {
    const key = nameKey(fileNameFor(headerTitle))
    if (key === nameKey(name) || key === nameKey(base)) return headerTitle
  }
  return nameKey(base) === nameKey(UNTITLED) ? '' : name.normalize('NFC')
}

// Titre à garder dans l'en-tête, null si le nom du fichier suffit.
export function headerTitleFor(title: string, name: string): string | null {
  return titleOf(name, null) === title ? null : title
}

// Fichier à montrer : un .md, ni caché, ni temporaire.
export function noteNameOf(filename: string): string | null {
  if (/^[.~]/.test(filename) || !/.\.md$/i.test(filename)) return null
  return filename.slice(0, -3)
}

export function isVisibleFolder(name: string): boolean {
  return !/^[.~$]/.test(name)
}
