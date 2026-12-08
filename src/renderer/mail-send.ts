// Plume Mail : l'envoi d'un message, avec « Annuler » pendant 5 s. Le main
// retient le message (MAIL_UNDO_DELAY_MS) ; la page montre « Envoi… ·
// Annuler » tout ce temps, puis le résultat.

import {
  mailActionErrorMessage,
  MAIL_SEND_ERROR_MESSAGES,
  type MailOutgoing,
  type MailSendResult
} from '../shared/mail'
import { showToast } from './mail-toast'

const { plumeMail } = window

// Notification courte après l'envoi.
const DONE_TOAST_MS = 2500
const ERROR_TOAST_MS = 8000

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

// Envoie le message (au bout du délai d'annulation) et dit ce qu'il en est.
export async function sendWithUndo(outgoing: MailOutgoing): Promise<MailSendResult> {
  showToast({
    text: 'Envoi…',
    duration: null,
    action: {
      label: 'Annuler',
      run: () => {
        void plumeMail.cancelSend(outgoing.sendId).then((isCancelled) => {
          if (!isCancelled) showToast({ text: 'Trop tard : le message est parti.' })
        })
      }
    }
  })
  const result = await plumeMail.send(outgoing)
  if (result.status === 'sent') showToast({ text: 'Message envoyé', duration: DONE_TOAST_MS })
  else if (result.status === 'cancelled') {
    showToast({ text: 'Envoi annulé', duration: DONE_TOAST_MS })
  } else showToast({ text: sendErrorText(result), tone: 'error', duration: ERROR_TOAST_MS })
  return result
}
