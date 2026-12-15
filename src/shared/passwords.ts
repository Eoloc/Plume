// Gestionnaire de mots de passe, comme celui de Chrome ou de Brave : Plume
// propose d'enregistrer les identifiants saisis sur un site, les remplit à la
// visite suivante (après un clic de l'utilisateur), et les gère dans la
// section « Mots de passe » des paramètres. Le main garde les coffres, un par
// profil, chiffrés avec safeStorage (src/main/password-vault.ts) ; les
// interfaces ne reçoivent jamais un mot de passe, sauf la page des paramètres
// quand on demande à l'afficher.

import { formatSite, siteOrigin } from './permissions'

// Identifiant d'un compte enregistré, unique pendant toute la vie de
// l'application (il n'est pas enregistré dans le coffre).
export type PasswordId = number

// Longueurs maximales d'un identifiant et d'un mot de passe (vérifiées côté main).
export const MAX_USERNAME_LENGTH = 512
export const MAX_PASSWORD_LENGTH = 1024

// Mot de passe fort proposé sur un champ de création de compte.
export const GENERATED_PASSWORD_LENGTH = 20

// Un mot de passe copié quitte le presse-papiers au bout de ce délai.
export const CLIPBOARD_CLEAR_DELAY_MS = 30_000

// Compte enregistré, tel que les interfaces le reçoivent : sans son mot de passe.
export interface SavedPassword {
  id: PasswordId
  // Site du compte : son origine (schéma, hôte et port), https://github.com.
  origin: string
  // Identifiant ; vide si le site n'en demandait pas.
  username: string
  // Dates (Date.now()) de création, de dernière modification et de dernière
  // utilisation (remplissage) ; lastUsedAt vaut null tant qu'il n'a pas servi.
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
}

// État du coffre affiché :
// - ready : il s'ouvre normalement ;
// - noEncryption : Windows ne fournit pas de chiffrement (safeStorage), rien
//   n'est enregistré, jamais en clair ;
// - unreadable : le fichier du coffre n'a pas pu être déchiffré (autre
//   session Windows, fichier abîmé) ; il est laissé tel quel ;
// - private : fenêtre privée, où rien n'est proposé ni enregistré.
export type VaultStatus = 'ready' | 'noEncryption' | 'unreadable' | 'private'

// Pourquoi le coffre n'est pas disponible, tel qu'on l'explique.
export const VAULT_STATUS_MESSAGES: Readonly<Record<Exclude<VaultStatus, 'ready'>, string>> = {
  noEncryption:
    'Windows ne fournit pas de chiffrement pour cette session : plutôt que de garder tes mots de passe en clair, Plume n’en enregistre aucun.',
  unreadable:
    'Le coffre de ce profil n’a pas pu être déchiffré (autre session Windows, ou fichier abîmé). Il est laissé intact.',
  private: 'Pas de mots de passe en navigation privée : rien n’y est retenu.'
}

// Coffre du profil de l'espace affiché, envoyé aux interfaces de la fenêtre.
export interface PasswordsState {
  status: VaultStatus
  // Nom du profil du coffre ; null dans une fenêtre privée.
  profile: string | null
  // Comptes, triés par site puis par identifiant.
  entries: SavedPassword[]
  // Sites pour lesquels on a choisi « Jamais pour ce site », triés.
  neverSaved: string[]
}

export function isPasswordId(value: unknown): value is PasswordId {
  return Number.isSafeInteger(value) && (value as number) > 0
}

export function isUsername(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_USERNAME_LENGTH
}

// Un mot de passe n'est jamais vide.
export function isPassword(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= MAX_PASSWORD_LENGTH
}

// Comptes enregistrés pour le site d'une page.
export function passwordsForUrl(state: PasswordsState | null, url: string): SavedPassword[] {
  const origin = siteOrigin(url)
  if (!state || origin === null) return []
  return state.entries.filter((entry) => entry.origin === origin)
}

// Identifiant tel qu'on l'affiche.
export function usernameLabel(username: string): string {
  return username === '' ? 'Sans identifiant' : username
}

// Ordre d'affichage des comptes : par site, puis par identifiant.
export function comparePasswords(a: SavedPassword, b: SavedPassword): number {
  return (
    formatSite(a.origin).localeCompare(formatSite(b.origin)) || a.username.localeCompare(b.username)
  )
}

// Réponse à l'invite « Enregistrer le mot de passe ? » : enregistrer, ne
// jamais le proposer pour ce site, ou pas maintenant (rien n'est enregistré).
export type PasswordPromptAnswer = 'save' | 'never' | 'later'

export function isPasswordPromptAnswer(value: unknown): value is PasswordPromptAnswer {
  return value === 'save' || value === 'never' || value === 'later'
}

// Invite affichée au-dessus de la page après une connexion.
export interface PasswordPromptState {
  id: number
  // Site tel qu'on l'affiche (github.com).
  site: string
  username: string
  // Vrai si l'identifiant est déjà enregistré avec un autre mot de passe :
  // « Mettre à jour le mot de passe ? ».
  isUpdate: boolean
}

// Liste affichée sous un champ identifiant ou mot de passe.
export interface AutofillState {
  // Numéro de la liste, rappelé avec le choix de l'utilisateur.
  id: number
  site: string
  // Page non chiffrée (http) : un avertissement précède les comptes.
  isInsecure: boolean
  accounts: { id: PasswordId; username: string }[]
  // Mot de passe fort proposé sur un champ de création de compte ; null sinon.
  suggestion: string | null
}
