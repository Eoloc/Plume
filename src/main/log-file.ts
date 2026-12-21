// Petits journaux texte de Plume, dans le dossier de données (%APPDATA%\Plume
// sous Windows) : celui de Plume Mail (src/main/mail/mail-log.ts, PLU-70) et
// celui des installations d'extensions (src/main/extension-log.ts, PLU-107).
// Une ligne par événement ; au-delà de maxBytes, le fichier devient
// <nom>.1.log (l'ancien est effacé) : deux fichiers au plus.

import { app, shell } from 'electron'
import { appendFile, rename, stat } from 'node:fs/promises'
import { join } from 'node:path'

export interface LogFile {
  // Ajoute une ligne, après celles en cours d'écriture.
  write: (line: string) => void
  // Ouvre le journal dans l'application du système (créé vide au besoin).
  open: () => Promise<void>
}

// Journal <nom>.log, sans dépasser maxBytes ; label le désigne dans la
// console si l'écriture échoue.
export function logFile(name: string, maxBytes: number, label: string): LogFile {
  const path = (): string => join(app.getPath('userData'), `${name}.log`)
  const oldPath = (): string => join(app.getPath('userData'), `${name}.1.log`)
  // Écritures en cours : les lignes s'ajoutent dans l'ordre.
  let writing: Promise<void> = Promise.resolve()

  async function append(line: string): Promise<void> {
    const text = `${line}\n`
    const size = await stat(path()).then(
      ({ size: bytes }) => bytes,
      () => 0
    )
    if (size > 0 && size + Buffer.byteLength(text) > maxBytes) await rename(path(), oldPath())
    await appendFile(path(), text, 'utf8')
  }

  return {
    write: (line) => {
      writing = writing
        .then(() => append(line))
        .catch((error: unknown) => {
          console.error(`Plume : impossible d’écrire ${label}`, error)
        })
    },
    open: async () => {
      await writing
      await appendFile(path(), '', 'utf8').catch(() => undefined)
      await shell.openPath(path())
    }
  }
}
