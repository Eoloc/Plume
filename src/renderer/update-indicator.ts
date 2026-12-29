// Indicateur de mise à jour de la barre, sous celui des téléchargements (mêmes
// styles, bar-indicator.css). Il n'apparaît que lorsqu'il y a quelque chose à
// faire :
// - une mise à jour prête : « Mise à jour prête · Redémarrer » ;
// - une version annoncée (réglage « seulement prévenir », macOS ou .deb) :
//   « Plume 0.2.0 · Installer » (« Télécharger » sous macOS et pour le .deb) ;
// - son téléchargement demandé d'un clic, avec sa progression.
// Un clic cherche d'abord s'il y a plus récent (PLU-138) : la ligne indique
// « Vérification » si cela dure.
// Le téléchargement automatique, lui, reste invisible. Un clic lance la
// commande update.install. Les notes de la version à venir se lisent à part,
// sans rien installer (PLU-127) : un petit bouton au survol et au clavier dans
// la barre latérale, et le menu du clic droit dans les quatre positions. Pas
// avec la méthode « link » (.deb) : « Télécharger » ouvre déjà cette page.

import { upcomingVersion, type UpdateState } from '../shared/updates'
import { commandTitle } from './commands'

const PERCENT_FORMAT = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  maximumFractionDigits: 0
})

type IndicatorMode = 'available' | 'active' | 'ready'

export function setupUpdateIndicator(bar: HTMLElement): void {
  const { commands, updates } = window.plume

  const row = bar.querySelector<HTMLElement>('.update-row')
  const button = bar.querySelector<HTMLButtonElement>('.update-indicator')
  const notes = bar.querySelector<HTMLButtonElement>('.update-row__notes')
  const label = bar.querySelector<HTMLElement>('.update-indicator .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.update-indicator .bar-indicator__detail')
  if (!row || !button || !notes || !label || !detail) {
    throw new Error('Indicateur de mise à jour introuvable')
  }

  const show = (mode: IndicatorMode, text: string, info: string): void => {
    row.hidden = false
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
    if (row.hidden || button.classList.contains('is-leaving')) return
    button.classList.add('is-leaving')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') row.hidden = true
  })

  const render = ({ method, status, isVerifying }: UpdateState): void => {
    notes.hidden = method === 'link'
    const version = upcomingVersion(status)
    if (version !== null) {
      const text = `Voir ce qui change dans Plume ${version}`
      notes.title = text
      notes.setAttribute('aria-label', text)
    }
    switch (status.type) {
      case 'ready':
        show('ready', 'Mise à jour prête', isVerifying ? 'Vérification' : 'Redémarrer')
        return
      case 'available':
        show(
          'available',
          `Plume ${status.version}`,
          isVerifying ? 'Vérification' : method === 'install' ? 'Installer' : 'Télécharger'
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
  notes.addEventListener('click', () => {
    commands.run('update.notes', 'upcoming')
  })
  // Menu natif, affiché par le main.
  row.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    if (!notes.hidden) commands.run('update.menu')
  })

  updates.onStateChange(render)
  void updates.getState().then(render)
}
