// Section « Général » de la page des paramètres (settings.ts) : Plume est-il
// le navigateur par défaut (PLU-75) ? Une coche s'il l'est, sinon le bouton
// « Définir par défaut », qui lance la commande defaultBrowser.set. L'état
// vient du main (src/main/default-browser.ts), relu à chaque ouverture de la
// page et quand la fenêtre revient au premier plan.

import type { DefaultBrowserState } from '../shared/default-browser'
import { IS_MAC } from './platform'

function hintLabel(state: DefaultBrowserState): string {
  switch (state) {
    case 'default':
      return 'Plume est votre navigateur par défaut : les liens ouverts dans les autres applications arrivent dans un nouvel onglet.'
    case 'notDefault':
      return IS_MAC
        ? 'Ouvrir dans Plume les liens des autres applications (mail, messagerie, PDF).'
        : 'Ouvrir dans Plume les liens des autres applications (mail, Teams, PDF). Dans les Paramètres de Windows, choisissez Plume pour HTTP et HTTPS.'
    case 'unavailable':
      return 'Seule la version installée de Plume peut devenir le navigateur par défaut.'
  }
}

export interface GeneralSettings {
  // La page s'ouvre ; showSection : sur la section « Général ».
  open: (showSection: boolean) => void
}

export function setupGeneralSettings(panel: HTMLElement): GeneralSettings {
  const { defaultBrowser } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-general-section]')
  const hint = panel.querySelector<HTMLElement>('[data-default-browser="hint"]')
  const done = panel.querySelector<HTMLElement>('[data-default-browser="done"]')
  const button = panel.querySelector<HTMLButtonElement>('[data-command="defaultBrowser.set"]')
  if (!section || !hint || !done || !button) {
    throw new Error('Éléments de « Général » introuvables')
  }

  const render = (state: DefaultBrowserState): void => {
    hint.textContent = hintLabel(state)
    done.hidden = state !== 'default'
    button.hidden = state !== 'notDefault'
  }

  defaultBrowser.onStateChange(render)

  return {
    open: (showSection) => {
      void defaultBrowser.getState().then(render)
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
