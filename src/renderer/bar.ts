// Point d'entrée de la barre (bar.html) : contrôles de la fenêtre, navigation,
// profil affiché, adresse (et boutons des extensions), favoris, onglets (et
// glissement d'un profil à l'autre), téléchargements, mise à jour de Plume et
// pastilles des profils. Le main l'affiche dans sa propre vue, sur le bord choisi.

import { setupBarLayout } from './bar-layout'
import { setupDownloadIndicator } from './download-indicator'
import { setupExtensionButtons } from './extension-buttons'
import { setupFavorites } from './favorites'
import { setupNavigation } from './navigation'
import { setupProfileSwitcher } from './profile-switcher'
import { setupSpaceSwipe } from './space-swipe'
import { setupSpaceSwitcher } from './space-switcher'
import { setupTabBar } from './tab-bar'
import { setupUpdateIndicator } from './update-indicator'
import { setupWindowControls } from './window-controls'

const bar = document.querySelector<HTMLElement>('#bar')
if (!bar) throw new Error('Élément #bar introuvable')
// Les contrôles de la fenêtre d'abord : ils demandent les réglages (leur style)
// avant que la disposition ne demande l'état du cadre, qui déclenche l'affichage.
setupWindowControls(bar)
setupBarLayout(bar)
setupNavigation(bar)
setupProfileSwitcher(bar)
setupExtensionButtons(bar)
const favorites = setupFavorites(bar)
setupTabBar(bar, favorites.dropTarget)
setupSpaceSwipe(bar)
setupDownloadIndicator(bar)
setupUpdateIndicator(bar)
setupSpaceSwitcher(bar)
