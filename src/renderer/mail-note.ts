// Plume Mail : les petites lignes qui disent ce qui vient de se passer, à
// l'endroit même de l'action (PLU-72), plutôt qu'en bas de la page :
// - dans la liste, à la place de la conversation qui l'a quittée :
//   « Conversation archivée · Annuler » ; sous une conversation que Gmail a
//   refusé de ranger : « Gmail a refusé : … · Réessayer » ;
// - dans la conversation, à la place de la bulle : « Message placé dans la
//   corbeille · Annuler » ;
// - à côté du bouton « Nouveau message » : « Brouillon enregistré · Rouvrir ».
//
// Une ligne s'efface seule après un moment (8 s par défaut), en fondu, mais
// pas tant que la souris est dessus ou que son bouton a le clavier.
// Plusieurs lignes peuvent être affichées : chacune ne vise que son action.
// Z annule la dernière action encore annulable (undoLast), comme dans Gmail.
//
// Dans la liste, les lignes sont rangées par la date de la conversation
// qu'elles remplacent (createListNotes) : une actualisation de la liste (ou
// la surveillance en direct, PLU-68) les remet à leur place, et « Annuler »
// fait revenir la conversation exactement là.
//
// Lecteur d'écran : chaque ligne est une zone aria-live="polite" ; son texte
// est annoncé une fois, juste après son insertion (une zone aria-live insérée
// avec son texte n'est pas toujours lue, voir mail-send-status.ts).
//
// Ce module ne dépend que du DOM : il est testé par npm test (linkedom).

export const NOTE_DURATION_MS = 8000
// La souris quitte une ligne dont le temps est passé : elle reste encore ce
// temps, le temps de revenir.
const RELEASE_DELAY_MS = 2000
// Sans transition (fenêtre cachée, tests), la ligne disparaît quand même.
const FADE_FALLBACK_MS = 1000
const ANNOUNCE_DELAY_MS = 100

// Pourquoi une ligne se ferme : son temps est passé (expired), on a cliqué
// son bouton ou tapé Z (action), ou la page l'a retirée (closed : autre
// boîte, autre conversation, action annulée par ailleurs).
export type NoteCloseReason = 'expired' | 'action' | 'closed'

export interface NoteOptions {
  text: string
  action?: {
    label: string
    run: () => void
    // Libellé complet pour le lecteur d'écran (« Annuler l'archivage »).
    ariaLabel?: string
  }
  tone?: 'info' | 'error'
  // null : jusqu'à ce que la page la retire.
  durationMs?: number | null
  // Le bouton annule l'action qui vient d'être faite : Z le lance.
  isUndo?: boolean
  // Appelé une fois, quand la ligne se ferme : tout de suite pour action et
  // closed, après le fondu pour expired. Pour action et expired, la ligne est
  // encore dans la page : ce qui revient peut prendre sa place.
  onClose?: (reason: NoteCloseReason) => void
}

export interface Note {
  element: HTMLElement
  close: (reason?: NoteCloseReason) => void
  isOpen: () => boolean
}

// Lignes annulables affichées, la plus récente en dernier.
const undoable: { note: Note; run: () => void }[] = []

export function createNote({
  text,
  action,
  tone = 'info',
  durationMs = NOTE_DURATION_MS,
  isUndo = false,
  onClose
}: NoteOptions): Note {
  const element = document.createElement('div')
  element.className = `mail-note mail-note--${tone}`
  element.setAttribute('aria-live', 'polite')
  const shown = document.createElement('span')
  shown.className = 'mail-note__text'
  shown.setAttribute('aria-hidden', 'true')
  shown.textContent = text
  element.append(shown)
  // Ce que le lecteur d'écran annonce.
  const spoken = document.createElement('span')
  spoken.className = 'mail-sr-only'

  let isOpen = true
  let isHovered = false
  let isFocused = false
  let isDue = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const isHeld = (): boolean => isHovered || isFocused

  function close(reason: NoteCloseReason = 'closed'): void {
    if (!isOpen) return
    isOpen = false
    clearTimeout(timer)
    const index = undoable.findIndex((entry) => entry.note === note)
    if (index >= 0) undoable.splice(index, 1)
    if (reason === 'closed') element.remove()
    if (reason !== 'expired') {
      onClose?.(reason)
      return
    }
    // En fondu (opacity) ; la page la retire ensuite (onClose), puis elle
    // quitte le DOM si la page ne l'a pas déjà fait.
    element.classList.add('is-leaving')
    let isRemoved = false
    const remove = (): void => {
      if (isRemoved) return
      isRemoved = true
      onClose?.(reason)
      element.remove()
    }
    element.addEventListener('transitionend', remove, { once: true })
    setTimeout(remove, FADE_FALLBACK_MS)
  }

  function arm(delay: number): void {
    clearTimeout(timer)
    timer = setTimeout(() => {
      isDue = true
      if (!isHeld()) close('expired')
    }, delay)
  }

  // La souris ou le clavier la quitte, son temps passé : elle part un peu après.
  function release(): void {
    if (isOpen && isDue && !isHeld()) arm(RELEASE_DELAY_MS)
  }

  let run: (() => void) | null = null
  if (action) {
    const { label, ariaLabel } = action
    const separator = document.createElement('span')
    separator.setAttribute('aria-hidden', 'true')
    separator.textContent = '·'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mail-link mail-note__action'
    button.textContent = label
    button.setAttribute('aria-label', ariaLabel ?? `${label} : ${text}`)
    const runAction = (): void => {
      if (!isOpen) return
      close('action')
      // L'action peut mettre quelque chose à sa place (la bulle, Annuler) ;
      // sinon la ligne s'en va.
      action.run()
      element.remove()
    }
    button.addEventListener('click', runAction)
    element.append(separator, button)
    run = runAction
  }
  element.append(spoken)
  // Le fondu d'apparition ne se rejoue pas quand la liste la remet en place.
  element.addEventListener('animationend', () => {
    element.classList.add('is-shown')
  })

  element.addEventListener('mouseenter', () => {
    isHovered = true
  })
  element.addEventListener('mouseleave', () => {
    isHovered = false
    release()
  })
  element.addEventListener('focusin', () => {
    isFocused = true
  })
  element.addEventListener('focusout', () => {
    isFocused = false
    release()
  })

  const note: Note = { element, close, isOpen: () => isOpen }
  if (isUndo && run) undoable.push({ note, run })
  if (durationMs !== null) arm(durationMs)
  setTimeout(() => {
    if (isOpen) spoken.textContent = text
  }, ANNOUNCE_DELAY_MS)
  return note
}

// Z : annule la dernière action encore annulable. Faux s'il n'y en a pas.
export function undoLast(): boolean {
  const last = undoable.at(-1)
  if (!last) return false
  last.run()
  return true
}

// ----- Dans la liste des conversations -----

// Ce que dit la ligne fine qui remplace les conversations rangées, selon leur
// nombre. action : une MailThreadAction (src/shared/mail.ts) ; rien pour
// celles qui ne rangent pas (lu, non lu, suivre). scope : par personne, une
// seule ligne de plusieurs fils (« 12 conversations avec Jean ») ; null sinon.
export function threadActionLabel(
  action: string,
  count: number,
  scope: string | null
): string | null {
  const many = count > 1 || scope !== null
  const subject = scope ?? (many ? `${String(count)} conversations` : 'Conversation')
  const plural = many ? 's' : ''
  switch (action) {
    case 'archive':
      return `${subject} archivée${plural}`
    case 'unarchive':
      return `${subject} remise${plural} dans la boîte de réception`
    case 'trash':
      return `${subject} placée${plural} dans la corbeille`
    case 'untrash':
      return `${subject} restaurée${plural}`
    default:
      return null
  }
}

export interface ListNotes {
  // Une ligne à la place de la conversation de cette date (ou juste sous
  // elle, si elle est encore dans la liste).
  add: (options: NoteOptions, date: number) => Note
  // À appeler après chaque rendu de la liste : remet les lignes à leur place.
  place: () => void
  // Autre boîte, autre compte : toutes les lignes s'en vont.
  clear: () => void
}

// list : la liste, dont chaque conversation porte data-thread et data-date
// (sa date, en millisecondes ; la liste va de la plus récente à la plus
// ancienne). onExpire : une ligne s'efface d'elle-même (la page refait la
// liste, les conversations du dessous remontent en glissant).
export function createListNotes(list: HTMLElement, onExpire: () => void): ListNotes {
  const entries: { note: Note; date: number }[] = []

  function place(): void {
    const rows = [...list.children].filter((child) => child.hasAttribute('data-thread'))
    // Les plus récentes d'abord : à date égale, la plus ancienne action en premier.
    const ordered = entries
      .map((entry, index) => ({ ...entry, index }))
      .sort((a, b) => b.date - a.date || a.index - b.index)
    for (const { note, date } of ordered) {
      const next = rows.find((row) => Number(row.getAttribute('data-date')) < date)
      if (next) list.insertBefore(note.element, next)
      else list.append(note.element)
    }
  }

  function add(options: NoteOptions, date: number): Note {
    const note = createNote({
      ...options,
      onClose: (reason) => {
        const index = entries.findIndex((entry) => entry.note === note)
        if (index >= 0) entries.splice(index, 1)
        options.onClose?.(reason)
        if (reason === 'expired') onExpire()
      }
    })
    note.element.setAttribute('role', 'listitem')
    note.element.classList.add('mail-note--list')
    entries.push({ note, date })
    place()
    return note
  }

  function clear(): void {
    for (const { note } of [...entries]) note.close('closed')
  }

  return { add, place, clear }
}
