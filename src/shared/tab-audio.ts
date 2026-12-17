// Son des onglets (PLU-77), comme dans Chrome, Arc et Firefox : un onglet qui
// joue du son affiche un haut-parleur dans la barre, un onglet coupé un
// haut-parleur barré ; un clic dessus coupe ou rétablit le son. Le son coupé
// reste attaché à l'onglet tant qu'il est ouvert, navigation comprise, mais
// n'est pas enregistré avec la session.
//
// Volume de l'onglet (PLU-96), de 0 à 1 : réglé au curseur du mini-lecteur, à
// la molette sur un haut-parleur, ou depuis la palette. Chromium n'a pas de
// volume par page : le script des pages (src/preload/media-page.ts)
// l'applique lui-même, en multipliant le volume que demande la page. Il suit
// l'onglet, et il est enregistré avec lui (session, onglets fermés et archivés).

import type { TabId, TabState } from './ipc'

// Icône de son d'un onglet : « playing » (haut-parleur), « muted »
// (haut-parleur barré), ou null pour aucune icône.
export type TabAudio = 'playing' | 'muted' | null

type AudioState = Pick<TabState, 'isAudible' | 'isMuted'>

// Volume d'un onglet : 1 (100 %) par défaut, et au plus (pas d'amplification).
export const TAB_VOLUME_MAX = 1
// Pas de la molette et des flèches du clavier (5 %), et des commandes
// « Monter le son » et « Baisser le son » (10 %).
export const TAB_VOLUME_STEP = 0.05
export const TAB_VOLUME_COMMAND_STEP = 0.1

// Un onglet coupé l'affiche même s'il ne joue rien : on voit ainsi pourquoi
// une vidéo reste muette. De même pour un onglet réglé à 0 % (volume, absent
// des anciens appels) : Chromium ne l'entend plus, mais son haut-parleur
// reste là pour remonter le son.
export function tabAudio({
  isAudible,
  isMuted,
  volume = TAB_VOLUME_MAX
}: AudioState & { volume?: number }): TabAudio {
  if (isMuted || volume <= 0) return 'muted'
  return isAudible ? 'playing' : null
}

// Ce que fera un clic sur l'icône (infobulle, menu de l'onglet).
export function muteToggleLabel(isMuted: boolean): string {
  return isMuted ? 'Rétablir le son' : 'Couper le son de l’onglet'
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

// Volume ramené entre 0 et 1, arrondi au pour cent : les pas successifs
// tombent juste (0,1 + 0,2 donne 0,3), et le pourcentage affiché est exact.
export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return TAB_VOLUME_MAX
  return Math.round(Math.min(TAB_VOLUME_MAX, Math.max(0, volume)) * 100) / 100
}

// Volume lu sur le disque (session, onglets fermés ou archivés) : absent
// (enregistré avant PLU-96) ou invalide, 100 % ; hors bornes, ramené entre 0 et 1.
export function parseVolume(value: unknown): number {
  return typeof value === 'number' ? clampVolume(value) : TAB_VOLUME_MAX
}

// Volume après un pas (delta : +0,05, −0,1…), sans sortir de 0..1.
export function stepVolume(volume: number, delta: number): number {
  return clampVolume(volume + delta)
}

// Pourcentage entier : 0,6 → 60.
export function volumePercent(volume: number): number {
  return Math.round(clampVolume(volume) * 100)
}

// « 60 % », avec l'espace insécable du français avant le signe.
export function formatVolume(volume: number): string {
  return `${String(volumePercent(volume))}\u00a0%`
}

// « Volume 60 % » : infobulles, curseur (aria-valuetext), bulle du volume.
export function volumeLabel(volume: number): string {
  return `Volume ${formatVolume(volume)}`
}

// Icône du haut-parleur selon le niveau : barré (son coupé, ou 0 %), une
// onde (son bas, moins de la moitié), deux ondes (son haut).
export type VolumeIcon = 'muted' | 'low' | 'high'

export const VOLUME_LOW_BELOW = 0.5

export function volumeIcon(isMuted: boolean, volume: number): VolumeIcon {
  if (isMuted || volume <= 0) return 'muted'
  return volume < VOLUME_LOW_BELOW ? 'low' : 'high'
}

// Volume réellement joué par un élément audio ou vidéo : celui que demande la
// page, multiplié par celui de l'onglet (0,5 × 0,6 = 0,3).
export function effectiveVolume(pageVolume: number, tabVolume: number): number {
  const product = pageVolume * tabVolume
  return Number.isFinite(product) ? Math.min(1, Math.max(0, product)) : 0
}
