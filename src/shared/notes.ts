// Notes (PLU-131) : types et contrat entre la page plume://notes
// (src/renderer/notes.ts, son preload src/preload/notes.ts) et le main
// (src/main/notes/). La page ne connaît que des identifiants, jamais un
// chemin : le main seul lit et écrit les fichiers.

import type { WindowState } from './ipc'
import type { SpellingApi } from './spelling'

export type NoteId = string
// Dossier d'une note ; '' : aucun dossier.
export type NoteFolderId = string

export const MAX_NOTE_TITLE_LENGTH = 200
export const MAX_FOLDER_NAME_LENGTH = 80
// Au-delà, Plume ne lit pas le fichier et n'y touche pas.
export const MAX_NOTE_BYTES = 5 * 1024 * 1024
export const MAX_NOTE_SEARCH_LENGTH = 200

// Pourquoi une note ne se modifie pas : fichier trop gros, pas en UTF-8, ou
// encore dans le nuage (OneDrive, iCloud Drive), pas arrivé sur cet ordinateur.
export type NoteLock = 'size' | 'encoding' | 'cloud'

export interface NoteSummary {
  id: NoteId
  // '' : sans titre.
  title: string
  folderId: NoteFolderId
  // Heure de création, à l'heure du lieu où elle a été écrite
  // (« 2026-12-25T09:42:00+01:00 ») : c'est celle de son ciel.
  created: string
  // Dernière modification, en millisecondes.
  modified: number
  // Ses premiers mots.
  excerpt: string
  // Change avec le contenu du fichier.
  revision: string
  lock: NoteLock | null
}

export interface NoteFolder {
  id: NoteFolderId
  name: string
}

// Ce qui empêche d'écrire : dossier introuvable (clé débranchée, OneDrive
// déplacé), ou refus du système. Ce qui vient d'être écrit est gardé par
// Plume, et rejoint le dossier dès que possible.
export type NotesProblem = 'missing' | 'readOnly'

export interface NotesState {
  // Faux tant qu'aucun dossier n'est choisi (première ouverture).
  isChosen: boolean
  // Faux pendant la première lecture du dossier.
  isReady: boolean
  problem: NotesProblem | null
  folders: NoteFolder[]
  // De la plus récemment modifiée à la plus ancienne.
  notes: NoteSummary[]
}

export interface NoteContent {
  id: NoteId
  title: string
  // Markdown de la note, sans l'en-tête du fichier.
  body: string
  revision: string
}

// Ce que la page vient d'écrire. base : révision du texte dont elle est
// partie ; si le fichier a changé ailleurs depuis, les deux sont gardés.
export interface NoteDraft {
  id: NoteId
  body: string
  base: string
}

export interface NoteSaved {
  id: NoteId
  revision: string
  // Titre de l'autre version gardée à côté, null sans conflit.
  otherVersion: string | null
}

// Réponse à une action : de quoi l'annuler (undo), ou pourquoi elle n'a pas eu lieu.
export type NotesResult =
  | { ok: true; id: string | null; undoId: number | null }
  | { ok: false; reason: 'exists' | 'name' | 'failed' }

// Demande du main à la page : « Nouvelle note » (palette), ou ouvrir celle-ci
// (« Gardé dans Notes · Ouvrir », PLU-133).
export type NotesRequest = 'new' | { open: NoteId }

export interface NotesApi {
  getState: () => Promise<NotesState>
  onStateChange: (listener: (state: NotesState) => void) => () => void
  // Ouvre le choix d'un dossier du système.
  chooseFolder: () => void
  read: (id: NoteId) => Promise<NoteContent | null>
  // Notes dont le titre ou le texte contient ces mots, sans accents ni majuscules.
  search: (text: string) => Promise<NoteId[]>
  create: (folderId: NoteFolderId) => Promise<NotesResult>
  // Envoyé à chaque frappe : le main l'écrit après une courte pause, et
  // toujours avant de fermer.
  draft: (draft: NoteDraft) => void
  draftTitle: (id: NoteId, title: string) => void
  // On quitte le titre : le fichier prend son nom.
  commitTitle: (id: NoteId) => void
  onSaved: (listener: (saved: NoteSaved) => void) => () => void
  move: (id: NoteId, folderId: NoteFolderId) => Promise<NotesResult>
  remove: (id: NoteId) => Promise<NotesResult>
  createFolder: (name: string) => Promise<NotesResult>
  renameFolder: (id: NoteFolderId, name: string) => Promise<NotesResult>
  // Ses notes en sortent, puis il part à la corbeille.
  removeFolder: (id: NoteFolderId) => Promise<NotesResult>
  undo: (undoId: number) => Promise<boolean>
  openLink: (url: string) => void
  onRequest: (listener: (request: NotesRequest) => void) => () => void
  spelling: SpellingApi
  // État de la fenêtre : le ciel ne bouge que si on le regarde.
  windowControls: {
    getState: () => Promise<WindowState>
    onStateChange: (listener: (state: WindowState) => void) => () => void
  }
}

export function isNoteId(value: unknown): value is NoteId {
  return typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
}

export function isNoteFolderId(value: unknown): value is NoteFolderId {
  return value === '' || isNoteId(value)
}

export function isNoteTitle(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_NOTE_TITLE_LENGTH
}

export function isNoteFolderName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_FOLDER_NAME_LENGTH
}

export function isNoteDraft(value: unknown): value is NoteDraft {
  if (typeof value !== 'object' || value === null) return false
  const { id, body, base } = value as Record<string, unknown>
  return (
    isNoteId(id) &&
    typeof body === 'string' &&
    body.length <= MAX_NOTE_BYTES &&
    typeof base === 'string' &&
    base.length <= 64
  )
}

// Heure (de 0 à 24) écrite dans une date, sans la ramener à l'heure d'ici :
// une note écrite à 9 h à Tokyo garde son ciel de 9 h.
export function hourOf(created: string): number {
  const [, hours = '12', minutes = '0'] = /T(\d\d):(\d\d)/.exec(created) ?? []
  return Number(hours) + Number(minutes) / 60
}

export type NoteGroup = 'Aujourd’hui' | 'Cette semaine' | 'Plus tôt'

const DAY_MS = 24 * 60 * 60 * 1000

const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)

// Jours entre deux dates du calendrier (un changement d'heure n'en ajoute pas).
function daysBetween(time: number, now: number): number {
  return Math.round((startOfDay(now) - startOfDay(time)) / DAY_MS)
}

export function noteGroup(modified: number, now: number): NoteGroup {
  const days = daysBetween(modified, now)
  if (days <= 0) return 'Aujourd’hui'
  return days < 7 ? 'Cette semaine' : 'Plus tôt'
}

const TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' })
const DAY = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' })
const DAY_YEAR = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric'
})

// « 09:42 », « hier, 22:24 », « mercredi, 18:18 », « 12 décembre ».
export function noteWhen(time: number, now: number): string {
  const days = daysBetween(time, now)
  if (days <= 0) return TIME.format(time)
  if (days === 1) return `hier, ${TIME.format(time)}`
  if (days < 7) return `${WEEKDAY.format(time)}, ${TIME.format(time)}`
  const isSameYear = new Date(time).getFullYear() === new Date(now).getFullYear()
  return (isSameYear ? DAY : DAY_YEAR).format(time)
}

// Date de création, en haut de la note, avec l'heure de son ciel :
// « Aujourd’hui, 09:42 », « 12 décembre, 23:36 ».
export function noteCreatedLabel(created: string, now: number): string {
  const time = /T(\d\d:\d\d)/.exec(created)?.[1] ?? ''
  const [year = 0, month = 1, date = 1] = created.slice(0, 10).split('-').map(Number)
  const day = new Date(year, month - 1, date).getTime()
  const days = daysBetween(day, now)
  const isSameYear = year === new Date(now).getFullYear()
  const name =
    days === 0
      ? 'Aujourd’hui'
      : days === 1
        ? 'Hier'
        : days > 1 && days < 7
          ? WEEKDAY.format(day)
          : (isSameYear ? DAY : DAY_YEAR).format(day)
  const label = name.charAt(0).toUpperCase() + name.slice(1)
  return time === '' ? label : `${label}, ${time}`
}
