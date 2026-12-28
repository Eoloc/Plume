// L'extérieur de la fenêtre, vu comme une cible du glisser-déposer des onglets
// (tab-drag.ts, PLU-137) : lâché dehors, l'onglet part dans une nouvelle fenêtre,
// ou dans celle de Plume qu'il survole.
//
// La barre garde la souris pendant tout le glissement, mais ses coordonnées ne
// disent rien des écrans ni des autres fenêtres : le main suit la souris et
// annonce quand elle sort ou revient (src/main/tab-tear.ts). Il montre aussi
// l'onglet sous elle, dans sa propre petite fenêtre.

import type { TabId } from '../shared/ipc'
import { haptic } from './haptics'
import type { TabDropTarget } from './tab-drag'

export interface OutsideDropActions {
  // Lâché dehors : l'onglet attend estompé la réponse du main.
  dropped: (id: TabId) => void
  // La souris est sortie de la fenêtre, ou y revient.
  changed: () => void
}

export function createOutsideDropTarget(actions: OutsideDropActions): TabDropTarget {
  const { tabTear } = window.plume
  let isDragging = false
  let isOutside = false

  tabTear.onOutside((outside) => {
    // La réponse à un glissement déjà terminé est ignorée.
    if (!isDragging || outside === isOutside) return
    isOutside = outside
    if (outside) haptic('levelChange')
    actions.changed()
  })

  return {
    // La copie de la barre ne peut pas sortir de la fenêtre : la vignette du
    // main la remplace.
    ghostClass: 'tab-ghost--outside',
    begin: (id, _canSplit, isGroup) => {
      isDragging = true
      isOutside = false
      tabTear.begin(id, isGroup)
    },
    hover: () => isOutside,
    leave: () => undefined,
    drop: (id, ghost) => {
      ghost.remove()
      actions.dropped(id)
      tabTear.drop()
      return true
    },
    // Après un dépôt, le main a déjà fini : il ignore cette annonce.
    end: () => {
      isDragging = false
      isOutside = false
      tabTear.end()
    }
  }
}
