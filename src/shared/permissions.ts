// Autorisations des sites : caméra, micro, position, notifications,
// presse-papiers et ouverture d'applications externes. Quand un site en
// demande une, Plume affiche une demande au-dessus de la page
// (src/main/permission-prompt.ts) : autoriser une fois, toujours autoriser ou
// refuser. « Toujours autoriser » et « Refuser » sont mémorisés pour le site
// (src/main/permissions.ts) et se modifient dans la section « Autorisations »
// des paramètres. Tout ce qui n'est pas explicitement autorisé est refusé.

import { MAX_ADDRESS_LENGTH } from './ipc'

// Autorisations qu'un site peut demander. La caméra et le micro sont séparés :
// on peut autoriser l'un sans l'autre, même s'ils sont souvent demandés ensemble.
export type PermissionKind =
  'camera' | 'microphone' | 'geolocation' | 'notifications' | 'clipboard' | 'openExternal'

// Dans l'ordre d'affichage (paramètres, demande).
export const PERMISSION_KINDS: readonly PermissionKind[] = [
  'camera',
  'microphone',
  'geolocation',
  'notifications',
  'clipboard',
  'openExternal'
]

export const PERMISSION_LABELS: Readonly<Record<PermissionKind, string>> = {
  camera: 'Caméra',
  microphone: 'Micro',
  geolocation: 'Position',
  notifications: 'Notifications',
  clipboard: 'Presse-papiers',
  openExternal: 'Applications externes'
}

// Ce que le site veut faire, à la suite de son nom (« meet.jit.si veut… »).
const PERMISSION_ACTIONS: Readonly<Record<PermissionKind, string>> = {
  camera: 'utiliser la caméra',
  microphone: 'utiliser le micro',
  geolocation: 'connaître votre position',
  notifications: 'afficher des notifications',
  clipboard: 'lire le presse-papiers',
  openExternal: 'ouvrir une application'
}

export function isPermissionKind(value: unknown): value is PermissionKind {
  return typeof value === 'string' && Object.hasOwn(PERMISSION_LABELS, value)
}

// Choix mémorisé pour un site : toujours autoriser, ou refuser.
export type PermissionDecision = 'allow' | 'deny'

// Réglage d'une autorisation dans les paramètres : « ask » oublie le choix
// mémorisé, le site devra de nouveau demander.
export type PermissionSetting = PermissionDecision | 'ask'

export function isPermissionSetting(value: unknown): value is PermissionSetting {
  return value === 'allow' || value === 'deny' || value === 'ask'
}

// Réponse à une demande : autoriser une fois (jusqu'à ce que la page change),
// toujours autoriser, refuser (mémorisé), ou ignorer (refusé cette fois, sans
// rien mémoriser : le site pourra redemander).
export type PermissionAnswer = 'once' | 'always' | 'deny' | 'dismiss'

export function isPermissionAnswer(value: unknown): value is PermissionAnswer {
  return value === 'once' || value === 'always' || value === 'deny' || value === 'dismiss'
}

// Autorisations mémorisées d'un site. Un site est une origine
// (https://meet.jit.si) : http et https, ou deux ports différents, sont deux sites.
export interface SitePermissions {
  origin: string
  decisions: Partial<Record<PermissionKind, PermissionDecision>>
}

// Identifiant d'une demande, unique pendant toute la vie de l'application.
export type PermissionRequestId = number

// Demande affichée au-dessus de la page.
export interface PermissionPromptState {
  id: PermissionRequestId
  // Site qui demande, tel qu'on l'affiche (meet.jit.si).
  site: string
  // Autorisations demandées qui n'ont pas encore de réponse (la caméra et le
  // micro peuvent l'être ensemble).
  kinds: PermissionKind[]
  // Application externe : le protocole du lien à ouvrir (« mailto », « zoommtg »).
  externalProtocol: string | null
  // Page d'une fenêtre privée : rien n'est mémorisé, « Toujours autoriser »
  // n'est pas proposé et « Refuser » ne vaut que cette fois.
  isPrivate: boolean
}

// Origine d'une page web (http ou https), null pour toute autre adresse :
// seules les pages web peuvent obtenir une autorisation.
export function siteOrigin(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  return parsed.origin.length <= MAX_ADDRESS_LENGTH ? parsed.origin : null
}

// Vrai si la valeur est bien l'origine d'une page web (vérifié côté main).
export function isSiteOrigin(value: unknown): value is string {
  return typeof value === 'string' && siteOrigin(value) === value
}

// Site tel qu'on l'affiche : « meet.jit.si », « localhost:3000 ». « http:// »
// reste visible : la connexion n'est pas chiffrée.
export function formatSite(origin: string): string {
  return origin.replace(/^https:\/\//, '')
}

// « utiliser la caméra et le micro », « connaître votre position ».
export function permissionAction(kinds: readonly PermissionKind[]): string {
  if (kinds.includes('camera') && kinds.includes('microphone')) {
    return 'utiliser la caméra et le micro'
  }
  return kinds.map((kind) => PERMISSION_ACTIONS[kind]).join(' et ')
}
