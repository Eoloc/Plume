// Plume Mail : l'état d'un envoi, juste sous le message envoyé (PLU-71).
//
// Le main retient le message MAIL_UNDO_DELAY_MS avant de l'envoyer. Pendant
// ce temps, une petite ligne sous la bulle (ou sous le nouveau message)
// affiche « Envoi dans 5 s · Annuler », le nombre de secondes descendant
// chaque seconde, puis « Envoi… » le temps que Gmail réponde, et enfin
// « Envoyé » un instant, qui s'efface en fondu en gardant sa place (la
// conversation ne saute pas). Chaque envoi a sa propre ligne : plusieurs
// envois de suite restent annulables chacun.
//
// Annulé ou refusé, la ligne disparaît : c'est à la page de le montrer (la
// bulle s'en va, ou affiche l'erreur et « Réessayer »).
//
// Lecteur d'écran : le décompte affiché est masqué (aria-hidden) ; une
// phrase cachée, dans la zone aria-live, n'est annoncée qu'au début et au
// résultat, pas à chaque seconde.
//
// Ce module ne dépend que du DOM : il est testé par npm test (linkedom).

// « Envoyé » et « Trop tard » restent affichés ce temps, puis s'effacent.
const SENT_SHOWN_MS = 2500
const LATE_SHOWN_MS = 4000
// La première annonce attend que la ligne soit dans la page : une zone
// aria-live insérée avec son texte n'est pas toujours lue.
const ANNOUNCE_DELAY_MS = 100
const TICK_MS = 1000

const SENT_TEXT = 'Envoyé'
const LATE_TEXT = 'Trop tard : le message est parti'

// Ce que la ligne voit d'un message et de son résultat (MailOutgoing et
// MailSendResult de src/shared/mail.ts s'y conforment).
interface Outgoing {
  sendId: string
}
interface SendResult {
  status: string
}

// Ce dont la ligne a besoin du main (window.plumeMail dans la page).
export interface SendApi<Message extends Outgoing, Result extends SendResult> {
  send: (outgoing: Message) => Promise<Result>
  cancelSend: (sendId: string) => Promise<boolean>
}

export interface SendStatus<Result extends SendResult> {
  // La ligne, à placer sous le message envoyé.
  line: HTMLElement
  result: Promise<Result>
  // Le résultat a fini de s'afficher (tout de suite si l'envoi est annulé
  // ou refusé).
  finished: Promise<void>
  // « Annuler » est arrivé après le départ du message.
  isLate: () => boolean
  // Donne le clavier à « Annuler ».
  focus: () => void
}

export function startSend<Message extends Outgoing, Result extends SendResult>(
  outgoing: Message,
  api: SendApi<Message, Result>,
  delayMs: number
): SendStatus<Result> {
  const line = document.createElement('p')
  line.className = 'mail-send-status'
  line.setAttribute('aria-live', 'polite')
  const text = document.createElement('span')
  text.className = 'mail-send-status__text'
  text.setAttribute('aria-hidden', 'true')
  const separator = document.createElement('span')
  separator.setAttribute('aria-hidden', 'true')
  separator.textContent = '·'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'mail-link mail-send-status__cancel'
  cancel.textContent = 'Annuler'
  cancel.setAttribute('aria-label', 'Annuler l’envoi')
  // Ce que le lecteur d'écran annonce.
  const spoken = document.createElement('span')
  spoken.className = 'mail-sr-only'
  line.append(text, separator, cancel, spoken)

  const startedAt = Date.now()
  let outcome: Result | null = null
  let isLate = false
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  let resolveFinished = (): void => undefined
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve
  })

  const secondsLeft = (): number =>
    Math.max(0, Math.ceil((startedAt + delayMs - Date.now()) / TICK_MS))

  function render(): void {
    const seconds = secondsLeft()
    const canCancel = outcome === null && !isLate && seconds > 0
    // « Annuler » disparaît alors qu'il avait le clavier : la bulle le reprend.
    if (!canCancel && document.activeElement === cancel) {
      line.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true })
    }
    cancel.hidden = !canCancel
    separator.hidden = !canCancel
    text.textContent = isLate
      ? LATE_TEXT
      : outcome?.status === 'sent'
        ? SENT_TEXT
        : canCancel
          ? `Envoi dans ${String(seconds)} s`
          : 'Envoi…'
  }

  // Le résultat (« Envoyé », « Trop tard ») est annoncé, reste un instant,
  // puis s'efface en gardant sa place.
  function showResult(): void {
    clearTimeout(hideTimer)
    line.classList.remove('is-done')
    render()
    spoken.textContent = text.textContent
    if (outcome?.status !== 'sent') return
    hideTimer = setTimeout(
      () => {
        line.classList.add('is-done')
        resolveFinished()
      },
      isLate ? LATE_SHOWN_MS : SENT_SHOWN_MS
    )
  }

  render()
  const ticker = setInterval(render, TICK_MS)
  setTimeout(() => {
    if (outcome !== null || isLate) return
    const seconds = secondsLeft()
    spoken.textContent =
      seconds > 0 ? `Envoi du message dans ${String(seconds)} secondes.` : 'Envoi du message…'
  }, ANNOUNCE_DELAY_MS)

  cancel.addEventListener('click', () => {
    cancel.disabled = true
    void api.cancelSend(outgoing.sendId).then((isCancelled) => {
      // Retenu à temps : le résultat « cancelled » suit.
      if (isCancelled) return
      isLate = true
      showResult()
    })
  })

  const result = api.send(outgoing).then((value) => {
    outcome = value
    clearInterval(ticker)
    if (value.status === 'sent') showResult()
    else {
      line.remove()
      resolveFinished()
    }
    return value
  })

  return {
    line,
    result,
    finished,
    isLate: () => isLate,
    focus: () => {
      if (!cancel.hidden) cancel.focus()
    }
  }
}
