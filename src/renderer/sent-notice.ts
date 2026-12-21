// Notice d'un onglet envoyé vers un autre espace (PLU-106), au même endroit
// et du même style que celle des onglets rangés (tidy-notice.ts,
// bar-indicator.css) : « Envoyé vers Travail · Y aller », quelques secondes
// (le main la retire tout seul, TabsState.sentNotice). L'icône prend la
// couleur de l'espace d'arrivée. Un clic lance tab.reveal : la fenêtre passe
// à cet espace et affiche l'onglet. Barre horizontale : l'icône seule, le
// texte dans l'infobulle.

import type { FrameState, SentNotice, TabsState } from '../shared/ipc'
import { SPACE_COLORS } from '../shared/space-colors'
import type { SpaceState } from '../shared/spaces'

export function setupSentNotice(bar: HTMLElement): void {
  const { commands, frame, tabs } = window.plume

  const button = bar.querySelector<HTMLButtonElement>('.sent-notice')
  const label = bar.querySelector<HTMLElement>('.sent-notice .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.sent-notice .bar-indicator__detail')
  if (!button || !label || !detail) throw new Error('Notice des onglets envoyés introuvable')

  // Notice affichée : son onglet part avec « Y aller ».
  let shown: SentNotice | null = null
  let spaces: readonly SpaceState[] = []

  const show = (notice: SentNotice): void => {
    shown = notice
    button.hidden = false
    button.classList.remove('is-leaving')
    const text = `Envoyé vers ${notice.spaceName}`
    if (label.textContent !== text) label.textContent = text
    detail.textContent = 'Y aller'
    const space = spaces.find(({ id }) => id === notice.spaceId)
    if (space) button.style.setProperty('--space-swatch', SPACE_COLORS[space.color].swatch)
    else button.style.removeProperty('--space-swatch')
    button.title = `${text} · Y aller`
    button.setAttribute('aria-label', `${text}. Y aller`)
  }

  // La notice s'efface en fondu, puis disparaît de la barre.
  const hide = (): void => {
    shown = null
    if (button.hidden || button.classList.contains('is-leaving')) return
    button.classList.add('is-leaving')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') button.hidden = true
  })

  const render = ({ sentNotice }: TabsState): void => {
    if (sentNotice) show(sentNotice)
    else hide()
  }

  button.addEventListener('click', () => {
    if (shown) commands.run('tab.reveal', shown.tabId)
  })

  const onFrameChange = (state: FrameState): void => {
    spaces = state.spaces
  }
  frame.onStateChange(onFrameChange)
  void frame.getState().then(onFrameChange)
  tabs.onStateChange(render)
  void tabs.getState().then(render)
}
