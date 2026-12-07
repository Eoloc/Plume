// Plume Mail : les personnes d'une conversation, comme dans la liste
// (PLU-61) et en haut de la conversation ouverte (PLU-62) : leurs ronds
// d'initiales et leurs noms, sans le compte lui-même.

import type { MailAccount, MailThread } from '../shared/mail'
import {
  avatarColor,
  firstName,
  peopleLabel,
  threadPeople,
  type MailPerson
} from '../shared/mail-list'
import { initials } from '../shared/mail-text'

// Les personnes d'un fil ; un message à soi-même : personne d'autre, c'est « Vous ».
export function conversationPeople(
  thread: MailThread,
  account: MailAccount | undefined
): MailPerson[] {
  const found = threadPeople(thread)
  return found.length > 0 ? found : [{ name: 'Vous', email: account?.email ?? thread.accountId }]
}

// « Jean Dupont » seul ; à plusieurs, les prénoms : « Jean, Paul et 2 autres ».
export function peopleText(people: readonly MailPerson[]): string {
  return peopleLabel(people.map(({ name }) => (people.length > 1 ? firstName(name) : name)))
}

// Rond d'initiales d'une personne, à la couleur tirée de son adresse.
export function avatarFace(person: MailPerson): HTMLElement {
  const face = document.createElement('span')
  face.className = 'mail-avatar__face'
  face.textContent = initials(person.name)
  const color = String(avatarColor(person.email))
  face.style.setProperty('--mail-avatar-bg', `var(--color-mail-avatar-${color}-bg)`)
  face.style.setProperty('--mail-avatar-text', `var(--color-mail-avatar-${color}-text)`)
  return face
}

// Avatar de personnes : un rond, ou deux petits ronds superposés à plusieurs.
export function peopleAvatar(people: readonly MailPerson[]): HTMLElement {
  const avatar = document.createElement('span')
  avatar.className = 'mail-avatar'
  avatar.setAttribute('aria-hidden', 'true')
  avatar.classList.toggle('is-group', people.length > 1)
  avatar.append(...people.slice(0, 2).map(avatarFace))
  return avatar
}
