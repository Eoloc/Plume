// Plume Mail : écrire un message (réponse, transfert, nouveau message), en
// fonctions pures (sans Electron ni DOM), testées par npm test
// (src/main/mail/mail-compose.test.ts). La page s'en sert pour préremplir
// les destinataires et l'objet, le main pour vérifier les adresses et citer
// le message auquel on répond.

import type { MailComposePrefill, MailMessage } from './mail'
import { escapeHtml, textToHtml } from './mail-text.ts'

// Une adresse : son nom (peut être vide) et l'adresse e-mail elle-même.
export interface Recipient {
  name: string
  email: string
}

// Adresse e-mail acceptée : une partie locale, @, un domaine avec un point,
// sans espace ni caractère qui casserait l'en-tête.
const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/

export function isEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value)
}

// Sépare une liste d'adresses tapée par l'utilisateur, aux virgules et aux
// points-virgules (habitude d'Outlook) hors guillemets.
export function splitRecipientList(text: string): string[] {
  const parts: string[] = []
  let current = ''
  let inQuotes = false
  for (const char of text) {
    if (char === '"') inQuotes = !inQuotes
    if ((char === ',' || char === ';') && !inQuotes) {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map((part) => part.trim()).filter((part) => part !== '')
}

// Une adresse (« Jean Dupont <jean@x.fr> », « "Dupont, Jean" <jean@x.fr> »,
// « jean@x.fr ») ; null si elle n'est pas valide.
export function parseRecipient(text: string): Recipient | null {
  const trimmed = text.trim()
  if (/[\r\n]/.test(trimmed)) return null
  const match = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed)
  const name = (match?.[1] ?? '')
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .trim()
  const email = (match?.[2] ?? trimmed).trim()
  return isEmail(email) ? { name, email } : null
}

// Toutes les adresses d'une liste ; null si l'une d'elles n'est pas valide.
export function parseRecipients(text: string): Recipient[] | null {
  const recipients: Recipient[] = []
  for (const part of splitRecipientList(text)) {
    const recipient = parseRecipient(part)
    if (!recipient) return null
    recipients.push(recipient)
  }
  return recipients
}

// Adresse à afficher dans un champ : « Jean Dupont <jean@x.fr> », ou l'adresse seule.
export function formatRecipient({ name, email }: Recipient): string {
  if (name === '') return email
  const quoted = /[",;<>@()[\]\\:]/.test(name) ? `"${name.replace(/["\\]/g, '')}"` : name
  return `${quoted} <${email}>`
}

// Objet d'une réponse ou d'un transfert, sans redoubler « Re: » (ni « RE : »,
// « Réf. : » d'Outlook en français) ou « Fwd: » (ni « TR : », « Fw: »).
export function replySubject(subject: string): string {
  const trimmed = subject.trim()
  return /^(re|réf\.?)\s*:/i.test(trimmed) ? trimmed : `Re: ${trimmed}`
}

export function forwardSubject(subject: string): string {
  const trimmed = subject.trim()
  return /^(fwd?|tr)\s*:/i.test(trimmed) ? trimmed : `Fwd: ${trimmed}`
}

// Destinataires d'une réponse à ce message. « Répondre » : à son
// Reply-To, sinon à son expéditeur ; pour son propre message, à ceux à qui
// on l'avait envoyé. « Répondre à tous » : en plus, ses autres
// destinataires (À et Cc), sans sa propre adresse ni doublon.
export function replyRecipients(
  message: Pick<MailMessage, 'from' | 'to' | 'cc' | 'replyTo' | 'isOwn'>,
  ownEmail: string,
  all: boolean
): { to: string; cc: string } {
  const own = ownEmail.toLowerCase()
  const seen = new Set<string>([own])
  const keep = (header: string): string[] =>
    splitRecipientList(header).flatMap((part) => {
      const recipient = parseRecipient(part)
      if (!recipient) return []
      const key = recipient.email.toLowerCase()
      if (seen.has(key)) return []
      seen.add(key)
      return [formatRecipient(recipient)]
    })
  const primary = message.isOwn
    ? message.to
    : message.replyTo.trim() !== ''
      ? message.replyTo
      : message.from
  const to = keep(primary)
  if (!all) return { to: to.join(', '), cc: '' }
  const others = message.isOwn ? [] : keep(message.to)
  const cc = keep(message.cc)
  return { to: [...to, ...others].join(', '), cc: cc.join(', ') }
}

// « Répondre à tous » change-t-il quelque chose ? (d'autres destinataires que l'expéditeur)
export function hasOtherRecipients(
  message: Pick<MailMessage, 'from' | 'to' | 'cc' | 'replyTo' | 'isOwn'>,
  ownEmail: string
): boolean {
  const one = replyRecipients(message, ownEmail, false)
  const all = replyRecipients(message, ownEmail, true)
  return one.to !== all.to || all.cc !== ''
}

// Ligne discrète au-dessus d'une réponse : à qui elle part. « À Jean
// Dupont », « À Jean Dupont et Marie » ; en Répondre à tous, « À tous (3) »
// (À et Cc ensemble). Vide s'il n'y a encore personne.
export function recipientsSummary(to: string, cc: string, all: boolean): string {
  const recipients = splitRecipientList([to, cc].join(','))
  if (recipients.length === 0) return ''
  if (all) return `À tous (${String(recipients.length)})`
  const names = recipients.map((part) => {
    const recipient = parseRecipient(part)
    return recipient ? recipient.name || recipient.email : part
  })
  const [first = '', second = ''] = names
  if (names.length === 1) return `À ${first}`
  if (names.length === 2) return `À ${first} et ${second}`
  const others = names.length - 1
  return `À ${first} et ${String(others)} autres`
}

// Lien mailto: (RFC 6068) : destinataires, copie, objet et texte. null si
// ce n'est pas un lien mailto:.
export function parseMailto(address: string): MailComposePrefill | null {
  if (!/^mailto:/i.test(address.trim())) return null
  const rest = address.trim().slice('mailto:'.length)
  const [path = '', query = ''] = rest.split(/\?(.*)/s)
  const decode = (value: string): string => {
    try {
      return decodeURIComponent(value.replace(/\+/g, '%20'))
    } catch {
      return value
    }
  }
  const prefill: MailComposePrefill = { to: '', cc: '', bcc: '', subject: '', body: '' }
  const to = [decode(path)]
  for (const pair of query.split('&')) {
    const [rawKey = '', rawValue = ''] = pair.split(/=(.*)/s)
    const key = rawKey.toLowerCase()
    const value = decode(rawValue)
    if (key === 'to') to.push(value)
    else if (key === 'cc') prefill.cc = value
    else if (key === 'bcc') prefill.bcc = value
    else if (key === 'subject') prefill.subject = value
    else if (key === 'body') prefill.body = value
  }
  prefill.to = to
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(', ')
  // Aucun retour à la ligne dans un champ d'adresse ou l'objet.
  for (const key of ['to', 'cc', 'bcc', 'subject'] as const) {
    prefill[key] = prefill[key].replace(/[\r\n]+/g, ' ')
  }
  return prefill
}

// Date d'un message cité (« jeu. 5 déc. 2026 à 14:03 »).
export function quoteDate(time: number): string {
  return new Date(time).toLocaleString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

// Contenu du <body> d'un message HTML (sans <html>, <head> ni styles de
// page) : c'est lui qu'on cite.
export function htmlBody(html: string): string {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1]
  if (body !== undefined) return body
  return html
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<\/?(html|body)[^>]*>/gi, '')
}

// HTML d'un message cité : son propre HTML, ou son texte mis en HTML.
function originalHtml(message: Pick<MailMessage, 'text' | 'html'>): string {
  return htmlBody(message.html.trim() !== '' ? message.html : textToHtml(message.text))
}

// Historique cité sous une réponse, comme Gmail : « Le … a écrit : » puis le
// message précédent, en citation. Les classes gmail_quote font que Gmail (et
// Plume Mail, PLU-47) le replient chez le destinataire.
export function quoteReply(
  message: Pick<MailMessage, 'from' | 'date' | 'text' | 'html'>,
  date: string
): { text: string; html: string } {
  const attribution = `Le ${date}, ${message.from} a écrit :`
  const quoted = message.text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => (line.startsWith('>') ? `>${line}` : `> ${line}`))
    .join('\n')
  return {
    text: `\n\n${attribution}\n${quoted}\n`,
    html:
      '<br><div class="gmail_quote">' +
      `<div dir="ltr" class="gmail_attr">${escapeHtml(attribution)}<br></div>` +
      '<blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;' +
      'border-left:1px solid rgb(204,204,204);padding-left:1ex">' +
      `${originalHtml(message)}</blockquote></div>`
  }
}

// Message transféré sous le texte, comme Gmail : un en-tête (De, Date,
// Objet, À, Cc), puis le message d'origine.
export function quoteForward(
  message: Pick<MailMessage, 'from' | 'to' | 'cc' | 'subject' | 'date' | 'text' | 'html'>,
  date: string
): { text: string; html: string } {
  const fields: [string, string][] = [
    ['De', message.from],
    ['Date', date],
    ['Objet', message.subject],
    ['À', message.to],
    ...(message.cc.trim() === '' ? [] : ([['Cc', message.cc]] as [string, string][]))
  ]
  const title = '---------- Message transféré ---------'
  return {
    text:
      `\n\n${title}\n` +
      fields.map(([label, value]) => `${label} : ${value}`).join('\n') +
      `\n\n${message.text}\n`,
    html:
      '<br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">' +
      `${title}<br>` +
      fields.map(([label, value]) => `${escapeHtml(label)} : ${escapeHtml(value)}<br>`).join('') +
      `<br></div>${originalHtml(message)}</div>`
  }
}
