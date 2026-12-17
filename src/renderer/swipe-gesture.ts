// Machine à états du glissement à deux doigts (PLU-101), commune aux espaces
// (space-swipe.ts, sur les onglets) et aux profils (profile-switcher.ts, sur
// le nom du profil). Sans DOM : elle reçoit les déplacements des événements
// wheel et dit quoi faire, ce qui la rend testable (swipe-gesture.test.ts).
//
// Trois états : aucun geste ; les doigts tirent (distance parcourue) ; ou le
// changement a eu lieu, et on laisse passer la fin du geste. Sous macOS,
// l'inertie continue d'envoyer des événements longtemps après que les doigts
// ont quitté le pavé tactile : ils ne doivent jamais faire changer une
// deuxième fois. Mais un nouveau geste peut arriver avant la fin de cette
// inertie ; il est reconnu à trois signes :
// - les doigts se posent sur le pavé tactile (macOS, module natif :
//   window.plume.trackpad, src/main/haptics.ts) ;
// - le mouvement repart dans l'autre sens : l'inertie ne recule jamais ;
// - il repart dans le même sens après être retombé : l'inertie ne fait que
//   ralentir, alors que des doigts qui se posent la coupent et repartent de
//   presque rien.
// Faute de quoi, le geste finit quand plus rien n'arrive (end, appelé par
// les interfaces après un court silence).

export type SwipeStep = 1 | -1

export type SwipeAction =
  // Pas un geste pour nous : le défilement reste un défilement.
  | { type: 'pass' }
  // Fin d'un geste qui a déjà changé (l'inertie) : à ignorer.
  | { type: 'hold' }
  // Les doigts tirent : `distance` depuis le début du geste (positive vers la
  // gauche) ; `started` : ce geste commence avec cet événement.
  | { type: 'follow'; distance: number; started: boolean }
  // Assez loin : passer au suivant (1) ou au précédent (-1).
  | { type: 'commit'; step: SwipeStep; started: boolean }

export interface SwipeInput {
  // Déplacement de l'événement wheel, en pixels.
  deltaX: number
  deltaY: number
  // Instant de l'événement, en millisecondes (performance.now()).
  now: number
  // Un geste peut commencer ici : souris sur la bonne zone, plusieurs
  // espaces ou profils… Un nouveau geste reconnu pendant la fin du précédent
  // n'en a pas besoin : le précédent était déjà au bon endroit (et la cible
  // de l'événement peut être un onglet de l'espace quitté, plus affiché).
  canStart: boolean
  // La distance suffit pour changer, dans son sens (et il y a de quoi changer).
  reaches: (distance: number) => boolean
}

export interface SwipeGesture {
  wheel: (input: SwipeInput) => SwipeAction
  // Les doigts se posent sur le pavé tactile (macOS) : la fin du geste
  // précédent est finie.
  fingersDown: (now: number) => void
  // Plus aucun événement : le geste est fini. Vrai si les doigts tiraient
  // sans avoir changé (ce qui a suivi les doigts revient en place).
  end: () => boolean
}

// Un mouvement en sens inverse d'au moins ces pixels (par événement) est un
// nouveau geste ; en deçà, ce peut être les doigts qui se lèvent.
export const REVERSE_MIN = 6
// Dans le même sens, un nouveau geste doit repartir d'un creux tombé au quart
// du plus fort de la fin du geste, et remonter à trois fois ce creux, et d'au
// moins 10 pixels : l'inertie, qui ne fait que décroître, n'y arrive jamais,
// même quand Chromium regroupe deux ou trois de ses événements en un seul.
export const DECAY_RATIO = 0.25
export const RISE_RATIO = 3
export const RISE_MIN = 10
// Les doigts posés moins de ce délai après le début du geste en cours sont
// ceux de ce geste, signalés en retard (le message du main arrive par un
// autre chemin que les événements wheel).
export const FINGERS_LATE_MS = 100

type State =
  | { type: 'idle' }
  | { type: 'tracking'; distance: number; startedAt: number }
  // `peak` : plus fort déplacement depuis le changement (dans son sens) ;
  // `trough` : plus faible depuis ce plus fort.
  | { type: 'done'; step: SwipeStep; startedAt: number; peak: number; trough: number }

export function createSwipeGesture(): SwipeGesture {
  let state: State = { type: 'idle' }

  // Les doigts tirent : la distance s'ajoute, jusqu'au changement.
  const track = (
    input: SwipeInput,
    distance: number,
    startedAt: number,
    started: boolean
  ): SwipeAction => {
    if (input.reaches(distance)) {
      const step: SwipeStep = distance > 0 ? 1 : -1
      const along = Math.max(0, input.deltaX * step)
      state = { type: 'done', step, startedAt, peak: along, trough: along }
      return { type: 'commit', step, started }
    }
    state = { type: 'tracking', distance, startedAt }
    return { type: 'follow', distance, started }
  }

  // Pendant la fin d'un geste qui a changé : un nouveau geste commence-t-il ?
  const isNewPush = (done: State & { type: 'done' }, input: SwipeInput): boolean => {
    if (Math.abs(input.deltaX) <= Math.abs(input.deltaY)) return false
    const along = input.deltaX * done.step
    if (along <= -REVERSE_MIN) return true
    return (
      done.trough <= done.peak * DECAY_RATIO &&
      along >= Math.max(done.trough * RISE_RATIO, done.trough + RISE_MIN)
    )
  }

  return {
    wheel: (input) => {
      switch (state.type) {
        case 'idle':
          // Un défilement vertical reste un défilement : seul un geste
          // d'abord horizontal change.
          if (!input.canStart || Math.abs(input.deltaX) <= Math.abs(input.deltaY)) {
            return { type: 'pass' }
          }
          return track(input, input.deltaX, input.now, true)
        case 'tracking':
          return track(input, state.distance + input.deltaX, state.startedAt, false)
        case 'done': {
          if (isNewPush(state, input)) return track(input, input.deltaX, input.now, true)
          // Un léger recul (doigts qui se lèvent) ou un événement sans
          // déplacement horizontal ne compte pas comme un creux.
          const along = input.deltaX * state.step
          if (along > state.peak) {
            state.peak = along
            state.trough = along
          } else if (along > 0) {
            state.trough = Math.min(state.trough, along)
          }
          return { type: 'hold' }
        }
      }
    },
    fingersDown: (now) => {
      if (state.type === 'done' && now - state.startedAt >= FINGERS_LATE_MS) {
        state = { type: 'idle' }
      }
    },
    end: () => {
      const wasTracking = state.type === 'tracking'
      state = { type: 'idle' }
      return wasTracking
    }
  }
}
