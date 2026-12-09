// Plume Mail : ce qui protège des messages piégés (PLU-66), en fonctions
// pures (sans Electron ni DOM), testées par npm test
// (src/main/mail/mail-safety.test.ts).
//
// - Pièces jointes à risque : un type de fichier qui peut contenir un
//   programme (.exe, .html, .lnk, document Office à macros…), y compris
//   derrière une double extension (« facture.pdf.exe ») ou dans une archive
//   zip. La page demande une confirmation avant de le télécharger.
// - Expéditeur non vérifié : l'en-tête Authentication-Results écrit par
//   Google à la réception (SPF, DKIM, DMARC). L'API de Gmail ne donne pas
//   les alertes de Gmail web : Plume les déduit de cet en-tête.
// - Nom trompeur : un nom affiché qui est lui-même une autre adresse
//   (« support@paypal.com <x@autre.fr> »).
// - Lien trompeur : un lien dont le texte est une adresse web d'un autre
//   site que celui où il mène.
//
// Ce fichier n'importe rien : Node le charge tel quel pour les tests, et la
// page aussi bien que le main s'en servent.

// Extensions d'un fichier qui peut exécuter du code à l'ouverture :
// programmes et scripts de Windows et de macOS, raccourcis, images disque
// (qui contournent le marquage « venant d'Internet »), pages web et images
// SVG (scripts ouverts dans un navigateur), documents Office à macros.
const RISKY_EXTENSIONS: ReadonlySet<string> = new Set([
  // Programmes et installeurs.
  'exe',
  'com',
  'scr',
  'pif',
  'cpl',
  'msi',
  'msix',
  'msp',
  'appx',
  'appxbundle',
  'appinstaller',
  'application',
  'gadget',
  'jar',
  'app',
  'pkg',
  // Scripts.
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'vbs',
  'vbe',
  'js',
  'jse',
  'wsf',
  'wsh',
  'hta',
  'reg',
  'sh',
  'command',
  // Raccourcis et liens.
  'lnk',
  'url',
  'scf',
  'library-ms',
  'settingcontent-ms',
  // Images disque.
  'iso',
  'img',
  'vhd',
  'vhdx',
  'dmg',
  // Pages web et aide compilée.
  'html',
  'htm',
  'xhtml',
  'shtml',
  'mht',
  'mhtml',
  'svg',
  'chm',
  // Documents Office à macros.
  'docm',
  'dotm',
  'xlsm',
  'xltm',
  'xlam',
  'pptm',
  'potm',
  'ppsm',
  'ppam',
  'one'
])

// Caractères invisibles qui changent l'ordre d'affichage du texte : un nom
// « facture<U+202E>fdp.exe » s'affiche « factureexe.pdf ». Ils sont retirés
// du nom affiché d'une pièce jointe.
const BIDI_CONTROLS = /[؜‎‏‪-‮⁦-⁩]/g

// Nom de fichier tel qu'on l'affiche : sans caractère de contrôle ni
// d'ordre d'affichage.
export function visibleFilename(filename: string): string {
  return filename.replace(BIDI_CONTROLS, '').replace(/\p{Cc}/gu, '')
}

// Extension réelle d'un nom de fichier (la dernière, en minuscules), telle
// que Windows la lit : les points et espaces de la fin ne comptent pas.
// « facture.pdf.exe » : « exe ». Vide s'il n'y en a pas.
export function fileExtension(filename: string): string {
  const name = visibleFilename(filename).replace(/[\s.]+$/, '')
  const dot = name.lastIndexOf('.')
  return dot <= 0 && !name.startsWith('.') ? '' : name.slice(dot + 1).toLowerCase()
}

// Vrai pour une pièce jointe dont le type peut contenir un programme.
export function isRiskyFilename(filename: string): boolean {
  return RISKY_EXTENSIONS.has(fileExtension(filename))
}

// Vrai pour une archive zip, dont la page demande au main la liste des fichiers.
export function isZipAttachment(filename: string, mimeType: string): boolean {
  return (
    fileExtension(filename) === 'zip' ||
    mimeType === 'application/zip' ||
    mimeType === 'application/x-zip-compressed'
  )
}

// Signatures du format zip : fin du répertoire central, et en-tête d'un fichier du répertoire.
const ZIP_END_SIGNATURE = 0x06054b50
const ZIP_ENTRY_SIGNATURE = 0x02014b50
const ZIP_END_SIZE = 22
const ZIP_ENTRY_SIZE = 46
// Commentaire de l'archive : 65 535 octets au plus après la fin du répertoire.
const ZIP_MAX_COMMENT = 0xffff
// Au-delà, les fichiers suivants de l'archive ne sont pas lus.
const ZIP_MAX_ENTRIES = 10_000

// Noms des fichiers d'une archive zip, lus dans son répertoire central (à la
// fin du fichier) sans rien décompresser ; null si ce n'est pas un zip lisible.
export function zipEntryNames(bytes: Uint8Array): string[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const lowest = Math.max(0, bytes.byteLength - ZIP_END_SIZE - ZIP_MAX_COMMENT)
  let end = -1
  for (let offset = bytes.byteLength - ZIP_END_SIZE; offset >= lowest; offset--) {
    if (view.getUint32(offset, true) === ZIP_END_SIGNATURE) {
      end = offset
      break
    }
  }
  if (end < 0) return null
  const count = Math.min(view.getUint16(end + 10, true), ZIP_MAX_ENTRIES)
  let offset = view.getUint32(end + 16, true)
  const decoder = new TextDecoder('utf-8')
  const names: string[] = []
  for (let index = 0; index < count; index++) {
    if (offset + ZIP_ENTRY_SIZE > bytes.byteLength) break
    if (view.getUint32(offset, true) !== ZIP_ENTRY_SIGNATURE) break
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const start = offset + ZIP_ENTRY_SIZE
    if (start + nameLength > bytes.byteLength) break
    names.push(decoder.decode(bytes.subarray(start, start + nameLength)))
    offset = start + nameLength + extraLength + commentLength
  }
  return names
}

// Vrai si une archive contient un fichier à risque, dans n'importe lequel de
// ses dossiers. Une archive rangée dans l'archive n'est pas ouverte.
export function hasRiskyEntry(names: readonly string[]): boolean {
  return names.some((name) => isRiskyFilename(name.split('/').at(-1) ?? name))
}

// Résultats d'authentification d'un message (RFC 8601) : le serveur qui les
// a écrits (« mx.google.com ») et le verdict de chaque méthode (« pass »,
// « fail », « softfail », « none »…), null si elle n'y figure pas. DKIM peut
// avoir plusieurs signatures : une seule valide suffit (« pass »).
export interface AuthenticationResults {
  server: string
  spf: string | null
  dkim: string | null
  dmarc: string | null
}

// Serveur de Google qui reçoit les messages de Gmail.
export const GOOGLE_AUTH_SERVER = 'mx.google.com'

// Lit un en-tête Authentication-Results : « mx.google.com; dkim=pass
// header.i=@x.fr; spf=fail (google.com: …) smtp.mailfrom=…; dmarc=fail
// (p=REJECT) header.from=x.fr ». Les commentaires (entre parenthèses) sont
// ignorés. null si l'en-tête est illisible.
export function parseAuthenticationResults(value: string): AuthenticationResults | null {
  let text = value.replace(/\s+/g, ' ')
  // Commentaires, imbriqués ou non : retirés de l'intérieur vers l'extérieur.
  for (let previous = ''; previous !== text;) {
    previous = text
    text = text.replace(/\([^()]*\)/g, ' ')
  }
  const [first = '', ...clauses] = text.split(';')
  const server = first.trim().split(' ')[0]?.toLowerCase() ?? ''
  if (server === '') return null
  const results: AuthenticationResults = { server, spf: null, dkim: null, dmarc: null }
  for (const clause of clauses) {
    const match = /^\s*(spf|dkim|dmarc)\s*=\s*([a-z]+)/i.exec(clause)
    if (!match) continue
    const method = (match[1] ?? '').toLowerCase() as 'spf' | 'dkim' | 'dmarc'
    const verdict = (match[2] ?? '').toLowerCase()
    // Une signature DKIM valide parmi plusieurs suffit.
    if (method === 'dkim' && results.dkim === 'pass') continue
    results[method] = verdict
  }
  return results
}

// Vrai si Google n'a pas pu confirmer l'expéditeur : DMARC en échec, ou ni
// SPF ni DKIM valides. headers : les valeurs des en-têtes
// Authentication-Results du message, de haut en bas. Seul le premier compte,
// et seulement s'il vient de Google : un expéditeur peut écrire lui-même un
// faux en-tête plus bas dans son message.
export function isUnverifiedSender(headers: readonly string[]): boolean {
  const [first] = headers
  const results = first === undefined ? null : parseAuthenticationResults(first)
  if (!results || results.server !== GOOGLE_AUTH_SERVER) return false
  if (results.dmarc === 'fail') return true
  if (results.spf === null && results.dkim === null) return false
  return results.spf !== 'pass' && results.dkim !== 'pass'
}

// Même verdict pour un message d'Outlook (PLU-49) : Microsoft écrit son
// en-tête sans nom de serveur (« spf=pass (sender IP is …) smtp.mailfrom=…;
// dkim=pass …; dmarc=fail action=… header.from=…; compauth=fail … »). Seul le
// premier compte : celui de Microsoft, posé en dernier, donc en haut.
export function isUnverifiedByMicrosoft(headers: readonly string[]): boolean {
  const [first] = headers
  if (first === undefined || !/^\s*(spf|dkim|dmarc)\s*=/i.test(first)) return false
  const results = parseAuthenticationResults(`microsoft; ${first}`)
  if (!results) return false
  if (results.dmarc === 'fail') return true
  if (results.spf === null && results.dkim === null) return false
  return results.spf !== 'pass' && results.dkim !== 'pass'
}

// Domaine d'une adresse e-mail (« jean@exemple.fr » : « exemple.fr »).
export function emailDomain(email: string): string {
  const at = email.lastIndexOf('@')
  return at < 0 ? '' : email.slice(at + 1).toLowerCase()
}

// Adresse e-mail écrite dans un texte (« support@paypal.com », « Service
// client (support@paypal.com) »).
const EMAIL_IN_TEXT = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/i

// Vraie adresse d'un expéditeur dont le nom affiché est une autre adresse
// (nom « support@paypal.com », adresse « x@autre.fr » : « x@autre.fr ») ;
// null sinon. name et email : displayName et emailAddress de son en-tête
// (src/shared/mail-list.ts).
export function misleadingName(name: string, email: string): string | null {
  const address = email.toLowerCase()
  const shown = EMAIL_IN_TEXT.exec(name)?.[0].toLowerCase()
  return shown !== undefined && shown !== address ? address : null
}

// Nom d'hôte sans « www. » ; null si ce n'est pas une adresse web.
function hostOf(address: string): string | null {
  try {
    const url = new URL(address)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

// Texte d'un lien qui ressemble à une adresse web : « https://www.banque.fr »,
// « www.banque.fr/compte », « banque.fr ».
const URL_TEXT = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#]\S*)?$/i

// Vrai si les deux sites sont le même, ou l'un un sous-domaine de l'autre
// (« banque.fr » et « secure.banque.fr »).
const sameSite = (a: string, b: string): boolean =>
  a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)

// Site où mène vraiment un lien dont le texte affiche l'adresse d'un autre
// site (texte « https://www.banque.fr », lien vers autre-site.fr :
// « autre-site.fr ») ; null si le lien mène bien où il le dit, ou si son
// texte n'est pas une adresse.
export function misleadingLink(text: string, href: string): string | null {
  const shown = text.trim()
  if (!URL_TEXT.test(shown)) return null
  const shownHost = hostOf(/^https?:\/\//i.test(shown) ? shown : `https://${shown}`)
  const target = hostOf(href)
  if (shownHost === null || target === null) return null
  return sameSite(shownHost, target) ? null : target
}
