// Plume Mail : la liste des fils et les en-têtes des messages, en fonctions
// pures (sans Electron ni DOM), testées par npm test (src/main/mail/mail-list.test.ts).

// Sans import de valeur depuis ./mail : les tests chargent ce fichier
// directement dans Node.
import type { MailBox, MailThread, MailThreadAction } from './mail'

// Vrai si le fil a sa place dans la boîte : la boîte de réception ne garde
// que ses fils hors corbeille, la corbeille que les siens ; un dossier
// (PLU-89), ceux qui y sont encore, hors corbeille ; les autres boîtes tout ce
// qui n'est pas à la corbeille. Un fil lu reste dans « Non lus » jusqu'au
// prochain chargement, comme dans Gmail.
export function matchesFolder(thread: MailThread, folder: MailBox): boolean {
  if (typeof folder !== 'string') {
    return (
      thread.accountId === folder.accountId && thread.folders.includes(folder.id) && !thread.inTrash
    )
  }
  if (folder === 'trash') return thread.inTrash
  if (folder === 'inbox') return thread.inInbox && !thread.inTrash
  return !thread.inTrash
}

// Conversations non lues de la boîte de réception d'un compte (PLU-70), sans
// relire ses fils : total, le nombre de fils non lus selon Gmail ; listed,
// ceux dont on a reçu l'identifiant ; parmi eux, cached, les résumés de ceux
// déjà gardés en mémoire, réunis comme dans la liste (group), et missing, le
// nombre des autres, qui comptent chacun pour une conversation, comme les
// fils au-delà de listed.
export function unreadConversations(
  total: number,
  listed: number,
  cached: readonly MailThread[],
  missing: number,
  group: (threads: readonly MailThread[]) => MailThread[]
): number {
  const unread = cached.filter((thread) => thread.unread && matchesFolder(thread, 'inbox'))
  return group(unread).length + missing + Math.max(0, total - listed)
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

// Le fil tel qu'il sera une fois classé (PLU-89) : libellés ajoutés et
// retirés (Gmail ; INBOX parmi eux : remis dans la boîte de réception, ou
// archivé), ou déplacé dans un dossier (hors de la boîte de réception), remis
// dans la boîte de réception (move : 'inbox') ou archivé ('archive').
export function applyFiling(
  thread: MailThread,
  request: { add: readonly string[]; remove: readonly string[] } | { move: string }
): MailThread {
  if ('move' in request) {
    if (request.move === 'inbox') return { ...thread, folders: [], inInbox: true }
    if (request.move === 'archive') return { ...thread, folders: [], inInbox: false }
    return { ...thread, folders: [request.move], inInbox: false }
  }
  const isFolder = (id: string): boolean => id !== 'INBOX'
  const folders = thread.folders.filter((id) => !request.remove.includes(id))
  return {
    ...thread,
    folders: [...folders, ...request.add.filter((id) => isFolder(id) && !folders.includes(id))],
    inInbox: request.add.includes('INBOX')
      ? true
      : request.remove.includes('INBOX')
        ? false
        : thread.inInbox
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

// ----- Conversations (PLU-59) -----

// Fils Gmail réunis au plus dans une conversation.
export const MAX_CONVERSATION_THREADS = 50

// Au-delà de cet écart entre deux fils (fin du premier, début du second), ils
// ne se regroupent plus.
export const CONVERSATION_GAP_MS = 60 * 24 * 60 * 60 * 1000

// Préfixe de réponse ou de transfert, en tête d'objet : Re, Fwd, Fw, TR, Réf,
// AW, WG, RV, R, avec ou sans numéro (« Re[2]: », « Re(2): ») et espace
// avant les deux-points (« TR : »).
const REPLY_PREFIX = /^\s*(?:re|fwd?|tr|r[ée]f|aw|wg|rv|r)\s*(?:\[\d+\]|\(\d+\))?\s*:\s*/iu

// Préfixe de transfert seul, en tête d'objet : Fwd, Fw, TR, WG, RV.
const FORWARD_PREFIX = /^\s*(?:fwd?|tr|wg|rv)\s*(?:\[\d+\]|\(\d+\))?\s*:/iu

// Vrai si l'objet commence par un préfixe de réponse ou de transfert.
export function isReplySubject(subject: string): boolean {
  return REPLY_PREFIX.test(subject)
}

// Vrai si l'objet est celui d'un transfert (« Fwd: », « TR: »…), pas d'une
// réponse (« Re: Fwd: » est une réponse).
export function isForwardSubject(subject: string): boolean {
  return FORWARD_PREFIX.test(subject)
}

// Objet sans ses préfixes (même répétés : « Re: TR: Re: »), espaces réunis,
// en minuscules. Deux fils d'une même conversation ont le même.
export function normalizeSubject(subject: string): string {
  let rest = subject
  for (let stripped = rest.replace(REPLY_PREFIX, ''); stripped !== rest;) {
    rest = stripped
    stripped = rest.replace(REPLY_PREFIX, '')
  }
  return rest.replace(/\s+/g, ' ').trim().toLowerCase()
}

// Vrai si le fil later partage un correspondant (hors le compte) avec le fil
// earlier. Un transfert (« Fwd: », « TR: », ou un bloc « Message transféré »)
// doit avoir toutes ses personnes, hors celui qui transfère, dans earlier :
// transféré à d'autres personnes, c'est un autre échange (PLU-65, PLU-67).
function sharesCorrespondent(earlier: MailThread, later: MailThread): boolean {
  if (!later.isForward && !isForwardSubject(later.subject)) {
    return later.correspondents.some((address) => earlier.correspondents.includes(address))
  }
  const people = later.correspondents.filter((address) => address !== later.firstSender)
  return people.length > 0 && people.every((address) => earlier.correspondents.includes(address))
}

// Vrai si deux fils (de même objet normalisé) appartiennent à la même
// conversation : un correspondant commun (sharesCorrespondent), et le plus
// récent commence moins de CONVERSATION_GAP_MS après la fin de l'autre. Le
// plus récent doit aussi être une réponse ou un transfert (« Re: », « TR: »…) :
// deux mails « Facture » d'un même expéditeur, à un mois d'écart, restent
// deux lignes.
function belongTogether(a: MailThread, b: MailThread): boolean {
  const [earlier, later] = a.firstDate <= b.firstDate ? [a, b] : [b, a]
  return (
    isReplySubject(later.subject) &&
    later.firstDate - earlier.date <= CONVERSATION_GAP_MS &&
    sharesCorrespondent(earlier, later)
  )
}

// Vrai si le fil reply, dont le premier message cite un message du fil
// original (In-Reply-To, References), continue son échange (PLU-65), quels
// que soient leurs objets et l'écart entre eux : même compte, aucune lettre
// d'information, et un correspondant commun (sharesCorrespondent).
function continuesExchange(original: MailThread, reply: MailThread): boolean {
  if (original.accountId !== reply.accountId || original.isNewsletter || reply.isNewsletter) {
    return false
  }
  return sharesCorrespondent(original, reply)
}

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)]

// Identifiants de message d'un en-tête Message-ID, In-Reply-To ou References
// (« <a@x.fr> <b@y.fr> »), en minuscules et sans « < > ».
export function messageIdsOf(header: string): string[] {
  const bracketed = [...header.matchAll(/<([^<>\s]+)>/g)].map(([, id = '']) => id)
  const ids = bracketed.length > 0 ? bracketed : header.split(/\s+/)
  return unique(ids.map((id) => id.trim().toLowerCase()).filter((id) => id.includes('@')))
}

// Une ligne pour plusieurs fils : date, extrait et auteur (lastIsOwn) du
// dernier message, total des messages, non lue si l'un des fils l'est,
// correspondants réunis. Son identifiant est celui du fil le plus ancien ;
// son objet, celui du fil le plus récent (le nouvel objet après un
// changement, PLU-65), tel qu'écrit la première fois (« Projet » plutôt que
// « Re: Projet »).
function combine(threads: readonly MailThread[]): MailThread {
  const byDate = [...threads].sort((a, b) => b.date - a.date)
  const chronological = [...threads].sort((a, b) => a.firstDate - b.firstDate)
  const latest = byDate[0] as MailThread
  const oldest = chronological[0] as MailThread
  if (threads.length === 1) return latest
  const subject = normalizeSubject(latest.subject)
  return {
    ...latest,
    id: oldest.id,
    threadIds: unique(byDate.flatMap(({ threadIds }) => threadIds)),
    subject:
      chronological.find((thread) => normalizeSubject(thread.subject) === subject)?.subject ??
      latest.subject,
    senders: unique(chronological.flatMap(({ senders }) => senders)),
    firstDate: oldest.firstDate,
    messageCount: threads.reduce((sum, { messageCount }) => sum + messageCount, 0),
    unread: threads.some(({ unread }) => unread),
    starred: threads.some(({ starred }) => starred),
    inInbox: threads.some(({ inInbox }) => inInbox),
    inTrash: threads.every(({ inTrash }) => inTrash),
    addresses: unique(byDate.flatMap(({ addresses }) => addresses)),
    correspondents: unique(threads.flatMap(({ correspondents }) => correspondents)),
    isNewsletter: false,
    messageIds: unique(chronological.flatMap(({ messageIds }) => messageIds)),
    citedIds: oldest.citedIds,
    firstSender: oldest.firstSender,
    isForward: oldest.isForward,
    forwardTo: oldest.forwardTo,
    folders: unique(threads.flatMap(({ folders }) => folders))
  }
}

// Réunit en conversations les fils Gmail d'un ou de plusieurs comptes (jamais
// deux comptes ensemble), du plus récent au plus ancien, de deux façons :
// - même objet (belongTogether) : une réponse sans en-têtes de réponse ;
// - en-têtes de réponse (PLU-65) : le premier message d'un fil cite un
//   message d'un autre fil (continuesExchange), même si l'objet a changé.
//   Une chaîne de changements (A, puis B, puis C) forme une seule conversation.
// Un objet vide ne se réunit que par les en-têtes ; une lettre d'information
// reste seule. Une conversation réunit au plus MAX_CONVERSATION_THREADS fils.
export function groupThreads(threads: readonly MailThread[]): MailThread[] {
  // Union de groupes : chaque fil part seul, deux groupes se réunissent dès
  // que deux de leurs fils vont ensemble.
  const group = threads.map((_thread, index) => index)
  const members = threads.map((thread) => [thread])
  const root = (index: number): number => {
    let current = index
    while (group[current] !== current) current = group[current] as number
    return current
  }
  const join = (i: number, j: number, together: () => boolean): void => {
    const [left, right] = [root(i), root(j)]
    const size = (members[left]?.length ?? 0) + (members[right]?.length ?? 0)
    if (left === right || size > MAX_CONVERSATION_THREADS || !together()) return
    group[right] = left
    members[left] = [...(members[left] ?? []), ...(members[right] ?? [])]
    members[right] = []
  }

  const buckets = new Map<string, number[]>()
  const byMessageId = new Map<string, number>()
  threads.forEach((thread, index) => {
    if (thread.isNewsletter) return
    for (const id of thread.messageIds) byMessageId.set(`${thread.accountId}/${id}`, index)
    const subject = normalizeSubject(thread.subject)
    if (subject === '') return
    const key = `${thread.accountId}/${subject}`
    buckets.set(key, [...(buckets.get(key) ?? []), index])
  })
  for (const bucket of buckets.values()) {
    bucket.forEach((i, position) => {
      for (const j of bucket.slice(position + 1)) {
        join(i, j, () => belongTogether(threads[i] as MailThread, threads[j] as MailThread))
      }
    })
  }
  threads.forEach((reply, j) => {
    for (const id of reply.citedIds) {
      const i = byMessageId.get(`${reply.accountId}/${id}`)
      if (i === undefined || i === j) continue
      join(i, j, () => continuesExchange(threads[i] as MailThread, reply))
    }
  })

  const conversations: MailThread[] = []
  for (const [index, items] of members.entries()) {
    if (root(index) === index && items.length > 0) conversations.push(combine(items))
  }
  return conversations.sort((a, b) => b.date - a.date)
}

// Objets d'une conversation (PLU-65), d'après ceux de ses messages, du plus
// ancien au plus récent : current, l'objet actuel ; previous, les précédents,
// du premier au dernier. Chacun tel qu'écrit la première fois ; « Re: »,
// « TR: » ou la casse ne font pas un nouvel objet (normalizeSubject).
export function subjectHistory(subjects: readonly string[]): {
  current: string
  previous: string[]
} {
  const written = new Map<string, string>()
  for (const subject of subjects) {
    const key = normalizeSubject(subject)
    if (!written.has(key)) written.set(key, subject.trim())
  }
  const last = normalizeSubject(subjects.at(-1) ?? '')
  return {
    current: written.get(last) ?? '',
    previous: [...written].filter(([key]) => key !== last).map(([, subject]) => subject)
  }
}

// ----- Par personne (PLU-64) -----

// Expéditeur d'une lettre d'information : la première adresse de ses
// expéditeurs qui n'est pas le compte ; vide s'il n'y en a pas.
function newsletterSender(thread: MailThread): string {
  for (const header of thread.addresses) {
    const email = emailAddress(header)
    if (thread.correspondents.includes(email)) return email
  }
  return ''
}

// Ce qui réunit les fils d'une même ligne « Par personne », sans le compte :
// l'ensemble de ses correspondants (« jean@x.fr,paul@y.fr », triés), ou son
// expéditeur pour une lettre d'information (« de:lettre@monde.fr ») ; vide
// pour un mail envoyé à soi-même (la ligne « Toi »).
export function peopleKey(thread: MailThread): string {
  const sender = thread.isNewsletter ? newsletterSender(thread) : ''
  if (sender !== '') return `de:${sender}`
  return [...new Set(thread.correspondents.map((email) => email.toLowerCase()))].sort().join(',')
}

// Adresse utilisable dans une recherche Gmail : sans espace, guillemet,
// parenthèse ni accolade, qui changeraient le sens de la recherche.
const isSearchableAddress = (email: string): boolean => /^[^\s"(){}]+@[^\s"(){}]+$/.test(email)

// Recherche Gmail qui retrouve les fils d'une ligne « Par personne » (ceux qui
// ne sont pas encore chargés) : chaque correspondant en expéditeur ou en
// destinataire, l'expéditeur d'une lettre d'information, ou les mails à
// soi-même. La recherche ratisse plus large : on garde ensuite les fils de
// même clé. null : une adresse ne se prête pas à la recherche.
export function peopleSearch(key: string): string | null {
  if (key === '') return 'from:me to:me'
  if (key.startsWith('de:')) {
    const sender = key.slice(3)
    return isSearchableAddress(sender) ? `from:${sender}` : null
  }
  const emails = key.split(',')
  if (!emails.every(isSearchableAddress)) return null
  return emails.map((email) => `{from:${email} to:${email} cc:${email}}`).join(' ')
}

// Réunit les fils d'un ou de plusieurs comptes (jamais deux comptes ensemble)
// par personnes, comme Messenger : une ligne par ensemble de correspondants
// (Jean seul et Jean avec Paul font deux lignes), par expéditeur pour les
// lettres d'information, et une ligne « Toi » pour les mails à soi-même. Ni
// délai ni objet : c'est la même personne. Une ligne réunit au plus
// MAX_CONVERSATION_THREADS fils ; les plus anciens au-delà en forment une autre.
// Son objet est celui du fil le plus récent.
export function groupByPeople(threads: readonly MailThread[]): MailThread[] {
  const buckets = new Map<string, MailThread[]>()
  for (const thread of threads) {
    const key = `${thread.accountId}/${peopleKey(thread)}`
    buckets.set(key, [...(buckets.get(key) ?? []), thread])
  }
  const rows: MailThread[] = []
  for (const bucket of buckets.values()) {
    const byDate = [...bucket].sort((a, b) => b.date - a.date)
    for (let start = 0; start < byDate.length; start += MAX_CONVERSATION_THREADS) {
      const items = byDate.slice(start, start + MAX_CONVERSATION_THREADS)
      const latest = items[0] as MailThread
      rows.push({
        ...combine(items),
        subject: latest.subject,
        isNewsletter: items.every(({ isNewsletter }) => isNewsletter)
      })
    }
  }
  return rows.sort((a, b) => b.date - a.date)
}

// ----- Ligne de la liste, façon messagerie (PLU-61) -----

// Une personne d'une conversation : son nom (ou son adresse s'il n'en a pas)
// et son adresse e-mail, en minuscules.
export interface MailPerson {
  name: string
  email: string
}

// Les personnes d'une conversation, sans le compte lui-même : ses
// expéditeurs, du premier au dernier, puis les destinataires du dernier
// message (dans « Envoyés », ce sont donc eux). Sans doublon ; un nom
// trouvé plus loin remplace une adresse seule.
export function threadPeople(thread: MailThread): MailPerson[] {
  const people = new Map<string, MailPerson>()
  for (const header of thread.addresses) {
    const email = emailAddress(header)
    if (!thread.correspondents.includes(email)) continue
    const name = displayName(header)
    const known = people.get(email)
    if (!known) people.set(email, { name, email })
    else if (known.name.toLowerCase() === email && !name.includes('@')) known.name = name
  }
  return [...people.values()]
}

// Prénom d'une personne dans une conversation à plusieurs (« Jean Dupont » :
// « Jean ») ; une adresse seule reste entière.
export function firstName(name: string): string {
  if (name.includes('@')) return name
  return name.trim().split(/\s+/)[0] ?? name
}

// Les personnes d'une ligne : « Jean », « Jean et Paul », puis « Jean, Paul
// et 2 autres ».
export function peopleLabel(names: readonly string[]): string {
  const [first = '', second = ''] = names
  if (names.length <= 1) return first
  if (names.length === 2) return `${first} et ${second}`
  const others = names.length - 2
  return `${first}, ${second} et ${String(others)} autre${others > 1 ? 's' : ''}`
}

// Nombre de couleurs d'avatar (--color-mail-avatar-<n>-bg et -text, tokens.css).
export const MAIL_AVATAR_COLORS = 8

// Couleur de l'avatar d'une adresse, de 0 à MAIL_AVATAR_COLORS - 1 : toujours
// la même pour une adresse (hachage FNV-1a), quel que soit le fil ou le compte.
export function avatarColor(email: string): number {
  let hash = 0x811c9dc5
  for (const char of email.trim().toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash % MAIL_AVATAR_COLORS
}

// Messages de plusieurs fils réunis, du plus ancien au plus récent, sans
// doublon : un message présent dans deux fils (même Message-ID) n'apparaît
// qu'une fois. messageIdOf : son Message-ID (vide s'il n'en a pas).
export function mergeMessages<T extends { id: string; date: number }>(
  messages: readonly T[],
  messageIdOf: (message: T) => string
): T[] {
  const seen = new Set<string>()
  return [...messages]
    .sort((a, b) => a.date - b.date)
    .filter((message) => {
      const key = messageIdOf(message).trim().toLowerCase() || `id:${message.id}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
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
