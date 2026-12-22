// Journal des installations d'extensions (PLU-107) : une ligne par tentative
// (bouton « Ajouter » du Chrome Web Store, palette, mises à jour), avec la
// date, le profil, l'extension, d'où vient l'installation, le résultat et le
// message d'erreur complet (src/main/extension-install-errors.ts), dans
// extensions.log, dans le dossier de données de Plume (%APPDATA%\Plume sous
// Windows). S'y ajoutent les échecs de la liaison d'une extension avec son
// application de bureau (src/main/native-messaging.ts, PLU-121). Au-delà de
// 512 Ko, il devient extensions.1.log. Rien d'autre : ni page visitée, ni
// compte, ni message échangé avec une application.
//
// « Ouvrir le journal des extensions » (Paramètres > Extensions, palette)
// l'ouvre dans l'éditeur de texte du système, pour le transmettre.

import { installLogLine, logLine, type InstallLogEntry } from './extension-install-errors'
import { logFile } from './log-file'
import type { NativeHostError } from './native-host'

const log = logFile('extensions', 512 * 1024, 'le journal des extensions')

export function logExtensionInstall(entry: InstallLogEntry): void {
  log.write(installLogLine(new Date(), entry))
}

// Un échec identique n'est pas renoté avant ce délai : une extension dont
// l'application n'est pas installée réessaie parfois toutes les secondes.
const REPEAT_DELAY_MS = 10 * 60 * 1000
const lastFailures = new Map<string, number>()

// Échec de la liaison avec une application de bureau :
//   2026-12-22 14:03:07  commun  nngceckbapebfimnlniiiahkandclblb  Bitwarden  application de bureau  échec  introuvable  com.8bit.bitwarden  programme non déclaré…
export function logNativeFailure(
  profile: string,
  extension: { id: string; name: string },
  host: string,
  error: NativeHostError
): void {
  const columns = [
    profile,
    extension.id,
    extension.name,
    'application de bureau',
    'échec',
    error.failure,
    host,
    error.message
  ]
  const key = columns.join('\n')
  const now = Date.now()
  for (const [known, at] of lastFailures) {
    if (now - at >= REPEAT_DELAY_MS) lastFailures.delete(known)
  }
  if (lastFailures.has(key)) return
  lastFailures.set(key, now)
  log.write(logLine(new Date(now), columns))
}

export function openExtensionLog(): Promise<void> {
  return log.open()
}
