// Notice d'une note rapide gardée (PLU-133), au même endroit et du même style
// que celle d'un onglet envoyé (sent-notice.ts, bar-indicator.css) : « Gardé
// dans Notes · Ouvrir », quelques secondes (le main la retire tout seul,
// TabsState.keptNotice). Un clic ouvre Notes sur cette note. Barre
// horizontale : l'icône seule, le texte dans l'infobulle.

import type { NoteId } from '../shared/notes'
import type { TabsState } from '../shared/ipc'

const TEXT = 'Gardé dans Notes'

export function setupKeptNotice(bar: HTMLElement): void {
  const { commands, tabs } = window.plume

  const button = bar.querySelector<HTMLButtonElement>('.kept-notice')
  const label = bar.querySelector<HTMLElement>('.kept-notice .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.kept-notice .bar-indicator__detail')
  if (!button || !label || !detail) throw new Error('Notice de la note gardée introuvable')
  label.textContent = TEXT
  detail.textContent = 'Ouvrir'
  button.title = `${TEXT} · Ouvrir`
  button.setAttribute('aria-label', `${TEXT}. Ouvrir`)

  let noteId: NoteId | null = null

  const render = ({ keptNotice }: TabsState): void => {
    noteId = keptNotice?.noteId ?? null
    if (keptNotice) {
      button.hidden = false
      button.classList.remove('is-leaving')
    } else if (!button.hidden) {
      // Elle s'efface en fondu, puis disparaît de la barre.
      button.classList.add('is-leaving')
    }
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') button.hidden = true
  })
  button.addEventListener('click', () => {
    if (noteId !== null) commands.run('notes.show', noteId)
  })

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
