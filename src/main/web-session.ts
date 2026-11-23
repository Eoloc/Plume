// Réglages communs à toutes les pages web : identifiant du navigateur et permissions.

import { app, session } from 'electron'

// Permissions accordées aux sites sans rien demander. Toutes les autres (caméra,
// micro, position, notifications…) sont refusées en attendant une vraie demande
// d'autorisation dans l'interface.
const ALLOWED_PERMISSIONS = new Set<string>(['fullscreen', 'clipboard-sanitized-write'])

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupWebSession(): void {
  // Certains sites (connexion Google…) refusent les navigateurs qui s'annoncent
  // comme « Electron » : on retire ces mentions de l'identifiant du navigateur.
  app.userAgentFallback = app.userAgentFallback
    .split(' ')
    .filter((part) => !part.startsWith('Electron/') && !part.startsWith(`${app.getName()}/`))
    .join(' ')

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission))
  })
}
