// Plume Mail : les dossiers de chaque compte (PLU-89), en fonctions pures
// (sans Electron ni DOM), testées par npm test (src/main/mail/mail-folders.test.ts).
//
// Un dossier, c'est ce que chaque service appelle à sa façon :
// - Gmail : un libellé créé par l'utilisateur (type user), « Factures/2026 »
//   rangé sous « Factures » (séparateur « / ») ; un fil peut en avoir plusieurs ;
// - IMAP : une boîte du serveur, hors boîte de réception et boîtes spéciales
//   (Envoyés, Corbeille…), hiérarchisée par le délimiteur du serveur (« . » ou
//   « / ») ; un message est dans un seul dossier ;
// - Outlook : un dossier de courrier (mailFolders, childFolders), hors dossiers
//   connus ; un message est dans un seul dossier.
//
// Identifiant d'un dossier : celui du libellé chez Gmail (« Label_12 »), celui
// du dossier chez Outlook (base64), « # » suivi du chemin pour IMAP. Côté main,
// il sert aussi de libellé (la langue de Gmail, src/main/mail/provider.ts) :
// le résumé d'un fil liste ceux de ses messages (MailThread.folders).

import { isMailAccountId, type MailAccountId } from './mail-accounts.ts'

// Dossier d'un compte, tel que la page le désigne (liste, classement).
export interface MailFolderRef {
  kind: 'folder'
  accountId: MailAccountId
  id: string
}

// Dossier d'un compte, tel que la navigation l'affiche. path : son chemin,
// du plus haut dossier jusqu'à lui (name, le dernier) ; color : la couleur du
// libellé chez Gmail (« #fb4c2f »), sinon null ; unread : conversations (Gmail)
// ou messages (IMAP, Outlook) non lus, null s'il n'a pas pu être lu.
export interface MailUserFolder extends MailFolderRef {
  name: string
  path: string[]
  color: string | null
  unread: number | null
}

// Dossiers d'un compte. labels : vrai pour Gmail (un fil peut avoir plusieurs
// libellés : on coche, on décoche), faux ailleurs (un dossier est un endroit :
// on déplace). error : la liste n'a pas pu être lue.
export interface MailAccountFolders {
  accountId: MailAccountId
  labels: boolean
  folders: MailUserFolder[]
  error: string | null
}

// Plus long nom de dossier accepté (un segment du chemin).
export const MAX_FOLDER_NAME_LENGTH = 200
// Plus long identifiant de dossier accepté (un chemin IMAP complet).
const MAX_FOLDER_ID_LENGTH = 1024
// Caractères de contrôle : jamais dans un nom ni un identifiant.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

export function isMailFolderId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_FOLDER_ID_LENGTH &&
    !CONTROL.test(value)
  )
}

export function isMailFolderRef(value: unknown): value is MailFolderRef {
  if (typeof value !== 'object' || value === null) return false
  const { kind, accountId, id } = value as Record<string, unknown>
  return kind === 'folder' && isMailAccountId(accountId) && isMailFolderId(id)
}

// Nom d'un nouveau dossier (ou d'un dossier renommé) : un seul niveau, sans
// « / » ni « \ » (ils créeraient des sous-dossiers chez Gmail et sur bien des
// serveurs IMAP), sans caractère de contrôle.
export function isMailFolderName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const name = value.trim()
  return (
    name !== '' &&
    name.length <= MAX_FOLDER_NAME_LENGTH &&
    !CONTROL.test(name) &&
    !/[/\\]/.test(name)
  )
}

// Vrai si deux dossiers sont le même.
export const sameFolder = (a: MailFolderRef, b: MailFolderRef): boolean =>
  a.accountId === b.accountId && a.id === b.id

// ----- Arborescence -----

// Un nœud de la navigation : un dossier, ou un groupe sans dossier (son parent
// n'existe pas, ou c'est une boîte IMAP qu'on ne peut pas ouvrir, \Noselect),
// qui réunit quand même ses sous-dossiers. key : son chemin, unique dans le compte.
export interface MailFolderNode {
  key: string
  name: string
  path: string[]
  folder: MailUserFolder | null
  children: MailFolderNode[]
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

// Clé d'un chemin : ses segments, séparés par un caractère qu'aucun nom ne contient.
export const folderPathKey = (path: readonly string[]): string => path.join('\u0000')

// Arborescence des dossiers d'un compte, triée par nom à chaque niveau.
export function folderTree(folders: readonly MailUserFolder[]): MailFolderNode[] {
  const roots: MailFolderNode[] = []
  const nodes = new Map<string, MailFolderNode>()
  const nodeOf = (path: readonly string[]): MailFolderNode => {
    const key = folderPathKey(path)
    let node = nodes.get(key)
    if (!node) {
      node = { key, name: path.at(-1) ?? '', path: [...path], folder: null, children: [] }
      nodes.set(key, node)
      const parent = path.length > 1 ? nodeOf(path.slice(0, -1)) : null
      ;(parent ? parent.children : roots).push(node)
    }
    return node
  }
  for (const folder of folders) {
    if (folder.path.length === 0) continue
    const node = nodeOf(folder.path)
    // Deux dossiers au même chemin (rare) : le premier garde la place.
    node.folder ??= folder
  }
  const sort = (list: MailFolderNode[]): MailFolderNode[] => {
    list.sort((a, b) => collator.compare(a.name, b.name))
    for (const node of list) sort(node.children)
    return list
  }
  return sort(roots)
}

// Dossiers d'une liste à plat, dans l'ordre de l'arborescence (le parent
// avant ses enfants), pour le sélecteur « Classer dans… ».
export function flatFolders(folders: readonly MailUserFolder[]): MailUserFolder[] {
  const walk = (nodes: readonly MailFolderNode[]): MailUserFolder[] =>
    nodes.flatMap((node) => [...(node.folder ? [node.folder] : []), ...walk(node.children)])
  return walk(folderTree(folders))
}

// Le dossier tel qu'on le nomme dans une phrase : son chemin, « Factures / 2026 ».
export const folderLabel = (folder: Pick<MailUserFolder, 'path' | 'name'>): string =>
  folder.path.length > 0 ? folder.path.join(' / ') : folder.name

// ----- Gmail -----

// Libellés de Gmail qui ne sont pas des dossiers : boîtes, états et catégories.
const GMAIL_SYSTEM_LABEL =
  /^(?:INBOX|SENT|TRASH|SPAM|DRAFT|UNREAD|STARRED|IMPORTANT|CHAT|CATEGORY_[A-Z_]+)$/

// Vrai pour un libellé qui désigne un dossier (libellé de l'utilisateur chez
// Gmail, dossier IMAP ou Outlook présenté comme un libellé).
export const isFolderLabel = (labelId: string): boolean =>
  labelId !== '' && !GMAIL_SYSTEM_LABEL.test(labelId)

// Libellé lu par labels.list.
export interface GmailLabelInfo {
  id: string
  name?: string
  type?: string
  color?: { backgroundColor?: string; textColor?: string }
}

// Couleur d'un libellé, si c'en est bien une (« #rrggbb ») : elle finit dans
// une propriété CSS.
const isHexColor = (value: string | undefined): value is string =>
  value !== undefined && /^#[0-9a-f]{6}$/i.test(value)

// Chemin d'un libellé Gmail : son nom découpé aux « / », sans segment vide.
export const gmailLabelPath = (name: string): string[] =>
  name
    .split('/')
    .map((part) => part.trim())
    .filter((part) => part !== '')

// Dossiers d'un compte Gmail : ses libellés à lui (type user), avec leur couleur.
export function gmailFolders(
  labels: readonly GmailLabelInfo[]
): { id: string; path: string[]; color: string | null }[] {
  return labels
    .filter((label) => label.type === 'user' && isFolderLabel(label.id))
    .map((label) => ({
      id: label.id,
      path: gmailLabelPath(label.name ?? ''),
      color: isHexColor(label.color?.backgroundColor) ? label.color.backgroundColor : null
    }))
    .filter(({ path }) => path.length > 0)
}

// ----- IMAP -----

// Boîte lue par LIST (les champs d'ImapFlow qui nous servent).
export interface ImapBoxInfo {
  path: string
  delimiter?: string | null
  flags?: ReadonlySet<string> | readonly string[]
  specialUse?: string
}

// Attributs d'une boîte spéciale (RFC 6154) : elle a déjà sa place dans Plume.
const IMAP_SPECIAL_USES = [
  '\\All',
  '\\Archive',
  '\\Drafts',
  '\\Flagged',
  '\\Junk',
  '\\Sent',
  '\\Trash'
]

// Identifiant d'un dossier IMAP : son chemin, précédé de « # » (jamais
// confondu avec un libellé de Gmail comme INBOX ou SENT).
export const imapFolderId = (path: string): string => `#${path}`

// Chemin d'un dossier IMAP d'après son identifiant ; null si ce n'en est pas un.
export const imapFolderPath = (id: string): string | null =>
  id.startsWith('#') && id.length > 1 ? id.slice(1) : null

// Chemin d'une boîte découpé au délimiteur du serveur. Sous la boîte de
// réception (« INBOX.Factures », serveurs Courier et autres), le préfixe INBOX
// est retiré : le dossier s'affiche à la racine, comme dans leurs webmails.
export function imapBoxPath(path: string, delimiter: string | null | undefined): string[] {
  const parts = delimiter ? path.split(delimiter) : [path]
  const segments = parts.filter((part) => part !== '')
  if (segments.length > 1 && segments[0]?.toUpperCase() === 'INBOX') segments.shift()
  return segments
}

// Dossiers d'un compte IMAP : ses boîtes, sans la boîte de réception, les
// boîtes spéciales (attributs RFC 6154, ou celles que Plume a reconnues par
// leur nom : known) ni celles qu'on ne peut pas ouvrir (\Noselect,
// \NonExistent). Une boîte qu'on ne peut pas ouvrir garde ses sous-dossiers :
// elle devient un groupe dans l'arborescence.
export function imapFolders(
  boxes: readonly ImapBoxInfo[],
  known: ReadonlySet<string>
): { id: string; path: string[]; boxPath: string }[] {
  return boxes
    .filter((box) => {
      const flags = [...(box.flags ?? [])].map((flag) => flag.toLowerCase())
      return (
        box.path.toUpperCase() !== 'INBOX' &&
        !known.has(box.path) &&
        !(box.specialUse !== undefined && IMAP_SPECIAL_USES.includes(box.specialUse)) &&
        !flags.includes('\\noselect') &&
        !flags.includes('\\nonexistent')
      )
    })
    .map((box) => ({
      id: imapFolderId(box.path),
      path: imapBoxPath(box.path, box.delimiter),
      boxPath: box.path
    }))
    .filter(({ path }) => path.length > 0)
}

// ----- Outlook -----

// Dossier lu par mailFolders et childFolders.
export interface GraphFolderInfo {
  id: string
  displayName?: string
  parentFolderId?: string
  unreadItemCount?: number
}

// Dossiers d'un compte Outlook, avec leur chemin (d'après leurs parents), sans
// les dossiers connus (boîte de réception, envoyés…) : un sous-dossier d'un
// dossier connu garde le nom de celui-ci en tête de son chemin.
export function outlookFolders(
  folders: readonly GraphFolderInfo[],
  known: ReadonlySet<string>
): { id: string; path: string[]; unread: number | null }[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const pathOf = (folder: GraphFolderInfo): string[] => {
    const path: string[] = []
    const seen = new Set<string>()
    for (
      let current: GraphFolderInfo | undefined = folder;
      current && !seen.has(current.id);
      current = byId.get(current.parentFolderId ?? '')
    ) {
      seen.add(current.id)
      path.unshift((current.displayName ?? '').trim())
    }
    return path.filter((part) => part !== '')
  }
  return folders
    .filter((folder) => !known.has(folder.id))
    .map((folder) => ({
      id: folder.id,
      path: pathOf(folder),
      unread: typeof folder.unreadItemCount === 'number' ? folder.unreadItemCount : null
    }))
    .filter(({ path }) => path.length > 0)
}
