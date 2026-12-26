// Section « Général » de la page des paramètres (settings.ts) : Plume est-il
// le navigateur par défaut (PLU-75) ? Une coche s'il l'est, sinon le bouton
// « Définir par défaut », qui lance la commande defaultBrowser.set. L'état
// vient du main (src/main/default-browser.ts), relu à chaque ouverture de la
// page et quand la fenêtre revient au premier plan.
//
// Le prénom de l'écran d'accueil (PLU-86) s'y écrit aussi : enregistré en
// quittant le champ ou avec Entrée (commande settings.setFirstName). Et le
// dossier de Notes (PLU-131, commande notes.chooseFolder), et le raccourci de la
// note rapide dans tout l'ordinateur (settings-quick-shortcut.ts).

import type { DefaultBrowserState } from '../shared/default-browser'
import { isFirstName, type Settings } from '../shared/settings'
import { IS_MAC } from './platform'
import { setupQuickShortcut } from './settings-quick-shortcut'

function hintLabel(state: DefaultBrowserState): string {
  switch (state) {
    case 'default':
      return 'Plume est ton navigateur par défaut : les liens ouverts dans les autres applications arrivent dans un nouvel onglet.'
    case 'notDefault':
      return IS_MAC
        ? 'Ouvrir dans Plume les liens des autres applications (mail, messagerie, PDF).'
        : 'Ouvrir dans Plume les liens des autres applications (mail, Teams, PDF). Dans les Paramètres de Windows, choisis Plume pour HTTP et HTTPS.'
    case 'unavailable':
      return 'Seule la version installée de Plume peut devenir le navigateur par défaut.'
  }
}

export interface GeneralSettings {
  // La page s'ouvre ; showSection : sur la section « Général ».
  open: (showSection: boolean) => void
}

export function setupGeneralSettings(panel: HTMLElement): GeneralSettings {
  const { commands, defaultBrowser, frame, settings } = window.plume
  const quickShortcut = setupQuickShortcut(panel)

  const section = panel.querySelector<HTMLElement>('[data-general-section]')
  const hint = panel.querySelector<HTMLElement>('[data-default-browser="hint"]')
  const done = panel.querySelector<HTMLElement>('[data-default-browser="done"]')
  const button = panel.querySelector<HTMLButtonElement>('[data-command="defaultBrowser.set"]')
  const firstName = panel.querySelector<HTMLInputElement>('[data-first-name]')
  const notesFolder = panel.querySelector<HTMLElement>('[data-notes-folder]')
  const notesPath = panel.querySelector<HTMLElement>('[data-notes-folder-path]')
  const notesHint = panel.querySelector<HTMLElement>('[data-notes-folder-hint]')
  if (!section || !hint || !done || !button || !firstName) {
    throw new Error('Éléments de « Général » introuvables')
  }
  if (!notesFolder || !notesPath || !notesHint) {
    throw new Error('Éléments du dossier de Notes introuvables')
  }

  // Un long chemin est coupé : il reste entier dans l'infobulle.
  const showNotesFolder = ({ appsFolder }: Settings): void => {
    notesPath.textContent = appsFolder === '' ? 'Pas encore choisi' : appsFolder
    notesPath.title = appsFolder
    notesHint.hidden = appsFolder === ''
  }
  void settings.getState().then(showNotesFolder)
  settings.onStateChange(showNotesFolder)
  const showForFrame = ({ isPrivate }: { isPrivate: boolean }): void => {
    notesFolder.hidden = isPrivate
  }
  frame.onStateChange(showForFrame)
  void frame.getState().then(showForFrame)

  // Le champ suit le réglage, sauf pendant qu'on y écrit.
  const showFirstName = (state: Settings): void => {
    if (document.activeElement !== firstName) firstName.value = state.firstName
  }
  void settings.getState().then(showFirstName)
  settings.onStateChange(showFirstName)
  // « change » : en quittant le champ, ou avec Entrée, si le texte a changé.
  firstName.addEventListener('change', () => {
    const value = firstName.value.trim()
    if (isFirstName(value)) commands.run('settings.setFirstName', value)
  })

  const render = (state: DefaultBrowserState): void => {
    hint.textContent = hintLabel(state)
    done.hidden = state !== 'default'
    button.hidden = state !== 'notDefault'
  }

  defaultBrowser.onStateChange(render)

  return {
    open: (showSection) => {
      void defaultBrowser.getState().then(render)
      quickShortcut.refresh()
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
