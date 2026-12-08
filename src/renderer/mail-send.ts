// Plume Mail : l'envoi d'un message, avec « Annuler » pendant 5 s. Le main
// retient le message (MAIL_UNDO_DELAY_MS) ; la ligne d'envoi, sous le
// message envoyé (mail-send-status.ts), montre le décompte et « Annuler »
// tout ce temps, puis le résultat.

import {
  mailActionErrorMessage,
  MAIL_SEND_ERROR_MESSAGES,
  MAIL_UNDO_DELAY_MS,
  type MailOutgoing,
  type MailSendResult
} from '../shared/mail'
import { startSend, type SendStatus } from './mail-send-status'

const { plumeMail } = window

// Identifiant d'un envoi, que « Annuler » désigne.
export function newSendId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

// Pourquoi un envoi a échoué, en une phrase.
export function sendErrorText(result: Extract<MailSendResult, { status: 'failed' }>): string {
  const { error } = result
  return error === 'invalidRecipients' || error === 'tooLarge'
    ? MAIL_SEND_ERROR_MESSAGES[error]
    : `Message non envoyé. ${mailActionErrorMessage(error)}`
}

// Envoie le message au bout du délai d'annulation ; la ligne d'envoi
// renvoyée est à placer sous le message.
export function sendWithUndo(outgoing: MailOutgoing): SendStatus<MailSendResult> {
  return startSend(outgoing, plumeMail, MAIL_UNDO_DELAY_MS)
}
