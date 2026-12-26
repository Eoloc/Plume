// Point d'entrée de la barre (bar.html) : contrôles de la fenêtre, navigation
// et bouton Apps, profil affiché, adresse (et boutons des extensions), favoris,
// onglets (et glissement d'un profil à l'autre), mini-lecteur du son qui joue,
// téléchargements, mise à jour de Plume, notices (onglets rangés, onglet
// envoyé vers un autre espace, cache d'un site vidé, note rapide gardée, mise à jour installée) et pastilles des profils. Le main l'affiche dans sa propre vue, sur le bord choisi.

import { setupAppsButton } from './apps-button'
import { setupBarAnchors } from './bar-anchors'
import { setupBarLayout } from './bar-layout'
import { setupCacheNotice } from './cache-notice'
import { setupDownloadIndicator } from './download-indicator'
import { setupExtensionButtons } from './extension-buttons'
import { setupFavorites } from './favorites'
import { setupJoys } from './joys'
import { setupKeptNotice } from './kept-notice'
import { setupMediaPlayer } from './media-player'
import { setupMoltNotice } from './molt-notice'
import { setupNavigation } from './navigation'
import { setupPageCover } from './page-cover'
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
// Les contrôles de la fenêtre et le bouton Apps d'abord : ils demandent les
// réglages (style des contrôles, bouton affiché ou non) avant que la
// disposition ne demande l'état du cadre, qui déclenche l'affichage.
setupWindowControls(bar)
setupAppsButton(bar)
setupBarLayout(bar)
setupNavigation(bar)
setupBarAnchors(bar)
setupProfileSwitcher(bar)
setupExtensionButtons(bar)
// Petits bonheurs (PLU-124) : un seul à la fois dans toute la barre.
const joys = setupJoys(bar)
const favorites = setupFavorites(bar, joys)
const volumeBubble = setupVolumeBubble(bar)
setupTabBar(bar, favorites.dropTarget, volumeBubble, joys)
setupTabCascade(bar)
setupSpaceSwipe(bar)
setupMediaPlayer(bar, volumeBubble)
setupDownloadIndicator(bar, joys)
setupUpdateIndicator(bar)
setupTidyNotice(bar, joys)
setupSentNotice(bar)
setupCacheNotice(bar)
setupKeptNotice(bar)
setupMoltNotice(bar, joys)
setupSpaceSwitcher(bar)
// Après les onglets : Échap abandonne d'abord leur glissement.
setupPageCover()
