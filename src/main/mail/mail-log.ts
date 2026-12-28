// Journal de Plume Mail (PLU-70) : une ligne par erreur de Google et par
// nouvel essai (src/main/mail/quota.ts, logLine), par requête retenue plus de
// 2 s par le budget du compte (PLU-140, waitLogLine), et par désabonnement d'une
// lettre d'information, réussi ou non (PLU-79), dans plume-mail.log, dans
// le dossier de données de Plume (%APPDATA%\Plume sous Windows). Au-delà de
// 1 Mo, il devient plume-mail.1.log (l'ancien est effacé) : deux fichiers au
// plus. Jamais de jeton, d'adresse, d'objet ni de contenu de mail : le compte
// y est désigné par son nom court.
//
// « Ouvrir le journal de Plume Mail » (Paramètres > Mail, palette) l'ouvre
// dans l'éditeur de texte du système.

import { logFile } from '../log-file'
import { getMailAccount } from './accounts'
import { logLine, logTime, waitLogLine, type BudgetWaitEntry, type MailLogEntry } from './quota'

const log = logFile('plume-mail', 1024 * 1024, 'le journal de Plume Mail')
const write = log.write

const accountName = (accountId: string): string =>
  accountId === '' ? 'connexion' : (getMailAccount(accountId)?.name ?? 'compte retiré')

// Note une erreur de Google pour un compte ('' : un compte en cours de connexion).
export function logMailError(accountId: string, entry: MailLogEntry): void {
  write(logLine(new Date(), accountName(accountId), entry))
}

// Note une requête retenue par le budget du compte (PLU-140).
export function logBudgetWait(accountId: string, entry: BudgetWaitEntry): void {
  write(waitLogLine(new Date(), accountName(accountId), entry))
}

// Note un événement d'un compte, sans adresse ni contenu (PLU-79) :
//   2026-12-09 14:03:07  Perso  désabonnement  un clic  envoyé (200)
export function logMailEvent(accountId: string, event: string, ...details: string[]): void {
  const name = accountName(accountId).replace(/\s+/g, ' ').trim() || '?'
  write([logTime(new Date()), name, event, ...details].join('  '))
}

// Ouvre le journal dans l'application du système (créé vide au besoin).
export function openMailLog(): Promise<void> {
  return log.open()
}
