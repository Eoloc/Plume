// Réglages enregistrés dans de petits fichiers JSON du dossier de données de
// Plume (%APPDATA%\Plume sous Windows) : thème, couleur de l'espace, barre…

import { app } from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function settingsPath(name: string): string {
  return join(app.getPath('userData'), name)
}

// Contenu du fichier, à vérifier avant usage : il vient du disque. null si le
// fichier n'existe pas ou est illisible.
export function readSettings(name: string): Record<string, unknown> | null {
  try {
    const data: unknown = JSON.parse(readFileSync(settingsPath(name), 'utf8'))
    return typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

// Même écriture que la session (session-store.ts) : un fichier temporaire
// renommé ensuite, pour ne jamais laisser un fichier à moitié écrit.
// indented : le fichier est mis en forme, une valeur par ligne, pour rester
// lisible et facile à reprendre ailleurs (les favoris, par exemple).
export function writeSettings(name: string, data: object, indented = false): void {
  const path = settingsPath(name)
  const temporaryPath = `${path}.tmp`
  try {
    writeFileSync(temporaryPath, JSON.stringify(data, null, indented ? 2 : undefined), 'utf8')
    renameSync(temporaryPath, path)
  } catch (error) {
    console.error(`Plume : impossible d'enregistrer ${name}`, error)
  }
}
