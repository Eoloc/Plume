// Cache de Plume Mail sur le disque (PLU-70) : le contenu d'un fichier, relu
// et vérifié, en fonctions pures (sans Electron), testées par npm test
// (src/main/mail/cache-format.test.ts). L'écriture et le chiffrement sont dans
// src/main/mail/cache-store.ts.
//
// Versions :
// - 1 : les résumés des fils (MailThread) sans leurs dossiers ;
// - 2 (PLU-89) : chaque résumé a ses dossiers (folders). Un fichier de la
//   version 1 est repris : ses résumés reçoivent une liste vide, et leur
//   historyId est effacé, pour que chaque fil soit relu (avec ses dossiers) la
//   prochaine fois qu'une liste le contient. La liste s'affiche donc toujours
//   tout de suite au démarrage.

import type { MailThread } from '../../shared/mail'
import type { StoredThread } from './gmail'

export const CACHE_VERSION = 2

// Contenu d'un fichier : les boîtes déjà listées (non vérifiées ici : la
// liste des boîtes vit dans src/shared/mail.ts) et les fils gardés.
export interface CacheFile {
  folders: string[]
  threads: StoredThread[]
}

const isString = (value: unknown): value is string => typeof value === 'string'

// Un résumé de fil enregistré, vérifié (le fichier vient du disque) ; ceux
// de la version 1 reçoivent leurs dossiers (aucun).
function parsePiece(value: unknown, accountId: string, version: number): MailThread | null {
  if (typeof value !== 'object' || value === null) return null
  const fields = value as Record<string, unknown>
  const isPiece =
    fields['accountId'] === accountId &&
    isString(fields['id']) &&
    isString(fields['subject']) &&
    typeof fields['date'] === 'number' &&
    Array.isArray(fields['threadIds']) &&
    Array.isArray(fields['senders'])
  if (!isPiece) return null
  const folders = fields['folders']
  if (version >= 2) {
    if (!Array.isArray(folders) || !folders.every(isString)) return null
    return value as MailThread
  }
  return { ...(value as MailThread), folders: [] }
}

// Un fil enregistré, vérifié ; null s'il est illisible.
function parseThread(value: unknown, accountId: string, version: number): StoredThread | null {
  if (typeof value !== 'object' || value === null) return null
  const { id, historyId, pieces, members } = value as Record<string, unknown>
  if (!isString(id) || !isString(historyId) || !Array.isArray(pieces) || !Array.isArray(members)) {
    return null
  }
  const parsed = pieces.map((piece) => parsePiece(piece, accountId, version))
  const isMember = (member: unknown): member is [string, string[]] =>
    Array.isArray(member) &&
    isString(member[0]) &&
    Array.isArray(member[1]) &&
    (member[1] as unknown[]).every(isString)
  if (!parsed.every((piece) => piece !== null) || !members.every(isMember)) return null
  return {
    id,
    // Version 1 : le fil sera relu (ses dossiers manquent).
    historyId: version >= 2 ? historyId : '',
    pieces: parsed,
    members
  }
}

// Contenu d'un fichier déchiffré, mis à la version actuelle ; null s'il est
// illisible ou d'une version inconnue (plus récente, par exemple).
export function parseCacheFile(data: unknown, accountId: string): CacheFile | null {
  if (typeof data !== 'object' || data === null) return null
  const { version, folders, threads } = data as Record<string, unknown>
  if ((version !== 1 && version !== CACHE_VERSION) || !Array.isArray(threads)) return null
  if (!Array.isArray(folders)) return null
  return {
    folders: folders.filter(isString),
    threads: threads.flatMap((item: unknown) => parseThread(item, accountId, version) ?? [])
  }
}
