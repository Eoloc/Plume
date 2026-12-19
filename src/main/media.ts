// Ce que jouent les pages des onglets, pour le mini-lecteur de la barre
// (PLU-90, src/shared/media.ts). Le script des pages (src/preload/media-page.ts),
// ajouté à chaque session de pages, décrit ce que joue chaque document (la
// page et ses iframes) ; ce module vérifie ces rapports, retient pour chaque
// page le document qui joue, et lui transmet les commandes du lecteur.
//
// Seules les pages suivies par le gestionnaire d'onglets (watchPageMedia)
// sont écoutées : ni les interfaces de Plume, ni Plume Mail (sa propre
// session, sans ce script), ni les fenêtres surgissantes. Tout reste en
// mémoire : une page rechargée, ou qui change de site, repart de zéro.
//
// Volume des onglets (PLU-96) : ce module retient le volume de chaque page,
// le donne à chacun de ses documents qui le demande à son chargement, et
// envoie chaque nouveau volume à tous.
//
// Flèches gardées (PLU-102, holdMediaArrows) : quand un document retire ses
// gestionnaires précédent et suivant (YouTube, le temps d'une pub entre deux
// vidéos d'une playlist), ses flèches restent au plus MEDIA_ARROWS_HOLD_MS.
//
// Lecture aléatoire et répétition (PLU-103, src/shared/media-modes.ts) : lues
// sur les boutons du site par le script du document qui joue, sinon par
// celui d'un autre document de la page qui les a (le lecteur d'un site dans
// une iframe) ; c'est à ce document qu'on demande de cliquer.
//
// Réunions (PLU-104, src/shared/media-call.ts) : le document en réunion
// (micro ou caméra en marche, la page ou l'iframe d'une réunion Jitsi dans
// WorkAdventure) donne le micro, la caméra et « raccrocher » de la page, et
// reçoit leurs commandes. Ce module retient aussi le début de l'appel.

import { join } from 'node:path'
import { ipcMain, type WebFrameMain } from 'electron'
import {
  hasMediaSound,
  holdMediaArrows,
  isInCall,
  MEDIA_ARROWS_HOLD_MS,
  MEDIA_PAGE_CHANNELS,
  parseMediaReport,
  withHeldArrows,
  type MediaAction,
  type MediaArrowsHold,
  type MediaReport
} from '../shared/media'
import type { MediaModeKind } from '../shared/media-modes'

// Script des pages (src/preload/media-page.ts).
const MEDIA_PAGE_PRELOAD = join(__dirname, '../preload/media-page.js')

// Documents d'une page qui ont quelque chose à piloter, désignés par leur
// cadre (frameTreeNodeId, qui ne change pas quand le cadre change de
// document), du moins récent au plus récent à s'être mis à jouer.
interface PageMedia {
  frames: Map<number, MediaReport>
  // Flèches gardées de chaque document, avec le minuteur qui les retire.
  holds: Map<number, { hold: MediaArrowsHold; timer: NodeJS.Timeout }>
  // Début de la réunion en cours (Date.now()), null hors réunion.
  callSince: number | null
  onChange: () => void
}

const pages = new WeakMap<Electron.WebContents, PageMedia>()
// Volume de l'onglet de chaque page (PLU-96), de 0 à 1 ; 1 pour une page
// absente (fenêtre surgissante, page d'un onglet pas encore réglé).
const volumes = new WeakMap<Electron.WebContents, number>()

// Ajoute le script des pages à une session de pages (src/main/web-session.ts).
export function addMediaScript(webSession: Electron.Session): void {
  webSession.registerPreloadScript({ type: 'frame', filePath: MEDIA_PAGE_PRELOAD })
}

// Un document qui n'a plus rien : ni élément entendu, ni gestionnaire, ni
// titre, ni réunion.
function isEmpty(report: MediaReport): boolean {
  return (
    report.isPlaying !== true &&
    !report.canControl &&
    report.actions.length === 0 &&
    report.title === '' &&
    !isInCall(report)
  )
}

function isAlive(frame: WebFrameMain): boolean {
  return !frame.isDestroyed() && !frame.detached
}

// Cadre de la page désigné par son identifiant, s'il existe encore.
function frameOf(page: Electron.WebContents, id: number): WebFrameMain | null {
  return page.mainFrame.framesInSubtree.find((frame) => frame.frameTreeNodeId === id) ?? null
}

// Suit ce que joue la page d'un onglet ; onChange est appelée à chaque
// changement. Une nouvelle page (navigation, rechargement) efface tout.
export function watchPageMedia(page: Electron.WebContents, onChange: () => void): void {
  const known = pages.get(page)
  if (known) {
    known.onChange = onChange
    return
  }
  const media: PageMedia = { frames: new Map(), holds: new Map(), callSince: null, onChange }
  pages.set(page, media)
  page.on('did-navigate', () => {
    for (const id of [...media.holds.keys()]) setHold(media, id, null)
    media.callSince = null
    if (media.frames.size === 0) return
    media.frames.clear()
    media.onChange()
  })
  page.once('destroyed', () => {
    for (const id of [...media.holds.keys()]) setHold(media, id, null)
  })
}

// Garde (ou ne garde plus) les flèches d'un document. Le délai passé, elles
// disparaissent d'elles-mêmes.
function setHold(media: PageMedia, id: number, hold: MediaArrowsHold | null): void {
  const known = media.holds.get(id)
  if (known?.hold === hold) return
  if (known) clearTimeout(known.timer)
  if (!hold) {
    media.holds.delete(id)
    return
  }
  const timer = setTimeout(
    () => {
      if (media.holds.get(id)?.hold !== hold) return
      media.holds.delete(id)
      media.onChange()
    },
    Math.max(0, hold.since + MEDIA_ARROWS_HOLD_MS - Date.now())
  )
  media.holds.set(id, { hold, timer })
}

// Document qui reçoit les commandes : le dernier à s'être mis à jouer, sinon
// celui qui a un son pilotable (PLU-97 ; le document principal d'abord : une
// vidéo de la page plutôt qu'une iframe), sinon le document principal s'il a
// de quoi être piloté, sinon le dernier signalé.
function leadOf(page: Electron.WebContents): [WebFrameMain, MediaReport] | null {
  const media = pages.get(page)
  if (!media || page.isDestroyed()) return null
  const entries = [...media.frames].flatMap(([id, report]): [WebFrameMain, MediaReport][] => {
    const frame = frameOf(page, id)
    if (frame && isAlive(frame)) {
      return [[frame, withHeldArrows(report, media.holds.get(id)?.hold ?? null)]]
    }
    // Iframe retirée de la page : elle ne joue plus rien.
    media.frames.delete(id)
    setHold(media, id, null)
    return []
  })
  const isMain = ([frame]: [WebFrameMain, MediaReport]): boolean =>
    frame.frameTreeNodeId === page.mainFrame.frameTreeNodeId
  const sounding = entries.filter(([, report]) => hasMediaSound(report))
  return (
    entries.findLast(([, report]) => report.isPlaying === true) ??
    sounding.find(isMain) ??
    sounding.at(-1) ??
    entries.find(isMain) ??
    entries.at(-1) ??
    null
  )
}

// Document qui a le bouton d'aléatoire ou de répétition du site : celui qui
// joue, sinon un autre document de la page qui l'a.
function modeFrameOf(
  page: Electron.WebContents,
  kind: MediaModeKind
): [WebFrameMain, MediaReport] | null {
  const lead = leadOf(page)
  if (!lead) return null
  if (lead[1][kind] !== null) return lead
  const media = pages.get(page)
  for (const [id, report] of media?.frames ?? []) {
    if (report[kind] === null) continue
    const frame = frameOf(page, id)
    if (frame && isAlive(frame)) return [frame, report]
  }
  return null
}

// Document en réunion : le dernier signalé qui a le micro ou la caméra en marche.
function callFrameOf(page: Electron.WebContents): [WebFrameMain, MediaReport] | null {
  const media = pages.get(page)
  if (!media || page.isDestroyed()) return null
  for (const [id, report] of [...media.frames].reverse()) {
    if (!isInCall(report)) continue
    const frame = frameOf(page, id)
    if (frame && isAlive(frame)) return [frame, report]
  }
  return null
}

// Ce que joue la page (son document qui joue), null si elle n'a rien
// signalé ; le micro, la caméra et « raccrocher » de son document en réunion.
export function pageMedia(page: Electron.WebContents): MediaReport | null {
  const report = leadOf(page)?.[1]
  if (!report) return null
  const call = callFrameOf(page)?.[1]
  return {
    ...report,
    shuffle: modeFrameOf(page, 'shuffle')?.[1].shuffle ?? null,
    repeat: modeFrameOf(page, 'repeat')?.[1].repeat ?? null,
    microphone: call?.microphone ?? null,
    camera: call?.camera ?? null,
    canHangUp: call?.canHangUp ?? false,
    fallbackDevices: call?.fallbackDevices ?? []
  }
}

// Début de la réunion de la page (Date.now()), null hors réunion.
export function pageCallSince(page: Electron.WebContents): number | null {
  return pages.get(page)?.callSince ?? null
}

// Micro, caméra ou « raccrocher » d'une réunion (PLU-104), envoyé à son document.
export function sendCallAction(
  page: Electron.WebContents,
  action: 'togglemicrophone' | 'togglecamera' | 'hangup'
): void {
  if (page.isDestroyed()) return
  callFrameOf(page)?.[0].send(MEDIA_PAGE_CHANNELS.command, action)
}

// Clique le bouton d'aléatoire ou de répétition du site (PLU-103), dans le
// document qui l'a ; rien s'il n'y en a pas.
export function sendMediaMode(page: Electron.WebContents, kind: MediaModeKind): void {
  if (page.isDestroyed()) return
  modeFrameOf(page, kind)?.[0].send(MEDIA_PAGE_CHANNELS.command, kind)
}

// Envoie une commande du lecteur au document qui joue (à défaut, à la page) ;
// time : le moment où aller, en secondes, pour seekto.
export function sendMediaAction(
  page: Electron.WebContents,
  action: MediaAction,
  time?: number
): void {
  if (page.isDestroyed()) return
  const frame = leadOf(page)?.[0] ?? page.mainFrame
  frame.send(MEDIA_PAGE_CHANNELS.command, action, time)
}

// Volume de l'onglet d'une page (PLU-96), appliqué par le script des pages
// dans chacun de ses documents (la page et ses iframes). Chaque nouveau
// document le demande lui-même au main dès son chargement : à régler dès la
// création de la page, avant qu'elle ne charge quoi que ce soit.
export function setPageVolume(page: Electron.WebContents, volume: number): void {
  if (volumes.get(page) === volume) return
  volumes.set(page, volume)
  if (page.isDestroyed()) return
  for (const frame of page.mainFrame.framesInSubtree) {
    // Documents sans script (pages internes, about:blank) : le message se perd.
    if (isAlive(frame)) frame.send(MEDIA_PAGE_CHANNELS.setVolume, volume)
  }
}

// À appeler une seule fois au démarrage : le canal est commun à toutes les pages.
export function registerMedia(): void {
  // Message synchrone : la page attend la réponse, qui doit toujours partir.
  ipcMain.on(MEDIA_PAGE_CHANNELS.getVolume, (event) => {
    event.returnValue = volumes.get(event.sender) ?? 1
  })
  ipcMain.on(MEDIA_PAGE_CHANNELS.report, (event, message: unknown) => {
    const media = pages.get(event.sender)
    const frame = event.senderFrame
    if (!media || !frame || !isAlive(frame) || !/^https?:/.test(frame.url)) return
    const now = Date.now()
    const report = parseMediaReport(message, now)
    if (!report) return
    const id = frame.frameTreeNodeId
    const previous = media.frames.get(id)
    setHold(
      media,
      id,
      isEmpty(report)
        ? null
        : holdMediaArrows(
            media.holds.get(id)?.hold ?? null,
            previous?.actions ?? [],
            report.actions,
            now
          )
    )
    // Un document qui se met à jouer passe en dernier : c'est lui qu'on pilote.
    if (isEmpty(report) || (report.isPlaying === true && previous?.isPlaying !== true)) {
      media.frames.delete(id)
    }
    if (!isEmpty(report)) media.frames.set(id, report)
    // Début de l'appel : la première réunion signalée ; il prend fin quand
    // plus aucun document de la page n'est en réunion.
    const isCalling = [...media.frames.values()].some(isInCall)
    if (!isCalling) media.callSince = null
    else media.callSince ??= now
    if (previous || !isEmpty(report)) media.onChange()
  })
}
