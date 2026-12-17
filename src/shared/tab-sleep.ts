// Onglets inactifs (PLU-93) : un onglet qu'on ne regarde plus est d'abord mis
// en veille (sa page est déchargée de la mémoire, l'onglet reste dans la
// barre, grisé), puis, bien plus tard, rangé dans les onglets archivés
// (src/main/archive.ts), d'où « Annuler » ou la palette le font revenir.
//
// Les délais ne comptent que le temps d'usage : Plume ouvert, PC allumé et
// réveillé. Une nuit PC éteint ne met donc rien en veille et ne range rien.
// L'horloge d'usage (UsageClock) avance par petits pas, chacun plafonné :
// un grand écart entre deux pas, c'est que le PC dormait.
//
// Chaque espace peut être protégé (SpaceProtection) : ses onglets ne sont
// jamais rangés (« noTidy »), ou ni mis en veille ni rangés (« noSleep »,
// pour garder une file d'attente de musique vivante).
//
// Ce module ne fait que des calculs : le gestionnaire d'onglets
// (src/main/tabs.ts) les applique, et npm test les vérifie.

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

// Délai avant la mise en veille d'un onglet qu'on n'affiche pas ; « never » : jamais.
export type SleepDelay = '1h' | '3h' | '6h' | '12h' | '24h' | '3d' | 'never'

// Délai avant le rangement d'un onglet en veille, compté depuis sa mise en
// veille ; « never » : jamais.
export type TidyDelay = '6h' | '12h' | '24h' | '3d' | '7d' | '14d' | '30d' | 'never'

export const DEFAULT_SLEEP_DELAY: SleepDelay = '3h'
export const DEFAULT_TIDY_DELAY: TidyDelay = '7d'

const SLEEP_DELAYS_MS: Readonly<Record<SleepDelay, number | null>> = {
  '1h': HOUR_MS,
  '3h': 3 * HOUR_MS,
  '6h': 6 * HOUR_MS,
  '12h': 12 * HOUR_MS,
  '24h': 24 * HOUR_MS,
  '3d': 3 * DAY_MS,
  never: null
}

const TIDY_DELAYS_MS: Readonly<Record<TidyDelay, number | null>> = {
  '6h': 6 * HOUR_MS,
  '12h': 12 * HOUR_MS,
  '24h': 24 * HOUR_MS,
  '3d': 3 * DAY_MS,
  '7d': 7 * DAY_MS,
  '14d': 14 * DAY_MS,
  '30d': 30 * DAY_MS,
  never: null
}

export function isSleepDelay(value: unknown): value is SleepDelay {
  return typeof value === 'string' && Object.hasOwn(SLEEP_DELAYS_MS, value)
}

export function isTidyDelay(value: unknown): value is TidyDelay {
  return typeof value === 'string' && Object.hasOwn(TIDY_DELAYS_MS, value)
}

// Durée d'un délai en millisecondes d'usage ; null : jamais.
export function sleepDelayMs(delay: SleepDelay): number | null {
  return SLEEP_DELAYS_MS[delay]
}

export function tidyDelayMs(delay: TidyDelay): number | null {
  return TIDY_DELAYS_MS[delay]
}

// Avant PLU-93, un seul réglage, archiveDelay (« 12h », « 24h », « 7d »,
// « never »), rangeait les onglets bien trop tôt : il devient le délai de
// rangement, au moins 7 jours. « Jamais » reste « Jamais ».
export function tidyDelayFromArchiveDelay(archiveDelay: unknown): TidyDelay {
  return archiveDelay === 'never' ? 'never' : DEFAULT_TIDY_DELAY
}

// Protection d'un espace : « normal » (les réglages généraux s'appliquent),
// « noTidy » (onglets mis en veille, jamais rangés), « noSleep » (ni veille
// ni rangement : les pages restent vivantes).
export type SpaceProtection = 'normal' | 'noTidy' | 'noSleep'

export function isSpaceProtection(value: unknown): value is SpaceProtection {
  return value === 'normal' || value === 'noTidy' || value === 'noSleep'
}

// Plus grand pas de l'horloge d'usage : le gestionnaire d'onglets la fait
// avancer chaque minute ; un écart plus grand, c'est que le PC dormait (ou
// que Plume était bloqué), et ce temps-là ne compte pas.
export const USAGE_STEP_MAX_MS = 2 * MINUTE_MS

// Horloge d'usage, en millisecondes : elle n'avance que Plume ouvert et le PC
// réveillé. Les instants (at) viennent d'une horloge monotone, que le
// changement de l'heure du PC n'affecte pas (performance.now() côté main).
export class UsageClock {
  private usage: number
  // Instant du dernier pas ; null pendant la mise en veille du PC.
  private lastAt: number | null

  constructor(usage: number, at: number) {
    this.usage = Math.max(0, usage)
    this.lastAt = at
  }

  // Temps d'usage à cet instant, sans faire de pas.
  now(at: number): number {
    if (this.lastAt === null) return this.usage
    return this.usage + Math.min(Math.max(0, at - this.lastAt), USAGE_STEP_MAX_MS)
  }

  // Fait un pas : le temps écoulé depuis le précédent compte, au plus
  // USAGE_STEP_MAX_MS. Renvoie le temps d'usage.
  tick(at: number): number {
    this.usage = this.now(at)
    if (this.lastAt !== null) this.lastAt = at
    return this.usage
  }

  // Le PC se met en veille : le temps jusque-là compte, puis plus rien.
  suspend(at: number): void {
    this.tick(at)
    this.lastAt = null
  }

  // Le PC se réveille : l'horloge repart d'ici.
  resume(at: number): void {
    this.lastAt ??= at
  }
}

// Ce que doit devenir un onglet : rester actif, être (ou rester) en veille,
// ou être rangé.
export type TabRest = 'awake' | 'asleep' | 'tidy'

// Ce qu'on sait d'un onglet pour en décider. Les instants sont ceux de
// l'horloge d'usage.
export interface TabActivity {
  // Temps d'usage maintenant.
  usage: number
  // Dernier affichage de l'onglet.
  lastActiveAt: number
  // Mise en veille, null pour un onglet qui n'est pas en veille.
  asleepAt: number | null
  // Onglet affiché (actif, ou l'autre onglet de sa vue partagée).
  isShown: boolean
  isPinned: boolean
  // Sa page joue du son, a une session média (lecteur en pause, PLU-90),
  // utilise la caméra ou le micro, ou a ses outils de développement ouverts.
  isAudible: boolean
  hasMedia: boolean
  usesCamera: boolean
  usesMicrophone: boolean
  hasDevTools: boolean
  // Protection de son espace.
  protection: SpaceProtection
}

// Les deux délais, en millisecondes d'usage ; null : jamais.
export interface RestDelays {
  sleep: number | null
  tidy: number | null
}

// Vrai si l'onglet ne doit être ni mis en veille ni rangé : affiché, épinglé,
// occupé (son, session média, caméra, micro, outils de développement), ou
// dans un espace « Ne jamais mettre en veille ».
function isKeptAwake(tab: TabActivity): boolean {
  return (
    tab.isShown ||
    tab.isPinned ||
    tab.isAudible ||
    tab.hasMedia ||
    tab.usesCamera ||
    tab.usesMicrophone ||
    tab.hasDevTools ||
    tab.protection === 'noSleep'
  )
}

// Décide de l'état d'un onglet. Un onglet en veille est rangé après le délai
// de rangement, compté depuis sa mise en veille. Mise en veille sur
// « Jamais » : le délai de rangement compte depuis le dernier affichage (de
// l'état actif, l'onglet passe directement à rangé). Un onglet qui ne peut
// pas être mis en veille n'est pas rangé non plus ; un onglet en veille qui
// le devient (épinglé, espace protégé) redevient actif.
export function tabRest(tab: TabActivity, delays: RestDelays): TabRest {
  if (isKeptAwake(tab)) return 'awake'
  const tidy = tab.protection === 'normal' ? delays.tidy : null
  if (tab.asleepAt !== null) {
    return tidy !== null && tab.usage - tab.asleepAt >= tidy ? 'tidy' : 'asleep'
  }
  if (delays.sleep !== null) {
    return tab.usage - tab.lastActiveAt >= delays.sleep ? 'asleep' : 'awake'
  }
  return tidy !== null && tab.usage - tab.lastActiveAt >= tidy ? 'tidy' : 'awake'
}

// Durée écoulée, en clair, pour l'infobulle d'un onglet en veille (« pas
// regardé depuis 2 jours »), le nombre et l'unité liés par une espace insécable.
export function elapsedLabel(ms: number): string {
  const plural = (count: number, unit: string): string =>
    `${String(count)} ${unit}${count > 1 ? 's' : ''}`
  if (ms < MINUTE_MS) return 'moins d’une minute'
  if (ms < HOUR_MS) return plural(Math.floor(ms / MINUTE_MS), 'minute')
  if (ms < DAY_MS) return plural(Math.floor(ms / HOUR_MS), 'heure')
  return plural(Math.floor(ms / DAY_MS), 'jour')
}

// Infobulle d'un onglet en veille ; lastSeenAt et now en heure réelle (Date.now()).
export function asleepNote(lastSeenAt: number, now: number): string {
  return `En veille, pas regardé depuis ${elapsedLabel(Math.max(0, now - lastSeenAt))}`
}

// Instants d'un onglet enregistrés avec la session : son dernier affichage et
// sa mise en veille (null s'il n'est pas en veille), sur l'horloge d'usage,
// et son dernier affichage en heure réelle (Date.now()), pour son infobulle.
export interface TabTimes {
  lastActiveAt: number
  asleepAt: number | null
  lastSeenAt: number
}

function isTime(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

// Instants d'un onglet lus dans session.json. usage : le temps d'usage
// enregistré avec la session, null pour une session d'avant PLU-93, où
// lastActiveAt était l'heure réelle : l'onglet compte alors comme vu à
// l'instant (rien n'est mis en veille ni rangé au premier démarrage), et
// cette heure devient celle de son infobulle. Un instant dans le futur
// (horloge changée, fichier modifié) est ramené à maintenant ; un instant
// absent ou invalide aussi.
export function parseTabTimes(
  data: Readonly<Record<string, unknown>>,
  usage: number | null,
  now: number
): TabTimes {
  const { lastActiveAt, asleepAt, lastSeenAt } = data
  if (usage === null) {
    return {
      lastActiveAt: 0,
      asleepAt: null,
      lastSeenAt: isTime(lastActiveAt) ? Math.min(lastActiveAt, now) : now
    }
  }
  return {
    lastActiveAt: isTime(lastActiveAt) ? Math.min(lastActiveAt, usage) : usage,
    asleepAt: isTime(asleepAt) ? Math.min(asleepAt, usage) : null,
    lastSeenAt: isTime(lastSeenAt) ? Math.min(lastSeenAt, now) : now
  }
}
