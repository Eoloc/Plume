// Accueil du matin (PLU-123) : la première fois de la journée que Plume se
// lance, un ciel couvre la fenêtre, une plume se pose sur un nuage, Plume
// salue, puis tout s'écarte. Ici, ce qui se décide sans fenêtre : jouer ou
// non, l'ambiance selon l'heure, la petite phrase. L'animation elle-même :
// src/main/day-opening.ts (la vue) et src/renderer/day-opening.ts (la scène).

import { greeting } from './greeting.ts'

// Le jour commence à 5 h, comme « Bonjour » (greeting.ts).
const DAY_START_HOUR = 5

// Durées de l'animation, égales aux jetons de tokens.css (day-opening.test.ts) :
// jusqu'au départ, et le départ. La scène les suit ; le main s'en sert pour
// retirer la vue même si elle ne répond plus.
export const DUREE_ACCUEIL = 5300
export const DUREE_ACCUEIL_SORTIE = 1050

// Ambiance du ciel : aube (5 h à 12 h), jour (12 h à 18 h), nuit (18 h à 5 h).
export type SkyMood = 'aube' | 'jour' | 'nuit'

export function isSkyMood(value: unknown): value is SkyMood {
  return value === 'aube' || value === 'jour' || value === 'nuit'
}

export function skyMood(hour: number): SkyMood {
  if (hour >= DAY_START_HOUR && hour < 12) return 'aube'
  return hour >= 12 && hour < 18 ? 'jour' : 'nuit'
}

// Fond de la vue avant sa première image, égal au jeton du milieu de chaque
// ciel (day-opening.test.ts) : à l'affichage de la fenêtre, Chromium montre la
// page dessous avant d'avoir peint le ciel ; ce fond, lui, est là tout de suite.
export const SKY_BACKDROPS: Readonly<Record<SkyMood, string>> = {
  aube: '#fbe3ef',
  jour: '#e9e4ff',
  nuit: '#241c40'
}

// Petites phrases, au ton de la DA. moods : ambiances où elles ont un sens ;
// absent : toutes.
export const DAY_OPENING_PHRASES: readonly { text: string; moods?: readonly SkyMood[] }[] = [
  { text: 'Le vent s’est levé avant toi.', moods: ['aube'] },
  { text: 'Une journée toute neuve, encore un peu froissée.', moods: ['aube'] },
  { text: 'Le soleil s’étire, toi aussi.', moods: ['aube'] },
  { text: 'L’après-midi flotte, laisse-toi porter.', moods: ['jour'] },
  { text: 'Un peu de vent, et c’est reparti.', moods: ['jour'] },
  { text: 'Le ciel est dégagé, la suite aussi.', moods: ['jour'] },
  { text: 'La nuit est douce, on y va doucement.', moods: ['nuit'] },
  { text: 'Les étoiles sont déjà au travail.', moods: ['nuit'] },
  { text: 'La lune veille, prends ton temps.', moods: ['nuit'] },
  { text: 'Les nuages ont gardé ta place.' },
  { text: 'Rien ne presse, le ciel est grand.' },
  { text: 'Pose-toi là, le reste attendra.' }
]

// Ce que montre l'accueil.
export interface DayOpeningScene {
  mood: SkyMood
  greeting: string
  phrase: string
}

// Phrase tirée au hasard pour cette ambiance, jamais celle de la dernière
// fois. random : de 0 (compris) à 1 (exclu), comme Math.random().
export function pickPhrase(mood: SkyMood, last: string | null, random: number): string {
  const choices = DAY_OPENING_PHRASES.filter(
    ({ text, moods }) => text !== last && (moods?.includes(mood) ?? true)
  )
  return choices[Math.floor(random * choices.length)]?.text ?? ''
}

// Scène d'une heure donnée.
export function dayOpeningScene(
  hour: number,
  firstName: string,
  lastPhrase: string | null,
  random: number
): DayOpeningScene {
  const mood = skyMood(hour)
  return {
    mood,
    greeting: greeting(hour, firstName),
    phrase: pickPhrase(mood, lastPhrase, random)
  }
}

// Jour de Plume, « 2026-12-22 » : la date locale, la veille avant 5 h. L'heure
// affichée fait foi (pas cinq heures retirées en millisecondes) : les jours de
// 23 h ou 25 h du changement d'heure commencent aussi à 5 h.
export function dayKey(date: Date): string {
  const offset = date.getHours() < DAY_START_HOUR ? 1 : 0
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset, 12)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${String(day.getFullYear())}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

// Dernier accueil joué, enregistré par le main (day-opening.json) : son jour
// et sa phrase.
export interface DayOpeningMemory {
  day: string | null
  phrase: string | null
}

// Le fichier vient du disque : un jour absent, illisible ou dans le futur
// (horloge remise à l'heure) ne compte pas, il sera remplacé.
export function parseDayOpeningMemory(
  data: Readonly<Record<string, unknown>> | null,
  now: Date
): DayOpeningMemory {
  const day = data?.['day']
  const phrase = data?.['phrase']
  return {
    // Écrits ainsi, deux jours se comparent comme deux textes.
    day:
      typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= dayKey(now) ? day : null,
    phrase: DAY_OPENING_PHRASES.some(({ text }) => text === phrase) ? (phrase as string) : null
  }
}

// Ce qui décide de l'accueil, à la création d'une fenêtre.
export interface DayOpeningContext {
  now: Date
  // Jour du dernier accueil joué (parseDayOpeningMemory).
  lastDay: string | null
  // Réglage « Accueil du matin ».
  isEnabled: boolean
  // Première fenêtre du lancement de Plume.
  isFirstWindow: boolean
  isPrivate: boolean
  // Plume est lancé par un lien cliqué ailleurs : la page d'abord.
  hasLaunchUrls: boolean
  // Plume redémarre après une mise à jour.
  isUpdateRestart: boolean
}

// L'accueil se joue-t-il ? Une fois par jour. Le jour n'est consommé (main) que
// si la réponse est oui : après un lien ou une mise à jour, l'accueil attend
// le prochain lancement normal.
export function shouldPlayDayOpening(context: DayOpeningContext): boolean {
  return (
    context.isEnabled &&
    context.isFirstWindow &&
    !context.isPrivate &&
    !context.hasLaunchUrls &&
    !context.isUpdateRestart &&
    context.lastDay !== dayKey(context.now)
  )
}
