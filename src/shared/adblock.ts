// Bloqueur de publicités et de traqueurs intégré (src/main/adblock.ts), actif
// par défaut, comme dans Brave ou Dia. Il suit des listes de filtres au format
// Adblock Plus / uBlock Origin, regroupées en deux niveaux : Standard et Strict.
// Le niveau global se règle dans les paramètres (Confidentialité) et par la
// palette ; chaque site peut avoir son propre niveau.

// Messages entre le script du bloqueur dans les pages (src/preload/adblock-page.ts)
// et le main (src/main/adblock.ts), distincts de ceux des interfaces de Plume.
export const ADBLOCK_PAGE_CHANNELS = {
  // Synchrone, au tout début de chaque document : scripts des listes à
  // exécuter dans la page (string[], vide si rien n'y est bloqué).
  scriptlets: 'adblock-page:scriptlets',
  // Un de ces scripts vient de retirer quelque chose de la page (données
  // d'une publicité YouTube…) : le compteur l'ajoute aux publicités.
  scriptletApplied: 'adblock-page:scriptlet-applied'
} as const

// « off » : bloqueur désactivé ; « standard » : publicités et traqueurs
// connus, sans casser les sites courants ; « strict » : ajoute les nuisances
// (bandeaux de cookies, pop-ups, widgets sociaux) et d'autres traqueurs.
export type AdblockLevel = 'off' | 'standard' | 'strict'

export const DEFAULT_ADBLOCK_LEVEL: AdblockLevel = 'standard'

export function isAdblockLevel(value: unknown): value is AdblockLevel {
  return value === 'off' || value === 'standard' || value === 'strict'
}

// Niveaux qui bloquent, chacun avec ses listes.
export type BlockingLevel = Exclude<AdblockLevel, 'off'>

export const BLOCKING_LEVELS: readonly BlockingLevel[] = ['standard', 'strict']

export function isBlockingLevel(value: unknown): value is BlockingLevel {
  return value === 'standard' || value === 'strict'
}

export const ADBLOCK_LEVEL_LABELS: Readonly<Record<AdblockLevel, string>> = {
  off: 'Désactivé',
  standard: 'Standard',
  strict: 'Strict'
}

// Catégorie d'un élément bloqué, d'après la liste qui l'a bloqué.
export type AdblockCategory = 'ads' | 'trackers' | 'annoyances'

export const ADBLOCK_CATEGORIES: readonly AdblockCategory[] = ['ads', 'trackers', 'annoyances']

export const ADBLOCK_CATEGORY_LABELS: Readonly<Record<AdblockCategory, string>> = {
  ads: 'Publicités',
  trackers: 'Traqueurs',
  annoyances: 'Nuisances'
}

// Éléments bloqués sur une page, par catégorie.
export type BlockedCounts = Record<AdblockCategory, number>

export const NO_BLOCKED: Readonly<BlockedCounts> = { ads: 0, trackers: 0, annoyances: 0 }

export function blockedTotal(counts: Readonly<BlockedCounts>): number {
  return counts.ads + counts.trackers + counts.annoyances
}

// Listes de filtres connues de Plume. Leurs adresses sont dans le main
// (src/main/adblock-lists.ts) : l'interface n'en a pas besoin.
export type FilterListId =
  | 'easylist'
  | 'liste-fr'
  | 'ublock-filters'
  | 'ublock-unbreak'
  | 'ublock-quick-fixes'
  | 'easyprivacy'
  | 'ublock-privacy'
  | 'peter-lowe'
  | 'easylist-cookie'
  | 'ublock-cookies'
  | 'ublock-annoyances'
  | 'fanboy-social'

export interface FilterListInfo {
  // Nom affiché dans les paramètres.
  name: string
  // Ce que la liste bloque, en quelques mots.
  description: string
  // Catégorie des éléments qu'elle bloque (compteur du panneau).
  category: AdblockCategory
  // Niveaux qui l'utilisent tant qu'on n'a pas coché ou décoché les listes.
  levels: readonly BlockingLevel[]
}

const BOTH: readonly BlockingLevel[] = ['standard', 'strict']
const STRICT_ONLY: readonly BlockingLevel[] = ['strict']

// Dans l'ordre d'affichage : publicités, traqueurs, nuisances.
export const FILTER_LISTS: Readonly<Record<FilterListId, FilterListInfo>> = {
  easylist: {
    name: 'EasyList',
    description: 'Publicités, liste internationale de référence',
    category: 'ads',
    levels: BOTH
  },
  'liste-fr': {
    name: 'Liste FR',
    description: 'Publicités des sites francophones',
    category: 'ads',
    levels: BOTH
  },
  'ublock-filters': {
    name: 'uBlock filters',
    description: 'Publicités, compléments de uBlock Origin',
    category: 'ads',
    levels: BOTH
  },
  'ublock-unbreak': {
    name: 'uBlock – Unbreak',
    description: 'Exceptions qui évitent de casser des sites',
    category: 'ads',
    levels: BOTH
  },
  'ublock-quick-fixes': {
    name: 'uBlock – Quick fixes',
    description: 'Correctifs rapides des autres listes',
    category: 'ads',
    levels: BOTH
  },
  easyprivacy: {
    name: 'EasyPrivacy',
    description: 'Traqueurs et mesures d’audience',
    category: 'trackers',
    levels: BOTH
  },
  'ublock-privacy': {
    name: 'uBlock – Privacy',
    description: 'Traqueurs, compléments de uBlock Origin',
    category: 'trackers',
    levels: BOTH
  },
  'peter-lowe': {
    name: 'Peter Lowe’s List',
    description: 'Serveurs de publicité et de traçage moins connus',
    category: 'trackers',
    levels: STRICT_ONLY
  },
  'easylist-cookie': {
    name: 'EasyList Cookie',
    description: 'Bandeaux de cookies',
    category: 'annoyances',
    levels: STRICT_ONLY
  },
  'ublock-cookies': {
    name: 'uBlock – Cookie notices',
    description: 'Bandeaux de cookies, compléments de uBlock Origin',
    category: 'annoyances',
    levels: STRICT_ONLY
  },
  'ublock-annoyances': {
    name: 'uBlock – Annoyances',
    description: 'Pop-ups, invitations à s’abonner, fenêtres de discussion',
    category: 'annoyances',
    levels: STRICT_ONLY
  },
  'fanboy-social': {
    name: 'Fanboy Social',
    description: 'Boutons et widgets des réseaux sociaux',
    category: 'annoyances',
    levels: STRICT_ONLY
  }
}

export const FILTER_LIST_IDS = Object.keys(FILTER_LISTS) as FilterListId[]

export function isFilterListId(value: unknown): value is FilterListId {
  return typeof value === 'string' && Object.hasOwn(FILTER_LISTS, value)
}

// Listes de chaque niveau, sans réglage particulier.
export function defaultLevelLists(level: BlockingLevel): FilterListId[] {
  return FILTER_LIST_IDS.filter((id) => FILTER_LISTS[id].levels.includes(level))
}

// Longueur maximale d'un site (un nom de domaine en fait au plus 253).
export const MAX_SITE_LENGTH = 253

// Un site, tel que le bloqueur le retient : un nom de domaine en minuscules,
// sans « www. » (exemple.fr).
export function isAdblockSite(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_SITE_LENGTH &&
    /^[a-z0-9.-]+$/.test(value) &&
    !value.startsWith('.') &&
    !value.endsWith('.')
  )
}

// Site d'une page web (http ou https) : son domaine sans « www. ». Un réglage
// pour exemple.fr vaut aussi pour ses sous-domaines (actu.exemple.fr). null
// pour une autre adresse (fichier local, page interne).
export function adblockSiteOf(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  const site = parsed.hostname.replace(/^www\./, '')
  return isAdblockSite(site) ? site : null
}

// Site au niveau particulier, réglé depuis le panneau du bloqueur.
export interface AdblockSite {
  site: string
  level: AdblockLevel
}

// État du bloqueur envoyé aux interfaces (le niveau global fait partie des
// réglages : Settings.adblockLevel).
export interface AdblockState {
  // Listes cochées de chaque niveau.
  lists: Record<BlockingLevel, FilterListId[]>
  // Sites au niveau particulier, par ordre alphabétique.
  sites: AdblockSite[]
  // Dernière mise à jour réussie des listes (Date.now()), null avant la première.
  updatedAt: number | null
  // Vrai pendant un téléchargement ou une préparation des listes.
  isUpdating: boolean
  // Vrai si la dernière mise à jour a échoué (pas de réseau…).
  hasFailed: boolean
}

// Niveau d'un site : le sien, ou celui d'un domaine parent (exemple.fr pour
// actu.exemple.fr), sinon null (le niveau global s'applique).
export function findSiteLevel(
  sites: ReadonlyMap<string, AdblockLevel>,
  site: string
): AdblockLevel | null {
  for (let domain = site; ;) {
    const level = sites.get(domain)
    if (level) return level
    const dot = domain.indexOf('.')
    if (dot === -1) return null
    domain = domain.slice(dot + 1)
  }
}
