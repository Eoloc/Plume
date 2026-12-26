// Note rapide (PLU-133) : une petite carte pour écrire par-dessus la page
// (Ctrl+E) ou par-dessus un autre logiciel (raccourci de l'ordinateur). Tailles, places,
// messages entre la carte et le main, et ce que devient le texte une fois
// refermé. Logique pure, sans Electron, testée par quick-note.test.ts.

import { formatDomain, isWebUrl } from './address.ts'
import type { Bounds } from './layout.ts'
import type { Point } from './motion-origin.ts'
import { parseInline, plainRun, runsText, serializeInline } from './notes-inline.ts'
import { blockText, parseNote, serializeNote } from './notes-markdown.ts'
import { MAX_NOTE_BYTES, MAX_NOTE_TITLE_LENGTH } from './notes.ts'

export interface Size {
  width: number
  height: number
}

// Taille de la carte, et place de son ombre autour d'elle dans sa vue : égales
// aux jetons --quick-* de tokens.css (le test le vérifie).
export const QUICK_NOTE_SIZE: Readonly<Size> = { width: 360, height: 348 }
export const QUICK_NOTE_SHADOW = { top: 32, side: 48, bottom: 64 } as const
// Écart avec le coin de la page à l'ouverture, puis le plus petit écart avec
// ses bords une fois déplacée.
const HOME_MARGIN = 18
const EDGE_MARGIN = 12

// Coin en bas à droite de la page où la souris s'arrête pour lever la feuille,
// et taille de celle-ci.
export const CORNER_ZONE = 12
export const CORNER_SIZE = 38
export const CORNER_VIEW_SIZE = 58
export const CORNER_DELAY_MS = 220

// Tirée hors du côté de la page (PLU-134) : distance à parcourir avant qu'elle
// se détache, et hauteur où la souris la tient ensuite, au milieu de son ciel.
export const QUICK_NOTE_PULL = 26
export const QUICK_NOTE_GRIP = 26

export const MAX_PASSAGE_LENGTH = 20_000
const UNTITLED_PASSAGE = 'Passage gardé'

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max))

// Dans une petite fenêtre, la carte se resserre pour rester entière.
export function quickNoteSize(area: Size): Size {
  return {
    width: Math.max(1, Math.min(QUICK_NOTE_SIZE.width, area.width - 2 * HOME_MARGIN)),
    height: Math.max(1, Math.min(QUICK_NOTE_SIZE.height, area.height - 2 * HOME_MARGIN))
  }
}

// Place de la carte dans la page. moved : son déplacement depuis sa place
// d'ouverture, en bas à droite ; elle suit donc ce coin quand la page change
// de taille.
export function placeQuickNote(area: Bounds, moved: Point = { x: 0, y: 0 }): Bounds {
  const size = quickNoteSize(area)
  const home = quickNoteHome(area)
  return { ...clampQuickNote({ x: home.x + moved.x, y: home.y + moved.y }, area), ...size }
}

export function quickNoteHome(area: Bounds): Point {
  const { width, height } = quickNoteSize(area)
  return {
    x: area.x + area.width - HOME_MARGIN - width,
    y: area.y + area.height - HOME_MARGIN - height
  }
}

export function clampQuickNote({ x, y }: Point, area: Bounds): Point {
  const { width, height } = quickNoteSize(area)
  return {
    x: clamp(x, area.x + EDGE_MARGIN, area.x + area.width - EDGE_MARGIN - width),
    y: clamp(y, area.y + EDGE_MARGIN, area.y + area.height - EDGE_MARGIN - height)
  }
}

// Vue de la carte : elle, et la place de son ombre. docked : de 0 (elle
// flotte) à 1 (posée à côté de la page, sans ombre : PLU-134).
export function quickNoteView({ x, y, width, height }: Bounds, docked = 0): Bounds {
  const { top, side, bottom } = QUICK_NOTE_SHADOW
  const margin = (size: number): number => Math.round(size * (1 - docked))
  return {
    x: Math.round(x) - margin(side),
    y: Math.round(y) - margin(top),
    width: Math.round(width) + 2 * margin(side),
    height: Math.round(height) + margin(top) + margin(bottom)
  }
}

// Vrai si la souris est dans les derniers pixels du coin en bas à droite.
export function isInCorner({ x, y }: Point, area: Bounds): boolean {
  const right = area.x + area.width
  const bottom = area.y + area.height
  return x >= right - CORNER_ZONE && x < right && y >= bottom - CORNER_ZONE && y < bottom
}

// Vrai si elle est sur la feuille levée, un triangle.
export function isOnCornerPaper({ x, y }: Point, area: Bounds): boolean {
  const fromRight = area.x + area.width - x
  const fromBottom = area.y + area.height - y
  return fromRight > 0 && fromBottom > 0 && fromRight + fromBottom <= CORNER_SIZE
}

export function cornerView(area: Bounds): Bounds {
  return {
    x: area.x + area.width - CORNER_VIEW_SIZE,
    y: area.y + area.height - CORNER_VIEW_SIZE,
    width: CORNER_VIEW_SIZE,
    height: CORNER_VIEW_SIZE
  }
}

// ----- Les messages -----

// D'où sort la carte : du coin où elle s'ouvre (raccourci, coin de papier), ou
// d'un point de la fenêtre (le bouton Apps).
export type QuickNoteOrigin = 'corner' | Point

// Ce qui est écrit dans une note, quand une autre page l'a changée ou qu'elle
// revient au démarrage.
export interface QuickText {
  title: string
  body: string
}

// Demande du main à la carte. Les places sont celles de la fenêtre (de
// l'écran, par-dessus un autre logiciel).
export type QuickNoteRequest =
  | {
      type: 'open'
      openId: number
      area: Bounds
      card: Bounds
      origin: QuickNoteOrigin
      // Passage gardé d'une page, en Markdown ; '' sinon.
      passage: string
      // Raccourci qui la referme, tel qu'on l'affiche (« Ctrl+E »), '' sans.
      keys: string
      // Seule par-dessus un autre logiciel, dans sa propre fenêtre.
      isAlone: boolean
      // Déjà posée à côté de la page (PLU-134) : aucun mouvement.
      isDocked: boolean
      // Ce qu'elle contient déjà, null pour une note neuve.
      text: QuickText | null
    }
  // La page a changé de taille ou de place.
  | { type: 'place'; area: Bounds; card: Bounds }
  // Un autre passage, la carte étant déjà ouverte.
  | { type: 'add'; passage: string }
  // Se replier et filer vers ce point ; null : se replier sur place. from : sa
  // place à côté de la page, null si elle flotte.
  | { type: 'close'; goal: Point | null; from: Bounds | null }
  // Tenue par son ciel : elle est près d'un bord où la poser (vrai), ou non.
  | { type: 'near'; isNear: boolean }
  // Grandir jusqu'à sa place à côté de la page. isNew : elle s'ouvre là.
  | { type: 'dock'; to: Bounds; isNew: boolean }
  // Sa place vient de changer : elle y est déjà.
  | { type: 'settle' }
  // Redevenir une carte qui flotte, depuis sa place (from). isHeld : elle est
  // tenue par la souris, qu'elle suit.
  | { type: 'undock'; area: Bounds; card: Bounds; from: Bounds; isHeld: boolean }
  // La même note a changé dans Notes, ou dans son fichier.
  | { type: 'text'; text: QuickText }

// Ce qui est écrit dans la carte, envoyé à chaque frappe.
export interface QuickNoteText {
  openId: number
  title: string
  body: string
}

export function isQuickNoteText(value: unknown): value is QuickNoteText {
  if (typeof value !== 'object' || value === null) return false
  const { openId, title, body } = value as Record<string, unknown>
  return (
    Number.isSafeInteger(openId) &&
    typeof title === 'string' &&
    title.length <= MAX_NOTE_TITLE_LENGTH &&
    typeof body === 'string' &&
    body.length <= MAX_NOTE_BYTES
  )
}

const MAX_COORDINATE = 100_000

export function isQuickNotePoint(value: unknown): value is Point {
  if (typeof value !== 'object' || value === null) return false
  const { x, y } = value as Record<string, unknown>
  return [x, y].every((part) => Number.isFinite(part) && Math.abs(part as number) < MAX_COORDINATE)
}

// Place de la carte à une image d'un mouvement.
export interface QuickNoteBox extends Bounds {
  // De 0 (elle flotte) à 1 (posée à côté de la page).
  docked: number
}

const isAtMost = (value: unknown, max: number): value is number =>
  typeof value === 'number' && value >= 0 && value <= max

export function isQuickNoteBox(value: unknown): value is QuickNoteBox {
  if (!isQuickNotePoint(value)) return false
  const { width, height, docked } = value as unknown as Record<string, unknown>
  return (
    [width, height].every((size) => isAtMost(size, MAX_COORDINATE) && size >= 1) &&
    isAtMost(docked, 1)
  )
}

// ----- Le texte -----

export interface Passage {
  text: string
  url: string
}

export function isPassage(value: unknown): value is Passage {
  if (typeof value !== 'object' || value === null) return false
  const { text, url } = value as Record<string, unknown>
  return (
    typeof text === 'string' &&
    text.trim() !== '' &&
    text.length <= MAX_PASSAGE_LENGTH &&
    typeof url === 'string' &&
    isWebUrl(url)
  )
}

// Passage d'une page, en Markdown : une citation, puis le lien de la page. Le
// texte du site n'y est que du texte : rien n'y devient de la mise en forme.
export function passageBody({ text, url }: Passage): string {
  const quote = text
    .split(/[\r\n\u2028\u2029]+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .map((line) => `> ${serializeInline([plainRun(line)])}`)
  const { href } = new URL(url)
  const link = serializeInline([{ ...plainRun(formatDomain(href)), href }])
  return `${quote.join('\n')}\n\n${link}\n`
}

export function isBlankNote({ title, body }: { title: string; body: string }): boolean {
  return title.trim() === '' && body.trim() === ''
}

// Note refermée sans titre : sa première ligne le devient, comme si on l'avait
// écrite en haut ; un simple passage s'appelle « Passage gardé ».
export function finishedNote({ title, body }: { title: string; body: string }): {
  title: string
  body: string
} {
  if (title.trim() !== '' || body.trim() === '') return { title: title.trim(), body }
  const note = parseNote(body)
  const isLink = (text: string): boolean => parseInline(text).every(({ href }) => href !== null)
  const index = note.blocks.findIndex(
    (block) => block.kind === 'p' && blockText(block).trim() !== '' && !isLink(block.text)
  )
  const block = note.blocks[index]
  if (!block) {
    // Ni passage ni ligne de texte : une liste, une case à cocher.
    const first = note.blocks.find((other) => blockText(other).trim() !== '')
    if (first && first.kind !== 'q') {
      return { title: titleFrom(blockText(first)), body }
    }
    return { title: UNTITLED_PASSAGE, body }
  }
  const text = runsText(parseInline(block.text)).trim()
  const first = titleFrom(text)
  // Trop longue pour un titre : elle reste aussi dans le texte.
  if (first !== text) return { title: first, body }
  const blocks = note.blocks.filter((other) => other !== block)
  return { title: first, body: blocks.length === 0 ? '' : serializeNote({ ...note, blocks }) }
}

function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= MAX_NOTE_TITLE_LENGTH) return line
  return `${line.slice(0, MAX_NOTE_TITLE_LENGTH - 1).trimEnd()}…`
}
