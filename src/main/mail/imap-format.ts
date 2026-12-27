// Plume Mail, comptes IMAP (PLU-73) : ce qui traduit IMAP dans la langue de
// Plume Mail, en fonctions pures, sans Electron. src/main/mail/imap.ts s'en
// sert, et src/main/mail/imap-format.test.ts les teste.
//
// Plume Mail a été écrit pour Gmail : fils, libellés (INBOX, UNREAD…) et
// recherche à la façon de Gmail. IMAP n'a ni fils ni libellés : chaque
// message gardé dans l'index local du compte (IndexedMessage : ses en-têtes,
// son extrait, ses drapeaux et ses dossiers) est présenté comme un message de
// Gmail (asGmailMessage), et les fils sont reconstruits à partir de
// Message-ID, In-Reply-To et References (threadIndex, algorithme de Jamie
// Zawinski : https://www.jwz.org/doc/threading.html).
//
// Identifiants : un hachage stable, en hexadécimal (16 caractères), accepté
// par les motifs de src/shared/mail.ts : celui d'un message vient de son
// Message-ID (le même dans la boîte de réception et dans Envoyés), celui d'un
// fil du Message-ID de sa racine.

import { createHash } from 'node:crypto'
import type { SearchObject } from 'imapflow'
import { messageIdsOf, normalizeSubject } from '../../shared/mail-list.ts'
import type { GmailMessage } from './gmail'

// Rôle d'un dossier du compte (attributs RFC 6154, ou nom courant).
export type BoxRole = 'inbox' | 'sent' | 'archive' | 'trash' | 'junk' | 'drafts'

export const BOX_ROLES: readonly BoxRole[] = ['inbox', 'sent', 'archive', 'trash', 'junk', 'drafts']

// Dossier de l'index : une boîte de rôle connu, ou un dossier de
// l'utilisateur (PLU-89), désigné par « # » suivi de son chemin : c'est aussi
// son identifiant de dossier et son libellé (src/shared/mail-folders.ts).
export type FolderBox = `#${string}`
export type BoxKey = BoxRole | FolderBox

export const isFolderBox = (box: string): box is FolderBox => box.startsWith('#') && box.length > 1

export const isBoxKey = (value: unknown): value is BoxKey =>
  typeof value === 'string' && (BOX_ROLES.includes(value as BoxRole) || isFolderBox(value))

// Où se trouve un message : son dossier et son UID ; à la corbeille, le
// dossier d'où il vient (pour l'en sortir).
export interface Place {
  box: BoxKey
  uid: number
  from?: BoxKey
}

// Message gardé dans l'index local d'un compte.
export interface IndexedMessage {
  id: string
  // Clé du message pour les fils : son Message-ID (en minuscules, sans < >),
  // ou son emplacement s'il n'en a pas.
  key: string
  messageId: string
  inReplyTo: string
  references: string
  subject: string
  from: string
  to: string
  cc: string
  replyTo: string
  date: number
  snippet: string
  listUnsubscribe: boolean
  // En-tête Auto-Submitted (PLU-136), vide s'il n'y en a pas ; null : message
  // indexé avant que Plume ne le lise.
  autoSubmitted: string | null
  authenticationResults: string[]
  seen: boolean
  flagged: boolean
  draft: boolean
  places: Place[]
}

// Hachage court et stable (16 caractères hexadécimaux).
export const shortHash = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 16)

// Clé d'un message : son Message-ID, ou son emplacement (dossier, UIDVALIDITY, UID).
export function messageKey(messageIdHeader: string, fallback: string): string {
  return messageIdsOf(messageIdHeader)[0] ?? `uid:${fallback}`
}

export const messageLocalId = (key: string): string => shortHash(`message:${key}`)

// « Re: » (et ses équivalents) en tête d'objet : une réponse.
const REPLY = /^\s*(?:re|aw|sv|antw|r[ée]f)\s*(?:\[\d+\]|\(\d+\))?\s*:/i

// Fils des messages : l'identifiant du fil de chaque message (par son
// identifiant local).
//
// 1. Chaque message rejoint son parent, le dernier de ses References (ou son
//    In-Reply-To), et la chaîne des References est reliée de proche en
//    proche, sans jamais créer de boucle. Un message cité mais absent est
//    une place vide qui relie quand même ses réponses.
// 2. La racine de chaque arbre donne l'identifiant du fil.
// 3. Une réponse (« Re: ») restée seule, sans References ni In-Reply-To,
//    rejoint le fil du même objet qui n'est pas une réponse.
export function threadIndex(messages: readonly IndexedMessage[]): Map<string, string> {
  const parent = new Map<string, string>()
  const rootOf = (key: string): string => {
    let current = key
    const seen = new Set<string>()
    for (let next = parent.get(current); next !== undefined; next = parent.get(current)) {
      if (seen.has(next)) break
      seen.add(current)
      current = next
    }
    return current
  }
  // Relie child à parentKey, sauf si cela crée une boucle ou si child a déjà
  // un parent (le premier lien trouvé reste, comme le veut JWZ pour les
  // References ; celui du message lui-même est posé en dernier et l'emporte).
  const link = (child: string, parentKey: string, force: boolean): void => {
    if (child === parentKey) return
    if (!force && parent.has(child)) return
    if (rootOf(parentKey) === child) return
    // Remonte de parentKey : child ne doit pas en être un ancêtre.
    let current: string | undefined = parentKey
    const seen = new Set<string>()
    while (current !== undefined && !seen.has(current)) {
      if (current === child) return
      seen.add(current)
      current = parent.get(current)
    }
    parent.set(child, parentKey)
  }
  const byDate = [...messages].sort((a, b) => a.date - b.date)
  for (const message of byDate) {
    const references = messageIdsOf(message.references).filter((id) => id !== message.key)
    const replyTo = messageIdsOf(message.inReplyTo).filter((id) => id !== message.key)
    const chain = [...references]
    const direct = replyTo[0]
    if (direct !== undefined && chain.at(-1) !== direct) chain.push(direct)
    for (let index = 1; index < chain.length; index++) {
      link(chain[index] as string, chain[index - 1] as string, false)
    }
    const last = chain.at(-1)
    if (last !== undefined) link(message.key, last, true)
  }
  // Objets des racines qui ne sont pas des réponses, pour y rattacher les
  // réponses orphelines.
  const rootSubjects = new Map<string, string>()
  for (const message of byDate) {
    const root = rootOf(message.key)
    if (root !== message.key || REPLY.test(message.subject)) continue
    const subject = normalizeSubject(message.subject)
    if (subject !== '' && !rootSubjects.has(subject)) rootSubjects.set(subject, root)
  }
  const result = new Map<string, string>()
  for (const message of messages) {
    let root = rootOf(message.key)
    const isOrphanReply =
      root === message.key &&
      messageIdsOf(message.references).length === 0 &&
      messageIdsOf(message.inReplyTo).length === 0 &&
      REPLY.test(message.subject)
    if (isOrphanReply) {
      const other = rootSubjects.get(normalizeSubject(message.subject))
      if (other !== undefined && other !== root) root = other
    }
    result.set(message.id, shortHash(`thread:${root}`))
  }
  return result
}

// Libellés de Gmail d'un message : ses dossiers (INBOX, SENT, TRASH, SPAM),
// brouillon, non lu, suivi. Un message seulement dans Archive (ou un dossier
// à soi) n'a aucun de ceux-là : il est archivé ; un dossier à soi (PLU-89)
// ajoute son propre libellé. À la corbeille seulement si tous ses
// emplacements y sont.
export function messageLabels(message: IndexedMessage): string[] {
  const boxes = new Set<BoxKey>(message.places.map(({ box }) => box))
  const labels: string[] = [...boxes].filter(isFolderBox)
  if (boxes.has('inbox')) labels.push('INBOX')
  if (boxes.has('sent')) labels.push('SENT')
  if (boxes.size > 0 && [...boxes].every((box) => box === 'trash')) labels.push('TRASH')
  if (boxes.has('junk')) labels.push('SPAM')
  if (message.draft || boxes.has('drafts')) labels.push('DRAFT')
  if (!message.seen) labels.push('UNREAD')
  if (message.flagged) labels.push('STARRED')
  return labels
}

// Un message de l'index présenté comme un message de Gmail (format
// metadata) : identifiants, libellés, extrait, heure et en-têtes. labelIds : ses
// libellés, avec celui de sa boîte (PLU-136) si l'on en a besoin.
export function asGmailMessage(
  message: IndexedMessage,
  threadId: string,
  labelIds: string[] = messageLabels(message)
): GmailMessage {
  const headers = [
    { name: 'From', value: message.from },
    { name: 'To', value: message.to },
    { name: 'Cc', value: message.cc },
    { name: 'Reply-To', value: message.replyTo },
    { name: 'Subject', value: message.subject },
    { name: 'Message-ID', value: message.messageId },
    { name: 'In-Reply-To', value: message.inReplyTo },
    { name: 'References', value: message.references },
    { name: 'List-Unsubscribe', value: message.listUnsubscribe ? 'oui' : '' },
    ...message.authenticationResults.map((value) => ({ name: 'Authentication-Results', value }))
  ].filter(({ value }) => value !== '')
  return {
    id: message.id,
    threadId,
    labelIds,
    snippet: message.snippet,
    internalDate: String(message.date),
    payload: { headers }
  }
}

// ----- Recherche -----

// Une recherche écrite à la façon de Gmail (celles de la page et celles de
// Plume Mail : rfc822msgid:, subject:"…", {to:x cc:x bcc:x}, from:…)
// traduite en SEARCH IMAP. Toute autre syntaxe de Gmail (in:, label:…) est
// laissée de côté ; le reste est cherché comme du texte. email : l'adresse
// du compte (« me »). null : rien à chercher.
export function imapSearch(search: string, email: string): SearchObject | null {
  const text = search.trim()
  if (text === '') return null
  const messageId = /^rfc822msgid:(\S+)$/i.exec(text)?.[1]
  if (messageId !== undefined) {
    return { header: { 'Message-ID': `<${messageId.replace(/^<|>$/g, '')}>` } }
  }
  const terms = text.match(/\{[^}]*\}|[^\s:]+:"[^"]*"|"[^"]*"|\S+/g) ?? []
  const conditions: SearchObject[] = []
  const words: string[] = []
  const own = (value: string): string => (value.toLowerCase() === 'me' ? email : value)
  const condition = (term: string): SearchObject | null => {
    const match = /^([a-z_]+):(.*)$/i.exec(term)
    if (!match) {
      words.push(term.replace(/^"|"$/g, ''))
      return null
    }
    const name = (match[1] ?? '').toLowerCase()
    const value = (match[2] ?? '').replace(/^"|"$/g, '')
    if (value === '') return null
    switch (name) {
      case 'from':
        return { from: own(value) }
      case 'to':
        return { to: own(value) }
      case 'cc':
        return { cc: own(value) }
      case 'bcc':
        return { bcc: own(value) }
      case 'subject':
        return { subject: value }
      case 'is':
        if (value === 'unread') return { seen: false }
        if (value === 'read') return { seen: true }
        if (value === 'starred') return { flagged: true }
        return null
      case 'has':
      case 'in':
      case 'label':
      case 'category':
      case 'newer_than':
      case 'older_than':
      case 'after':
      case 'before':
        return null
      default:
        words.push(term)
        return null
    }
  }
  for (const term of terms) {
    if (term.startsWith('{') && term.endsWith('}')) {
      const options = term
        .slice(1, -1)
        .trim()
        .split(/\s+/)
        .map((option) => {
          const before = words.length
          const result = condition(option)
          // Un mot libre dans { } : cherché dans le texte.
          if (result === null && words.length > before) return { text: words.pop() ?? '' }
          return result
        })
        .filter((option) => option !== null)
      if (options.length === 1 && options[0]) conditions.push(options[0])
      else if (options.length > 1) conditions.push({ or: options })
      continue
    }
    const result = condition(term)
    if (result) conditions.push(result)
  }
  const free = words.join(' ').trim()
  if (free !== '') conditions.push({ text: free })
  if (conditions.length === 0) return null
  // Les conditions s'ajoutent (ET). Une seconde condition du même nom
  // (deux from:) passe par NOT NOT ; au-delà, elle est laissée de côté.
  return conditions.reduce<SearchObject>((all, item) => {
    const clash = Object.keys(item).some((key) => key in all)
    if (!clash) return { ...all, ...item }
    return 'not' in all ? all : { ...all, not: { not: item } }
  }, {})
}
