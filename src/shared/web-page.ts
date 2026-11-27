// Messages entre le script des pages web (src/preload/web.ts) et le main
// (src/main/passwords.ts). Ce canal est distinct de celui des interfaces de
// Plume (src/shared/ipc.ts) : une page web ne peut que signaler un champ de
// connexion ou un envoi de formulaire, et recevoir de quoi remplir ses champs.
// Le main vérifie tout ce qui arrive : l'expéditeur, l'origine réelle de son
// document, et chaque valeur.

export const WEB_PAGE_CHANNELS = {
  // Clic (ou ↓) dans un champ identifiant ou mot de passe : LoginFieldMessage.
  loginField: 'web-page:login-field',
  // Le champ n'a plus besoin de la liste des comptes (frappe, Échap, défilement…).
  loginFieldLeft: 'web-page:login-field-left',
  // Formulaire de connexion envoyé : LoginSubmittedMessage.
  loginSubmitted: 'web-page:login-submitted',
  // Le formulaire envoyé a disparu de la page : la connexion a réussi.
  loginFormGone: 'web-page:login-form-gone',
  // Du main vers la page : FillMessage.
  fill: 'web-page:fill'
} as const

// Emplacement d'un champ dans la page, en pixels CSS depuis le coin haut
// gauche de la partie visible.
export interface FieldRect {
  x: number
  y: number
  width: number
  height: number
}

export interface LoginFieldMessage {
  rect: FieldRect
  // Champ de création de compte (autocomplete="new-password") : un mot de
  // passe fort est proposé.
  isNewPassword: boolean
  // ↓ dans le champ : la liste prend le clavier.
  openList: boolean
}

// password vide : seul l'identifiant a été envoyé (première étape d'une
// connexion en deux temps, comme chez Google ou Microsoft).
export interface LoginSubmittedMessage {
  username: string
  password: string
}

export interface FillMessage {
  // Origine pour laquelle le main a vérifié la page : le script ne remplit
  // rien si son document n'est plus de cette origine.
  origin: string
  // null : ne pas toucher au champ identifiant.
  username: string | null
  password: string
  // Mot de passe généré : il remplit le champ choisi et sa confirmation.
  isGenerated: boolean
}
