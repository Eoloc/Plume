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
// Qui est dans le lecteur (PLU-97) : tout onglet dont la page a un son
// pilotable (hasMediaSound), même en pause ou jamais lancé, et tout onglet
// qu'on entend. Les vidéos décoratives (isSoundElement) n'y entrent pas.
//
// Réunions (PLU-104, src/shared/media-call.ts) : un onglet dont la page a le
// micro ou la caméra en marche entre aussi dans le lecteur, même sans son ;
// ses boutons micro, caméra et raccrocher prennent la place des flèches.
//
// Rien de tout cela n'est enregistré : les métadonnées restent en mémoire, le
// temps que l'onglet est ouvert.

import type { TabId } from './ipc'
import {
  parseCallDevices,
  parseCallState,
  type CallDevice,
  type CallDeviceState
} from './media-call.ts'
import { parseRepeat, parseShuffle, type MediaRepeat, type MediaShuffle } from './media-modes.ts'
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
// (aller à un moment de la piste) part avec ce moment, en secondes ; les
// trois dernières sont celles d'une réunion (PLU-104).
export const MEDIA_ACTIONS = [
  'play',
  'pause',
  'previoustrack',
  'nexttrack',
  'seekto',
  'togglemicrophone',
  'togglecamera',
  'hangup'
] as const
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
  // Le document a un élément (entendu, ou son jamais lancé) que le lecteur
  // peut lancer ou arrêter lui-même quand la page n'a pas de gestionnaire.
  canControl: boolean
  // Cet élément est un vrai son (isSoundElement), pas une vidéo décorative
  // ni un petit bruit d'interface (PLU-97).
  hasSoundElement: boolean
  // Media Session (navigator.mediaSession.metadata), vide si la page n'en dit rien.
  title: string
  artist: string
  // Adresse de la pochette (http, https ou data), null sans pochette.
  artwork: string | null
  // Actions pour lesquelles la page a un gestionnaire.
  actions: MediaAction[]
  // Position dans la piste ; null pour un direct ou une durée inconnue.
  position: MediaPosition | null
  // Lecture aléatoire et répétition, lues sur les boutons du site (PLU-103,
  // src/shared/media-modes.ts) ; null : le site n'a pas ce bouton.
  shuffle: MediaShuffle | null
  repeat: MediaRepeat | null
  // Réunion (PLU-104, src/shared/media-call.ts) : micro et caméra, null si
  // le document ne les utilise pas ; la page a un gestionnaire « raccrocher » ;
  // périphériques que seul Plume peut couper (le site n'a ni gestionnaire ni
  // bouton : repli Plume, que le site ne montre pas).
  microphone: CallDeviceState | null
  camera: CallDeviceState | null
  canHangUp: boolean
  fallbackDevices: CallDevice[]
}

// Le document est en réunion : il a le micro ou la caméra en marche (même coupés).
export function isInCall(report: Pick<MediaReport, 'microphone' | 'camera'>): boolean {
  return report.microphone !== null || report.camera !== null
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
  // L'onglet a joué depuis son entrée dans le lecteur ; false : chargé sans
  // jamais être lancé (PLU-97), son bouton lecture est mis en avant.
  hasStarted: boolean
  isMuted: boolean
  // Volume de l'onglet, de 0 à 1 (PLU-96) : le curseur du lecteur.
  volume: number
  // Lecture / pause possible : la page a un gestionnaire, ou un élément à piloter.
  canPlayPause: boolean
  // Flèches précédent et suivant affichées (mediaPreviousOf, holdMediaArrows).
  canPrevious: boolean
  canNext: boolean
  // Précédent revient au début de la piste : la page ne propose pas de piste
  // précédente, mais on peut aller à un autre moment (PLU-102).
  previousRestarts: boolean
  // Position dans la piste, null sans durée connue (direct) : pas de barre de temps.
  position: MediaPosition | null
  // On peut aller à un autre moment de la piste (gestionnaire seekto de la
  // page, ou élément à piloter).
  canSeek: boolean
  // Lecture aléatoire et répétition du site (PLU-103) ; null : pas de bouton.
  shuffle: MediaShuffle | null
  repeat: MediaRepeat | null
  // Réunion (PLU-104) : micro et caméra (null : pas utilisés, ou pas en
  // réunion), raccrocher possible, périphériques coupés par le repli Plume,
  // et début de l'appel (Date.now() du main), null hors réunion.
  microphone: CallDeviceState | null
  camera: CallDeviceState | null
  canHangUp: boolean
  fallbackDevices: CallDevice[]
  callSince: number | null
}

// Un onglet entendu dont la page n'a pas de son pilotable (Web Audio d'un
// jeu, son d'une page sans élément audio ni Media Session) quitte le lecteur
// ce délai après s'être tu. Un onglet qui a un son pilotable, lui, y reste
// tant qu'il est ouvert sur la même page (PLU-97).
export const MEDIA_PAUSE_HIDE_MS = 30_000

// Plus courte durée d'un son, en secondes : en dessous, c'est un bruit
// d'interface (notification, clic) ou une vidéo d'ambiance, pas un son à
// piloter depuis le lecteur.
export const MIN_SOUND_DURATION_S = 10

// Ce que le script d'une page sait d'un élément audio ou vidéo, pour juger
// si c'est un son à mettre dans le lecteur (isSoundElement).
export interface MediaElementFacts {
  // Il a une source (src, <source> choisie, flux).
  hasSource: boolean
  // Durée en secondes : NaN tant qu'elle est inconnue, Infinity pour un direct.
  duration: number
  // Muet (par la page, ou par le visiteur dans le lecteur du site).
  isMuted: boolean
  // Rejoue en boucle (attribut loop).
  isLooping: boolean
  // Contrôles du navigateur affichés (attribut controls).
  hasControls: boolean
  // On l'a déjà entendu jouer.
  wasHeard: boolean
}

// Un élément audio ou vidéo est un son à piloter depuis le lecteur (PLU-97)
// s'il a une source, dure au moins MIN_SOUND_DURATION_S (ou est un direct,
// ou n'a pas encore de durée connue) et, s'il n'a jamais été entendu, n'est
// ni muet ni une boucle sans contrôles : les vidéos décoratives (fond de page
// d'un site vitrine, aperçu au survol, pub muette) n'y entrent pas. « Sans
// contrôles » seul ne suffit pas : YouTube ou Spotify dessinent les leurs.
export function isSoundElement(facts: MediaElementFacts): boolean {
  if (!facts.hasSource) return false
  if (Number.isFinite(facts.duration) && facts.duration < MIN_SOUND_DURATION_S) return false
  if (facts.wasHeard) return true
  if (facts.isMuted) return false
  return !(facts.isLooping && !facts.hasControls)
}

// Un document a un son pilotable (PLU-97) : un vrai son (isSoundElement), ou
// une Media Session qui annonce une piste ou propose lecture / pause
// (Spotify, Deezer…, même avant le premier morceau).
export function hasMediaSound(
  report: Pick<MediaReport, 'hasSoundElement' | 'title' | 'actions'>
): boolean {
  return (
    report.hasSoundElement ||
    report.title !== '' ||
    report.actions.includes('play') ||
    report.actions.includes('pause')
  )
}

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
  // Moment de son entrée dans le lecteur (Date.now()).
  addedAt: number
  // Moment où il s'est mis à jouer, null tant qu'il ne joue pas.
  startedAt: number | null
  // Dernier moment où on l'a entendu (sa mise en pause), null s'il n'a
  // jamais joué depuis son entrée.
  heardAt: number | null
  // Moment où il quittera le lecteur (entendu sans son pilotable, et qui
  // s'est tu : MEDIA_PAUSE_HIDE_MS après), null s'il y reste.
  leavesAt: number | null
  // Retiré du lecteur (×) jusqu'à ce qu'il rejoue : toujours suivi, mais
  // pas affiché.
  isDismissed: boolean
  // Moment où on l'a choisi pour le mettre en grand dans le lecteur
  // (PLU-105, promoteMedia), null s'il n'est pas choisi. Un seul onglet de la
  // file l'est à la fois.
  chosenAt: number | null
  // En réunion (PLU-104) ; absent sinon.
  inCall?: true
}

// Son d'un onglet, à chaque mise à jour de la file.
export interface MediaTabSound {
  id: TabId
  // La page joue (d'après son script, sinon d'après Chromium).
  isPlaying: boolean
  // Chromium entend la page (isCurrentlyAudible), ou elle joue alors qu'on a
  // coupé son son.
  isHeard: boolean
  // La page a un son pilotable (hasMediaSound), même en pause ou jamais lancé.
  hasSound: boolean
  // La page est en réunion (PLU-104, isInCall) : micro ou caméra en marche.
  inCall?: boolean
}

// Rang d'un onglet dans la file (PLU-97), du plus important au moins important :
// 0. il joue, le plus récemment lancé d'abord ;
// 1. il est en réunion (PLU-104), la plus récente d'abord : devant une
//    musique en pause, pas devant une musique qui joue. Les voix des autres
//    participants vont et viennent : la réunion ne change pas de rang pour
//    autant ;
// 2. il est en pause, du plus récemment entendu au plus ancien : « ce que
//    j'écoute en ce moment » ;
// 3. il a été chargé sans jamais être lancé, du plus récent au plus ancien.
function mediaRank(entry: MediaEntry): [group: number, time: number] {
  if (entry.inCall) return [1, entry.addedAt]
  if (entry.startedAt !== null) return [0, entry.startedAt]
  if (entry.heardAt !== null) return [2, entry.heardAt]
  return [3, entry.addedAt]
}

// Onglet choisi pour être en grand (PLU-105) dont le choix tient encore :
// aucune autre piste ne s'est mise à jouer depuis. Une réunion ne compte
// pas : les voix des participants la font « jouer » sans qu'on ait rien lancé.
// null sans choix, ou si une autre piste l'a emporté depuis.
export function chosenMedia(queue: readonly MediaEntry[]): TabId | null {
  const chosen = queue.find((entry) => entry.chosenAt !== null)
  if (!chosen || chosen.chosenAt === null) return null
  const { chosenAt } = chosen
  const overtaken = queue.some(
    (entry) =>
      entry !== chosen && !entry.inCall && entry.startedAt !== null && entry.startedAt > chosenAt
  )
  return overtaken ? null : chosen.tabId
}

// File dans l'ordre du lecteur : l'onglet choisi (chosenMedia) en tête,
// devant tout le reste, puis les autres par rang (mediaRank). La première
// piste est celle que le lecteur affiche en grand.
export function sortMediaQueue(queue: readonly MediaEntry[]): MediaEntry[] {
  const chosen = chosenMedia(queue)
  return [...queue].sort((a, b) => {
    if (a.tabId === chosen || b.tabId === chosen) return a.tabId === chosen ? -1 : 1
    const [groupA, timeA] = mediaRank(a)
    const [groupB, timeB] = mediaRank(b)
    return groupA - groupB || timeB - timeA
  })
}

// Met la piste d'un onglet de la file en grand dans le lecteur (PLU-105) :
// elle passe en tête, à la place du choix précédent, et y reste tant
// qu'aucune autre piste ne se met à jouer (chosenMedia). Rien ne change si
// l'onglet n'est pas dans la file.
export function promoteMedia(
  queue: readonly MediaEntry[],
  tabId: TabId,
  now: number
): MediaEntry[] {
  if (!queue.some((entry) => entry.tabId === tabId)) return [...queue]
  return sortMediaQueue(
    queue.map((entry) => ({ ...entry, chosenAt: entry.tabId === tabId ? now : null }))
  )
}

// Met à jour la file des onglets en son, dans l'ordre de sortMediaQueue :
// - un onglet y entre dès que sa page a un son pilotable (chargé, sans passer
//   devant ce qui joue), ou dès qu'on l'entend ;
// - il y reste en pause tant que sa page a ce son ; un onglet entendu sans
//   son pilotable la quitte MEDIA_PAUSE_HIDE_MS après s'être tu, un onglet
//   jamais lancé dont la page n'a plus de son aussitôt ;
// - un onglet fermé (absent de tabs) la quitte aussitôt ; une navigation
//   aussi (src/main/tabs.ts), et il y revient si la nouvelle page a un son ;
// - un onglet retiré (×) qui se remet à jouer revient ;
// - un onglet en réunion (PLU-104) entre, même sans son, et ne peut pas être
//   retiré ; à la fin de la réunion, il quitte aussitôt la file s'il n'a pas
//   d'autre son ;
// - le choix d'une piste à mettre en grand (PLU-105) tombe dès qu'une autre
//   piste se met à jouer : il ne revient pas quand celle-ci s'arrête.
export function updateMediaQueue(
  queue: readonly MediaEntry[],
  tabs: readonly MediaTabSound[],
  now: number
): MediaEntry[] {
  const entryOf = new Map(queue.map((entry) => [entry.tabId, entry]))
  const next: MediaEntry[] = []
  for (const sound of tabs) {
    const known = entryOf.get(sound.id)
    const isPlaying = sound.isPlaying || sound.isHeard
    const inCall = sound.inCall === true
    if (!known) {
      // Une page qui joue sans qu'on l'entende ni qu'elle ait de son
      // pilotable (vidéo muette) n'entre pas.
      if (!sound.isHeard && !sound.hasSound && !inCall) continue
      const entry: MediaEntry = {
        tabId: sound.id,
        addedAt: now,
        startedAt: sound.isHeard ? now : null,
        heardAt: sound.isHeard ? now : null,
        leavesAt: null,
        isDismissed: false,
        chosenAt: null
      }
      next.push(inCall ? { ...entry, inCall: true } : entry)
      continue
    }
    const { inCall: wasInCall = false, ...entry } = known
    if (inCall) {
      next.push({
        ...entry,
        startedAt: isPlaying ? (entry.startedAt ?? now) : null,
        heardAt: isPlaying ? now : entry.heardAt,
        leavesAt: null,
        isDismissed: false,
        inCall: true
      })
      continue
    }
    // Fin de la réunion : la piste part avec elle.
    if (wasInCall && !isPlaying && !sound.hasSound) continue
    if (isPlaying) {
      next.push({
        ...entry,
        startedAt: entry.startedAt ?? now,
        heardAt: now,
        leavesAt: null,
        isDismissed: entry.startedAt === null ? false : entry.isDismissed
      })
      continue
    }
    // Il ne joue pas, ou plus : sa mise en pause est le dernier moment où on
    // l'a entendu.
    const paused: MediaEntry = {
      ...entry,
      startedAt: null,
      heardAt: entry.startedAt === null ? entry.heardAt : now
    }
    if (sound.hasSound) {
      next.push({ ...paused, leavesAt: null })
      continue
    }
    if (paused.heardAt === null) continue
    const leavesAt = entry.leavesAt ?? now + MEDIA_PAUSE_HIDE_MS
    if (now < leavesAt) next.push({ ...paused, leavesAt })
  }
  const chosen = chosenMedia(next)
  return sortMediaQueue(
    next.map((entry) =>
      entry.chosenAt !== null && entry.tabId !== chosen ? { ...entry, chosenAt: null } : entry
    )
  )
}

// Retire un onglet du lecteur (×), jusqu'à ce qu'il rejoue ou change de page.
// S'il était choisi pour être en grand (PLU-105), le choix tombe avec lui.
export function dismissMedia(queue: readonly MediaEntry[], tabId: TabId): MediaEntry[] {
  return queue.map((entry) =>
    entry.tabId === tabId ? { ...entry, isDismissed: true, chosenAt: null } : entry
  )
}

// Délai (en ms, depuis now) avant que le premier onglet sur le départ ne
// quitte la file ; null si aucun ne doit partir.
export function nextMediaExpiry(queue: readonly MediaEntry[], now: number): number | null {
  const ends = queue.flatMap(({ leavesAt }) => (leavesAt === null ? [] : [leavesAt - now]))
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

// Ce que fait le bouton précédent (PLU-102), comme dans les lecteurs de
// musique : la piste précédente de la page si elle en propose une (son
// gestionnaire), sinon le retour au début de la piste si on peut s'y déplacer
// (vidéo YouTube seule, simple <audio>…) ; null : pas de flèche.
export function mediaPreviousOf(
  actions: readonly MediaAction[],
  canSeek: boolean
): 'track' | 'restart' | null {
  if (actions.includes('previoustrack')) return 'track'
  return canSeek ? 'restart' : null
}

// Flèches gardées (PLU-102). YouTube retire ses gestionnaires « précédent »
// et « suivant » à chaque nouvelle vidéo d'une playlist, le temps de la pub,
// puis les remet. Les flèches qu'une page vient de retirer toutes les deux
// restent donc dans le lecteur au plus ce délai (une ou deux pubs), au lieu
// de disparaître puis de revenir. Une page qui n'en retire qu'une (fin de la
// playlist) est crue sur parole.
export const MEDIA_ARROWS_HOLD_MS = 60_000

export interface MediaArrowsHold {
  // Flèches gardées : previoustrack, nexttrack, ou les deux.
  actions: MediaAction[]
  // Moment où la page les a retirées.
  since: number
}

function isArrow(action: MediaAction): boolean {
  return action === 'previoustrack' || action === 'nexttrack'
}

// Flèches à garder après un nouveau rapport d'un document : before et after,
// les actions de la page avant et après (sans les flèches gardées) ; hold,
// celles qu'on gardait déjà. null : rien à garder (la page en propose de
// nouveau, ou le délai est passé).
export function holdMediaArrows(
  hold: MediaArrowsHold | null,
  before: readonly MediaAction[],
  after: readonly MediaAction[],
  now: number
): MediaArrowsHold | null {
  if (after.some(isArrow)) return null
  if (hold) return now - hold.since < MEDIA_ARROWS_HOLD_MS ? hold : null
  const lost = before.filter(isArrow)
  return lost.length > 0 ? { actions: lost, since: now } : null
}

// Rapport d'un document avec les flèches qu'on garde (holdMediaArrows).
export function withHeldArrows(report: MediaReport, hold: MediaArrowsHold | null): MediaReport {
  if (!hold) return report
  return {
    ...report,
    actions: MEDIA_ACTIONS.filter(
      (action) => report.actions.includes(action) || hold.actions.includes(action)
    )
  }
}

// Commande à envoyer à la page pour un bouton du lecteur, d'après l'état de
// sa piste ; null si la page ne la propose pas, ou si précédent revient au
// début de la piste (une commande seekto, envoyée à part).
export function mediaActionFor(
  track: Pick<
    MediaTrack,
    'isPlaying' | 'canPlayPause' | 'canPrevious' | 'canNext' | 'previousRestarts'
  >,
  command: MediaCommand
): MediaAction | null {
  if (command === 'previous') {
    return track.canPrevious && !track.previousRestarts ? 'previoustrack' : null
  }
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
  const { isPlaying, canControl, hasSoundElement, artwork, actions } = report
  if (typeof canControl !== 'boolean' || typeof hasSoundElement !== 'boolean') return null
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
    // Un vrai son a toujours un élément à piloter.
    hasSoundElement: hasSoundElement && canControl,
    title,
    artist,
    artwork: pickArtwork(images),
    actions: MEDIA_ACTIONS.filter((action) => actions.includes(action)),
    position: parsePosition(report['position'], now),
    shuffle: parseShuffle(report['shuffle']),
    repeat: parseRepeat(report['repeat']),
    microphone: parseCallState(report['microphone']),
    camera: parseCallState(report['camera']),
    canHangUp: report['canHangUp'] === true,
    fallbackDevices: parseCallDevices(report['fallbackDevices'])
  }
}
