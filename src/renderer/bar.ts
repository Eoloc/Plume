// Point d'entrée de la barre (bar.html) : contrôles de la fenêtre, navigation,
// adresse, favoris, onglets, téléchargements et espaces. Le main l'affiche dans sa propre vue, sur le bord choisi.

import { setupBarLayout } from './bar-layout'
import { setupDownloadIndicator } from './download-indicator'
import { setupFavorites } from './favorites'
import { setupNavigation } from './navigation'
import { setupSpaceSwitcher } from './space-switcher'
import { setupTabBar } from './tab-bar'
import { setupWindowControls } from './window-controls'

const bar = document.querySelector<HTMLElement>('#bar')
if (!bar) throw new Error('Élément #bar introuvable')
setupBarLayout(bar)
setupWindowControls(bar)
setupNavigation(bar)
const favorites = setupFavorites(bar)
setupTabBar(bar, favorites.dropTarget)
setupDownloadIndicator(bar)
setupSpaceSwitcher(bar)
