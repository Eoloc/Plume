// Réglages communs à toutes les pages web : identifiant du navigateur et
// autorisations des sites (caméra, micro, position… : src/main/permissions.ts).
//
// Une session Chromium regroupe tout ce qu'un site laisse derrière lui :
// cookies (et donc les connexions aux sites), cache, stockage local. Les
// fenêtres normales partagent la session par défaut, enregistrée sur le
// disque ; chaque fenêtre privée a la sienne, en mémoire seulement
// (src/main/private-window.ts).

import { app, session } from 'electron'
import { forgetPrivateDownloads, watchDownloads } from './downloads'
import { checkPermission, handlePermissionRequest } from './permissions'
import { forgetPrivateZoom } from './zoom'

let nextPrivateSessionId = 1

// Une demande d'autorisation attend la réponse de l'utilisateur si aucun
// choix n'est mémorisé ; une vérification ne répond oui que pour ce qui est
// autorisé. Sans ces deux fonctions, Electron accorderait tout.
function watchPermissions(webSession: Electron.Session): void {
  webSession.setPermissionRequestHandler(handlePermissionRequest)
  webSession.setPermissionCheckHandler(checkPermission)
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupWebSession(): void {
  // Certains sites (connexion Google…) refusent les navigateurs qui s'annoncent
  // comme « Electron » : on retire ces mentions de l'identifiant du navigateur.
  // Il vaut pour toutes les sessions, privées comprises.
  app.userAgentFallback = app.userAgentFallback
    .split(' ')
    .filter((part) => !part.startsWith('Electron/') && !part.startsWith(`${app.getName()}/`))
    .join(' ')

  watchPermissions(session.defaultSession)
  watchDownloads(session.defaultSession, false)
}

// Session d'une nouvelle fenêtre privée. Sans le préfixe « persist: », la
// partition ne vit qu'en mémoire : rien de ce que les sites y déposent ne
// touche le disque. Chaque fenêtre privée a sa propre partition : deux
// fenêtres privées ne partagent pas leurs connexions, et une nouvelle fenêtre
// privée repart de zéro.
export function createPrivateSession(): Electron.Session {
  const privateSession = session.fromPartition(`private-${String(nextPrivateSessionId++)}`)
  watchPermissions(privateSession)
  watchDownloads(privateSession, true)
  return privateSession
}

// Fenêtre privée fermée. Electron garde la session en mémoire jusqu'à la
// fermeture de Plume : on la vide donc tout de suite (cookies, stockage des
// sites, cache, mots de passe HTTP). Ses téléchargements en cours sont
// annulés et tous quittent la liste ; les fichiers terminés restent sur le disque.
export function endPrivateSession(privateSession: Electron.Session): void {
  forgetPrivateDownloads(privateSession)
  forgetPrivateZoom(privateSession)
  const report = (error: unknown): void => {
    console.error('Plume : impossible de vider la session privée', error)
  }
  privateSession.clearStorageData().catch(report)
  privateSession.clearCache().catch(report)
  privateSession.clearAuthCache().catch(report)
}
