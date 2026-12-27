// Bouton Apps de la barre (PLU-69, PLU-132) et symbole de Mail dans sa bulle :
// ce qu'affiche leur pastille et ce que lit un lecteur d'écran, d'après le nombre de conversations non lues de la boîte
// Principale (tous comptes réunis, PLU-136) et les comptes à reconnecter. La barre
// s'en sert (src/renderer/apps-button.ts, apps-bubble.ts) ; testé par
// src/main/mail/mail-badge.test.ts.

// Au-delà, la pastille affiche « 99+ » : Plume ne compte pas plus loin (PLU-136).
export const MAX_SHOWN_UNREAD = 99

const RECONNECT = 'Un compte Gmail doit être reconnecté'
// La même alerte, au milieu du nom lu par les lecteurs d'écran.
const RECONNECT_IN_LABEL = 'un compte Gmail doit être reconnecté'

// Texte de la pastille : « 3 », « 99+ », ou vide à zéro (pas de pastille).
export function unreadBadgeText(count: number): string {
  if (count <= 0) return ''
  return count > MAX_SHOWN_UNREAD ? `${String(MAX_SHOWN_UNREAD)}+` : String(count)
}

// « 1 conversation non lue », « 3 conversations non lues », « plus de 99
// conversations non lues » ; vide à zéro.
export function unreadText(count: number): string {
  if (count <= 0) return ''
  if (count > MAX_SHOWN_UNREAD) {
    return `plus de ${String(MAX_SHOWN_UNREAD)} conversations non lues`
  }
  return count === 1 ? '1 conversation non lue' : `${String(count)} conversations non lues`
}

// « 1 tâche aujourd’hui », « 3 tâches aujourd’hui » (PLU-135).
export function tasksLeftText(count: number): string {
  return count === 1 ? '1 tâche aujourd’hui' : `${String(count)} tâches aujourd’hui`
}

// Nom lu par les lecteurs d'écran : « Applications, 3 conversations non lues ».
// La pastille elle-même n'est pas lue : le nombre n'est dit qu'une fois.
export function unreadLabel(name: string, count: number, needsReconnect: boolean): string {
  const reconnect = needsReconnect ? RECONNECT_IN_LABEL : ''
  return [name, reconnect, unreadText(count)].filter((part) => part !== '').join(', ')
}

// Infobulle : l'alerte d'un compte à reconnecter d'abord, puis le nom et le
// raccourci (shortcutTitle, « Mail (Ctrl+Maj+M) »), puis le nombre de
// non lus.
export function unreadTitle(count: number, needsReconnect: boolean, shortcutTitle: string): string {
  return [needsReconnect ? RECONNECT : '', shortcutTitle, unreadText(count)]
    .filter((part) => part !== '')
    .join('\n')
}
