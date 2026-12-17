// Profils et espaces (src/shared/spaces.ts), comme dans Arc : leur liste est
// enregistrée dans spaces.json, commune à toutes les fenêtres. Chaque fenêtre
// normale affiche un profil et un espace de ce profil à la fois, et garde les
// onglets de chaque espace (src/main/tabs.ts) ; les onglets sont enregistrés
// avec la session (src/main/session-store.ts). Les fenêtres privées n'ont ni
// profils ni espaces.
//
// La session d'un profil (src/main/web-session.ts) est celle des pages de tous
// ses espaces : changer d'espace dans un profil garde les mêmes comptes
// connectés, changer de profil change de connexions.
//
// Stockage : le fichier spaces.json du dossier de données de Plume
// (%APPDATA%\Plume sous Windows), au format décrit dans spaces-file.ts. À la
// mise à jour depuis l'ancien format, une copie est gardée dans spaces.v1.json.

import { copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import {
  DEFAULT_SPACE_COLOR,
  isSpaceColorId,
  SPACE_COLORS,
  type SpaceColorId
} from '../shared/space-colors'
import {
  MAX_PROFILE_NAME_LENGTH,
  sessionKey,
  type ProfileId,
  type ProfileState,
  type SpaceId,
  type SpaceState
} from '../shared/spaces'
import { readSettings, writeSettings } from './settings-file'
import {
  DEFAULT_NAME,
  freeName,
  isSessionName,
  orderByProfile,
  parseSpacesFile,
  SPACES_VERSION
} from './spaces-file'

export { isProfileId, isProfileName, isSpaceId, isSpaceName } from './spaces-file'

const SPACES_FILE = 'spaces.json'
// Copie du fichier d'avant les profils (version 1), faite avant de le réécrire.
const SPACES_V1_BACKUP = 'spaces.v1.json'
// Copie d'un fichier illisible, gardée avant qu'un changement ne le remplace.
const SPACES_UNREADABLE_BACKUP = 'spaces.illisible.json'
// Avant les espaces, la couleur du cadre avait son propre fichier : elle
// devient celle du premier profil et de son espace.
const OLD_COLOR_FILE = 'space.json'
// Nom de session d'un profil dont le nom ne contient ni lettre ni chiffre (« ★ »).
const FALLBACK_SESSION_NAME = 'Profil'

let profiles: ProfileState[] = []
let spaces: SpaceState[] = []
let nextProfileId = 1
let nextSpaceId = 1
const listeners = new Set<() => void>()

function dataPath(name: string): string {
  return join(app.getPath('userData'), name)
}

// Copie un fichier du dossier de données, sans écraser une copie déjà faite.
function backUp(name: string, copy: string): void {
  try {
    if (!existsSync(dataPath(copy))) copyFileSync(dataPath(name), dataPath(copy))
  } catch (error) {
    console.error(`Plume : impossible de copier ${name}`, error)
  }
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
// Sans fichier (ou s'il est illisible), Plume part d'un profil « Perso » avec
// un espace « Perso », de la couleur choisie avant les espaces.
export function setupSpaces(): void {
  const parsed = parseSpacesFile(readSettings(SPACES_FILE))
  if (parsed) {
    profiles = parsed.data.profiles
    spaces = parsed.data.spaces
    if (parsed.migrated) {
      backUp(SPACES_FILE, SPACES_V1_BACKUP)
      save()
    }
  } else {
    if (existsSync(dataPath(SPACES_FILE))) backUp(SPACES_FILE, SPACES_UNREADABLE_BACKUP)
    const saved = readSettings(OLD_COLOR_FILE)?.['color']
    const color = isSpaceColorId(saved) ? saved : DEFAULT_SPACE_COLOR
    profiles = [{ id: 1, name: DEFAULT_NAME, color, session: null }]
    spaces = [{ id: 1, name: DEFAULT_NAME, color, profileId: 1, protection: 'normal' }]
  }
  nextProfileId = Math.max(...profiles.map(({ id }) => id)) + 1
  nextSpaceId = Math.max(...spaces.map(({ id }) => id)) + 1
}

// Profils dans l'ordre de la barre ; il y en a toujours au moins un.
export function getProfiles(): readonly ProfileState[] {
  return profiles
}

export function getProfile(id: ProfileId): ProfileState | null {
  return profiles.find((profile) => profile.id === id) ?? null
}

// Espaces dans l'ordre de la barre (ceux du premier profil, puis du
// deuxième…) ; chaque profil en a toujours au moins un.
export function getSpaces(): readonly SpaceState[] {
  return spaces
}

export function getSpace(id: SpaceId): SpaceState | null {
  return spaces.find((space) => space.id === id) ?? null
}

export function getProfileSpaces(profileId: ProfileId): SpaceState[] {
  return spaces.filter((space) => space.profileId === profileId)
}

// Nom de la session des pages d'un espace : celle de son profil.
export function spaceSession(space: SpaceState): string | null {
  return getProfile(space.profileId)?.session ?? null
}

// Profil dont la session a cette clé ('' : la session par défaut), s'il existe.
export function profileOfSessionKey(key: string): ProfileState | null {
  return profiles.find(({ session }) => sessionKey(session) === key) ?? null
}

// Appelée à chaque changement des profils ou des espaces (créé, renommé,
// supprimé, déplacé, nouvelle couleur, nouvelle protection) ; renvoie la fonction de désabonnement.
export function onSpacesChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function save(): void {
  writeSettings(SPACES_FILE, { version: SPACES_VERSION, profiles, spaces }, true)
}

function commit(): void {
  spaces = orderByProfile({ profiles, spaces }).spaces
  save()
  for (const listener of listeners) listener()
}

// Couleur que les autres n'ont pas encore, tant qu'il en reste.
function freeColor(used: readonly { color: SpaceColorId }[]): SpaceColorId {
  const taken = new Set(used.map(({ color }) => color))
  const colors = Object.keys(SPACE_COLORS) as SpaceColorId[]
  return (
    colors.find((candidate) => candidate !== DEFAULT_SPACE_COLOR && !taken.has(candidate)) ??
    DEFAULT_SPACE_COLOR
  )
}

// Nouveau profil, en dernier, avec un premier espace « Perso » de sa couleur.
// Il a sa propre session, tirée de son nom : si une autre session porte déjà
// ce nom, la sienne est numérotée (« Travail 2 ») ; deux profils ne partagent
// jamais leurs cookies. Le nom doit déjà être vérifié (isProfileName).
export function createProfile(name: string): { profile: ProfileState; space: SpaceState } {
  const trimmed = name.trim()
  const taken = new Set(profiles.map(({ session }) => sessionKey(session)))
  const base = isSessionName(trimmed) ? trimmed : FALLBACK_SESSION_NAME
  const profile: ProfileState = {
    id: nextProfileId++,
    name: trimmed,
    color: freeColor(profiles),
    session: freeName(base, taken, MAX_PROFILE_NAME_LENGTH)
  }
  const space: SpaceState = {
    id: nextSpaceId++,
    name: DEFAULT_NAME,
    color: profile.color,
    profileId: profile.id,
    protection: 'normal'
  }
  profiles = [...profiles, profile]
  spaces = [...spaces, space]
  commit()
  return { profile, space }
}

// Change le nom ou la couleur d'un profil ; sa session ne change jamais. Les
// valeurs doivent déjà être vérifiées (c'est le rôle des commandes).
export function updateProfile(
  id: ProfileId,
  changes: Partial<Pick<ProfileState, 'name' | 'color'>>
): void {
  const profile = getProfile(id)
  if (!profile) return
  const next = { ...profile, ...changes }
  if (next.name === profile.name && next.color === profile.color) return
  profiles = profiles.map((other) => (other.id === id ? next : other))
  commit()
}

// Supprime un profil et ses espaces ; le dernier profil reste. Les fenêtres
// qui l'affichaient passent à un autre profil et rangent les onglets de ses
// espaces (src/main/tabs.ts). Renvoie le profil supprimé : ses données de
// connexion restent à effacer (src/main/commands.ts).
export function deleteProfile(id: ProfileId): ProfileState | null {
  const profile = getProfile(id)
  if (!profile || profiles.length < 2) return null
  profiles = profiles.filter((other) => other.id !== id)
  spaces = spaces.filter((space) => space.profileId !== id)
  commit()
  return profile
}

// Nouvel espace, en dernier dans son profil, d'une couleur que les autres
// espaces de ce profil n'ont pas encore. Le nom doit déjà être vérifié
// (isSpaceName).
export function createSpace(profileId: ProfileId, name: string): SpaceState | null {
  if (!getProfile(profileId)) return null
  const space: SpaceState = {
    id: nextSpaceId++,
    name: name.trim(),
    color: freeColor(getProfileSpaces(profileId)),
    profileId,
    protection: 'normal'
  }
  spaces = [...spaces, space]
  commit()
  return space
}

// Change le nom, la couleur ou la protection (PLU-93) d'un espace.
export function updateSpace(
  id: SpaceId,
  changes: Partial<Pick<SpaceState, 'name' | 'color' | 'protection'>>
): void {
  const space = getSpace(id)
  if (!space) return
  const next = { ...space, ...changes }
  if (
    next.name === space.name &&
    next.color === space.color &&
    next.protection === space.protection
  ) {
    return
  }
  spaces = spaces.map((other) => (other.id === id ? next : other))
  commit()
}

// Vrai si l'espace est le dernier de son profil : il ne peut ni le quitter ni
// être supprimé.
export function isLastSpaceOfProfile(space: SpaceState): boolean {
  return getProfileSpaces(space.profileId).length < 2
}

// Déplace un espace vers un autre profil, en dernier : ses pages se
// rouvrent dans la session de celui-ci (src/main/tabs.ts).
export function moveSpace(id: SpaceId, profileId: ProfileId): void {
  const space = getSpace(id)
  if (!space || space.profileId === profileId || !getProfile(profileId)) return
  if (isLastSpaceOfProfile(space)) return
  spaces = [...spaces.filter((other) => other.id !== id), { ...space, profileId }]
  commit()
}

// Supprime un espace ; le dernier de son profil reste. Les fenêtres qui
// l'affichaient passent à un autre espace du profil et rangent ses onglets
// (src/main/tabs.ts).
export function deleteSpace(id: SpaceId): void {
  const space = getSpace(id)
  if (!space || isLastSpaceOfProfile(space)) return
  spaces = spaces.filter((other) => other.id !== id)
  commit()
}
