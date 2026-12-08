// Icône Mail de la barre (PLU-69), à côté de Précédent / Suivant / Actualiser,
// comme les messageries de la barre latérale d'Opera ou d'Edge. Un clic lance
// la commande mail.open : Plume revient à l'onglet Plume Mail de la fenêtre
// (en changeant d'espace au besoin) ou en ouvre un ; sans compte, il affiche
// « Connecter un compte Gmail ». Le clic du milieu fait de même, sans ouvrir
// de deuxième onglet.
//
// Sa pastille donne le nombre de conversations non lues de la boîte de
// réception, tous comptes réunis (le même que le titre « Mail (3) ») : le
// main le relit en arrière-plan (PLU-68) et l'envoie à la barre de chaque
// fenêtre, même onglet Plume Mail fermé. Un compte à reconnecter remplace la
// pastille par un point orange. Quand le nombre augmente, la pastille
// apparaît avec une courte animation (transform et opacity seulement).
//
// Présente par défaut ; le réglage « Afficher l'icône Mail dans la barre »
// (commande mail.toggleBarIcon) la masque. Jamais dans une fenêtre privée
// (mail-button.css, d'après data-private), où Plume Mail n'existe pas.

import { mailButtonLabel, mailButtonTitle, unreadBadgeText } from '../shared/mail-badge'
import type { MailAccountsState } from '../shared/mail'
import type { Settings } from '../shared/settings'
import { withShortcut } from './commands'

// Bouton du milieu de la souris (MouseEvent.button).
const MIDDLE_BUTTON = 1

export function setupMailButton(container: HTMLElement): void {
  const { commands, settings, mailAccounts } = window.plume

  const button = container.querySelector<HTMLButtonElement>('.mail-button')
  const badge = container.querySelector<HTMLElement>('.mail-button__badge')
  if (!button || !badge) throw new Error('Icône Mail introuvable')

  // null tant que le main n'a pas encore lu le nombre de non lus.
  let unread: number | null = null
  let needsReconnect = false

  // Rejoue l'animation d'apparition de la pastille.
  const animateBadge = (): void => {
    badge.classList.remove('is-new')
    // Lire une dimension applique le retrait de la classe : l'animation
    // repart du début quand elle revient.
    badge.getBoundingClientRect()
    badge.classList.add('is-new')
  }
  badge.addEventListener('animationend', () => {
    badge.classList.remove('is-new')
  })

  const render = (): void => {
    const count = unread ?? 0
    const text = needsReconnect ? '' : unreadBadgeText(count)
    badge.hidden = !needsReconnect && text === ''
    badge.classList.toggle('is-reconnect', needsReconnect)
    if (badge.textContent !== text) badge.textContent = text
    button.setAttribute('aria-label', mailButtonLabel(count, needsReconnect))
    button.title = mailButtonTitle(count, needsReconnect, withShortcut('Plume Mail', 'mail.open'))
  }

  const onUnread = (count: number | null): void => {
    const previous = unread
    unread = count
    render()
    // Nouveau mail : le nombre augmente (le tout premier nombre reçu, au
    // démarrage, apparaît sans animation).
    if (previous !== null && count !== null && count > previous && !needsReconnect) {
      animateBadge()
    }
  }

  const onAccounts = ({ accounts }: MailAccountsState): void => {
    const next = accounts.some((account) => account.needsReconnect)
    if (next === needsReconnect) return
    needsReconnect = next
    render()
    if (next) animateBadge()
  }

  const onSettings = ({ mailBarIcon }: Settings): void => {
    button.hidden = !mailBarIcon
  }

  button.addEventListener('click', () => {
    commands.run('mail.open')
  })
  button.addEventListener('auxclick', (event) => {
    if (event.button === MIDDLE_BUTTON) commands.run('mail.open')
  })

  render()
  settings.onStateChange(onSettings)
  void settings.getState().then(onSettings)
  mailAccounts.onStateChange(onAccounts)
  void mailAccounts.getState().then(onAccounts)
  mailAccounts.onUnreadChange(onUnread)
  void mailAccounts.getUnread().then((count) => {
    // Un nombre déjà arrivé par onUnreadChange est plus récent.
    if (unread === null) onUnread(count)
  })
}
