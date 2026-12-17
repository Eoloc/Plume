// Règle du retour haptique pendant un glisser (PLU-100) : un « clic » sous
// le doigt seulement quand ce que montre la barre change de place (le trait
// de dépôt passe à une autre tuile, un autre onglet s'illumine), jamais tant
// qu'il reste sur place, ni quand il disparaît.

// Signale ce que montre maintenant le glisser : `target` (une place, une
// tuile, un onglet ; null : rien) et `variant` (le côté du trait, le genre
// de marque…). Un retour part quand le couple change et que target n'est
// pas null.
export type HapticCue = (target: unknown, variant?: unknown) => void

export function createHapticCue(perform: () => void): HapticCue {
  let lastTarget: unknown = null
  let lastVariant: unknown = undefined
  return (target, variant) => {
    const isNew = target !== null && (target !== lastTarget || variant !== lastVariant)
    lastTarget = target
    lastVariant = variant
    if (isNew) perform()
  }
}
