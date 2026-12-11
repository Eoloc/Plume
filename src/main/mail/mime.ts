// Plume Mail : construit le message à envoyer (format MIME, RFC 2045 et
// suivantes), dans le main. Fonctions pures, sans Electron, testées par
// npm test (src/main/mail/mime.test.ts).
//
// - Texte : multipart/alternative, la version texte puis la version HTML ;
//   avec des pièces jointes, le tout dans un multipart/mixed.
// - Contenus en base64, lignes de 76 caractères : aucun accent ni ligne trop
//   longue ne peut abîmer le message en route.
// - En-têtes non ASCII (objet, noms, noms de fichiers) encodés en « mots
//   encodés » UTF-8 (RFC 2047), comme le fait Gmail.
// - Réponse : In-Reply-To et References reprennent le message auquel on
//   répond, pour que le destinataire voie la réponse dans le même fil.
// - Aucun retour à la ligne n'entre dans un en-tête (injection d'en-têtes).
// - Signature (PLU-78) : sous le texte, avant l'historique cité ou le
//   message transféré, après le séparateur standard « -- » (tiret, tiret,
//   espace, retour à la ligne), en texte comme en HTML. Les classes
//   gmail_signature la font replier par Gmail et par Plume Mail.

import { randomBytes } from 'node:crypto'
import type { Recipient } from '../../shared/mail-compose'
import { sanitizeSignatureHtml, signatureText } from '../../shared/mail-signature.ts'

export interface MimeAttachment {
  filename: string
  mimeType: string
  data: Buffer
}

export interface MimeMessage {
  from: Recipient
  to: readonly Recipient[]
  cc: readonly Recipient[]
  bcc: readonly Recipient[]
  subject: string
  // Ce qui a été écrit, en texte brut et en HTML.
  text: string
  html: string
  // Signature du compte, en HTML (nettoyé ici) ; null ou vide : aucune.
  signature?: string | null
  // Historique cité (réponse) ou message transféré, ajouté après la signature.
  quote?: { text: string; html: string } | null
  attachments: readonly MimeAttachment[]
  // Message-ID du message auquel on répond, et References de la réponse.
  inReplyTo: string | null
  references: string | null
  date: Date
}

const CRLF = '\r\n'
// Longueur maximale d'un mot encodé (RFC 2047) : on y met au plus 45 octets.
const ENCODED_WORD_BYTES = 45

// Retire les retours à la ligne et les caractères de contrôle d'une valeur d'en-tête.
function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\p{Cc}/gu, '')
}

const isPlainAscii = (value: string): boolean => /^[\x20-\x7e]*$/.test(value)

// Découpe le texte en morceaux d'au plus maxBytes octets en UTF-8, sans
// couper un caractère.
function utf8Chunks(text: string, maxBytes: number): string[] {
  const chunks: string[] = []
  let current = ''
  let size = 0
  for (const char of text) {
    const bytes = Buffer.byteLength(char)
    if (size + bytes > maxBytes && current !== '') {
      chunks.push(current)
      current = ''
      size = 0
    }
    current += char
    size += bytes
  }
  if (current !== '') chunks.push(current)
  return chunks
}

// Mots encodés RFC 2047 (« =?UTF-8?B?…?= »), séparés par un repli de ligne.
// Un texte ASCII reste tel quel.
export function encodeHeaderText(value: string): string {
  const safe = headerSafe(value)
  if (isPlainAscii(safe)) return safe
  return utf8Chunks(safe, ENCODED_WORD_BYTES)
    .map((chunk) => `=?UTF-8?B?${Buffer.from(chunk).toString('base64')}?=`)
    .join(`${CRLF} `)
}

// Une adresse d'en-tête : « Nom <adresse> », le nom entre guillemets s'il
// contient des caractères spéciaux, encodé s'il n'est pas en ASCII.
export function formatAddress({ name, email }: Recipient): string {
  const address = headerSafe(email)
  const cleanName = headerSafe(name).trim()
  if (cleanName === '') return address
  if (!isPlainAscii(cleanName)) return `${encodeHeaderText(cleanName)} <${address}>`
  const needsQuotes = /[()<>[\]:;@\\,."]/.test(cleanName)
  const quoted = needsQuotes ? `"${cleanName.replace(/(["\\])/g, '\\$1')}"` : cleanName
  return `${quoted} <${address}>`
}

function addressHeader(name: string, recipients: readonly Recipient[]): string | null {
  if (recipients.length === 0) return null
  return `${name}: ${recipients.map(formatAddress).join(`,${CRLF} `)}`
}

// Date au format des mails (RFC 5322) : « Sat, 05 Dec 2026 14:03:00 +0000 ».
function mailDate(date: Date): string {
  return date.toUTCString().replace(/GMT$/, '+0000')
}

// Contenu en base64, en lignes de 76 caractères.
function base64Lines(data: Buffer): string {
  return (data.toString('base64').match(/.{1,76}/g) ?? []).join(CRLF)
}

// Nom de fichier pour les paramètres name= et filename= : entre guillemets,
// en mot encodé s'il n'est pas en ASCII (ce que font Gmail et Outlook).
function fileParameter(filename: string): string {
  const safe = headerSafe(filename).replace(/["\\]/g, '_')
  const value = isPlainAscii(safe) ? safe : `=?UTF-8?B?${Buffer.from(safe).toString('base64')}?=`
  return `"${value}"`
}

function boundary(): string {
  return `plume-${randomBytes(12).toString('hex')}`
}

function textPart(mimeType: 'text/plain' | 'text/html', content: string): string {
  return [
    `Content-Type: ${mimeType}; charset="UTF-8"`,
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(Buffer.from(content.replace(/\r?\n/g, CRLF), 'utf8'))
  ].join(CRLF)
}

function attachmentPart({ filename, mimeType, data }: MimeAttachment): string {
  const type = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(mimeType)
    ? mimeType
    : 'application/octet-stream'
  const name = fileParameter(filename)
  return [
    `Content-Type: ${type}; name=${name}`,
    `Content-Disposition: attachment; filename=${name}`,
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(data)
  ].join(CRLF)
}

function multipart(type: 'alternative' | 'mixed', parts: readonly string[]): string {
  const separator = boundary()
  return [
    `Content-Type: multipart/${type}; boundary="${separator}"`,
    '',
    ...parts.flatMap((part) => [`--${separator}`, part]),
    `--${separator}--`,
    ''
  ].join(CRLF)
}

// Replie un en-tête long (References) aux espaces, en lignes de 78 caractères au plus.
function foldHeader(line: string): string {
  const words = line.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (current !== '' && current.length + 1 + word.length > 78) {
      lines.push(current)
      current = word
    } else {
      current = current === '' ? word : `${current} ${word}`
    }
  }
  if (current !== '') lines.push(current)
  return lines.join(`${CRLF} `)
}

// Séparateur de la signature : « -- » suivi d'une espace, seul sur sa ligne.
export const SIGNATURE_SEPARATOR = '-- '

// Corps du message : le texte, la signature puis l'historique cité, en
// texte brut et en HTML.
export function messageBody(message: Pick<MimeMessage, 'text' | 'html' | 'signature' | 'quote'>): {
  text: string
  html: string
} {
  let { text, html } = message
  const signatureHtml = sanitizeSignatureHtml(message.signature ?? '')
  const signature = signatureText(signatureHtml)
  if (signature !== '') {
    const before = text === '' ? '' : '\n\n'
    text += `${before}${SIGNATURE_SEPARATOR}\n${signature}`
    html +=
      `${html === '' ? '' : '<br>'}<div class="gmail_signature_prefix">${SIGNATURE_SEPARATOR}</div>` +
      `<div dir="ltr" class="gmail_signature">${signatureHtml}</div>`
  }
  if (message.quote) {
    text += message.quote.text
    html += message.quote.html
  }
  return { text, html }
}

// Le message complet, prêt à être confié à Gmail (messages.send, drafts).
// Cci est gardé dans le message : Gmail s'en sert pour l'envoi, puis le retire.
export function buildMime(message: MimeMessage): Buffer {
  const headers = [
    'MIME-Version: 1.0',
    `Date: ${mailDate(message.date)}`,
    `From: ${formatAddress(message.from)}`,
    addressHeader('To', message.to),
    addressHeader('Cc', message.cc),
    addressHeader('Bcc', message.bcc),
    `Subject: ${encodeHeaderText(message.subject)}`,
    message.inReplyTo ? `In-Reply-To: ${headerSafe(message.inReplyTo)}` : null,
    message.references ? foldHeader(`References: ${headerSafe(message.references)}`) : null
  ].filter((line) => line !== null)

  const { text, html } = messageBody(message)
  const alternative = multipart('alternative', [
    textPart('text/plain', text),
    textPart('text/html', html)
  ])
  const body =
    message.attachments.length === 0
      ? alternative
      : multipart('mixed', [alternative, ...message.attachments.map(attachmentPart)])
  return Buffer.from([...headers, body].join(CRLF), 'utf8')
}

// References d'une réponse : celles du message d'origine, puis son Message-ID.
export function replyReferences(references: string, messageId: string): string | null {
  const ids = [...references.matchAll(/<[^<>\s]+>/g)].map(([id]) => id)
  const own = /<[^<>\s]+>/.exec(messageId)?.[0]
  if (own && !ids.includes(own)) ids.push(own)
  return ids.length === 0 ? null : ids.join(' ')
}

// Enveloppe d'un envoi par le point d'accès /upload de Gmail
// (uploadType=multipart) : les métadonnées en JSON, puis le message.
export function uploadBody(metadata: unknown, raw: Buffer): { body: Buffer; contentType: string } {
  const separator = boundary()
  const head =
    `--${separator}${CRLF}Content-Type: application/json; charset=UTF-8${CRLF}${CRLF}` +
    `${JSON.stringify(metadata)}${CRLF}--${separator}${CRLF}` +
    `Content-Type: message/rfc822${CRLF}${CRLF}`
  return {
    body: Buffer.concat([Buffer.from(head), raw, Buffer.from(`${CRLF}--${separator}--`)]),
    contentType: `multipart/related; boundary=${separator}`
  }
}
