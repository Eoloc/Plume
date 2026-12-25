// Panneau des applications de Plume (PLU-82, PLU-131) : Plume Mail et Notes ne
// sont pas des onglets, mais des panneaux de la fenêtre, un seul à la fois.
// La page d'une application sort de son point de départ (l'icône Mail de la
// barre, le bord de la barre pour Notes) en grandissant jusqu'à la zone des
// pages, et y rentre en partant (src/main/app-panel.ts,
// src/renderer/app-panel.ts). Ce module réunit la logique pure du panneau,
// sans Electron, testée par app-panel.test.ts : les étapes de l'animation, la
// position de départ de la carte et le retrait des anciens onglets Plume Mail
// des sessions enregistrées.

import type { AppId } from './apps'
import type { Bounds, TabPosition } from './layout'
import { barEdgeOrigin } from './motion-origin.ts'

// Où en est le panneau, côté main :
// - hidden : aucune application, les onglets sont affichés ;
// - opening : la carte grandit depuis l'icône, la page de l'onglet (ou de
//   l'application qu'elle remplace) encore dessous ;
// - shown : la page de l'application est posée dans la zone des pages ;
// - capturing : on vient de demander la fermeture, la page de l'application
//   est capturée (elle reste affichée le temps de la capture) ;
// - closing : la carte (la capture) rétrécit vers l'icône, la page de
//   l'onglet réapparaît dessous.
export type AppPanelPhase = 'hidden' | 'opening' | 'shown' | 'capturing' | 'closing'

// Ce qui fait avancer le panneau : une demande d'ouverture ou de fermeture
// (clic sur l'icône, Ctrl+Maj+M, onglet choisi…), le passage à une autre
// application (switch), la capture terminée, la carte qui couvre la zone des pages (fin de l'ouverture) et la carte
// rentrée dans l'icône (fin de la fermeture).
export type AppPanelEvent = 'open' | 'switch' | 'close' | 'captured' | 'covered' | 'finished'

// Ce que le main doit faire en passant à l'étape suivante :
// - grow : faire sortir la carte de l'icône ;
// - growBack : la carte qui rentrait repart vers la zone des pages, depuis
//   l'endroit où elle en est ;
// - shrinkBack : la carte qui sortait rentre dans l'icône, depuis l'endroit
//   où elle en est (la page de l'application n'a pas encore été posée) ;
// - capture : capturer la page de l'application avant de la masquer ;
// - keep : abandonner la capture en cours, l'application reste affichée ;
// - shrink : faire rentrer la capture dans l'icône ;
// - reveal : poser la page de l'application sous la carte, puis effacer la carte ;
// - hide : effacer le voile ;
// - none : rien (demande sans effet à cette étape).
export type AppPanelAction =
  'grow' | 'growBack' | 'shrinkBack' | 'capture' | 'keep' | 'shrink' | 'reveal' | 'hide' | 'none'

// Étape suivante du panneau et action à mener. Une demande pendant une
// animation la remplace aussitôt (docs/DA.md, règle 4) : rouvrir pendant la
// fermeture fait repartir la carte d'où elle en est, et inversement.
export function nextAppPanel(
  phase: AppPanelPhase,
  event: AppPanelEvent
): { phase: AppPanelPhase; action: AppPanelAction } {
  const stay = { phase, action: 'none' as const }
  switch (event) {
    case 'open':
      if (phase === 'hidden') return { phase: 'opening', action: 'grow' }
      if (phase === 'closing') return { phase: 'opening', action: 'growBack' }
      if (phase === 'capturing') return { phase: 'shown', action: 'keep' }
      return stay
    // D'une application à l'autre : la nouvelle carte sort par-dessus l'ancienne
    // page, restée en place, sans montrer l'onglet entre les deux. Une carte
    // déjà en route devient celle de la nouvelle application.
    case 'switch':
      return phase === 'opening' || phase === 'closing'
        ? { phase: 'opening', action: 'growBack' }
        : { phase: 'opening', action: 'grow' }
    case 'close':
      if (phase === 'shown') return { phase: 'capturing', action: 'capture' }
      if (phase === 'opening') return { phase: 'closing', action: 'shrinkBack' }
      return stay
    case 'captured':
      return phase === 'capturing' ? { phase: 'closing', action: 'shrink' } : stay
    case 'covered':
      return phase === 'opening' ? { phase: 'shown', action: 'reveal' } : stay
    case 'finished':
      return phase === 'closing' ? { phase: 'hidden', action: 'hide' } : stay
  }
}

// Taille de la carte de départ quand on ne connaît pas encore l'icône (la
// barre n'a pas fini de se dessiner) : celle d'un bouton de la barre.
const FALLBACK_ICON_SIZE = 32

// Emplacement de l'icône Mail dans la zone des pages, en coordonnées de la
// zone (celles du voile qui dessine la carte) : la carte en part et y
// revient. L'icône est donnée en coordonnées de la fenêtre ; hors de la zone
// des pages (barre à côté de la page, ou masquée hors de la fenêtre), elle
// est ramenée au bord le plus proche, à l'endroit où elle se trouve.
// Inconnue (null), la carte part du coin haut gauche de la zone.
export function iconOrigin(icon: Bounds | null, area: Bounds): Bounds {
  const rect = icon ?? {
    x: area.x,
    y: area.y,
    width: FALLBACK_ICON_SIZE,
    height: FALLBACK_ICON_SIZE
  }
  const width = Math.max(1, Math.min(rect.width, area.width))
  const height = Math.max(1, Math.min(rect.height, area.height))
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(Math.max(value, min), Math.max(min, max))
  return {
    x: Math.round(clamp(rect.x, area.x, area.x + area.width - width) - area.x),
    y: Math.round(clamp(rect.y, area.y, area.y + area.height - height) - area.y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

// Départ de la carte de chaque application : l'icône Mail ; pour Notes, qui
// n'a pas encore d'icône (PLU-132), le bord de la barre, en face du milieu de
// la page (docs/DA.md, règle 1). En coordonnées du voile, comme iconOrigin.
export function appOrigin(
  app: AppId,
  mailIcon: Bounds | null,
  position: TabPosition,
  area: Bounds
): Bounds {
  if (app === 'mail') return iconOrigin(mailIcon, area)
  const { x, y } = barEdgeOrigin(position, area)
  const size = FALLBACK_ICON_SIZE
  return iconOrigin({ x: x - size / 2, y: y - size / 2, width: size, height: size }, area)
}

// Transformation de la carte, posée sur toute la zone des pages (origine en
// haut à gauche), pour qu'elle couvre exactement `rect` : un déplacement puis
// une mise à l'échelle, ce que le GPU anime sans recalculer la mise en page.
export function cardTransform(
  rect: Bounds,
  area: Pick<Bounds, 'width' | 'height'>
): { x: number; y: number; scaleX: number; scaleY: number } {
  return {
    x: rect.x,
    y: rect.y,
    scaleX: area.width > 0 ? rect.width / area.width : 1,
    scaleY: area.height > 0 ? rect.height / area.height : 1
  }
}

// Onglet d'une session enregistrée, tel que le garde src/main/session-store.ts.
interface SessionTab {
  history: { entries: { url: string }[]; index: number } | null
  pinnedUrl: string | null
}

// Onglets d'un espace dans une session enregistrée.
interface SessionTabs<Tab extends SessionTab> {
  tabs: Tab[]
  activeIndex: number
  splits: { tabs: [number, number]; ratio: number }[]
}

// Retire d'une session les onglets Plume Mail, que les versions d'avant
// PLU-82 enregistraient : Plume Mail n'est plus un onglet. L'onglet actif
// garde sa place (s'il était Plume Mail, l'onglet qui le suivait prend sa
// place, sinon celui qui le précédait), et les vues partagées désignent
// toujours les mêmes onglets ; une vue partagée avec Plume Mail est défaite.
// isMail reconnaît l'adresse de Plume Mail (src/shared/mail.ts). null si
// l'espace n'a plus aucun onglet.
export function withoutMailTabs<Tab extends SessionTab>(
  saved: SessionTabs<Tab>,
  isMail: (url: string) => boolean
): SessionTabs<Tab> | null {
  const isMailTab = ({ history, pinnedUrl }: Tab): boolean => {
    const url = history?.entries[history.index]?.url
    return (url !== undefined && isMail(url)) || (pinnedUrl !== null && isMail(pinnedUrl))
  }
  if (!saved.tabs.some(isMailTab)) return saved
  // Position de chaque onglet dans la liste gardée ; null pour un onglet retiré.
  let kept = 0
  const positions = saved.tabs.map((tab) => (isMailTab(tab) ? null : kept++))
  const tabs = saved.tabs.filter((tab) => !isMailTab(tab))
  if (tabs.length === 0) return null
  const after = positions.slice(saved.activeIndex).find((position) => position !== null)
  const before = positions
    .slice(0, saved.activeIndex)
    .reverse()
    .find((position) => position !== null)
  const splits = saved.splits.flatMap(({ tabs: [left, right], ratio }) => {
    const keptLeft = positions[left] ?? null
    const keptRight = positions[right] ?? null
    return keptLeft === null || keptRight === null
      ? []
      : [{ tabs: [keptLeft, keptRight] as [number, number], ratio }]
  })
  return { tabs, activeIndex: after ?? before ?? 0, splits }
}
