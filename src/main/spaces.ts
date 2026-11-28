// Espaces (src/shared/spaces.ts), comme dans Arc : leur liste, avec le nom, la
// couleur et le profil de chacun, est enregistrée dans spaces.json, commune à
// toutes les fenêtres. Chaque fenêtre normale affiche un espace à la fois et
// garde les onglets de chacun (src/main/tabs.ts) ; les onglets sont
// enregistrés avec la session (src/main/session-store.ts). Les fenêtres
// privées n'ont pas d'espaces.
//
// Le profil d'un espace choisit la session Chromium de ses pages
// (src/main/web-session.ts) : les espaces du profil commun partagent la
// session par défaut, ceux d'un même profil nommé partagent la sienne.
//
// Stockage : le fichier spaces.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows), dans l'ordre de la barre :
//   { "spaces": [{ "id": 1, "name": "Perso", "color": "gray", "profile": null }] }

import {
  DEFAULT_SPACE_COLOR,
  isSpaceColorId,
  SPACE_COLORS,
  type SpaceColorId
} from '../shared/space-colors'
import {
  MAX_PROFILE_NAME_LENGTH,
  MAX_SPACE_NAME_LENGTH,
  profileKey,
  type SpaceId,
  type SpaceState
} from '../shared/spaces'
import { readSettings, writeSettings } from './settings-file'

const SPACES_FILE = 'spaces.json'
// Avant les espaces, la couleur du cadre avait son propre fichier : elle
// devient celle du premier espace.
const OLD_COLOR_FILE = 'space.json'
const FIRST_SPACE_NAME = 'Perso'

let spaces: SpaceState[] = []
let nextSpaceId = 1
const listeners = new Set<() => void>()

export function isSpaceId(value: unknown): value is SpaceId {
  return Number.isSafeInteger(value) && (value as number) > 0
}

// Un nom d'espace : du texte, pas seulement des espaces.
export function isSpaceName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_SPACE_NAME_LENGTH
}

// Un nom de profil doit contenir au moins une lettre ou un chiffre : sa clé
// nomme la session du profil sur le disque.
export function isProfileName(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= MAX_PROFILE_NAME_LENGTH && profileKey(value) !== ''
  )
}

// Le fichier vient du disque : un espace invalide (ou en double) est ignoré.
function parseSpaces(data: unknown): SpaceState[] {
  if (!Array.isArray(data)) return []
  const ids = new Set<SpaceId>()
  return data.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const { id, name, color, profile = null } = item as Record<string, unknown>
    if (!isSpaceId(id) || ids.has(id) || !isSpaceName(name) || !isSpaceColorId(color)) return []
    if (profile !== null && !isProfileName(profile)) return []
    ids.add(id)
    return [{ id, name: name.trim(), color, profile: typeof profile === 'string' ? profile : null }]
  })
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
// Sans fichier, Plume part d'un seul espace, de la couleur choisie avant les espaces.
export function setupSpaces(): void {
  spaces = parseSpaces(readSettings(SPACES_FILE)?.['spaces'])
  if (spaces.length === 0) {
    const color = readSettings(OLD_COLOR_FILE)?.['color']
    spaces = [
      {
        id: 1,
        name: FIRST_SPACE_NAME,
        color: isSpaceColorId(color) ? color : DEFAULT_SPACE_COLOR,
        profile: null
      }
    ]
  }
  nextSpaceId = Math.max(...spaces.map(({ id }) => id)) + 1
}

// Espaces dans l'ordre de la barre ; il y en a toujours au moins un.
export function getSpaces(): readonly SpaceState[] {
  return spaces
}

export function getSpace(id: SpaceId): SpaceState | null {
  return spaces.find((space) => space.id === id) ?? null
}

// Appelée à chaque changement de la liste (espace créé, renommé, supprimé,
// nouvelle couleur, nouveau profil) ; renvoie la fonction de désabonnement.
export function onSpacesChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function commit(): void {
  writeSettings(SPACES_FILE, { spaces }, true)
  for (const listener of listeners) listener()
}

// Nouvel espace, en dernier : « Espace 2 », « Espace 3 »… et une couleur que
// les autres espaces n'ont pas encore, tant qu'il en reste.
export function createSpace(): SpaceState {
  const names = new Set(spaces.map(({ name }) => name))
  let number = spaces.length + 1
  while (names.has(`Espace ${String(number)}`)) number++
  const used = new Set(spaces.map(({ color }) => color))
  const colors = Object.keys(SPACE_COLORS) as SpaceColorId[]
  const color =
    colors.find((candidate) => candidate !== DEFAULT_SPACE_COLOR && !used.has(candidate)) ??
    DEFAULT_SPACE_COLOR
  const space: SpaceState = {
    id: nextSpaceId++,
    name: `Espace ${String(number)}`,
    color,
    profile: null
  }
  spaces = [...spaces, space]
  commit()
  return space
}

// Change le nom, la couleur ou le profil d'un espace. Les valeurs doivent
// déjà être vérifiées (c'est le rôle des commandes).
export function updateSpace(
  id: SpaceId,
  changes: Partial<Pick<SpaceState, 'name' | 'color' | 'profile'>>
): void {
  const space = getSpace(id)
  if (!space) return
  const next = { ...space, ...changes }
  if (next.name === space.name && next.color === space.color && next.profile === space.profile) {
    return
  }
  spaces = spaces.map((other) => (other.id === id ? next : other))
  commit()
}

// Supprime un espace ; le dernier reste. Les fenêtres qui l'affichaient
// passent à un autre espace et rangent ses onglets (src/main/tabs.ts).
export function deleteSpace(id: SpaceId): void {
  if (spaces.length < 2 || !getSpace(id)) return
  spaces = spaces.filter((space) => space.id !== id)
  commit()
}
