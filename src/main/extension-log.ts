// Journal des installations d'extensions (PLU-107) : une ligne par tentative
// (bouton « Ajouter » du Chrome Web Store, palette, mises à jour), avec la
// date, le profil, l'extension, d'où vient l'installation, le résultat et le
// message d'erreur complet (src/main/extension-install-errors.ts), dans
// extensions.log, dans le dossier de données de Plume (%APPDATA%\Plume sous
// Windows). Au-delà de 512 Ko, il devient extensions.1.log. Rien d'autre :
// ni page visitée, ni compte.
//
// « Ouvrir le journal des extensions » (Paramètres > Extensions, palette)
// l'ouvre dans l'éditeur de texte du système, pour le transmettre.

import { installLogLine, type InstallLogEntry } from './extension-install-errors'
import { logFile } from './log-file'

const log = logFile('extensions', 512 * 1024, 'le journal des extensions')

export function logExtensionInstall(entry: InstallLogEntry): void {
  log.write(installLogLine(new Date(), entry))
}

export function openExtensionLog(): Promise<void> {
  return log.open()
}
