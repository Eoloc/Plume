// Notice des onglets inactifs rangés (PLU-93), sous les indicateurs de la
// barre (mêmes styles, bar-indicator.css) : « 3 onglets inactifs rangés ·
// Annuler », une dizaine de secondes après un rangement automatique (le main
// la retire tout seul, TabsState.tidyNotice). Un clic lance archive.undoTidy :
// les onglets reviennent à leur place, dans leur espace. Barre horizontale :
// l'icône seule, le texte dans l'infobulle.

import type { TabsState, TidyNotice } from '../shared/ipc'
import { commandTitle } from './commands'
import type { Joys } from './joys'

function noticeLabel(count: number): string {
  return count > 1 ? `${String(count)} onglets inactifs rangés` : '1 onglet inactif rangé'
}

export function setupTidyNotice(bar: HTMLElement, joys: Joys): void {
  const { commands, tabs } = window.plume

  const button = bar.querySelector<HTMLButtonElement>('.tidy-notice')
  const label = bar.querySelector<HTMLElement>('.tidy-notice .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.tidy-notice .bar-indicator__detail')
  if (!button || !label || !detail) throw new Error('Notice des onglets rangés introuvable')

  // Notice affichée : son identifiant part avec « Annuler ».
  let shown: TidyNotice | null = null

  const show = (notice: TidyNotice): void => {
    shown = notice
    button.hidden = false
    button.classList.remove('is-leaving')
    const text = noticeLabel(notice.count)
    if (label.textContent !== text) label.textContent = text
    detail.textContent = 'Annuler'
    const action = commandTitle('archive.undoTidy')
    button.title = `${text} · Annuler\n${action}`
    button.setAttribute('aria-label', `${text}. ${action}`)
  }

  // La notice s'efface en fondu, puis disparaît de la barre.
  const hide = (): void => {
    shown = null
    // « Annuler » interrompt le nuage (PLU-124) : les onglets reviennent.
    joys.stop('tidy')
    if (button.hidden || button.classList.contains('is-leaving')) return
    button.classList.add('is-leaving')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') button.hidden = true
  })

  const render = ({ tidyNotice }: TabsState): void => {
    if (tidyNotice) show(tidyNotice)
    else hide()
  }

  button.addEventListener('click', () => {
    if (shown) commands.run('archive.undoTidy', shown.id)
  })

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
