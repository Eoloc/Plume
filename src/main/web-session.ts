// Réglages communs à toutes les pages web : identifiant du navigateur et
// autorisations des sites (caméra, micro, position… : src/main/permissions.ts).

import { app, session } from 'electron'
import { checkPermission, handlePermissionRequest } from './permissions'

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupWebSession(): void {
  // Certains sites (connexion Google…) refusent les navigateurs qui s'annoncent
  // comme « Electron » : on retire ces mentions de l'identifiant du navigateur.
  app.userAgentFallback = app.userAgentFallback
    .split(' ')
    .filter((part) => !part.startsWith('Electron/') && !part.startsWith(`${app.getName()}/`))
    .join(' ')

  // Une demande d'autorisation attend la réponse de l'utilisateur si aucun
  // choix n'est mémorisé ; une vérification ne répond oui que pour ce qui est
  // autorisé. Sans ces deux fonctions, Electron accorderait tout.
  session.defaultSession.setPermissionRequestHandler(handlePermissionRequest)
  session.defaultSession.setPermissionCheckHandler(checkPermission)
}
