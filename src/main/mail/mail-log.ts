// Journal de Plume Mail (PLU-70) : une ligne par erreur de Google et par
// nouvel essai (src/main/mail/quota.ts, logLine), et par désabonnement d'une
// lettre d'information, réussi ou non (PLU-79), dans plume-mail.log, dans
// le dossier de données de Plume (%APPDATA%\Plume sous Windows). Au-delà de
// 1 Mo, il devient plume-mail.1.log (l'ancien est effacé) : deux fichiers au
// plus. Jamais de jeton, d'adresse, d'objet ni de contenu de mail : le compte
// y est désigné par son nom court.
//
// « Ouvrir le journal de Plume Mail » (Paramètres > Mail, palette) l'ouvre
// dans l'éditeur de texte du système.

import { app, shell } from 'electron'
import { appendFile, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { getMailAccount } from './accounts'
import { logLine, logTime, type MailLogEntry } from './quota'

const LOG_FILE = 'plume-mail.log'
const OLD_LOG_FILE = 'plume-mail.1.log'
const MAX_LOG_BYTES = 1024 * 1024

// Écritures en cours : les lignes s'ajoutent dans l'ordre.
let writing: Promise<void> = Promise.resolve()

const logPath = (name: string): string => join(app.getPath('userData'), name)

async function append(line: string): Promise<void> {
  const path = logPath(LOG_FILE)
  const text = `${line}\n`
  const size = await stat(path).then(
    ({ size: bytes }) => bytes,
    () => 0
  )
  if (size > 0 && size + Buffer.byteLength(text) > MAX_LOG_BYTES) {
    await rename(path, logPath(OLD_LOG_FILE))
  }
  await appendFile(path, text, 'utf8')
}

function write(line: string): void {
  writing = writing
    .then(() => append(line))
    .catch((error: unknown) => {
      console.error('Plume : impossible d’écrire le journal de Plume Mail', error)
    })
}

const accountName = (accountId: string): string =>
  accountId === '' ? 'connexion' : (getMailAccount(accountId)?.name ?? 'compte retiré')

// Note une erreur de Google pour un compte ('' : un compte en cours de connexion).
export function logMailError(accountId: string, entry: MailLogEntry): void {
  write(logLine(new Date(), accountName(accountId), entry))
}

// Note un événement d'un compte, sans adresse ni contenu (PLU-79) :
//   2026-12-09 14:03:07  Perso  désabonnement  un clic  envoyé (200)
export function logMailEvent(accountId: string, event: string, ...details: string[]): void {
  const name = accountName(accountId).replace(/\s+/g, ' ').trim() || '?'
  write([logTime(new Date()), name, event, ...details].join('  '))
}

// Ouvre le journal dans l'application du système (créé vide au besoin).
export async function openMailLog(): Promise<void> {
  await writing
  const path = logPath(LOG_FILE)
  await appendFile(path, '', 'utf8').catch(() => undefined)
  await shell.openPath(path)
}
