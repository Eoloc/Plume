// Plume Mail : le texte des bulles d'une conversation, en fonctions pures
// (sans Electron ni DOM), testées par npm test (src/main/mail/mail-text.test.ts).
//
// Une bulle ne montre que le nouveau texte d'un message : la page
// (src/renderer/mail-content.ts) lit son HTML (ou son texte brut) en lignes
// de texte mis en forme, retire ce que le HTML signale lui-même comme
// historique (div.gmail_quote…), puis newText() retire ce qui ne se reconnaît
// qu'au texte : lignes citées (« > »), « Le … a écrit : », en-tête « De : …
// Envoyé : … » d'Outlook, signature après « -- ».
//
// Ce fichier n'importe rien : Node le charge tel quel pour les tests.

// Morceau de texte d'une ligne, avec sa mise en forme simple. href : lien
// (http, https ou mailto seulement, voir safeHref).
export interface RichRun {
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  highlight: boolean
  href: string | null
}

// Élément de liste : puce (ordered faux) ou numéro, et niveau d'imbrication (0 : premier).
export interface ListMark {
  ordered: boolean
  number: number
  depth: number
}

// Une ligne de texte : ses morceaux ; list : la ligne est un élément de liste.
export interface RichLine {
  runs: RichRun[]
  list: ListMark | null
}

export function plainRun(text: string, href: string | null = null): RichRun {
  return {
    text,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    highlight: false,
    href
  }
}

export function lineText(line: RichLine): string {
  return line.runs.map(({ text }) => text).join('')
}

// Adresse d'un lien qu'on accepte d'ouvrir : http, https (dans un onglet de
// Plume) ou mailto (réponse, PLU-48). Toute autre (javascript:, data:, file:…)
// donne null.
export function safeHref(href: string): string | null {
  try {
    const url = new URL(href.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:'
      ? url.href
      : null
  } catch {
    return null
  }
}

// Adresses web d'un texte brut. La ponctuation qui suit une adresse (point
// final, virgule, parenthèse fermante sans ouvrante) n'en fait pas partie.
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"]+/gi

function trimUrl(url: string): string {
  let end = url.length
  while (end > 0) {
    const char = url.charAt(end - 1)
    if ('.,;:!?\'"»'.includes(char)) end--
    else if (char === ')' && !url.slice(0, end - 1).includes('(')) end--
    else break
  }
  return url.slice(0, end)
}

// Découpe un texte brut en morceaux, les adresses web devenant des liens.
export function linkify(text: string): RichRun[] {
  const runs: RichRun[] = []
  let last = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = trimUrl(match[0])
    const href = safeHref(url)
    if (!href) continue
    const start = match.index
    if (start > last) runs.push(plainRun(text.slice(last, start)))
    runs.push(plainRun(url, href))
    last = start + url.length
  }
  if (last < text.length || runs.length === 0) runs.push(plainRun(text.slice(last)))
  return runs
}

// Lignes d'un message en texte brut (text/plain), les adresses web en liens.
export function textLines(text: string): RichLine[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => ({ runs: linkify(line), list: null }))
}

// Début et fin de la ligne qui annonce l'historique cité : « Le jeu. 4 déc.
// 2026 à 10:12, Jean <jean@x.fr> a écrit : », « On Thu, Dec 4, 2026 at 10:12
// AM Jean <jean@x.fr> wrote: ». Gmail la coupe parfois sur deux ou trois lignes.
const ATTRIBUTION_START = /^(le|on|am|el|il|op)\s/i
const ATTRIBUTION_END = /(a\s+écrit|wrote|schrieb|escribió|ha\s+scritto|schreef)\s*:$/i
// Séparateurs d'Outlook et d'autres messageries avant le message cité.
const ORIGINAL_MESSAGE =
  /^-{2,}\s*(original message|message d['’]origine|ursprüngliche nachricht|mensaje original)\s*-{2,}$/i
const SEPARATOR_LINE = /^[_\-—=]{8,}$/
// En-tête du message cité d'Outlook : « De : … », puis « Envoyé : … » ou
// « Date : … » dans les lignes qui suivent.
const QUOTED_FROM = /^\*?(de|from|von|da)\s*:/i
const QUOTED_SENT = /^\*?(envoyé|sent|date|gesendet|inviato)\s*:/i
// Message transféré : son contenu est le message lui-même, il reste.
const FORWARDED = /(forwarded message|message transféré|weitergeleitete nachricht)/i
// Lignes à examiner après « De : » pour y trouver « Envoyé : ».
const QUOTED_HEADER_SPAN = 4
// Lignes jointes pour reconnaître une annonce coupée.
const ATTRIBUTION_SPAN = 3

const clean = (line: RichLine | undefined): string =>
  line ? lineText(line).replace(/\s+/g, ' ').trim() : ''

function isAttribution(lines: readonly RichLine[], index: number): boolean {
  const first = clean(lines[index])
  if (!ATTRIBUTION_START.test(first)) return false
  let joined = ''
  for (let offset = 0; offset < ATTRIBUTION_SPAN; offset++) {
    const text = clean(lines[index + offset])
    if (text === '' && offset > 0) break
    joined = joined === '' ? text : `${joined} ${text}`
    if (ATTRIBUTION_END.test(joined)) return true
  }
  return false
}

function isQuotedHeader(lines: readonly RichLine[], index: number): boolean {
  if (!QUOTED_FROM.test(clean(lines[index]))) return false
  // Bloc d'un message transféré : il fait partie du message.
  for (let back = index - 1; back >= Math.max(0, index - 2); back--) {
    if (FORWARDED.test(clean(lines[back]))) return false
  }
  for (let offset = 1; offset <= QUOTED_HEADER_SPAN; offset++) {
    if (QUOTED_SENT.test(clean(lines[index + offset]))) return true
  }
  return false
}

// Première ligne de l'historique cité ou de la signature : tout ce qui suit
// est retiré. lines.length s'il n'y en a pas.
function cutIndex(lines: readonly RichLine[]): number {
  for (let index = 0; index < lines.length; index++) {
    const text = clean(lines[index])
    // Signature : « -- » seul sur sa ligne (« -- » suivi d'une espace en texte brut).
    if (/^--\s*$/.test(lineText(lines[index] as RichLine))) return index
    if (ORIGINAL_MESSAGE.test(text) || isAttribution(lines, index)) return index
    if (isQuotedHeader(lines, index)) {
      // Le trait qu'Outlook met avant l'en-tête part avec lui.
      const previous = index > 0 && SEPARATOR_LINE.test(clean(lines[index - 1]))
      return previous ? index - 1 : index
    }
  }
  return lines.length
}

const isBlank = (line: RichLine): boolean => clean(line) === ''

// Nouveau texte d'un message : sans les lignes citées (« > »), sans
// l'historique annoncé par « Le … a écrit : » (ou l'en-tête d'Outlook) ni la
// signature après « -- ». Les lignes vides du début et de la fin sont
// retirées, et plusieurs lignes vides de suite n'en font qu'une.
export function newText<T extends RichLine>(lines: readonly T[]): T[] {
  const kept = lines.slice(0, cutIndex(lines)).filter((line) => !/^\s*>/.test(lineText(line)))
  const result: T[] = []
  for (const line of kept) {
    if (isBlank(line) && (result.length === 0 || isBlank(result.at(-1) as T))) continue
    result.push(line)
  }
  while (result.length > 0 && isBlank(result.at(-1) as T)) result.pop()
  return result
}

// Extrait d'un message pour la liste (PLU-61) : sa dernière phrase, sans
// l'historique cité que Gmail y laisse sur la même ligne (« Parfait. On Fri,
// Dec 4, 2026 at 08:33 PM Jean <jean@x.fr> wrote: … », « Le jeu. 4 déc. 2026
// à 10:12, Jean a écrit : … », « De : Jean Envoyé : … » d'Outlook). L'annonce
// commence au dernier « On » / « Le » avant « wrote: » / « a écrit : » suivi
// d'une année ou d'une heure. Gmail coupant l'extrait vers 200 caractères,
// une annonce tronquée en fin d'extrait (« … On Fri, Dec 0 ») part aussi.
const SNIPPET_ATTRIBUTION_END = /(a\s+écrit|wrote|schrieb|escribió|ha\s+scritto|schreef)\s*:/i
const SNIPPET_ATTRIBUTION_START = /(^|\s)(Le|On|Am|El|Il|Op)\s/g
const SNIPPET_DATE = /\d{4}|\d{1,2}[:h]\d{2}/
const SNIPPET_TRUNCATED_ATTRIBUTION =
  /[.!?…)]\s+(On\s(Mon|Tue|Wed|Thu|Fri|Sat|Sun),|Le\s(lun|mar|mer|jeu|ven|sam|dim)\.)[^]*$/u
// Longueur à partir de laquelle Gmail a sans doute coupé l'extrait.
const SNIPPET_TRUNCATED_LENGTH = 150
const SNIPPET_QUOTED_HEADER =
  /(^|\s)\*?(De|From|Von|Da)\s?:.{0,200}?\s\*?(Envoyé|Sent|Gesendet|Inviato)\s?:/
const SNIPPET_ORIGINAL =
  /(^|\s)-{2,}\s*(original message|message d['’]origine|ursprüngliche nachricht|mensaje original)/i

export function snippetText(snippet: string): string {
  const cuts = [SNIPPET_QUOTED_HEADER, SNIPPET_ORIGINAL].map(
    (pattern) => pattern.exec(snippet)?.index ?? snippet.length
  )
  const end = SNIPPET_ATTRIBUTION_END.exec(snippet)
  if (end) {
    const before = snippet.slice(0, end.index)
    let start = -1
    for (const match of before.matchAll(SNIPPET_ATTRIBUTION_START)) {
      if (SNIPPET_DATE.test(before.slice(match.index))) start = match.index
    }
    if (start >= 0) cuts.push(start)
  } else if (snippet.length >= SNIPPET_TRUNCATED_LENGTH) {
    const truncated = SNIPPET_TRUNCATED_ATTRIBUTION.exec(snippet)
    if (truncated) cuts.push(truncated.index + 1)
  }
  const kept = snippet.slice(0, Math.min(...cuts)).trim()
  return kept === '' ? snippet.trim() : kept
}

// Texte à insérer dans du HTML : &, <, >, " et ' deviennent des entités.
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Message sans HTML, affiché comme « vrai mail » : son texte échappé, retours
// à la ligne gardés, adresses web en liens.
export function textToHtml(text: string): string {
  const body = textLines(text)
    .map(({ runs }) =>
      runs
        .map(({ text: part, href }) =>
          href ? `<a href="${escapeHtml(href)}">${escapeHtml(part)}</a>` : escapeHtml(part)
        )
        .join('')
    )
    .join('\n')
  return (
    '<!doctype html><html><head><meta charset="utf-8"></head>' +
    `<body><div style="white-space: pre-wrap; font-family: system-ui, sans-serif">${body}</div></body></html>`
  )
}

// Image invisible qui sert à savoir si le message a été ouvert (pixel de
// suivi) : 1 × 1 ou presque, ou masquée par son style. Elle ne compte pas
// parmi les images d'un message.
export function isTrackingPixel(width: string, height: string, style: string): boolean {
  const tiny = (value: string): boolean => /^\s*[0-3](px)?\s*$/i.test(value)
  if (tiny(width) || tiny(height)) return true
  const css = style.toLowerCase().replace(/\s+/g, '')
  return (
    css.includes('display:none') ||
    css.includes('visibility:hidden') ||
    /(^|;)opacity:0(\.0+)?(;|$)/.test(css) ||
    /(^|;)(max-)?(width|height):[0-3](px)?(;|$|!)/.test(css)
  )
}

// « 1 image », « 3 images ».
export function countLabel(count: number, singular: string, plural: string): string {
  return `${String(count)} ${count > 1 ? plural : singular}`
}

// Initiales d'un expéditeur (« Jean Dupont » : « JD » ; « jean@x.fr » : « J »).
export function initials(name: string): string {
  const words = name
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter((word) => /\p{L}|\p{N}/u.test(word))
  const letters = words.map((word) => (/[\p{L}\p{N}]/u.exec(word)?.[0] ?? '').toUpperCase())
  if (letters.length === 0) return '?'
  return letters.length === 1 ? (letters[0] ?? '?') : `${letters[0] ?? ''}${letters.at(-1) ?? ''}`
}
