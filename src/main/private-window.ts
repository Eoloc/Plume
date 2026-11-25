// Fenêtres privées (commande « Nouvelle fenêtre privée », Ctrl+Maj+N). Chaque
// fenêtre privée a sa propre session Chromium, qui ne vit qu'en mémoire
// (src/main/web-session.ts) : cookies, cache et stockage des sites
// disparaissent avec la fenêtre. Ce module retient quelles fenêtres et quelles
// sessions sont privées ; les autres modules s'en servent pour ne rien
// enregistrer : ni historique, ni session, ni onglets fermés, ni zoom, ni
// autorisations, et les téléchargements quittent la liste à la fermeture.

// Session privée de chaque fenêtre privée.
const windowSessions = new WeakMap<Electron.BrowserWindow, Electron.Session>()
const privateSessions = new WeakSet<Electron.Session>()

// À appeler à la création d'une fenêtre privée, avant d'y attacher les onglets
// et les interfaces.
export function markPrivateWindow(
  window: Electron.BrowserWindow,
  privateSession: Electron.Session
): void {
  windowSessions.set(window, privateSession)
  privateSessions.add(privateSession)
}

// Session privée d'une fenêtre, null pour une fenêtre normale.
export function getPrivateSession(window: Electron.BrowserWindow): Electron.Session | null {
  return windowSessions.get(window) ?? null
}

export function isPrivateWindow(window: Electron.BrowserWindow): boolean {
  return windowSessions.has(window)
}

// Vrai pour la session d'une fenêtre privée (celle de ses pages et de ses interfaces).
export function isPrivateSession(webSession: Electron.Session): boolean {
  return privateSessions.has(webSession)
}
