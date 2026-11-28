// Contrôles de la fenêtre frameless, dans la barre : branche les boutons sur
// les contrôles de la fenêtre, reflète son état (agrandie, active) et choisit
// leur style (Windows, macOS ou Linux), posé en data-platform sur <html>.
//
// Sous macOS, data-traffic-lights sur <html> : les feux tricolores du système
// prennent la place des boutons quand la barre est affichée à gauche ou en
// haut (le main les y affiche, bar.css y masque les boutons de Plume).

import type { WindowState } from '../shared/ipc'
import type { Settings } from '../shared/settings'

export function setupWindowControls(container: HTMLElement): void {
  const { windowControls, settings } = window.plume
  const root = document.documentElement

  // Style du système dès le premier affichage, puis celui du réglage s'il en
  // impose un autre. La barre demande les réglages avant l'état du cadre
  // (bar.ts) : le main ne l'affiche qu'une fois ce dernier appliqué, le style
  // imposé est donc déjà là.
  const applyStyle = ({ windowControlsStyle }: Settings): void => {
    root.dataset['platform'] =
      windowControlsStyle === 'auto' ? windowControls.systemStyle : windowControlsStyle
  }
  root.dataset['platform'] = windowControls.systemStyle
  root.toggleAttribute('data-traffic-lights', windowControls.systemStyle === 'macos')
  settings.onStateChange(applyStyle)
  void settings.getState().then(applyStyle)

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
    // Le CSS choisit l'icône agrandir/restaurer et atténue les boutons quand
    // la fenêtre n'est pas au premier plan.
    document.body.classList.toggle('is-window-maximized', state.isMaximized)
    document.body.classList.toggle('is-window-inactive', !state.isFocused)
    const label = state.isMaximized ? 'Restaurer' : 'Agrandir'
    maximizeButton.setAttribute('aria-label', label)
    maximizeButton.title = label
  }

  windowControls.onStateChange(render)
  void windowControls.getState().then(render)
}
