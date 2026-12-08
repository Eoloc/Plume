// Plume Mail : la notification en bas de la page (« Conversation archivée ·
// Annuler », brouillon enregistré, erreurs). Une seule à la fois : une
// nouvelle remplace la précédente. L'envoi d'un message n'y passe plus : son
// état et « Annuler » sont sous le message (mail-send-status.ts, PLU-71). Elle entre et sort en fondu (opacity et transform).

export interface ToastOptions {
  text: string
  action?: { label: string; run: () => void }
  // Durée d'affichage en millisecondes ; null : jusqu'à ce qu'on la ferme.
  duration?: number | null
  tone?: 'info' | 'error'
}

export interface Toast {
  close: () => void
}

const DEFAULT_DURATION_MS = 5000

let current: { box: HTMLElement; timer: number | undefined } | null = null

function container(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-toasts]')
  if (!found) throw new Error('Zone des notifications de Plume Mail introuvable')
  return found
}

function remove(box: HTMLElement): void {
  box.classList.remove('is-visible')
  box.classList.add('is-leaving')
  const removeBox = (): void => {
    box.remove()
  }
  box.addEventListener('transitionend', removeBox, { once: true })
  // Sans transition (fenêtre cachée), elle disparaît quand même.
  window.setTimeout(removeBox, 1000)
}

export function showToast({
  text,
  action,
  duration = DEFAULT_DURATION_MS,
  tone = 'info'
}: ToastOptions): Toast {
  if (current) {
    window.clearTimeout(current.timer)
    remove(current.box)
  }
  const box = document.createElement('div')
  box.className = `mail-toast mail-toast--${tone}`
  box.setAttribute('role', tone === 'error' ? 'alert' : 'status')
  const message = document.createElement('span')
  message.textContent = text
  box.append(message)
  const entry: { box: HTMLElement; timer: number | undefined } = { box, timer: undefined }
  const close = (): void => {
    window.clearTimeout(entry.timer)
    if (current === entry) current = null
    remove(box)
  }
  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mail-toast__action'
    button.textContent = action.label
    button.addEventListener('click', () => {
      close()
      action.run()
    })
    box.append(button)
  }
  container().append(box)
  current = entry
  requestAnimationFrame(() => {
    box.classList.add('is-visible')
  })
  if (duration !== null) entry.timer = window.setTimeout(close, duration)
  return { close }
}
