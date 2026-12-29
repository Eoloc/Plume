// Échecs d'une installation d'extension (src/main/extensions.ts, PLU-107) :
// le message en français que la page du Chrome Web Store affiche (« Erreur
// de téléchargement : <message> »), le code renvoyé à la page, et la ligne du
// journal des installations (src/main/extension-log.ts). Fonctions pures,
// testées par extension-install-errors.test.ts.
//
// La bibliothèque electron-chrome-web-store ne renvoyait un message qu'avec
// install_error : pour tous ses autres échecs, la page affichait « undefined ».
// Plume répond désormais lui-même à la page, avec un message pour chaque échec.

export type InstallFailure =
  // Un autre clic sur « Ajouter » (ou la palette) installe déjà l'extension.
  | 'install_in_progress'
  // Identifiant ou manifeste illisible, envoyé par la page du store.
  | 'invalid_id'
  | 'manifest_error'
  | 'manifest_v2'
  // Déjà installée dans le profil : activée, ou désactivée dans Plume.
  | 'already_enabled'
  | 'disabled'
  // L'onglet du store a été fermé pendant l'opération.
  | 'page_changed'
  // Téléchargement chez Google impossible (réseau, proxy, certificat…).
  | 'download_error'
  // Paquet téléchargé mais illisible, ou refusé par Electron au chargement.
  | 'install_error'
  | 'unknown_error'

// Code de résultat renvoyé à la page (webstorePrivate.Result de Chrome), le
// même que la bibliothèque renvoyait pour ce cas.
const STORE_RESULTS: Record<InstallFailure, string> = {
  install_in_progress: 'install_in_progress',
  invalid_id: 'invalid_id',
  manifest_error: 'manifest_error',
  manifest_v2: 'unknown_error',
  already_enabled: 'unknown_error',
  disabled: 'unknown_error',
  page_changed: 'unknown_error',
  download_error: 'install_error',
  install_error: 'install_error',
  unknown_error: 'unknown_error'
}

const DETAIL_LENGTH = 300

// Erreurs du réseau, de Node (fetch) comme de Chromium (net::ERR_…), et
// réponse refusée par Google (« Réponse HTTP 404 », extension-store.ts).
const DOWNLOAD_PATTERN =
  /fetch failed|Réponse HTTP \d|net::ERR_|\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_\w+)\b|certificate|CERT_|socket|timed? ?out|proxy/i

// Certificat refusé (net::ERR_CERT_…, « unable to get local issuer
// certificate »), le plus souvent parce qu'un logiciel inspecte le HTTPS.
const CERTIFICATE_PATTERN = /certificate|CERT_|issuer/i

// Phrase à ajouter au message d'un échec du réseau, vide si le certificat n'y
// est pour rien (PLU-142).
export function certificateHint(detail: string): string {
  return CERTIFICATE_PATTERN.test(detail)
    ? ' Un antivirus, un VPN ou un proxy inspecte peut-être tes connexions : Plume ne peut alors pas vérifier les serveurs de Google.'
    : ''
}

function isInstallFailure(value: string): value is InstallFailure {
  return Object.hasOwn(STORE_RESULTS, value)
}

// Texte d'une erreur, avec son code s'il n'y figure pas.
function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const code: unknown = (error as { code?: unknown }).code
  const message = error.message || error.name
  return typeof code === 'string' && !message.includes(code) ? `${message} [${code}]` : message
}

// Texte d'une erreur sur une ligne, suivi de ses causes (le fetch de Node
// enveloppe l'erreur du réseau dans « fetch failed »), tronqué.
export function errorDetail(error: unknown): string {
  const parts: string[] = []
  let current: unknown = error
  while (current !== undefined && current !== null && parts.length < 3) {
    parts.push(errorText(current))
    current = current instanceof Error ? current.cause : undefined
  }
  const line = parts.join(' : ').replace(/\s+/g, ' ').trim()
  return line.length > DETAIL_LENGTH ? `${line.slice(0, DETAIL_LENGTH - 1)}…` : line
}

// Échec d'une installation qui a levé une erreur : téléchargement, ou le reste.
export function installErrorFailure(detail: string): 'download_error' | 'install_error' {
  return DOWNLOAD_PATTERN.test(detail) ? 'download_error' : 'install_error'
}

// Échecs après lesquels Plume propose l'installation directe (le chemin de
// la palette, qui télécharge le paquet sans passer par la page) : pas pour
// une annulation, une extension déjà là, refusée ou en cours d'installation.
const DIRECT_INSTALL_FAILURES = new Set<InstallFailure>([
  'manifest_error',
  'page_changed',
  'download_error',
  'install_error',
  'unknown_error'
])

export function offersDirectInstall(failure: InstallFailure): boolean {
  return DIRECT_INSTALL_FAILURES.has(failure)
}

export function storeResultOf(failure: string): string {
  return isInstallFailure(failure) ? STORE_RESULTS[failure] : 'unknown_error'
}

// Message d'un échec, jamais vide : name est le nom de l'extension (ou son
// identifiant), detail le texte de l'erreur s'il y en a une.
export function installFailureMessage(failure: string, name: string, detail = ''): string {
  const extension = `« ${name.trim() || 'cette extension'} »`
  const withDetail = (text: string): string => (detail === '' ? text : `${text} (${detail})`)
  switch (isInstallFailure(failure) ? failure : 'unknown_error') {
    case 'install_in_progress':
      return `L’installation de ${extension} est déjà en cours : attends qu’elle se termine.`
    case 'invalid_id':
      return 'Le Chrome Web Store a envoyé un identifiant d’extension invalide. Recharge la page, puis réessaie.'
    case 'manifest_error':
      return `Le Chrome Web Store a envoyé une description illisible de ${extension}. Recharge la page, puis réessaie.`
    case 'manifest_v2':
      return `${extension} utilise l’ancien format Manifest V2 : comme Chrome, Plume n’installe que les extensions Manifest V3.`
    case 'already_enabled':
      return `${extension} est déjà installée et activée dans ce profil.`
    case 'disabled':
      return `${extension} est déjà installée mais désactivée dans ce profil : réactive-la dans Paramètres > Extensions.`
    case 'page_changed':
      return 'La page du Store a changé pendant l’installation (onglet fermé ou rechargé) : réessaie.'
    case 'download_error':
      return withDetail(
        `${extension} n’a pas pu être téléchargée depuis les serveurs de Google. Vérifie ta connexion, puis réessaie.${certificateHint(detail)}`
      )
    case 'install_error':
      return withDetail(`${extension} a été téléchargée mais n’a pas pu être installée.`)
    case 'unknown_error':
      return withDetail(
        `L’installation de ${extension} a échoué. Le détail est dans le journal des extensions (palette : « Ouvrir le journal des extensions »).`
      )
  }
}

// ----- Journal -----

// D'où vient l'installation : bouton « Ajouter » du store, palette
// (« Installer une extension »), installation directe proposée après un échec
// du store (le chemin de la palette), mise à jour.
export type InstallSource = 'store' | 'palette' | 'direct' | 'mise à jour'

export type InstallOutcome = 'installée' | 'réactivée' | 'mise à jour' | 'annulée' | 'échec'

export interface InstallLogEntry {
  // Profil, par le nom du dossier de ses extensions (commun, profil-<clé>).
  profile: string
  id: string
  name: string
  source: InstallSource
  outcome: InstallOutcome
  // Échec : son code, puis le message affiché et le détail de l'erreur.
  failure?: string
  message?: string
}

const field = (text: string): string => text.replace(/\s+/g, ' ').trim() || '-'
const pad = (value: number): string => String(value).padStart(2, '0')

// Ligne du journal : la date, puis les colonnes, séparées par deux espaces.
export function logLine(at: Date, columns: string[]): string {
  const time =
    `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ` +
    `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
  return [time, ...columns.map(field)].join('  ')
}

// Une ligne par tentative, sans rien de personnel :
//   2026-12-21 14:03:07  commun  bfogiafebfohielmmehodmfbbebbbpei  Keeper  store  échec  download_error  « Keeper » n’a pas pu…
export function installLogLine(at: Date, entry: InstallLogEntry): string {
  return logLine(at, [
    entry.profile,
    entry.id,
    entry.name,
    entry.source,
    entry.outcome,
    ...(entry.failure === undefined ? [] : [entry.failure]),
    ...(entry.message === undefined ? [] : [entry.message])
  ])
}
