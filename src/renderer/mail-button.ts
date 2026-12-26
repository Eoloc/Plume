// Icône Mail de la barre (PLU-69), à côté de Précédent / Suivant / Actualiser,
// comme les messageries de la barre latérale d'Opera ou d'Edge. Plume Mail
// n'est pas un onglet (PLU-82) : c'est un panneau attaché à cette icône. Un
// clic (ou un clic du milieu) lance la commande mail.open, qui le fait sortir
// de l'icône jusqu'à la zone des pages, ou l'y fait rentrer s'il est déjà
// affiché (src/main/app-panel.ts) ; sans compte, il affiche « Connecter un
// compte Gmail ». Tant que Plume Mail est affiché, l'icône est à l'état
// « sélectionné », comme un onglet actif ; à chaque sortie et retour, elle
// prend une petite inspiration.
//
// L'icône donne au main son emplacement (en coordonnées de la barre), d'où
// part l'animation, à chaque changement de disposition de la barre. Masquée
// par le réglage, elle donne l'endroit où elle serait, juste après Actualiser.
//
// Sa pastille donne le nombre de conversations non lues de la boîte de
// réception, tous comptes réunis (le même que le titre « Mail (3) ») : le
// main le relit en arrière-plan (PLU-68) et l'envoie à la barre de chaque
// fenêtre, même onglet Plume Mail fermé. Un compte à reconnecter remplace la
// pastille par un point orange. Quand le nombre augmente (nouveau mail,
// PLU-85), la pastille rebondit en couleur de joie et l'enveloppe frémit,
// une fois toutes les 10 s au plus, même si plusieurs mails arrivent.
//
// Présente par défaut ; le réglage « Afficher l'icône Mail dans la barre »
// (commande mail.toggleBarIcon) la masque. Jamais dans une fenêtre privée
// (mail-button.css, d'après data-private), où Plume Mail n'existe pas.

import { mailButtonLabel, mailButtonTitle, unreadBadgeText } from '../shared/mail-badge'
import type { TabsState } from '../shared/ipc'
import type { MailAccountsState } from '../shared/mail'
import type { Settings } from '../shared/settings'
import { withShortcut } from './commands'

// Bouton du milieu de la souris (MouseEvent.button).
const MIDDLE_BUTTON = 1
// Nouveau mail : pas plus d'une petite fête toutes les 10 s.
const NEW_MAIL_INTERVAL_MS = 10 * 1000

export function setupMailButton(container: HTMLElement): void {
  const { commands, settings, mailAccounts, tabs, frame } = window.plume

  const button = container.querySelector<HTMLButtonElement>('.mail-button')
  const badge = container.querySelector<HTMLElement>('.mail-button__badge')
  const reload = container.querySelector<HTMLElement>('[data-navigation="reload"]')
  if (!button || !badge || !reload) throw new Error('Icône Mail introuvable')

  // null avant le premier état reçu : Plume Mail rouvert affiché au
  // démarrage ne fait pas respirer l'icône.
  let isSelected: boolean | null = null

  // Emplacement de l'icône, envoyé au main ; masquée, celui qu'elle aurait,
  // juste après Actualiser (écart des boutons de la navigation compris).
  const sendIcon = (): void => {
    let rect = button.getBoundingClientRect()
    if (button.hidden) {
      const before = reload.getBoundingClientRect()
      const gap = Number.parseFloat(getComputedStyle(reload.parentElement ?? reload).columnGap) || 0
      rect = new DOMRect(before.right + gap, before.y, before.width, before.height)
    }
    frame.setMailIcon({ x: rect.x, y: rect.y, width: rect.width, height: rect.height })
  }
  // Après un changement de disposition, une fois la mise en page faite.
  const scheduleSendIcon = (): void => {
    requestAnimationFrame(sendIcon)
  }

  // Rejoue l'animation que porte une classe (mail-button.css).
  const replay = (target: HTMLElement, name: string): void => {
    target.classList.remove(name)
    // Lire une dimension applique le retrait de la classe : l'animation
    // repart du début quand elle revient.
    target.getBoundingClientRect()
    target.classList.add(name)
  }

  // Petite inspiration de l'icône quand Plume Mail en sort ou y rentre ;
  // l'enveloppe (::before) frémit à l'arrivée d'un mail.
  const breathe = (): void => {
    replay(button, 'is-breathing')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'mail-button-breath') button.classList.remove('is-breathing')
    if (event.animationName === 'mail-button-shiver') button.classList.remove('is-shivering')
  })

  // null tant que le main n'a pas encore lu le nombre de non lus.
  let unread: number | null = null
  let needsReconnect = false
  // Moment de la dernière petite fête (performance.now()).
  let celebratedAt = -Infinity

  // Rejoue l'animation d'apparition de la pastille.
  const animateBadge = (): void => {
    replay(badge, 'is-new')
  }
  // Nouveau mail : la pastille rebondit en couleur de joie, l'enveloppe
  // frémit. Les mails suivants, dans les 10 s, ne font que changer le nombre.
  const celebrate = (): void => {
    const now = performance.now()
    if (now - celebratedAt < NEW_MAIL_INTERVAL_MS) return
    celebratedAt = now
    badge.classList.remove('is-new')
    replay(badge, 'is-joyful')
    replay(button, 'is-shivering')
  }
  badge.addEventListener('animationend', (event) => {
    if (event.animationName === 'mail-badge-enter') badge.classList.remove('is-new')
    if (event.animationName === 'mail-badge-joy') badge.classList.remove('is-joyful')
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
      celebrate()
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
    scheduleSendIcon()
  }

  // Plume Mail affiché ou rangé : l'état « sélectionné » suit, et l'icône
  // prend son inspiration au moment où la carte en part ou y revient.
  const onTabs = ({ shownApp }: TabsState): void => {
    const isMailShown = shownApp === 'mail'
    if (isMailShown === isSelected) return
    const isFirst = isSelected === null
    isSelected = isMailShown
    button.classList.toggle('is-selected', isMailShown)
    button.setAttribute('aria-pressed', String(isMailShown))
    if (!isFirst) breathe()
  }

  // L'emplacement est renvoyé juste avant la commande : l'animation part de
  // là où est l'icône à l'instant du clic (barre qui ressort, par exemple).
  button.addEventListener('click', () => {
    sendIcon()
    commands.run('mail.open')
  })
  button.addEventListener('auxclick', (event) => {
    if (event.button !== MIDDLE_BUTTON) return
    sendIcon()
    commands.run('mail.open')
  })

  // Disposition de la barre : fenêtre redimensionnée, barre déplacée ou
  // élargie, en-tête qui change.
  const observer = new ResizeObserver(scheduleSendIcon)
  observer.observe(document.documentElement)
  if (button.parentElement) observer.observe(button.parentElement)
  frame.onStateChange(scheduleSendIcon)
  tabs.onStateChange(onTabs)
  void tabs.getState().then(onTabs)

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
