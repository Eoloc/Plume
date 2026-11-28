// Indicateur de mise à jour de la barre, sous celui des téléchargements (mêmes
// styles, bar-indicator.css). Il n'apparaît que lorsqu'il y a quelque chose à
// faire :
// - une mise à jour prête : « Mise à jour prête · Redémarrer » ;
// - une version annoncée (réglage « seulement prévenir », ou macOS) :
//   « Plume 0.2.0 · Installer » (« Télécharger » sous macOS) ;
// - son téléchargement demandé d'un clic, avec sa progression.
// Le téléchargement automatique, lui, reste invisible. Un clic lance la
// commande update.install.

import type { UpdateState } from '../shared/updates'
import { commandTitle } from './commands'

const PERCENT_FORMAT = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  maximumFractionDigits: 0
})

type IndicatorMode = 'available' | 'active' | 'ready'

export function setupUpdateIndicator(bar: HTMLElement): void {
  const { commands, updates } = window.plume

  const button = bar.querySelector<HTMLButtonElement>('.update-indicator')
  const label = bar.querySelector<HTMLElement>('.update-indicator .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.update-indicator .bar-indicator__detail')
  if (!button || !label || !detail) throw new Error('Indicateur de mise à jour introuvable')

  const show = (mode: IndicatorMode, text: string, info: string): void => {
    button.hidden = false
    button.classList.remove('is-leaving')
    button.dataset['mode'] = mode
    if (label.textContent !== text) label.textContent = text
    if (detail.textContent !== info) detail.textContent = info
    const action = commandTitle('update.install')
    button.title = `${text} · ${info}\n${action}`
    button.setAttribute('aria-label', `${text}, ${info}. ${action}`)
  }

  // L'indicateur s'efface en fondu, puis disparaît de la barre.
  const hide = (): void => {
    if (button.hidden || button.classList.contains('is-leaving')) return
    button.classList.add('is-leaving')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') button.hidden = true
  })

  const render = ({ method, status }: UpdateState): void => {
    switch (status.type) {
      case 'ready':
        show('ready', 'Mise à jour prête', 'Redémarrer')
        return
      case 'available':
        show(
          'available',
          `Plume ${status.version}`,
          method === 'link' ? 'Télécharger' : 'Installer'
        )
        return
      case 'downloading': {
        if (status.background) break
        const { progress } = status
        button.classList.toggle('is-indeterminate', progress === null)
        button.style.setProperty('--indicator-progress', String(progress ?? 0))
        show(
          'active',
          `Plume ${status.version}`,
          progress === null
            ? 'Téléchargement'
            : PERCENT_FORMAT.format(Math.floor(progress * 100) / 100)
        )
        return
      }
      default:
        break
    }
    hide()
  }

  button.addEventListener('click', () => {
    commands.run('update.install')
  })

  updates.onStateChange(render)
  void updates.getState().then(render)
}
