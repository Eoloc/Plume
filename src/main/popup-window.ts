// Fenêtres surgissantes des sites : un window.open avec des dimensions, comme
// le bouton « Se connecter avec Google » d'un site tiers. Contrairement aux
// liens « nouvel onglet », elles ne deviennent pas des onglets : la page
// ouverte doit garder son lien avec celle qui l'a ouverte (window.opener),
// pour lui renvoyer le résultat de la connexion, puis se fermer elle-même
// (window.close()).
//
// Chromium les ouvre dans une petite fenêtre de Plume, avec le cadre du
// système, dans la session de la page qui l'a ouverte (profil de l'espace, ou
// session privée) : elle partage ses cookies, son identifiant de navigateur
// et ses autorisations. Comme ses pages, elle est isolée et sandboxée.

import { isWebUrl } from '../shared/address'

// Vrai pour une fenêtre surgissante : Chromium la demande dans une nouvelle
// fenêtre (disposition « new-window ») avec des dimensions (features). Sans
// dimensions, c'est un Maj+clic sur un lien. setWindowOpenHandler la laisse
// alors s'ouvrir ({ action: 'allow' }) : Chromium la crée lui-même, ce qui
// garde window.opener. Elle reprend les préférences de la page qui l'ouvre
// (session, sandbox, isolation) et les dimensions demandées par le site.
export function isPopup({ disposition, features }: Electron.HandlerDetails): boolean {
  return disposition === 'new-window' && features !== ''
}

// À appeler sur chaque page web : ses fenêtres surgissantes se ferment avec la
// fenêtre de Plume qui les a fait naître (une fenêtre privée, dont la session
// est vidée, ne laisse rien derrière elle). Leurs propres liens « nouvel
// onglet » s'ouvrent dans un onglet de cette fenêtre (openTab) ; une page
// ouverte par une fenêtre surgissante peut elle-même en ouvrir une.
// currentWindow : la fenêtre où est la page en ce moment ; si elle en a changé
// depuis (PLU-137), ses fenêtres surgissantes la suivent.
export function watchPopups(
  currentWindow: () => Electron.BrowserWindow,
  webContents: Electron.WebContents,
  openTab: (url: string) => void
): void {
  webContents.on('did-create-window', (popup) => {
    // Sous Windows, sans cela, la fenêtre aurait le menu par défaut d'Electron.
    popup.setMenu(null)
    let owner = currentWindow()
    const onOwnerClosed = (): void => {
      const next = currentWindow()
      if (next !== owner && !next.isDestroyed()) {
        owner = next
        owner.once('closed', onOwnerClosed)
      } else if (!popup.isDestroyed()) popup.close()
    }
    owner.once('closed', onOwnerClosed)
    popup.once('closed', () => {
      owner.off('closed', onOwnerClosed)
    })
    popup.webContents.setWindowOpenHandler((details) => {
      if (!isWebUrl(details.url)) return { action: 'deny' }
      if (isPopup(details)) return { action: 'allow' }
      openTab(details.url)
      return { action: 'deny' }
    })
    watchPopups(currentWindow, popup.webContents, openTab)
  })
}
