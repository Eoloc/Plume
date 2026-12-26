// Mouvement de Plume côté main (DA « Légère comme une plume », docs/DA.md) :
// les durées et les courbes des jetons de tokens.css, pour ce que le main
// anime lui-même, image par image (la barre masquée qui ressort, les vues).
// Les valeurs doivent rester égales à celles de tokens.css (motion.test.ts
// le vérifie).

// Durées, en millisecondes : survol et appui ; menus et pastilles ; palette,
// panneaux et onglets ; Plume Mail, espaces et vue partagée. Une sortie dure
// environ les deux tiers de l'entrée correspondante.
export const DUREE_INSTANT = 90
export const DUREE_COURT = 160
export const DUREE_MOYEN = 260
export const DUREE_LONG = 420
export const DUREE_COURT_SORTIE = 110
export const DUREE_MOYEN_SORTIE = 170
export const DUREE_LONG_SORTIE = 280

// Cascade : décalage entre deux éléments d'une liste qui arrivent l'un après
// l'autre, au plus CASCADE_MAX éléments.
export const CASCADE = 18
export const CASCADE_MAX = 8

// Points de contrôle des courbes de Bézier de tokens.css : --ease-pose
// (arrivées : départ vif, arrivée tout en douceur) et --ease-envol (sorties :
// départ lent, puis ça file).
export const EASE_POSE = [0.22, 1, 0.36, 1] as const
export const EASE_ENVOL = [0.4, 0, 1, 1] as const

type Bezier = readonly [number, number, number, number]

// Courbe cubic-bezier(x1, y1, x2, y2) de CSS : avancement de l'animation
// (0 à 1) pour une part du temps écoulé (0 à 1). Le temps x(t) est inversé
// par la méthode de Newton, puis par dichotomie si elle ne converge pas.
export function cubicBezier([x1, y1, x2, y2]: Bezier): (progress: number) => number {
  const ax = 3 * x1 - 3 * x2 + 1
  const bx = 3 * x2 - 6 * x1
  const cx = 3 * x1
  const ay = 3 * y1 - 3 * y2 + 1
  const by = 3 * y2 - 6 * y1
  const cy = 3 * y1
  const x = (t: number): number => ((ax * t + bx) * t + cx) * t
  const y = (t: number): number => ((ay * t + by) * t + cy) * t
  const dx = (t: number): number => (3 * ax * t + 2 * bx) * t + cx

  const solve = (target: number): number => {
    let t = target
    for (let i = 0; i < 8; i++) {
      const error = x(t) - target
      if (Math.abs(error) < 1e-6) return t
      const slope = dx(t)
      if (Math.abs(slope) < 1e-6) break
      t -= error / slope
    }
    let low = 0
    let high = 1
    t = target
    while (high - low > 1e-6) {
      if (x(t) < target) low = t
      else high = t
      t = (low + high) / 2
    }
    return t
  }

  return (progress) => {
    if (progress <= 0) return 0
    if (progress >= 1) return 1
    return y(solve(progress))
  }
}

export const easePose = cubicBezier(EASE_POSE)
export const easeEnvol = cubicBezier(EASE_ENVOL)
