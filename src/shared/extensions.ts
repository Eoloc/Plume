// Extensions du Chrome Web Store (src/main/extensions.ts), comme dans Chrome,
// Arc ou Dia : installées par profil, depuis la page d'une extension sur
// chromewebstore.google.com ou par la palette, et gérées dans la section
// « Extensions » des paramètres. Seules les extensions Manifest V3 sont
// acceptées ; aucune ne fonctionne en navigation privée ni n'atteint les
// pages de Plume (barre, palette, paramètres…).

import { fold } from './fold'

// Identifiant d'une extension : 32 lettres de a à p, tiré de sa clé publique.
export type ExtensionId = string

const EXTENSION_ID = /^[a-p]{32}$/

export function isExtensionId(value: unknown): value is ExtensionId {
  return typeof value === 'string' && EXTENSION_ID.test(value)
}

// Adresse du Chrome Web Store.
export const WEB_STORE_URL = 'https://chromewebstore.google.com'

// Longueur maximale d'une adresse du store ou d'un identifiant saisis dans la
// palette (vérifiée côté main).
export const MAX_STORE_ADDRESS_LENGTH = 2048

// Extensions qu'on peut épingler dans la barre, à côté du bouton Extensions :
// au-delà, la barre ne serait plus épurée.
export const MAX_PINNED_EXTENSIONS = 3

// Identifiant de l'extension d'une adresse du Chrome Web Store
// (https://chromewebstore.google.com/detail/dark-reader/eimadpbcbfnmbkopoojfekhnkhdbieeh,
// ou l'ancienne adresse chrome.google.com/webstore/detail/…), ou
// l'identifiant lui-même ; null sinon.
export function extensionIdFromStore(text: string): ExtensionId | null {
  const value = text.trim()
  if (EXTENSION_ID.test(value)) return value
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return null
  }
  const isStore =
    url.hostname === 'chromewebstore.google.com' ||
    (url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore/'))
  if (!isStore) return null
  const parts = url.pathname.split('/').filter((part) => part !== '')
  const detail = parts.indexOf('detail')
  if (detail === -1) return null
  return parts.slice(detail + 1).find(isExtensionId) ?? null
}

// Bouton d'action d'une extension (son icône dans la barre), tel qu'il se
// présente pour l'onglet actif : l'extension peut changer son icône, son
// titre et son badge onglet par onglet.
export interface ExtensionAction {
  // Nom affiché en infobulle (souvent celui de l'extension).
  title: string
  // Icône (data:image/png), null si l'extension n'en a pas.
  icon: string | null
  // Badge : quelques caractères (« 12 », « ON »), vide sans badge.
  badgeText: string
  // Couleur de fond du badge (CSS), null pour la couleur par défaut.
  badgeColor: string | null
}

// Extension installée dans le profil de l'espace affiché.
export interface ExtensionInfo {
  id: ExtensionId
  name: string
  version: string
  description: string
  // Icône de l'extension (data:image/png), null si elle n'en a pas.
  icon: string | null
  enabled: boolean
  // Épinglée : son icône reste visible dans la barre, à côté du bouton Extensions.
  pinned: boolean
  // Ce qu'elle peut faire, en clair (« Lire et modifier vos données sur tous
  // les sites »), d'après les autorisations de son manifeste.
  permissions: string[]
  // Vrai si elle a une page d'options.
  hasOptions: boolean
  // Bouton d'action pour l'onglet actif ; null si elle n'en a pas, ou si
  // elle est désactivée.
  action: ExtensionAction | null
  // Vrai pour un bloqueur de contenu (uBlock Origin Lite…) : tant qu'il est
  // actif, le bloqueur intégré se retire de ce profil.
  blocksContent: boolean
}

// Extensions du profil de l'espace affiché, envoyées aux interfaces de la fenêtre.
export interface ExtensionsState {
  // Faux dans une fenêtre privée : aucune extension n'y fonctionne.
  available: boolean
  // Nom du profil affiché ; null dans une fenêtre privée.
  profile: string | null
  // Extensions installées, par nom.
  extensions: ExtensionInfo[]
  // Bloqueur de contenu actif dans ce profil (son nom), qui remplace le
  // bloqueur intégré ; null sinon.
  adblockReplacedBy: string | null
}

// Autorisations d'un manifeste qui méritent d'être annoncées, avec ce
// qu'elles permettent, comme l'écran d'installation de Chrome. Les autres
// (stockage, alarmes, menus…) ne donnent accès à rien de personnel.
const PERMISSION_WARNINGS: Readonly<Record<string, string>> = {
  tabs: 'Voir votre historique de navigation',
  history: 'Lire et modifier votre historique de navigation',
  webNavigation: 'Voir votre historique de navigation',
  topSites: 'Voir la liste de vos sites les plus visités',
  bookmarks: 'Lire et modifier vos favoris',
  cookies: 'Lire et modifier les cookies des sites',
  downloads: 'Gérer vos téléchargements',
  clipboardRead: 'Lire ce que vous copiez',
  clipboardWrite: 'Modifier ce que vous copiez',
  notifications: 'Afficher des notifications',
  geolocation: 'Connaître votre position',
  nativeMessaging: 'Communiquer avec un programme installé sur votre PC',
  management: 'Gérer vos autres extensions',
  privacy: 'Modifier vos paramètres de confidentialité',
  proxy: 'Lire et modifier tout ce que vous échangez avec les sites',
  debugger: 'Accéder aux outils de développement des pages',
  declarativeNetRequest: 'Bloquer du contenu sur toutes les pages',
  declarativeNetRequestWithHostAccess: 'Bloquer du contenu sur les pages auxquelles elle accède',
  webRequestBlocking: 'Bloquer ou modifier ce que chargent les pages',
  desktopCapture: "Faire des captures de l'écran",
  tabCapture: 'Capturer le contenu des onglets',
  pageCapture: 'Enregistrer des pages',
  sessions: 'Voir vos onglets récemment fermés',
  identity: 'Connaître votre compte Google'
}

// Adresses (motifs de correspondance) qui désignent tous les sites.
const ALL_SITES = new Set(['<all_urls>', '*://*/*', 'http://*/*', 'https://*/*'])

// Sites cités nommément au plus dans la liste des autorisations.
const MAX_LISTED_SITES = 3

// Ce que déclare un manifeste, tel que Plume le lit : les champs viennent du
// disque ou du store, rien n'est garanti.
export interface ManifestPermissions {
  permissions?: unknown
  host_permissions?: unknown
  content_scripts?: unknown
}

function stringsOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

// Site d'un motif de correspondance (*://*.exemple.fr/* → exemple.fr), null
// s'il n'en désigne pas un.
function siteOfPattern(pattern: string): string | null {
  const match = /^(?:\*|https?|wss?):\/\/(?:\*\.)?([^/*]+)\//.exec(pattern)
  return match?.[1] ?? null
}

// Ce que l'extension pourra faire, en clair, de la plus large à la plus étroite.
export function permissionWarnings(manifest: ManifestPermissions): string[] {
  const permissions = stringsOf(manifest.permissions)
  // Comme Chrome, les sites où s'injectent les scripts de l'extension
  // comptent comme des sites auxquels elle accède.
  const scriptMatches = Array.isArray(manifest.content_scripts)
    ? manifest.content_scripts.flatMap((script: unknown) =>
        typeof script === 'object' && script !== null
          ? stringsOf((script as Record<string, unknown>)['matches'])
          : []
      )
    : []
  const hosts = [...stringsOf(manifest.host_permissions), ...scriptMatches]
  // Manifest V2 rangeait les sites parmi les autorisations.
  hosts.push(...permissions.filter((permission) => permission.includes('://')))

  const warnings: string[] = []
  if (hosts.some((host) => ALL_SITES.has(host))) {
    warnings.push('Lire et modifier vos données sur tous les sites')
  } else {
    const sites = [
      ...new Set(hosts.map(siteOfPattern).filter((site): site is string => site !== null))
    ]
    if (sites.length > 0) {
      const listed = sites.slice(0, MAX_LISTED_SITES).join(', ')
      const more = sites.length - MAX_LISTED_SITES
      warnings.push(
        `Lire et modifier vos données sur ${listed}${more > 0 ? ` et ${String(more)} autre${more > 1 ? 's' : ''} site${more > 1 ? 's' : ''}` : ''}`
      )
    }
  }
  const seen = new Set<string>()
  for (const permission of permissions) {
    const warning = PERMISSION_WARNINGS[permission]
    if (warning && !seen.has(warning)) {
      seen.add(warning)
      warnings.push(warning)
    }
  }
  return warnings
}

// Vrai si l'extension bloque du contenu comme un bloqueur de publicités :
// elle demande à bloquer des requêtes et embarque des listes de règles
// (uBlock Origin Lite, AdGuard…). Une extension qui ne s'en sert que pour
// retoucher quelques en-têtes n'en embarque pas.
export function isContentBlocker(manifest: ManifestPermissions & Record<string, unknown>): boolean {
  const permissions = stringsOf(manifest.permissions)
  if (permissions.includes('webRequestBlocking')) return true
  const usesRules = permissions.some((permission) => permission.startsWith('declarativeNetRequest'))
  const rules = manifest['declarative_net_request'] as Record<string, unknown> | undefined
  const resources: unknown = rules?.['rule_resources']
  return usesRules && Array.isArray(resources) && resources.length > 0
}

// Tri des extensions par nom, sans tenir compte des accents ni des majuscules.
export function compareExtensionNames(a: ExtensionInfo, b: ExtensionInfo): number {
  return fold(a.name).localeCompare(fold(b.name))
}
