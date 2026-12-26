// Bouton Apps de la barre (PLU-132), à côté de Précédent / Suivant /
// Actualiser, à la place de l'icône Mail (PLU-69). Un clic lance la commande
// apps.open : la bulle des applications (Mail, Notes…) en sort, ou y rentre
// (src/main/apps-bubble.ts). L'application choisie sort elle aussi du bouton
// et y rentre (PLU-82, src/main/app-panel.ts). Bulle ouverte ou application
// affichée, il est à l'état « sélectionné », comme un onglet actif ; à chaque
// sortie et retour d'une application, il prend une petite inspiration.
//
// Le bouton donne au main son emplacement (en coordonnées de la barre), d'où
// partent les animations, à chaque changement de disposition de la barre.
// Masqué par le réglage, il donne l'endroit où il serait, juste après
// Actualiser.
//
// Sa pastille donne le nombre de conversations non lues de la boîte de
// réception, tous comptes réunis (le même que le titre « Mail (3) ») : le
// main le relit en arrière-plan (PLU-68) et l'envoie à la barre de chaque
// fenêtre. Un compte à reconnecter remplace la pastille par un point orange.
// Quand le nombre augmente (nouveau mail, PLU-85), la pastille rebondit en
// couleur de joie et la grille frémit, une fois toutes les 10 s au plus, même
// si plusieurs mails arrivent.
//
// Une note rapide refermée (PLU-133) arrive dans le bouton : il rebondit, avec
// quelques étoiles.
//
// Présent par défaut ; le réglage « Afficher le bouton Apps » (commande
// mail.toggleBarIcon, du temps de l'icône Mail) le masque. Jamais dans une
// fenêtre privée (apps-button.css, d'après data-private), qui n'a pas
// d'applications.

import type { AppId } from '../shared/apps'
import { unreadLabel, unreadTitle } from '../shared/mail-badge'
import type { FrameState, TabsState } from '../shared/ipc'
import type { Settings } from '../shared/settings'
import { withShortcut } from './commands'
import { puff } from './notes-motion'
import { renderMailBadge, watchMailUnread, type MailUnread } from './mail-unread'

const NAME = 'Applications'
// Bouton du milieu de la souris (MouseEvent.button).
const MIDDLE_BUTTON = 1
// Nouveau mail : pas plus d'une petite fête toutes les 10 s.
const NEW_MAIL_INTERVAL_MS = 10 * 1000
// Étoiles quand une note rapide arrive dans le bouton.
const NOTE_STARS = 6

export function setupAppsButton(container: HTMLElement): void {
  const { commands, settings, tabs, frame } = window.plume

  const button = container.querySelector<HTMLButtonElement>('.apps-button')
  const badge = button?.querySelector<HTMLElement>('.mail-badge')
  const air = document.querySelector<HTMLElement>('.notes-air')
  const reload = container.querySelector<HTMLElement>('[data-navigation="reload"]')
  if (!button || !badge || !air || !reload) throw new Error('Bouton Apps introuvable')

  // Emplacement du bouton, envoyé au main ; masqué, celui qu'il aurait,
  // juste après Actualiser (écart des boutons de la navigation compris).
  const sendPlace = (): void => {
    let rect = button.getBoundingClientRect()
    if (button.hidden) {
      const before = reload.getBoundingClientRect()
      const gap = Number.parseFloat(getComputedStyle(reload.parentElement ?? reload).columnGap) || 0
      rect = new DOMRect(before.right + gap, before.y, before.width, before.height)
    }
    frame.setAppsButton({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
  }
  // Après un changement de disposition, une fois la mise en page faite.
  const schedulePlace = (): void => {
    requestAnimationFrame(sendPlace)
  }

  // Rejoue l'animation que porte une classe (apps-button.css, mail-badge.css).
  const replay = (target: HTMLElement, name: string): void => {
    target.classList.remove(name)
    // Lire une dimension applique le retrait de la classe : l'animation
    // repart du début quand elle revient.
    target.getBoundingClientRect()
    target.classList.add(name)
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'apps-button-breath') button.classList.remove('is-breathing')
    if (event.animationName === 'apps-button-hop') button.classList.remove('is-hopping')
    if (event.animationName === 'apps-button-shiver') button.classList.remove('is-shivering')
  })
  badge.addEventListener('animationend', (event) => {
    if (event.animationName === 'mail-badge-enter') badge.classList.remove('is-new')
    if (event.animationName === 'mail-badge-joy') badge.classList.remove('is-joyful')
  })

  // Nouveau mail : la pastille rebondit en couleur de joie, la grille frémit.
  // Les mails suivants, dans les 10 s, ne font que changer le nombre.
  let celebratedAt = -Infinity
  const celebrate = (): void => {
    const now = performance.now()
    if (now - celebratedAt < NEW_MAIL_INTERVAL_MS) return
    celebratedAt = now
    badge.classList.remove('is-new')
    replay(badge, 'is-joyful')
    replay(button, 'is-shivering')
  }

  const render = (unread: MailUnread): void => {
    const count = unread.count ?? 0
    const title = withShortcut(NAME, 'apps.open')
    renderMailBadge(badge, unread)
    button.setAttribute('aria-label', unreadLabel(NAME, count, unread.needsReconnect))
    button.title = unreadTitle(count, unread.needsReconnect, title)
  }
  render({ count: null, needsReconnect: false })
  watchMailUnread((unread, previous) => {
    render(unread)
    if (unread.needsReconnect) {
      if (!previous.needsReconnect) replay(badge, 'is-new')
      return
    }
    // Le tout premier nombre reçu, au démarrage, apparaît sans animation.
    if (previous.count !== null && (unread.count ?? 0) > previous.count) celebrate()
  })

  // undefined avant le premier état reçu : une application rouverte affichée
  // au démarrage ne fait pas respirer le bouton.
  let shownApp: AppId | null | undefined
  let isOpen = false
  const renderState = (): void => {
    button.classList.toggle('is-selected', isOpen || (shownApp ?? null) !== null)
    button.setAttribute('aria-expanded', String(isOpen))
  }
  // Notice de la dernière note arrivée ; celle du premier état n'est pas fêtée.
  let keptId: number | undefined
  const onTabs = (state: TabsState): void => {
    const isKept = state.keptNotice !== null && state.keptNotice.id !== keptId
    if (isKept && keptId !== undefined && !button.hidden) {
      replay(button, 'is-hopping')
      puff(air, button, 'var(--color-accent)', NOTE_STARS)
    }
    keptId = state.keptNotice?.id ?? keptId ?? 0
    if (state.shownApp === shownApp) return
    const isFirst = shownApp === undefined
    shownApp = state.shownApp
    renderState()
    if (!isFirst) replay(button, 'is-breathing')
  }
  const onFrame = ({ isAppsOpen }: FrameState): void => {
    isOpen = isAppsOpen
    renderState()
    schedulePlace()
  }
  const onSettings = ({ mailBarIcon }: Settings): void => {
    button.hidden = !mailBarIcon
    schedulePlace()
  }

  // L'emplacement est renvoyé juste avant la commande : la bulle part de là où
  // est le bouton à l'instant du clic (barre qui ressort, par exemple).
  const open = (): void => {
    sendPlace()
    commands.run('apps.open')
  }
  button.addEventListener('click', open)
  button.addEventListener('auxclick', (event) => {
    if (event.button === MIDDLE_BUTTON) open()
  })

  // Disposition de la barre : fenêtre redimensionnée, barre déplacée ou
  // élargie, en-tête qui change.
  const observer = new ResizeObserver(schedulePlace)
  observer.observe(document.documentElement)
  if (button.parentElement) observer.observe(button.parentElement)
  frame.onStateChange(onFrame)
  tabs.onStateChange(onTabs)
  void tabs.getState().then(onTabs)
  settings.onStateChange(onSettings)
  void settings.getState().then(onSettings)
}
