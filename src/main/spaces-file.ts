// Lecture du fichier spaces.json (src/main/spaces.ts) et migration de son
// ancien format. Ce module ne fait que des calculs, sans rien lire ni écrire
// lui-même : on peut le vérifier à part.
//
// Version 2 (PLU-45), dans l'ordre de la barre (les profils, puis les espaces
// de chaque profil) :
//   { "version": 2,
//     "profiles": [{ "id": 1, "name": "Perso", "color": "gray", "session": null }],
//     "spaces": [{ "id": 1, "name": "Perso", "color": "gray", "profileId": 1,
//                  "protection": "normal" }] }
// « protection » (PLU-93) est absent des fichiers d'avant : « normal ».
//
// Version 1 (PLU-27 et PLU-43, sans champ « version ») : chaque espace portait
// le nom de sa session (« profile », null pour la session par défaut) :
//   { "spaces": [{ "id": 1, "name": "Perso", "color": "gray", "profile": null }] }
// La migration fait un profil de chaque session, sans rien déplacer sur le
// disque : les cookies, mots de passe et extensions restent où ils sont, et
// les onglets de session.json, enregistrés par espace, retrouvent le leur.

import { DEFAULT_SPACE_COLOR, isSpaceColorId, type SpaceColorId } from '../shared/space-colors.ts'
import { isSpaceProtection } from '../shared/tab-sleep.ts'
import {
  MAX_PROFILE_NAME_LENGTH,
  MAX_SPACE_NAME_LENGTH,
  profileKey,
  sessionKey,
  type ProfileId,
  type ProfileState,
  type SpaceId,
  type SpaceState
} from '../shared/spaces.ts'

export const SPACES_VERSION = 2

// Nom du premier profil et du premier espace d'un nouveau profil, et du
// profil de la session par défaut à la migration.
export const DEFAULT_NAME = 'Perso'

export interface SpacesData {
  profiles: ProfileState[]
  spaces: SpaceState[]
}

export function isSpaceId(value: unknown): value is SpaceId {
  return Number.isSafeInteger(value) && (value as number) > 0
}

export function isProfileId(value: unknown): value is ProfileId {
  return isSpaceId(value)
}

// Un nom d'espace : du texte, pas seulement des espaces.
export function isSpaceName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_SPACE_NAME_LENGTH
}

// De même pour le nom affiché d'un profil.
export function isProfileName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_PROFILE_NAME_LENGTH
}

// Un nom de session doit contenir au moins une lettre ou un chiffre : sa clé
// nomme les données du profil sur le disque.
export function isSessionName(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length <= MAX_PROFILE_NAME_LENGTH && profileKey(value) !== ''
  )
}

function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && !Array.isArray(data)
}

// Nom libre parmi des noms déjà pris (comparés par leur clé) : le nom
// lui-même, sinon « Nom 2 », « Nom 3 »… raccourci au besoin.
export function freeName(base: string, taken: ReadonlySet<string>, maxLength: number): string {
  let candidate = base
  for (let number = 2; taken.has(profileKey(candidate)); number++) {
    const suffix = ` ${String(number)}`
    candidate = base.slice(0, maxLength - suffix.length).trimEnd() + suffix
  }
  return candidate
}

// Couleur lue sur le disque : inconnue (fichier d'une version plus récente de
// Plume, ou modifié à la main), elle devient grise plutôt que de faire perdre
// l'espace ou le profil.
function parseColor(value: unknown): SpaceColorId {
  return isSpaceColorId(value) ? value : DEFAULT_SPACE_COLOR
}

// Contenu du fichier lu sur le disque. migrated : il était à l'ancien format
// (version 1) et doit être réécrit. null si le fichier ne donne aucun profil
// ni aucun espace utilisable (absent, illisible, d'un format inconnu).
export function parseSpacesFile(
  data: Record<string, unknown> | null
): { data: SpacesData; migrated: boolean } | null {
  if (!data) return null
  if (data['version'] === SPACES_VERSION) {
    const parsed = parseVersion2(data)
    return parsed ? { data: parsed, migrated: false } : null
  }
  if (data['version'] !== undefined) return null
  const migrated = migrateVersion1(data['spaces'])
  return migrated ? { data: migrated, migrated: true } : null
}

// Espace lu sur le disque, sans son profil ; null s'il est invalide.
function parseSpaceFields(
  item: unknown,
  ids: Set<SpaceId>
): { id: SpaceId; name: string; color: SpaceColorId; raw: Record<string, unknown> } | null {
  if (!isRecord(item)) return null
  const { id, name, color } = item
  if (!isSpaceId(id) || ids.has(id) || !isSpaceName(name)) return null
  ids.add(id)
  return { id, name: name.trim(), color: parseColor(color), raw: item }
}

// Version 1 : un profil par session, dans l'ordre où son premier espace
// apparaissait dans la barre. Un espace dont la session est invalide rejoint
// le profil de la session par défaut plutôt que de perdre ses onglets.
export function migrateVersion1(items: unknown): SpacesData | null {
  if (!Array.isArray(items)) return null
  const ids = new Set<SpaceId>()
  // Groupes par clé de session ('' : la session par défaut).
  const groups = new Map<string, { session: string | null; color: SpaceColorId; ids: SpaceId[] }>()
  const spaces: { id: SpaceId; name: string; color: SpaceColorId; key: string }[] = []
  for (const item of items) {
    const space = parseSpaceFields(item, ids)
    if (!space) continue
    const { profile } = space.raw
    const session = isSessionName(profile) ? profile.trim() : null
    const key = sessionKey(session)
    const group = groups.get(key) ?? { session, color: space.color, ids: [] }
    group.ids.push(space.id)
    groups.set(key, group)
    spaces.push({ id: space.id, name: space.name, color: space.color, key })
  }
  if (spaces.length === 0) return null

  // Les profils nommés gardent le nom de leur session ; celui de la session
  // par défaut s'appelle « Perso », numéroté si ce nom est déjà pris.
  const namedKeys = new Set([...groups.keys()].filter((key) => key !== ''))
  const profiles: ProfileState[] = []
  const profileOfKey = new Map<string, ProfileId>()
  for (const [key, { session, color }] of groups) {
    const id = profiles.length + 1
    const name = session ?? freeName(DEFAULT_NAME, namedKeys, MAX_PROFILE_NAME_LENGTH)
    profiles.push({ id, name, color, session })
    profileOfKey.set(key, id)
  }
  return orderByProfile({
    profiles,
    spaces: spaces.map(({ id, name, color, key }) => ({
      id,
      name,
      color,
      profileId: profileOfKey.get(key) ?? 1,
      protection: 'normal'
    }))
  })
}

// Version 2. Un profil invalide, ou dont la session est déjà celle d'un
// autre, est ignoré : ses espaces rejoignent le premier profil (deux profils
// ne partagent jamais leur session). Un profil sans espace en reçoit un.
function parseVersion2(data: Record<string, unknown>): SpacesData | null {
  const { profiles: profileItems, spaces: spaceItems } = data
  if (!Array.isArray(profileItems) || !Array.isArray(spaceItems)) return null
  const profileIds = new Set<ProfileId>()
  const sessions = new Set<string>()
  const profiles = profileItems.flatMap((item: unknown): ProfileState[] => {
    if (!isRecord(item)) return []
    const { id, name, color, session = null } = item
    if (!isProfileId(id) || profileIds.has(id) || !isProfileName(name)) return []
    if (session !== null && !isSessionName(session)) return []
    const key = sessionKey(session)
    if (sessions.has(key)) return []
    profileIds.add(id)
    sessions.add(key)
    return [{ id, name: name.trim(), color: parseColor(color), session }]
  })
  const [firstProfile] = profiles
  if (!firstProfile) return null

  const ids = new Set<SpaceId>()
  const spaces = spaceItems.flatMap((item: unknown): SpaceState[] => {
    const space = parseSpaceFields(item, ids)
    if (!space) return []
    const { profileId, protection } = space.raw
    return [
      {
        id: space.id,
        name: space.name,
        color: space.color,
        profileId:
          isProfileId(profileId) && profileIds.has(profileId) ? profileId : firstProfile.id,
        protection: isSpaceProtection(protection) ? protection : 'normal'
      }
    ]
  })
  let nextSpaceId = Math.max(0, ...spaces.map(({ id }) => id)) + 1
  for (const profile of profiles) {
    if (spaces.some(({ profileId }) => profileId === profile.id)) continue
    spaces.push({
      id: nextSpaceId++,
      name: DEFAULT_NAME,
      color: profile.color,
      profileId: profile.id,
      protection: 'normal'
    })
  }
  return orderByProfile({ profiles, spaces })
}

// Les espaces dans l'ordre de la barre : ceux du premier profil, puis du
// deuxième… chacun gardant leur ordre.
export function orderByProfile({ profiles, spaces }: SpacesData): SpacesData {
  return {
    profiles,
    spaces: profiles.flatMap(({ id }) => spaces.filter(({ profileId }) => profileId === id))
  }
}
