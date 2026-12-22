// Pages d'erreur de Plume (PLU-74) : classement des échecs d'une page (chargement
// impossible, certificat invalide, page plantée) et ce que la page d'erreur en
// dit. Electron n'affiche pas les pages d'erreur de Chrome : sans elles,
// l'onglet resterait blanc. Fonctions pures, testées par page-errors.test.ts ;
// le main classe l'erreur (src/main/page-errors.ts), la page d'erreur
// l'affiche (src/renderer/error-page.ts).
//
// Codes d'erreur de Chromium : net/base/net_error_list.h. Electron les donne
// à l'événement did-fail-load avec leur nom court (« ERR_NAME_NOT_RESOLVED »).

// Ce qui est arrivé à la page :
// - offline : pas de connexion Internet ;
// - notFound : le nom du site ne mène nulle part (faute de frappe, site disparu) ;
// - unreachable : le site refuse la connexion ou ne répond pas ;
// - timeout : le site répond trop lentement ;
// - redirects : le site renvoie sans fin d'une adresse à l'autre ;
// - certificate : certificat invalide, la connexion n'est pas sûre ;
// - blocked : page bloquée par le bloqueur de publicités ou une extension ;
// - other : tout autre échec du chargement ;
// - crashed, oom : le process de la page s'est arrêté (oom : manque de mémoire).
export type PageErrorKind =
  | 'offline'
  | 'notFound'
  | 'unreachable'
  | 'timeout'
  | 'redirects'
  | 'certificate'
  | 'blocked'
  | 'other'
  | 'crashed'
  | 'oom'

// Erreur d'une page, telle que le main l'envoie à la page d'erreur.
export interface PageError {
  kind: PageErrorKind
  // Adresse demandée : elle reste celle de l'onglet (barre, session).
  url: string
  // Code de Chromium (« net::ERR_NAME_NOT_RESOLVED »), affiché sous
  // « Détails » ; null pour une page plantée.
  code: string | null
}

// Commandes que lancent les boutons d'une page d'erreur (registre :
// src/shared/commands.ts). Aucune n'attend d'argument : elles agissent sur
// la page affichée.
export type PageErrorCommand =
  'navigation.reload' | 'navigation.back' | 'tab.close' | 'preview.close' | 'page.searchAddress'

// Bouton d'une page d'erreur : la commande qu'il lance et son libellé.
export interface PageErrorAction {
  command: PageErrorCommand
  label: string
}

// Ce que la page d'erreur affiche, préparé par le main.
export interface PageErrorView {
  error: PageError
  // Bouton principal, puis bouton secondaire (null : aucun).
  primary: PageErrorAction
  secondary: PageErrorAction | null
  // Certificat invalide : on peut continuer vers ce site, sous « Détails »
  // (jamais pour Plume Mail).
  canProceed: boolean
}

// Code d'une navigation annulée (nouvelle adresse saisie, Échap,
// téléchargement…) : ce n'est pas une erreur à afficher.
export const ERR_ABORTED = -3

const OFFLINE_ERRORS = new Set([
  'ERR_INTERNET_DISCONNECTED',
  'ERR_NETWORK_CHANGED',
  'ERR_NETWORK_IO_SUSPENDED'
])

const NOT_FOUND_ERRORS = new Set(['ERR_NAME_NOT_RESOLVED'])

const UNREACHABLE_ERRORS = new Set([
  'ERR_CONNECTION_REFUSED',
  'ERR_CONNECTION_RESET',
  'ERR_CONNECTION_CLOSED',
  'ERR_CONNECTION_ABORTED',
  'ERR_CONNECTION_FAILED',
  'ERR_ADDRESS_UNREACHABLE',
  'ERR_ADDRESS_INVALID',
  'ERR_NAME_RESOLUTION_FAILED',
  'ERR_EMPTY_RESPONSE',
  'ERR_PROXY_CONNECTION_FAILED',
  'ERR_TUNNEL_CONNECTION_FAILED',
  'ERR_NETWORK_ACCESS_DENIED'
])

const TIMEOUT_ERRORS = new Set(['ERR_CONNECTION_TIMED_OUT', 'ERR_TIMED_OUT'])

const BLOCKED_ERRORS = new Set(['ERR_BLOCKED_BY_CLIENT', 'ERR_BLOCKED_BY_ADMINISTRATOR'])

// Nom court d'une erreur, sans le préfixe « net:: » qu'il porte parfois.
function shortName(name: string): string {
  return name.replace(/^net::/, '')
}

// Classe l'échec du chargement d'une page (did-fail-load du cadre principal).
// code : code numérique de Chromium ; name : son nom court ; online :
// net.isOnline() au moment de l'échec (faux : la machine est hors ligne,
// quelle que soit l'erreur réseau). null : rien à afficher (navigation annulée).
export function classifyLoadError(code: number, name: string, online = true): PageErrorKind | null {
  const error = shortName(name)
  if (code === ERR_ABORTED || error === 'ERR_ABORTED') return null
  if (error.startsWith('ERR_CERT_') || error === 'ERR_SSL_PINNED_KEY_NOT_IN_CERT_CHAIN') {
    return 'certificate'
  }
  if (BLOCKED_ERRORS.has(error)) return 'blocked'
  if (error === 'ERR_TOO_MANY_REDIRECTS') return 'redirects'
  if (OFFLINE_ERRORS.has(error)) return 'offline'
  // Hors ligne, un site introuvable ou injoignable l'est faute de réseau.
  const isNetworkError =
    NOT_FOUND_ERRORS.has(error) || UNREACHABLE_ERRORS.has(error) || TIMEOUT_ERRORS.has(error)
  if (!online && isNetworkError) return 'offline'
  if (NOT_FOUND_ERRORS.has(error)) return 'notFound'
  if (TIMEOUT_ERRORS.has(error)) return 'timeout'
  if (UNREACHABLE_ERRORS.has(error)) return 'unreachable'
  return 'other'
}

// Classe l'arrêt du process d'une page (render-process-gone, champ reason).
// null : arrêt normal (clean-exit), rien à afficher.
export function classifyCrash(reason: string): 'crashed' | 'oom' | null {
  if (reason === 'clean-exit') return null
  return reason === 'oom' || reason === 'memory-eviction' ? 'oom' : 'crashed'
}

// Code affiché sous « Détails » : « net::ERR_NAME_NOT_RESOLVED ».
export function errorCode(name: string): string {
  return `net::${shortName(name)}`
}

// Nom du site d'une adresse, tel qu'on l'écrit : « exemple.fr » pour
// « https://www.exemple.fr/page ». L'adresse entière si ce n'est pas une page web.
export function errorHost(url: string): string {
  try {
    const { hostname, protocol } = new URL(url)
    if ((protocol === 'http:' || protocol === 'https:') && hostname !== '') {
      return hostname.replace(/^www\./, '')
    }
  } catch {
    // Adresse invalide : affichée telle quelle.
  }
  return url
}

// Fins de nom réservées aux réseaux privés (PLU-113).
const INTERNAL_SUFFIXES = ['.local', '.lan', '.corp', '.internal', '.intra', '.home.arpa']

// Plages d'adresses IPv4 privées : 10.x, 172.16.x à 172.31.x, 192.168.x.
const PRIVATE_IPV4 = /^(10\.\d+|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+$/

// Vrai pour ce PC lui-même (serveur de développement…) : aucun réseau n'y mène.
function isThisComputer(host: string): boolean {
  return /^(localhost|.+\.localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(host)
}

// Vrai si le nom d'un site (errorHost) ressemble à celui d'un site interne,
// joignable seulement depuis le réseau d'une entreprise ou d'une maison : nom
// sans point (« frx-a1-git-01 »), fin de nom réservée, adresse IP privée.
export function isInternalHost(host: string): boolean {
  // Un nom complet peut finir par un point (« wiki.corp. »).
  const name = host.toLowerCase().replace(/\.$/, '')
  if (isThisComputer(name)) return false
  return (
    /^[\p{L}\d_-]+$/u.test(name) ||
    INTERNAL_SUFFIXES.some((suffix) => name.endsWith(suffix)) ||
    PRIVATE_IPV4.test(name)
  )
}

// Vrai si l'erreur peut disparaître avec un autre réseau (VPN qui se connecte).
export function dependsOnNetwork(kind: PageErrorKind): boolean {
  return kind === 'notFound' || kind === 'unreachable' || kind === 'timeout'
}

// Empreinte des réseaux du PC (os.networkInterfaces()) : elle change quand un
// VPN ou un Wi-Fi se connecte ou se coupe, pas selon l'ordre des interfaces.
export function networkSignature(
  interfaces: Record<string, readonly { address: string; internal: boolean }[] | undefined>
): string {
  return Object.entries(interfaces)
    .flatMap(([name, addresses]) =>
      (addresses ?? [])
        .filter(({ internal }) => !internal)
        .map(({ address }) => `${name} ${address}`)
    )
    .sort()
    .join('\n')
}

// Titre et explication d'une erreur, en français. host : le site concerné.
// Quand le réseau peut être en cause, l'explication pense au VPN : d'abord
// pour un site interne, en seconde phrase pour les autres.
export function pageErrorText(
  kind: PageErrorKind,
  host: string
): { title: string; message: string } {
  const text = baseErrorText(kind, host)
  if (!dependsOnNetwork(kind) || isThisComputer(host)) return text
  const message = isInternalHost(host)
    ? `« ${host} » ressemble à un site interne : il n’est peut-être joignable que depuis le réseau de ton entreprise. Vérifie que ton VPN est connecté, puis réessaie.`
    : `${text.message} Si ce site n’est accessible que par un VPN, vérifie qu’il est connecté.`
  return { title: text.title, message }
}

function baseErrorText(kind: PageErrorKind, host: string): { title: string; message: string } {
  switch (kind) {
    case 'offline':
      return {
        title: 'Pas de connexion Internet',
        message:
          'Vérifie le Wi-Fi ou le câble réseau. La page revient toute seule dès que la connexion reprend.'
      }
    case 'notFound':
      return {
        title: 'Ce site est introuvable',
        message: `Personne ne répond au nom « ${host} ». Une faute de frappe est vite arrivée : vérifie l’adresse, ou cherche-la.`
      }
    case 'unreachable':
      return {
        title: 'Ce site ne répond pas',
        message: `${host} refuse la connexion ou reste injoignable. Réessaie dans un instant.`
      }
    case 'timeout':
      return {
        title: 'Ce site met trop de temps à répondre',
        message: `${host} n’a pas répondu à temps. Il est peut-être débordé : réessaie dans un instant.`
      }
    case 'redirects':
      return {
        title: 'Cette page tourne en rond',
        message: `${host} renvoie sans fin d’une adresse à l’autre. Le problème vient du site : réessaie plus tard.`
      }
    case 'certificate':
      return {
        title: 'Connexion non sécurisée',
        message: `Le certificat de ${host} n’est pas valide. Quelqu’un pourrait se faire passer pour ce site et lire ce que tu y saisis (mots de passe, numéros de carte).`
      }
    case 'blocked':
      return {
        title: 'Page bloquée',
        message: `Le bloqueur de publicités de Plume ou une extension a empêché l’ouverture de ${host}.`
      }
    case 'other':
      return {
        title: 'Cette page ne s’affiche pas',
        message: `${host} n’a pas pu être chargé. Un nouvel essai suffit souvent.`
      }
    case 'crashed':
      return {
        title: 'Cette page a planté',
        message: 'Un problème a arrêté la page. Recharge-la pour la retrouver.'
      }
    case 'oom':
      return {
        title: 'Cette page a planté, faute de mémoire',
        message:
          'La page a demandé plus de mémoire que disponible. Ferme quelques onglets, puis recharge-la.'
      }
  }
}

// Boutons d'une page d'erreur. canGoBack : la page a une page précédente ;
// leave : la commande qui ferme ce qui l'affiche quand elle n'en a pas
// (l'onglet, l'aperçu d'un lien).
export function pageErrorActions(
  kind: PageErrorKind,
  host: string,
  canGoBack: boolean,
  leave: 'tab.close' | 'preview.close'
): { primary: PageErrorAction; secondary: PageErrorAction | null } {
  const reload: PageErrorAction = { command: 'navigation.reload', label: 'Recharger' }
  const back: PageErrorAction = canGoBack
    ? { command: 'navigation.back', label: 'Retour' }
    : { command: leave, label: leave === 'tab.close' ? 'Fermer l’onglet' : 'Fermer l’aperçu' }
  switch (kind) {
    // Recharger referait la même erreur : on repart en arrière.
    case 'certificate':
      return { primary: back, secondary: null }
    case 'blocked':
      return { primary: back, secondary: reload }
    // Une faute de frappe : la recherche retrouve souvent le bon site.
    case 'notFound':
      return {
        primary: { command: 'page.searchAddress', label: `Rechercher « ${host} »` },
        secondary: reload
      }
    default:
      return { primary: reload, secondary: null }
  }
}

// Bandeau d'une page qui ne répond plus (événement unresponsive).
export const UNRESPONSIVE_TEXT = 'Cette page ne répond pas'
