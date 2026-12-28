// Fenêtre où se trouve une page en ce moment (PLU-137). Un onglet peut passer
// d'une fenêtre à l'autre sans que sa page se recharge : ce qui suit la page
// (raccourcis, menu du clic droit, liens, erreurs, plein écran…) ne retient
// donc pas la fenêtre où elle est née, il la demande ici au moment d'agir.
//
// Seules les pages des onglets, l'aperçu d'un lien et les outils de
// développement ancrés sont notés. Les interfaces de Plume (barre, palette…)
// ne changent jamais de fenêtre : pour elles, c'est `fallback`.

const windows = new WeakMap<Electron.WebContents, Electron.BrowserWindow>()

export function setPageWindow(page: Electron.WebContents, window: Electron.BrowserWindow): void {
  windows.set(page, window)
}

export function windowOf(
  page: Electron.WebContents,
  fallback: Electron.BrowserWindow
): Electron.BrowserWindow {
  return windows.get(page) ?? fallback
}
