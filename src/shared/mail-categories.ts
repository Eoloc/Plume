// Plume Mail : les quatre boîtes qui se partagent la boîte de réception
// (PLU-136), comme dans Gmail : Principale, Promotions, Réseaux sociaux et
// Notifications. Fonctions pures (sans Electron, sans DOM, sans import),
// testées par npm test (src/main/mail/mail-categories.test.ts).
//
// Gmail classe lui-même chaque message par un libellé CATEGORY_… : Plume le
// suit. Principale, c'est tout le reste (pas seulement CATEGORY_PERSONAL) : un
// mail sans catégorie, ou de l'onglet « Forums », y est. Aucun mail de la boîte
// de réception ne peut donc devenir introuvable.
//
// IMAP et Outlook n'ont pas ces catégories : Plume classe chaque message
// lui-même (classifyMessage), sans rien changer sur le serveur, et le présente
// avec le même libellé que Gmail. Dans le doute, toujours Principale.
//
// Une conversation est dans une seule boîte, celle de son dernier message reçu
// (summarize dans src/main/mail/gmail.ts, combine dans mail-list.ts).

export type MailCategory = 'primary' | 'promotions' | 'social' | 'updates'

// Dans l'ordre du rail ; Principale est celle qui s'ouvre.
export const MAIL_CATEGORIES: readonly MailCategory[] = [
  'primary',
  'promotions',
  'social',
  'updates'
]

export const MAIL_CATEGORY_LABELS: Readonly<Record<MailCategory, string>> = {
  primary: 'Principale',
  promotions: 'Promotions',
  social: 'Réseaux sociaux',
  updates: 'Notifications'
}

export function isMailCategory(value: unknown): value is MailCategory {
  return typeof value === 'string' && (MAIL_CATEGORIES as readonly string[]).includes(value)
}

// ----- Gmail -----

// Libellé de Gmail de chaque boîte. Celui de Principale ne sert qu'à y
// remettre un mail : pour savoir ce qui s'y trouve, voir categoryOfLabels.
const GMAIL_LABELS: Readonly<Record<MailCategory, string>> = {
  primary: 'CATEGORY_PERSONAL',
  promotions: 'CATEGORY_PROMOTIONS',
  social: 'CATEGORY_SOCIAL',
  updates: 'CATEGORY_UPDATES'
}

const OTHERS: readonly MailCategory[] = ['promotions', 'social', 'updates']

// Boîte d'un message d'après ses libellés : Principale s'il n'a aucun des trois autres.
export function categoryOfLabels(labelIds: readonly string[]): MailCategory {
  return OTHERS.find((category) => labelIds.includes(GMAIL_LABELS[category])) ?? 'primary'
}

// Libellé qui dit la boîte d'un message classé par Plume (IMAP, Outlook) ;
// aucun pour Principale.
export function labelsOfCategory(category: MailCategory): string[] {
  return category === 'primary' ? [] : [GMAIL_LABELS[category]]
}

// Recherche Gmail des messages d'une boîte (threads.list, avec le libellé
// INBOX). Gmail cherche message par message : un fil sort dès que l'un de ses
// messages convient, et c'est Plume qui garde ensuite ceux dont le dernier
// message reçu est de cette boîte.
export function gmailCategorySearch(category: MailCategory): string {
  return category === 'primary'
    ? OTHERS.map((other) => `-category:${other}`).join(' ')
    : `category:${category}`
}

// Libellés à changer chez Gmail pour mettre un fil dans une boîte : le site et
// le téléphone suivent. L'étiquette de l'onglet « Forums » n'est pas touchée.
export function gmailCategoryChange(category: MailCategory): { add: string[]; remove: string[] } {
  return {
    add: [GMAIL_LABELS[category]],
    remove: MAIL_CATEGORIES.filter((other) => other !== category).map(
      (other) => GMAIL_LABELS[other]
    )
  }
}

// ----- Conversations -----

// Message qui décide de la boîte d'un fil (du plus ancien au plus récent) : le
// dernier reçu (un message envoyé n'y change rien), d'abord parmi ceux encore
// dans la boîte de réception, puisque c'est là que le service le trouvera. Sans
// message reçu (un mail à soi-même) : le dernier de la boîte de réception.
export function decidingMessage<T>(
  messages: readonly T[],
  isInInbox: (message: T) => boolean,
  isOwn: (message: T) => boolean
): T | undefined {
  const inInbox = messages.filter(isInInbox)
  return (
    inInbox.filter((message) => !isOwn(message)).at(-1) ??
    inInbox.at(-1) ??
    messages.filter((message) => !isOwn(message)).at(-1)
  )
}

// ----- IMAP et Outlook : classés par Plume -----

// Domaines des réseaux sociaux (sous-domaines compris). Liste courte et
// volontairement sage : un domaine oublié laisse le mail dans une autre boîte,
// jamais perdu.
const SOCIAL_DOMAINS: readonly string[] = [
  'bsky.app',
  'copainsdavant.com',
  'discord.com',
  'discordapp.com',
  'facebook.com',
  'facebookmail.com',
  'instagram.com',
  'linkedin.com',
  'mastodon.social',
  'meetup.com',
  'nextdoor.com',
  'nextdoor.fr',
  'pinterest.com',
  'quora.com',
  'reddit.com',
  'redditmail.com',
  'snapchat.com',
  'threads.net',
  'tiktok.com',
  'tumblr.com',
  'twitch.tv',
  'twitter.com',
  'vk.com',
  'x.com',
  'youtube.com'
]

// Adresse d'un expéditeur automatique, d'après sa partie avant le « @ » :
// « no-reply », « noreply », « ne-pas-repondre », « notification(s) », seuls ou
// à côté d'un autre mot (« security-noreply », « notifications+abc »).
const AUTOMATIC_LOCAL_PART =
  /(?:^|[._+-])(?:no[._-]?reply|do[._-]?not[._-]?reply|ne[._-]?pas[._-]?repondre|notifications?|notify)(?:$|[._+-]|\d)/

export function isSocialAddress(address: string): boolean {
  const domain = address.toLowerCase().split('@').at(-1) ?? ''
  return SOCIAL_DOMAINS.some((known) => domain === known || domain.endsWith(`.${known}`))
}

export function isAutomaticAddress(address: string): boolean {
  const at = address.lastIndexOf('@')
  return at > 0 && AUTOMATIC_LOCAL_PART.test(address.slice(0, at).toLowerCase())
}

// Vrai si l'en-tête Auto-Submitted (RFC 3834) annonce un envoi automatique :
// toute valeur autre que « no » (« auto-generated », « auto-replied; … »).
export function isAutoSubmitted(header: string): boolean {
  const value = (header.split(';')[0] ?? '').trim().toLowerCase()
  return value !== '' && value !== 'no'
}

// Ce qu'on lit d'un message pour le classer.
export interface ClassifiedMessage {
  // Adresse de l'expéditeur, sans son nom.
  sender: string
  // Lettre d'information (en-tête List-Unsubscribe).
  isNewsletter: boolean
  // En-tête Auto-Submitted, vide s'il n'y en a pas.
  autoSubmitted: string
}

// Ce que Plume sait des expéditeurs d'un compte (adresses en minuscules).
export interface SenderKnowledge {
  // Boîte où l'on a déplacé un mail de cette adresse à la main ; null : jamais.
  chosen: (address: string) => MailCategory | null
  // Vrai si le compte lui a déjà écrit.
  isKnown: (address: string) => boolean
}

// Boîte d'un message, par la première règle qui convient.
export function classifyMessage(
  message: ClassifiedMessage,
  knowledge: SenderKnowledge
): MailCategory {
  const sender = message.sender.trim().toLowerCase()
  const chosen = sender === '' ? null : knowledge.chosen(sender)
  if (chosen !== null) return chosen
  if (sender !== '' && knowledge.isKnown(sender)) return 'primary'
  if (isSocialAddress(sender)) return 'social'
  if (message.isNewsletter) return 'promotions'
  if (isAutoSubmitted(message.autoSubmitted) || isAutomaticAddress(sender)) return 'updates'
  return 'primary'
}
