// Mini-lecteur de la barre (PLU-90), comme celui d'Arc : le son qui joue dans
// un onglet de la fenêtre reste pilotable depuis n'importe quel espace, juste
// au-dessus de « Nouvel onglet ».
//
// - Le script des pages (src/preload/media-page.ts) suit, dans la page, les
//   éléments audio et vidéo et la Media Session (titre, artiste, pochette,
//   boutons précédent / suivant que la page propose), et les signale au main
//   (MediaReport) ; il exécute les commandes du lecteur (MediaAction).
// - Le main (src/main/media.ts) vérifie ces rapports ; le gestionnaire
//   d'onglets tient la file des onglets en son (MediaEntry) et envoie à la
//   barre leurs pistes (MediaTrack), dans l'état des onglets.
//
// Rien de tout cela n'est enregistré : les métadonnées restent en mémoire, le
// temps que l'onglet joue.

import type { TabId } from './ipc'
import type { SpaceId } from './spaces'

// Messages entre le script des pages et le main, distincts de ceux des
// interfaces de Plume (src/shared/ipc.ts) : une page ne peut que décrire ce
// qu'elle joue.
export const MEDIA_PAGE_CHANNELS = {
  // De la page vers le main, à chaque changement : ce que joue le document,
  // que le main vérifie et met en forme (parseMediaReport).
  report: 'media-page:report',
  // Du main vers la page : MediaAction à exécuter.
  command: 'media-page:command',
  // Volume de l'onglet (PLU-96, src/shared/tab-audio.ts), de 0 à 1. Chaque
  // document le demande au main dès son chargement, par un message
  // synchrone (getVolume) : il ne joue jamais un instant trop fort. Le main
  // envoie ensuite chaque nouveau volume à tous les documents de la page
  // (setVolume).
  getVolume: 'media-page:get-volume',
  setVolume: 'media-page:set-volume'
} as const

// Commandes du lecteur, aux noms des actions de la Media Session. seekto
// (aller à un moment de la piste) part avec ce moment, en secondes.
export const MEDIA_ACTIONS = ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto'] as const
export type MediaAction = (typeof MEDIA_ACTIONS)[number]

// Position dans la piste, en secondes, à un instant donné : la barre de
// progression du lecteur (barre de temps) la fait avancer d'elle-même tant
// que la piste joue (mediaElapsed), sans attendre de nouvelles du main.
export interface MediaPosition {
  elapsed: number
  duration: number
  // Vitesse de lecture (1 : normale).
  rate: number
  // Moment où la position a été relevée (Date.now() du main).
  at: number
}

// Ce que joue un document (la page ou une de ses iframes), décrit par son
// script et vérifié par le main.
export interface MediaReport {
  // Un élément audio ou vidéo entendu joue. Sans élément entendu, ce que la
  // page dit de sa lecture dans sa Media Session ; null si elle n'en dit rien
  // (Chromium en juge alors, d'après le son qu'il entend).
  isPlaying: boolean | null
  // Le document a un élément entendu, que le lecteur peut lancer ou arrêter
  // lui-même quand la page n'a pas de gestionnaire.
  canControl: boolean
  // Media Session (navigator.mediaSession.metadata), vide si la page n'en dit rien.
  title: string
  artist: string
  // Adresse de la pochette (http, https ou data), null sans pochette.
  artwork: string | null
  // Actions pour lesquelles la page a un gestionnaire.
  actions: MediaAction[]
  // Position dans la piste ; null pour un direct ou une durée inconnue.
  position: MediaPosition | null
}

// Piste d'un onglet en son, telle que l'affiche la barre.
export interface MediaTrack {
  tabId: TabId
  // Espace de l'onglet : la barre en montre la couleur quand ce n'est pas
  // l'espace affiché. null dans une fenêtre privée.
  spaceId: SpaceId | null
  // Titre de la piste, sinon celui de la page.
  title: string
  // Artiste, sinon le nom du site.
  artist: string
  // Pochette, sinon l'icône du site ; null sans l'une ni l'autre.
  artwork: string | null
  isPlaying: boolean
  isMuted: boolean
  // Volume de l'onglet, de 0 à 1 (PLU-96) : le curseur du lecteur.
  volume: number
  // Lecture / pause possible : la page a un gestionnaire, ou un élément à piloter.
  canPlayPause: boolean
  canPrevious: boolean
  canNext: boolean
  // Position dans la piste, null sans durée connue (direct) : pas de barre de temps.
  position: MediaPosition | null
  // On peut aller à un autre moment de la piste (gestionnaire seekto de la
  // page, ou élément à piloter).
  canSeek: boolean
}

// Un onglet en son disparaît du lecteur ce délai après sa mise en pause, s'il
// n'a pas repris entre-temps.
export const MEDIA_PAUSE_HIDE_MS = 30_000

// Longueurs gardées au plus : un titre, une adresse de pochette (une image
// data: comprise).
const MAX_TEXT_LENGTH = 300
const MAX_ARTWORK_LENGTH = 200_000
// Pochettes proposées par une page qui sont examinées, au plus.
const MAX_ARTWORK_COUNT = 20
// Taille visée pour la pochette, en pixels : celle du lecteur, en écran haute
// densité.
const ARTWORK_TARGET_SIZE = 96

// Onglet dans la file du lecteur.
export interface MediaEntry {
  tabId: TabId
  // Moment de sa mise en pause (Date.now()), null tant qu'il joue.
  pausedAt: number | null
}

// Son d'un onglet, à chaque mise à jour de la file.
export interface MediaTabSound {
  id: TabId
  // La page joue (d'après son script, sinon d'après Chromium).
  isPlaying: boolean
  // Chromium entend la page (isCurrentlyAudible), ou elle joue alors qu'on a
  // coupé son son : c'est ce qui la fait entrer dans le lecteur.
  isHeard: boolean
}

// Met à jour la file des onglets en son, du plus récent au plus ancien :
// - un onglet qu'on entend y entre en tête ; un onglet qui reprend après une
//   pause repasse en tête ;
// - un onglet qui ne joue plus y reste, en pause, MEDIA_PAUSE_HIDE_MS au plus ;
// - un onglet fermé (absent de tabs) la quitte aussitôt.
export function updateMediaQueue(
  queue: readonly MediaEntry[],
  tabs: readonly MediaTabSound[],
  now: number
): MediaEntry[] {
  const soundOf = new Map(tabs.map((tab) => [tab.id, tab]))
  const started: MediaEntry[] = []
  const kept: MediaEntry[] = []
  for (const entry of queue) {
    const sound = soundOf.get(entry.tabId)
    if (!sound) continue
    if (sound.isPlaying || sound.isHeard) {
      if (entry.pausedAt === null) kept.push(entry)
      else started.push({ tabId: entry.tabId, pausedAt: null })
      continue
    }
    const pausedAt = entry.pausedAt ?? now
    if (now - pausedAt < MEDIA_PAUSE_HIDE_MS) kept.push({ tabId: entry.tabId, pausedAt })
  }
  const known = new Set(queue.map((entry) => entry.tabId))
  for (const sound of tabs) {
    if (!known.has(sound.id) && sound.isHeard) started.push({ tabId: sound.id, pausedAt: null })
  }
  return [...started, ...kept]
}

// Délai (en ms, depuis now) avant que le premier onglet en pause ne quitte la
// file ; null si aucun n'est en pause.
export function nextMediaExpiry(queue: readonly MediaEntry[], now: number): number | null {
  const ends = queue.flatMap(({ pausedAt }) =>
    pausedAt === null ? [] : [pausedAt + MEDIA_PAUSE_HIDE_MS - now]
  )
  return ends.length === 0 ? null : Math.max(0, Math.min(...ends))
}

// Commandes du lecteur : lecture / pause, piste précédente, piste suivante.
export type MediaCommand = 'playPause' | 'previous' | 'next'

// Pas des commandes « Reculer » et « Avancer », en secondes.
export const MEDIA_SEEK_STEP_S = 10
// Plus longue durée de piste acceptée d'une page : un peu plus d'une semaine.
const MAX_DURATION_S = 1_000_000

// Moment atteint par la piste à l'instant now : la position relevée, plus le
// temps écoulé depuis si elle joue, sans dépasser sa durée.
export function mediaElapsed(position: MediaPosition, isPlaying: boolean, now: number): number {
  const running = isPlaying ? (Math.max(0, now - position.at) / 1000) * position.rate : 0
  return Math.min(position.duration, Math.max(0, position.elapsed + running))
}

// Moment où aller pour « Revenir au début », « Reculer » ou « Avancer »,
// depuis le moment atteint, sans sortir de la piste.
export function mediaSeekTarget(
  command: 'restart' | 'backward' | 'forward',
  elapsed: number,
  duration: number
): number {
  if (command === 'restart') return 0
  const step = command === 'backward' ? -MEDIA_SEEK_STEP_S : MEDIA_SEEK_STEP_S
  return Math.min(duration, Math.max(0, elapsed + step))
}

// Temps lisible d'une barre de temps : « 0:07 », « 3:45 », « 1:02:03 ».
export function formatMediaTime(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = String(total % 60).padStart(2, '0')
  return hours > 0
    ? `${String(hours)}:${String(minutes).padStart(2, '0')}:${rest}`
    : `${String(minutes)}:${rest}`
}

// Vérifie une position envoyée par une page ; null si elle n'a pas la forme
// attendue (direct, durée inconnue). at : le moment de sa réception.
function parsePosition(value: unknown, at: number): MediaPosition | null {
  if (typeof value !== 'object' || value === null) return null
  const { elapsed, duration, rate } = value as Record<string, unknown>
  if (typeof elapsed !== 'number' || typeof duration !== 'number' || typeof rate !== 'number') {
    return null
  }
  if (![elapsed, duration, rate].every(Number.isFinite)) return null
  if (duration <= 0 || duration > MAX_DURATION_S || rate <= 0 || rate > 16) return null
  return { elapsed: Math.min(duration, Math.max(0, elapsed)), duration, rate, at }
}

// Commande à envoyer à la page pour un bouton du lecteur, d'après l'état de
// sa piste ; null si la page ne la propose pas.
export function mediaActionFor(
  track: Pick<MediaTrack, 'isPlaying' | 'canPlayPause' | 'canPrevious' | 'canNext'>,
  command: MediaCommand
): MediaAction | null {
  if (command === 'previous') return track.canPrevious ? 'previoustrack' : null
  if (command === 'next') return track.canNext ? 'nexttrack' : null
  if (!track.canPlayPause) return null
  return track.isPlaying ? 'pause' : 'play'
}

// Nom du site d'une adresse, pour l'artiste d'une piste qui n'en a pas :
// « youtube.com » pour https://www.youtube.com/watch?v=…
export function siteName(url: string): string {
  try {
    const { hostname } = new URL(url)
    return hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH)
}

// Seules les images web ou data: s'affichent dans la barre (sa politique de
// sécurité ne permet rien d'autre).
function isArtworkUrl(value: string): boolean {
  if (value.length > MAX_ARTWORK_LENGTH) return false
  if (value.startsWith('data:image/')) return true
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

// Plus grand côté annoncé par l'attribut sizes d'une image (« 96x96 128x128 »),
// 0 s'il n'en dit rien ; « any » (image vectorielle) convient à toute taille.
function artworkSize(sizes: string): number {
  if (/\bany\b/i.test(sizes)) return Number.POSITIVE_INFINITY
  let largest = 0
  for (const [, width = '0', height = '0'] of sizes.matchAll(/(\d+)x(\d+)/gi)) {
    largest = Math.max(largest, Math.min(Number(width), Number(height)))
  }
  return largest
}

// Pochette à afficher parmi celles de la Media Session : la plus petite qui
// couvre la taille du lecteur, sinon la plus grande. Les images sans taille
// annoncée passent après les autres.
export function pickArtwork(artwork: readonly { src: string; sizes: string }[]): string | null {
  const images = artwork
    .filter(({ src }) => isArtworkUrl(src))
    .map(({ src, sizes }) => ({ src, size: artworkSize(sizes) }))
  const fitting = images
    .filter(({ size }) => size >= ARTWORK_TARGET_SIZE)
    .sort((a, b) => a.size - b.size)[0]
  if (fitting) return fitting.src
  const largest = [...images].sort((a, b) => b.size - a.size)[0]
  return largest?.src ?? null
}

// Vérifie un rapport envoyé par le script d'une page : seul ce qui a la bonne
// forme est gardé, les textes sont raccourcis, et une seule pochette est
// choisie parmi celles que la page propose (artwork : [{ src, sizes }]).
// null s'il n'a pas la forme attendue. now : le moment de sa réception.
export function parseMediaReport(value: unknown, now: number): MediaReport | null {
  if (typeof value !== 'object' || value === null) return null
  const report = value as Record<string, unknown>
  const title = cleanText(report['title'])
  const artist = cleanText(report['artist'])
  const { isPlaying, canControl, artwork, actions } = report
  if (typeof canControl !== 'boolean') return null
  if (isPlaying !== null && typeof isPlaying !== 'boolean') return null
  if (title === null || artist === null || !Array.isArray(actions) || !Array.isArray(artwork)) {
    return null
  }
  const images = artwork.slice(0, MAX_ARTWORK_COUNT).flatMap((image: unknown) => {
    if (typeof image !== 'object' || image === null) return []
    const { src, sizes } = image as Record<string, unknown>
    return typeof src === 'string' ? [{ src, sizes: typeof sizes === 'string' ? sizes : '' }] : []
  })
  return {
    isPlaying,
    canControl,
    title,
    artist,
    artwork: pickArtwork(images),
    actions: MEDIA_ACTIONS.filter((action) => actions.includes(action)),
    position: parsePosition(report['position'], now)
  }
}
