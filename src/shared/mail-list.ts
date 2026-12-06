// Plume Mail : la liste des fils et les en-têtes des messages, en fonctions
// pures (sans Electron ni DOM), testées par npm test (src/main/mail/mail-list.test.ts).

import type { MailFolder, MailThread, MailThreadAction } from './mail'

// Vrai si le fil a sa place dans la boîte : la boîte de réception ne garde
// que ses fils hors corbeille, la corbeille que les siens ; les autres boîtes
// tout ce qui n'est pas à la corbeille. Un fil lu reste dans « Non lus »
// jusqu'au prochain chargement, comme dans Gmail.
export function matchesFolder(thread: MailThread, folder: MailFolder): boolean {
  if (folder === 'trash') return thread.inTrash
  if (folder === 'inbox') return thread.inInbox && !thread.inTrash
  return !thread.inTrash
}

// Le fil tel qu'il sera une fois l'action faite chez Gmail (la page et le
// main l'appliquent tout de suite, sans attendre une relecture).
export function applyThreadAction(thread: MailThread, action: MailThreadAction): MailThread {
  switch (action) {
    case 'archive':
    case 'unarchive':
      return { ...thread, inInbox: action === 'unarchive' }
    // Sorti de la corbeille, un fil revient dans la boîte de réception
    // (« Déplacer vers la boîte de réception » de Gmail).
    case 'trash':
      return { ...thread, inTrash: true }
    case 'untrash':
      return { ...thread, inTrash: false, inInbox: true }
    case 'read':
    case 'unread':
      return { ...thread, unread: action === 'unread' }
    case 'star':
    case 'unstar':
      return { ...thread, starred: action === 'star' }
  }
}

// Fils d'un compte déjà chargés, et s'il en reste à charger.
export interface MailSource {
  threads: readonly MailThread[]
  hasMore: boolean
}

// Réunit les fils de plusieurs comptes, du plus récent au plus ancien. Un
// compte dont il reste des fils à charger peut encore en avoir de plus récents
// que les plus anciens déjà chargés des autres : la liste s'arrête donc à son
// fil chargé le plus ancien (le plus récent de ces limites), et le reste
// attend le chargement suivant. Sans cela, un fil d'un compte apparaîtrait
// au-dessus d'un fil plus récent d'un autre, chargé plus tard.
export function mergeThreads(sources: readonly MailSource[]): MailThread[] {
  let horizon = -Infinity
  for (const { threads, hasMore } of sources) {
    if (!hasMore || threads.length === 0) continue
    const oldest = Math.min(...threads.map(({ date }) => date))
    horizon = Math.max(horizon, oldest)
  }
  return sources
    .flatMap(({ threads }) => threads)
    .filter(({ date }) => date >= horizon)
    .sort((a, b) => b.date - a.date)
}

// Remplace les entités HTML d'un texte (&amp;, &#39;, &eacute;…) par leurs
// caractères, sans rien interpréter d'autre : Gmail renvoie ainsi l'extrait
// de chaque message.
export function decodeEntities(text: string): string {
  const named: Readonly<Record<string, string>> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00a0'
  }
  return text.replace(/&(#\d+|#x[\da-f]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase()
    const code = lower.startsWith('#x')
      ? parseInt(lower.slice(2), 16)
      : lower.startsWith('#')
        ? parseInt(lower.slice(1), 10)
        : null
    if (code === null) return named[lower] ?? match
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
  })
}

// Nom à afficher pour une adresse d'en-tête (« Jean Dupont <jean@x.fr> » :
// « Jean Dupont » ; « jean@x.fr » : « jean@x.fr »).
export function displayName(header: string): string {
  const match = /^\s*"?([^"<]*?)"?\s*<([^>]*)>\s*$/.exec(header)
  if (!match) return header.trim()
  const [, name = '', email = ''] = match
  return name.trim() || email.trim()
}

// Adresse e-mail d'un en-tête (« Jean <jean@x.fr> » : « jean@x.fr »), en minuscules.
export function emailAddress(header: string): string {
  const match = /<([^>]*)>/.exec(header)
  return (match?.[1] ?? header).trim().toLowerCase()
}

// Sépare une liste d'adresses (« A <a@x.fr>, "B, C" <b@x.fr> ») en tenant
// compte des virgules entre guillemets.
export function splitAddresses(header: string): string[] {
  const parts: string[] = []
  let current = ''
  let inQuotes = false
  for (const char of header) {
    if (char === '"') inQuotes = !inQuotes
    if (char === ',' && !inQuotes) {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map((part) => part.trim()).filter((part) => part !== '')
}
