// Plume Mail : ce qu'une bulle montre d'un message. Le HTML du message est lu
// par DOMParser, dans un document inerte (rien ne s'y exécute, rien ne s'y
// charge), puis parcouru nœud par nœud : seuls le texte et une mise en forme
// simple (gras, italique, souligné, barré, surligné, listes, liens) en sont
// tirés. La bulle est ensuite construite élément par élément, sans jamais
// insérer le HTML du message (ni innerHTML).
//
// Ce qui est cité (réponse précédente, signature) est retiré en deux temps :
// d'abord ce que la messagerie marque elle-même dans le HTML (div.gmail_quote
// de Gmail, divRplyFwdMsg d'Outlook, blockquote d'Apple Mail…), puis ce qui
// ne se reconnaît qu'au texte, par newText() (src/shared/mail-text.ts).

import type { MailMessage } from '../shared/mail'
import {
  isTrackingPixel,
  newText,
  safeHref,
  textLines,
  type ListMark,
  type RichLine,
  type RichRun
} from '../shared/mail-text'

// Ligne lue dans le HTML ; isRich : elle vient d'un tableau, d'un titre ou
// d'un texte en couleur, que la bulle ne sait pas montrer.
interface HtmlLine extends RichLine {
  isRich: boolean
}

// Ce que la conversation montre d'un message.
export interface MessageSummary {
  // Nouveau texte, sans l'historique cité ni la signature.
  lines: RichLine[]
  // Images du message (intégrées ou distantes), sans les pixels de suivi.
  images: number
  attachments: number
  // Vrai : le HTML a une mise en forme (gras, listes, tableaux, couleurs…)
  // que seul le vrai mail montre entièrement.
  isFormatted: boolean
}

const parser = new DOMParser()

// Document inerte : DOMParser n'exécute aucun script et ne charge rien. Un
// attribut on… dont l'événement se déclencherait quand même (image à
// l'adresse invalide) est refusé par la politique de la page
// (script-src 'self', mail.html).
export function parseMailHtml(html: string): Document {
  return parser.parseFromString(html, 'text/html')
}

// Historique cité marqué dans le HTML : l'élément et tout ce qui le suit
// sont retirés.
const QUOTE_STARTS = [
  '#appendonsend',
  '#divRplyFwdMsg',
  '#mail-editor-reference-message-container',
  'div.gmail_quote',
  '.gmail_quote_container',
  '.moz-cite-prefix',
  '.yahoo_quoted'
]
// Éléments retirés sur place : citation d'Apple Mail et de Thunderbird,
// signature de Gmail, et tout ce qui n'est pas du texte affiché.
const REMOVED = [
  'blockquote[type="cite"]',
  '.gmail_signature',
  '.gmail_signature_prefix',
  'head',
  'style',
  'script',
  'template',
  'title',
  'svg'
]
// Message transféré : son contenu est le message lui-même, il reste.
const FORWARDED = /^\s*-+\s*(forwarded message|message transféré)/i

// Retire node et tout ce qui le suit dans le document.
function cutFrom(node: Element, body: HTMLElement): void {
  // Le trait qu'Outlook met avant l'en-tête du message cité part avec lui.
  const previous = node.previousElementSibling
  if (previous?.tagName === 'HR') previous.remove()
  let current: Element = node
  let isStart = true
  while (current !== body && current.parentElement) {
    while (current.nextSibling) current.nextSibling.remove()
    const parent: HTMLElement = current.parentElement
    if (isStart) current.remove()
    isStart = false
    current = parent
  }
}

function removeQuotes(doc: Document): void {
  const { body } = doc
  for (const selector of REMOVED) {
    for (const element of doc.querySelectorAll(selector)) element.remove()
  }
  for (const selector of QUOTE_STARTS) {
    const start = body.querySelector(selector)
    if (start && !FORWARDED.test(start.textContent)) cutFrom(start, body)
  }
}

// Couleur d'un texte qui se remarque : ni noire, ni grise, ni blanche.
function isColored(color: string): boolean {
  const value = color.trim().toLowerCase()
  if (value === '' || /^(inherit|initial|currentcolor|windowtext|black|white)$/.test(value)) {
    return false
  }
  let rgb: number[] | null = null
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/.exec(value)?.[1]
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, (digit) => digit + digit) : hex
    rgb = [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16))
  }
  const fn = /^rgba?\(([^)]*)\)$/.exec(value)?.[1]
  if (fn)
    rgb = fn
      .split(/[\s,/]+/)
      .slice(0, 3)
      .map(Number)
  // Une couleur nommée (red, blue…) est une couleur.
  if (!rgb) return /^[a-z]+$/.test(value) && !/gr[ae]y/.test(value)
  // Gris (les trois composantes proches) : pas une couleur.
  return Math.max(...rgb) - Math.min(...rgb) > 48
}

// Fond surligné : une couleur de fond qui n'est ni transparente ni blanche.
function isHighlight(background: string): boolean {
  const value = background.trim().toLowerCase()
  return (
    value !== '' &&
    !/^(transparent|none|inherit|initial|white|#fff|#ffffff|rgba\(0,\s*0,\s*0,\s*0\))$/.test(
      value
    ) &&
    !/^rgb\(255,\s*255,\s*255\)$/.test(value)
  )
}

// Éléments qui commencent et finissent une ligne.
const BLOCKS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'CENTER',
  'DD',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'FORM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TD',
  'TH',
  'TR',
  'UL'
])

type Marks = Omit<RichRun, 'text'>

// Éléments de texte : leur couleur de fond est un surlignage. Celle d'un
// bloc (corps, tableau, encadré) n'est que la mise en page.
const INLINE_TAGS = new Set([
  'A',
  'B',
  'CODE',
  'DEL',
  'EM',
  'FONT',
  'I',
  'INS',
  'MARK',
  'S',
  'SMALL',
  'SPAN',
  'STRIKE',
  'STRONG',
  'SUB',
  'SUP',
  'U'
])

const NO_MARKS: Marks = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  highlight: false,
  href: null
}

// Parcours du HTML : les lignes de texte, avec leur mise en forme.
class LineReader {
  readonly lines: HtmlLine[] = []
  images = 0
  private runs: RichRun[] = []
  private isRich = false
  private list: ListMark | null = null
  // Listes ouvertes (la plus imbriquée à la fin), avec leur dernier numéro.
  private readonly lists: { ordered: boolean; count: number }[] = []

  read(node: Node, marks: Marks, isRich: boolean): void {
    if (node.nodeType === Node.TEXT_NODE) {
      this.text(node.textContent ?? '', marks, isRich)
      return
    }
    if (!(node instanceof Element)) return
    const tag = node.tagName
    const style = node.getAttribute('style') ?? ''
    // Texte masqué (aperçu caché des lettres d'information…) : ignoré.
    if (node.hasAttribute('hidden') || /display\s*:\s*none/i.test(style)) return
    if (tag === 'IMG') {
      this.image(node)
      return
    }
    if (tag === 'BR') {
      this.breakLine(true)
      return
    }
    const next = this.marksOf(node, marks)
    const rich =
      isRich ||
      /^H[1-6]$/.test(tag) ||
      (tag === 'TABLE' && node.querySelectorAll('td, th').length > 1) ||
      isColored(node.getAttribute('color') ?? '') ||
      isColored(this.styleValue(style, 'color'))
    const isBlock = BLOCKS.has(tag)
    if (isBlock) this.breakLine(false)
    if (tag === 'UL' || tag === 'OL') {
      const start = Number(node.getAttribute('start') ?? '1')
      this.lists.push({ ordered: tag === 'OL', count: Number.isFinite(start) ? start - 1 : 0 })
    }
    if (tag === 'LI') {
      const list = this.lists.at(-1) ?? { ordered: false, count: 0 }
      list.count++
      this.list = {
        ordered: list.ordered,
        number: list.count,
        depth: Math.max(0, this.lists.length - 1)
      }
    }
    for (const child of node.childNodes) this.read(child, next, rich)
    if (tag === 'UL' || tag === 'OL') this.lists.pop()
    if (isBlock) this.breakLine(false)
  }

  // Fin de la ligne en cours ; force : même vide (un <br> fait une ligne vide).
  breakLine(force: boolean): void {
    if (this.runs.length === 0 && !force) return
    // Les espaces de fin de ligne ne comptent pas.
    const last = this.runs.at(-1)
    if (last) last.text = last.text.replace(/[ \t]+$/, '')
    this.lines.push({
      runs: this.runs.filter(({ text }) => text !== ''),
      list: this.list,
      isRich: this.isRich
    })
    this.runs = []
    this.isRich = false
    this.list = null
  }

  private text(raw: string, marks: Marks, isRich: boolean): void {
    // Les blancs du HTML se réduisent à une espace (l'espace insécable reste).
    let text = raw.replace(/[ \t\n\r\f]+/g, ' ')
    if (this.runs.length === 0) text = text.replace(/^ /, '')
    if (text === '') return
    this.runs.push({ ...marks, text })
    if (isRich) this.isRich = true
  }

  private image(node: Element): void {
    const src = (node.getAttribute('src') ?? '').trim().toLowerCase()
    const isImage = src.startsWith('cid:') || /^(https?:)?\/\//.test(src)
    const isPixel = isTrackingPixel(
      node.getAttribute('width') ?? '',
      node.getAttribute('height') ?? '',
      node.getAttribute('style') ?? ''
    )
    if (isImage && !isPixel) this.images++
  }

  private styleValue(style: string, property: string): string {
    const pattern = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'i')
    return (
      pattern
        .exec(style)?.[1]
        ?.replace(/!important/i, '')
        .trim() ?? ''
    )
  }

  private marksOf(node: Element, marks: Marks): Marks {
    const tag = node.tagName
    const style = node.getAttribute('style') ?? ''
    const next = { ...marks }
    if (tag === 'B' || tag === 'STRONG' || tag === 'TH') next.bold = true
    if (tag === 'I' || tag === 'EM') next.italic = true
    if (tag === 'U' || tag === 'INS') next.underline = true
    if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') next.strike = true
    if (tag === 'MARK') next.highlight = true
    if (tag === 'A') next.href = safeHref(node.getAttribute('href') ?? '')
    const weight = this.styleValue(style, 'font-weight').toLowerCase()
    if (/^(bold|bolder|[6-9]00)$/.test(weight)) next.bold = true
    else if (/^(normal|lighter|[1-4]00)$/.test(weight)) next.bold = false
    const fontStyle = this.styleValue(style, 'font-style').toLowerCase()
    if (fontStyle === 'italic' || fontStyle === 'oblique') next.italic = true
    else if (fontStyle === 'normal') next.italic = false
    const decoration = `${this.styleValue(style, 'text-decoration')} ${this.styleValue(style, 'text-decoration-line')}`
    if (/underline/i.test(decoration)) next.underline = true
    if (/line-through/i.test(decoration)) next.strike = true
    const background =
      this.styleValue(style, 'background-color') || this.styleValue(style, 'background')
    if (INLINE_TAGS.has(tag) && isHighlight(background)) next.highlight = true
    return next
  }
}

function isFormattedLine(line: HtmlLine): boolean {
  return (
    line.isRich ||
    line.list !== null ||
    line.runs.some(
      ({ bold, italic, underline, strike, highlight }) =>
        bold || italic || underline || strike || highlight
    )
  )
}

// Ce que la bulle montre d'un message : le nouveau texte, tiré du HTML s'il y
// en a (pour garder sa mise en forme), sinon du texte brut.
export function summarize(message: MailMessage): MessageSummary {
  const attachments = message.parts.filter(({ isInline }) => !isInline).length
  if (message.html.trim() === '') {
    return { lines: newText(textLines(message.text)), images: 0, attachments, isFormatted: false }
  }
  const doc = parseMailHtml(message.html)
  removeQuotes(doc)
  const reader = new LineReader()
  reader.read(doc.body, NO_MARKS, false)
  reader.breakLine(false)
  const lines = newText(reader.lines)
  return {
    lines,
    images: reader.images,
    attachments,
    isFormatted: lines.some(isFormattedLine)
  }
}

// Morceau de texte d'une bulle, enveloppé dans un élément par mise en forme.
function runNode(run: RichRun): Node {
  let node: Node = document.createTextNode(run.text)
  const wrap = (tag: string): void => {
    const element = document.createElement(tag)
    element.append(node)
    node = element
  }
  if (run.highlight) wrap('mark')
  if (run.strike) wrap('s')
  if (run.underline) wrap('u')
  if (run.italic) wrap('em')
  if (run.bold) wrap('strong')
  if (run.href) {
    const link = document.createElement('a')
    link.href = run.href
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.title = run.href
    link.append(node)
    node = link
  }
  return node
}

// Texte d'une bulle : une ligne par élément ; un élément de liste porte sa
// puce ou son numéro, décalé selon son niveau.
export function renderLines(lines: readonly RichLine[]): DocumentFragment {
  const fragment = document.createDocumentFragment()
  for (const line of lines) {
    const row = document.createElement('div')
    row.className = 'mail-bubble__line'
    if (line.list) {
      row.classList.add('mail-bubble__line--list')
      row.style.setProperty('--mail-list-depth', String(line.list.depth))
      const marker = document.createElement('span')
      marker.className = 'mail-bubble__marker'
      marker.textContent = line.list.ordered ? `${String(line.list.number)}.` : '•'
      row.append(marker)
    }
    if (line.runs.every(({ text }) => text === '')) row.append(document.createElement('br'))
    for (const run of line.runs) row.append(runNode(run))
    fragment.append(row)
  }
  return fragment
}
