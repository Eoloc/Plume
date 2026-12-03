// La page affichée, vue comme une cible du glisser-déposer des onglets
// (tab-drag.ts) : comme dans Arc, un onglet saisi dans la barre et lâché sur
// la moitié gauche ou droite de la page forme une vue partagée avec elle, de
// ce côté ; sur une vue partagée, il remplace l'onglet de la page survolée.
//
// La page n'est pas dans la barre : au début du glissement, le main donne les
// zones où lâcher l'onglet (aucune si le dépôt serait sans effet). La barre,
// qui garde la souris pendant tout le glissement, même au-dessus de la page,
// dit au main quelle zone elle survole ; le voile de dépôt (page-drop.html),
// posé sur la page, montre la place que prendra l'onglet.

import type { PageDropZone } from '../shared/ipc'
import type { Bounds } from '../shared/layout'
import type { TabDropTarget } from './tab-drag'

function contains({ x, y, width, height }: Bounds, pointX: number, pointY: number): boolean {
  return pointX >= x && pointX < x + width && pointY >= y && pointY < y + height
}

// bar : la barre elle-même, qui peut flotter par-dessus la page (masquée,
// ressortie au survol) ; au-dessus d'elle, l'onglet reste dans la barre.
export function createPageDropTarget(bar: HTMLElement): TabDropTarget {
  const { commands, pageDrop } = window.plume
  // Zones du glissement en cours, et numéro de celui-ci : la réponse du main
  // à un glissement déjà terminé est ignorée.
  let zones: readonly PageDropZone[] = []
  let dragNumber = 0
  // Zone survolée.
  let over: PageDropZone | null = null

  const target: TabDropTarget = {
    // La copie flottante de la barre ne peut pas en sortir : sur la page,
    // c'est le voile de dépôt qui montre l'onglet sous la souris.
    ghostClass: 'tab-ghost--page',
    begin: (id, canSplit) => {
      dragNumber += 1
      zones = []
      over = null
      if (!canSplit) return
      const current = dragNumber
      void pageDrop.zones(id).then((result) => {
        if (current === dragNumber) zones = result
      })
    },
    hover: (x, y) => {
      const rect = bar.getBoundingClientRect()
      const isOverBar = contains(
        { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
        x,
        y
      )
      const index = isOverBar ? -1 : zones.findIndex((zone) => contains(zone.bounds, x, y))
      const zone = zones[index]
      if (!zone) {
        target.leave()
        return false
      }
      over = zone
      pageDrop.hover({ zone: index, x, y })
      return true
    },
    leave: () => {
      if (!over) return
      over = null
      pageDrop.hover(null)
    },
    drop: (id) => {
      const zone = over
      target.leave()
      if (zone) commands.run('split.merge', { id, target: zone.target, side: zone.side })
      return false
    }
  }
  return target
}
