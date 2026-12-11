// Son des onglets (PLU-77), comme dans Chrome, Arc et Firefox : un onglet qui
// joue du son affiche un haut-parleur dans la barre, un onglet coupé un
// haut-parleur barré ; un clic dessus coupe ou rétablit le son. Le son coupé
// reste attaché à l'onglet tant qu'il est ouvert, navigation comprise, mais
// n'est pas enregistré avec la session.

import type { TabId, TabState } from './ipc'

// Icône de son d'un onglet : « playing » (haut-parleur), « muted »
// (haut-parleur barré), ou null pour aucune icône.
export type TabAudio = 'playing' | 'muted' | null

type AudioState = Pick<TabState, 'isAudible' | 'isMuted'>

// Un onglet coupé l'affiche même s'il ne joue rien : on voit ainsi pourquoi
// une vidéo reste muette.
export function tabAudio({ isAudible, isMuted }: AudioState): TabAudio {
  if (isMuted) return 'muted'
  return isAudible ? 'playing' : null
}

// Ce que fera un clic sur l'icône (infobulle, menu de l'onglet).
export function muteToggleLabel(isMuted: boolean): string {
  return isMuted ? 'Rétablir le son' : "Couper le son de l'onglet"
}

// « Couper le son des autres onglets » : ceux qui jouent du son, sauf
// l'onglet gardé (keepId). Les onglets silencieux restent tels quels : ils
// n'affichent pas tous un haut-parleur barré, et leur son reviendra normalement.
export function tabsToMute(
  tabs: readonly (AudioState & { id: TabId })[],
  keepId: TabId | null
): TabId[] {
  return tabs
    .filter((tab) => tab.id !== keepId && tab.isAudible && !tab.isMuted)
    .map(({ id }) => id)
}
