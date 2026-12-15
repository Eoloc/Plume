// Minuteur d'apparition de la plume factrice (PLU-88, mail-loader.ts) : il
// décide quand montrer et quand effacer l'indicateur d'attente de Plume Mail,
// sans clignotement.
//
// - Un chargement plus court que LOADER_DELAY_MS n'affiche rien.
// - Une fois montrée, la plume reste au moins LOADER_MIN_VISIBLE_MS : le
//   contenu arrivé entre-temps attend la fin de ce temps (finish) pour
//   s'afficher, pendant que la plume s'efface en fondu.
// - Un nouveau chargement pendant cette attente garde la plume affichée,
//   sans la refaire apparaître.
//
// Rien ici ne touche au DOM : mail-loader.ts donne show et hide, et les tests
// (mail-loader-timer.test.ts) font passer le temps avec mock.timers.

export const LOADER_DELAY_MS = 250
export const LOADER_MIN_VISIBLE_MS = 600

export interface LoaderTimer {
  // Un chargement commence.
  start: () => void
  // Le chargement est fini : la promesse se résout quand le contenu peut
  // s'afficher (tout de suite si la plume n'est pas apparue), avec true si la
  // plume était visible (elle commence alors à s'effacer).
  finish: () => Promise<boolean>
  // Chargement abandonné : la plume s'efface tout de suite.
  cancel: () => void
  isVisible: () => boolean
}

export interface LoaderTimerOptions {
  delay?: number
  minVisible?: number
}

export function createLoaderTimer(
  show: () => void,
  hide: () => void,
  { delay = LOADER_DELAY_MS, minVisible = LOADER_MIN_VISIBLE_MS }: LoaderTimerOptions = {}
): LoaderTimer {
  let isStarted = false
  let isVisible = false
  let shownAt = 0
  // Apparition prévue, ou fin du temps minimal attendue par finish.
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: ((wasVisible: boolean) => void) | null = null

  const clearTimer = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  // L'attente d'un finish précédent se termine sans effacer la plume : son
  // appelant voit qu'un autre chargement a pris la suite.
  const release = (wasVisible: boolean): void => {
    const resolve = pending
    pending = null
    resolve?.(wasVisible)
  }

  const disappear = (): void => {
    isStarted = false
    if (!isVisible) return
    isVisible = false
    hide()
  }

  return {
    start: () => {
      if (pending) {
        clearTimer()
        release(isVisible)
      }
      if (isStarted) return
      isStarted = true
      if (isVisible) return
      timer = setTimeout(() => {
        timer = null
        isVisible = true
        shownAt = Date.now()
        show()
      }, delay)
    },
    finish: () => {
      if (pending) {
        clearTimer()
        release(isVisible)
      }
      clearTimer()
      if (!isVisible) {
        isStarted = false
        return Promise.resolve(false)
      }
      const remaining = Math.max(0, shownAt + minVisible - Date.now())
      return new Promise((resolve) => {
        pending = resolve
        const done = (): void => {
          timer = null
          disappear()
          release(true)
        }
        if (remaining === 0) done()
        else timer = setTimeout(done, remaining)
      })
    },
    cancel: () => {
      clearTimer()
      const wasVisible = isVisible
      disappear()
      release(wasVisible)
    },
    isVisible: () => isVisible
  }
}
