// Point d'entrée de la barre (bar.html) : contrôles de la fenêtre, navigation
// et icône Mail, profil affiché, adresse (et boutons des extensions), favoris,
// onglets (et glissement d'un profil à l'autre), mini-lecteur du son qui joue,
// téléchargements, mise à jour de Plume, notices (onglets rangés, onglet
// envoyé vers un autre espace, cache d'un site vidé) et pastilles des profils. Le main l'affiche dans sa propre vue, sur le bord choisi.

import { setupBarAnchors } from './bar-anchors'
import { setupBarLayout } from './bar-layout'
import { setupCacheNotice } from './cache-notice'
import { setupDownloadIndicator } from './download-indicator'
import { setupExtensionButtons } from './extension-buttons'
import { setupFavorites } from './favorites'
import { setupMailButton } from './mail-button'
import { setupMediaPlayer } from './media-player'
import { setupNavigation } from './navigation'
import { setupProfileSwitcher } from './profile-switcher'
import { setupSentNotice } from './sent-notice'
import { setupSpaceSwipe } from './space-swipe'
import { setupSpaceSwitcher } from './space-switcher'
import { setupTabBar } from './tab-bar'
import { setupTabCascade } from './tab-cascade'
import { setupTidyNotice } from './tidy-notice'
import { setupUpdateIndicator } from './update-indicator'
import { setupVolumeBubble } from './volume-bubble'
import { setupWindowControls } from './window-controls'

const bar = document.querySelector<HTMLElement>('#bar')
if (!bar) throw new Error('Élément #bar introuvable')
// Les contrôles de la fenêtre et l'icône Mail d'abord : ils demandent les
// réglages (style des contrôles, icône affichée ou non) avant que la
// disposition ne demande l'état du cadre, qui déclenche l'affichage.
setupWindowControls(bar)
setupMailButton(bar)
setupBarLayout(bar)
setupNavigation(bar)
setupBarAnchors(bar)
setupProfileSwitcher(bar)
setupExtensionButtons(bar)
const favorites = setupFavorites(bar)
const volumeBubble = setupVolumeBubble(bar)
setupTabBar(bar, favorites.dropTarget, volumeBubble)
setupTabCascade(bar)
setupSpaceSwipe(bar)
setupMediaPlayer(bar, volumeBubble)
setupDownloadIndicator(bar)
setupUpdateIndicator(bar)
setupTidyNotice(bar)
setupSentNotice(bar)
setupCacheNotice(bar)
setupSpaceSwitcher(bar)
