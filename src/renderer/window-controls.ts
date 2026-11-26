// Contrôles de la fenêtre frameless, dans la barre : branche les boutons sur
// les contrôles de la fenêtre et reflète son état (agrandie, active).

import type { WindowState } from '../shared/ipc'

export function setupWindowControls(container: HTMLElement): void {
  const { windowControls } = window.plume

  const maximizeButton = container.querySelector<HTMLButtonElement>(
    '[data-action="toggle-maximize"]'
  )
  if (!maximizeButton) throw new Error('Bouton agrandir introuvable')

  container.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest<HTMLButtonElement>('[data-action]')
    switch (button?.dataset['action']) {
      case 'minimize':
        windowControls.minimize()
        break
      case 'toggle-maximize':
        windowControls.toggleMaximize()
        break
      case 'close':
        windowControls.close()
        break
    }
  })

  const render = (state: WindowState): void => {
    // Le CSS choisit l'icône agrandir/restaurer et passe les pastilles en gris
    // quand la fenêtre n'est pas au premier plan.
    document.body.classList.toggle('is-window-maximized', state.isMaximized)
    document.body.classList.toggle('is-window-inactive', !state.isFocused)
    const label = state.isMaximized ? 'Restaurer' : 'Agrandir'
    maximizeButton.setAttribute('aria-label', label)
    maximizeButton.title = label
  }

  windowControls.onStateChange(render)
  void windowControls.getState().then(render)
}
