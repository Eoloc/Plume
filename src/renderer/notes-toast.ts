// Notes (PLU-131) et Tâches (PLU-135) : la phrase en bas à gauche, avec « Annuler ». Elle attend
// tant que la souris ou le clavier est dessus.

const SHOWN_MS = 4200
// Une phrase avec un bouton reste un peu plus.
const ACTION_MS = 6000

export interface NotesToast {
  show: (text: string, action?: { label: string; run: () => void }) => void
}

export function setupNotesToast(): NotesToast {
  const find = (name: string): HTMLElement => {
    const element = document.querySelector<HTMLElement>(`[data-${name}]`)
    if (!element) throw new Error(`Élément « ${name} » introuvable dans la page`)
    return element
  }
  const toast = find('toast')
  const message = find('toast-text')
  const button = find('toast-action')
  let timer: ReturnType<typeof setTimeout> | undefined
  let run: (() => void) | null = null
  let delay = SHOWN_MS

  const hide = (): void => {
    clearTimeout(timer)
    if (toast.hidden) return
    toast.classList.add('is-leaving')
    const end = (): void => {
      if (toast.classList.contains('is-leaving')) toast.hidden = true
      toast.classList.remove('is-leaving')
    }
    void Promise.allSettled(toast.getAnimations().map(({ finished }) => finished)).then(end)
  }
  const wait = (): void => {
    clearTimeout(timer)
    timer = setTimeout(hide, delay)
  }
  const isHeld = (): boolean => toast.matches(':hover') || toast.contains(document.activeElement)

  for (const type of ['pointerenter', 'focusin']) {
    toast.addEventListener(type, () => {
      clearTimeout(timer)
    })
  }
  for (const type of ['pointerleave', 'focusout']) {
    toast.addEventListener(type, () => {
      if (!isHeld()) wait()
    })
  }
  button.addEventListener('click', () => {
    const action = run
    run = null
    hide()
    action?.()
  })

  return {
    show: (text, action) => {
      toast.classList.remove('is-leaving')
      toast.hidden = true
      // La phrase suivante se pose à son tour.
      toast.getBoundingClientRect()
      message.textContent = text
      run = action?.run ?? null
      button.hidden = !action
      button.textContent = action?.label ?? ''
      toast.hidden = false
      delay = action ? ACTION_MS : SHOWN_MS
      wait()
    }
  }
}
