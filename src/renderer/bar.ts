// Point d'entrée de la barre (bar.html) : contrôles de la fenêtre, navigation,
// adresse, favoris et onglets. Le main l'affiche dans sa propre vue, sur le bord choisi.

import { setupBarLayout } from './bar-layout'
import { setupFavorites } from './favorites'
import { setupNavigation } from './navigation'
import { setupTabBar } from './tab-bar'
import { setupWindowControls } from './window-controls'

const bar = document.querySelector<HTMLElement>('#bar')
if (!bar) throw new Error('Élément #bar introuvable')
setupBarLayout(bar)
setupWindowControls(bar)
setupNavigation(bar)
const favorites = setupFavorites(bar)
setupTabBar(bar, favorites.dropTarget)
