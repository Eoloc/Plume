// Pastille des mails non lus, la même sur le bouton Apps de la barre et sur le
// symbole de Mail dans sa bulle (PLU-69, PLU-132) : le nombre de conversations
// non lues, ou un point orange pour un compte à reconnecter (styles/mail-badge.css).

import type { MailAccountsState } from '../shared/mail'
import { unreadBadgeText } from '../shared/mail-badge'

export interface MailUnread {
  // null tant que le main n'a pas encore lu le nombre de non lus.
  count: number | null
  needsReconnect: boolean
}

// Appelle `listener` à chaque changement, avec l'état d'avant.
export function watchMailUnread(
  listener: (unread: MailUnread, previous: MailUnread) => void
): void {
  const { mailAccounts } = window.plume
  let unread: MailUnread = { count: null, needsReconnect: false }

  const update = (change: Partial<MailUnread>): void => {
    const previous = unread
    unread = { ...unread, ...change }
    if (unread.count !== previous.count || unread.needsReconnect !== previous.needsReconnect) {
      listener(unread, previous)
    }
  }
  const onAccounts = ({ accounts }: MailAccountsState): void => {
    update({ needsReconnect: accounts.some((account) => account.needsReconnect) })
  }
  mailAccounts.onStateChange(onAccounts)
  void mailAccounts.getState().then(onAccounts)
  mailAccounts.onUnreadChange((count) => {
    update({ count })
  })
  void mailAccounts.getUnread().then((count) => {
    // Un nombre déjà arrivé par onUnreadChange est plus récent.
    if (unread.count === null) update({ count })
  })
}

export function renderMailBadge(badge: HTMLElement, { count, needsReconnect }: MailUnread): void {
  const text = needsReconnect ? '' : unreadBadgeText(count ?? 0)
  badge.hidden = !needsReconnect && text === ''
  badge.classList.toggle('is-reconnect', needsReconnect)
  if (badge.textContent !== text) badge.textContent = text
}
