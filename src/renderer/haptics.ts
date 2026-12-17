// Retour haptique du pavé tactile pendant un glisser (PLU-100) : demandé au
// main, qui le joue sous macOS si le réglage est actif (src/main/haptics.ts).
// Ailleurs, le preload ne transmet rien.

import type { HapticPattern } from '../shared/haptics'
import { createHapticCue, type HapticCue } from './haptic-cue'

export function haptic(pattern: HapticPattern): void {
  window.plume.haptics.perform(pattern)
}

// Retour à chaque changement de ce que montre un glisser (haptic-cue.ts).
export function hapticCue(pattern: HapticPattern = 'alignment'): HapticCue {
  return createHapticCue(() => {
    haptic(pattern)
  })
}
