// Retour haptique du pavé tactile sous macOS (PLU-100) : comme dans Dia, un
// petit « clic » sous le doigt quand un onglet glissé change de place. Les
// interfaces le demandent (window.plume.haptics.perform), le main le joue
// par un module natif (src/main/haptics.ts) ; ailleurs que sous macOS, rien.

// Motifs de NSHapticFeedbackManager (AppKit) : « alignment », un élément
// s'aligne sur un repère (une nouvelle place) ; « levelChange », on passe un
// cran (une vue partagée proposée) ; « generic », sans sens particulier.
export const HAPTIC_PATTERNS = ['alignment', 'levelChange', 'generic'] as const

export type HapticPattern = (typeof HAPTIC_PATTERNS)[number]

export function isHapticPattern(value: unknown): value is HapticPattern {
  return HAPTIC_PATTERNS.some((pattern) => pattern === value)
}

// Écart minimal entre deux retours (ms) : un onglet glissé vite sur une
// longue liste ne fait pas « grésiller » le pavé tactile.
export const HAPTIC_MIN_INTERVAL = 50

// Limite de cadence du main : la fonction renvoyée dit si un retour demandé
// à l'instant `now` (ms) peut partir. Un retour trop proche du précédent est
// abandonné, pas retardé : il arriverait après le mouvement qu'il souligne.
export function createHapticThrottle(interval = HAPTIC_MIN_INTERVAL): (now: number) => boolean {
  let last = -Infinity
  return (now) => {
    if (now - last < interval) return false
    last = now
    return true
  }
}
