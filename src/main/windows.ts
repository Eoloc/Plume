// Fenêtres normales de Plume ouvertes (PLU-137), de la dernière utilisée à la
// plus ancienne. Les fenêtres privées n'y sont pas, ni les petites fenêtres
// sans onglets (note rapide, vignette d'un onglet glissé).
//
// « La » fenêtre normale, quand il en faut une (lien cliqué dans un autre
// logiciel, note rapide, menus de macOS), est la dernière utilisée.

const windows: Electron.BrowserWindow[] = []
const listeners: (() => void)[] = []

function notify(): void {
  for (const listener of listeners) listener()
}

// À appeler une fois, quand la fenêtre a ses onglets. Elle compte aussitôt
// comme la dernière utilisée, sauf isBehind : rouverte au démarrage derrière
// une autre, elle passe en dernier.
export function addNormalWindow(window: Electron.BrowserWindow, isBehind = false): void {
  if (isBehind) windows.push(window)
  else windows.unshift(window)
  window.on('focus', () => {
    const index = windows.indexOf(window)
    if (index <= 0) return
    windows.splice(index, 1)
    windows.unshift(window)
  })
  window.on('closed', () => {
    removeNormalWindow(window)
  })
  notify()
}

// La fenêtre se ferme : elle ne compte déjà plus.
export function removeNormalWindow(window: Electron.BrowserWindow): void {
  const index = windows.indexOf(window)
  if (index === -1) return
  windows.splice(index, 1)
  notify()
}

export function normalWindows(): readonly Electron.BrowserWindow[] {
  return windows.filter((window) => !window.isDestroyed())
}

export function lastNormalWindow(): Electron.BrowserWindow | null {
  return normalWindows()[0] ?? null
}

// Dernière fenêtre normale utilisée en dehors de celle-ci, null si elle est seule.
export function otherNormalWindow(window: Electron.BrowserWindow): Electron.BrowserWindow | null {
  return normalWindows().find((other) => other !== window) ?? null
}

// Appelée quand une fenêtre normale s'ouvre ou se ferme.
export function onNormalWindowsChange(listener: () => void): void {
  listeners.push(listener)
}
