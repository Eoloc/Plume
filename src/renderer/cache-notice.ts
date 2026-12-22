// Notice du cache d'un site vidé (PLU-115), au même endroit et du même style
// que celle d'un onglet envoyé (sent-notice.ts, bar-indicator.css) : « Cache de
// exemple.fr vidé », quelques secondes (le main la retire tout seul,
// TabsState.cacheNotice). Rien à y cliquer. Barre horizontale : l'icône seule,
// le texte dans l'infobulle.

import type { TabsState } from '../shared/ipc'

export function setupCacheNotice(bar: HTMLElement): void {
  const { tabs } = window.plume

  const notice = bar.querySelector<HTMLElement>('.cache-notice')
  const label = bar.querySelector<HTMLElement>('.cache-notice .bar-indicator__label')
  if (!notice || !label) throw new Error('Notice du cache vidé introuvable')

  const render = ({ cacheNotice }: TabsState): void => {
    if (cacheNotice !== null) {
      notice.hidden = false
      notice.classList.remove('is-leaving')
      const text = `Cache de ${cacheNotice} vidé`
      if (label.textContent !== text) label.textContent = text
      notice.title = text
    } else if (!notice.hidden) {
      // Elle s'efface en fondu, puis disparaît de la barre.
      notice.classList.add('is-leaving')
    }
  }
  notice.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') notice.hidden = true
  })

  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
