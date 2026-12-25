// Le texte d'une note (PLU-131) : du Markdown ordinaire, découpé en blocs, un
// par ligne. Un bloc non modifié garde sa source exacte, et l'écart avec le
// bloc d'avant est gardé tel quel : relire puis réécrire une note ne change
// pas un octet, et ce que Plume ne sait pas afficher (tableau, code, image,
// HTML) traverse une modification faite ailleurs sans bouger. Sans DOM ni
// Node, testé par notes-markdown.test.ts.

import { parseInline, runsText } from './notes-inline.ts'

// p : texte ; h2 : titre ; li : liste ; c : case à cocher ; q : citation ;
// raw : montré tel quel, jamais modifié.
export type NoteBlockKind = 'p' | 'h2' | 'li' | 'c' | 'q' | 'raw'

export interface NoteBlock {
  readonly id: string
  readonly kind: NoteBlockKind
  // Texte du bloc, en Markdown (notes-inline.ts), sans la marque du début.
  readonly text: string
  readonly isDone: boolean
  // Marque du début de la ligne (« ## », « - », retrait compris), et ce qui
  // suit le texte (deux espaces : retour à la ligne forcé).
  readonly prefix: string
  readonly suffix: string
  // Lignes exactes du fichier ; null dès que le bloc a changé.
  readonly source: string | null
  // Ce qui le séparait du bloc d'avant dans le fichier ; valable tant que
  // c'est toujours ce bloc qui le précède.
  readonly gap: { readonly after: string; readonly text: string } | null
}

export interface NoteDocument {
  // Lignes vides avant le premier bloc, et tout ce qui suit le dernier.
  readonly head: string
  readonly tail: string
  // Fin de ligne du fichier : celle des lignes ajoutées.
  readonly eol: string
  readonly blocks: readonly NoteBlock[]
}

const NEW_PREFIXES: Readonly<Record<NoteBlockKind, string>> = {
  p: '',
  h2: '# ',
  li: '- ',
  c: '- ',
  q: '> ',
  raw: ''
}

const HEADING = /^( {0,3}#{1,6}(?:[ \t]+|$))(.*)$/
const CHECK = /^([ \t]*[-*+][ \t]+)\[([ xX])\](?:[ \t]+(.*))?$/
const ITEM = /^([ \t]*[-*+](?:[ \t]+|$))(.*)$/
const QUOTE = /^( {0,3}>[ \t]?)(.*)$/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$|^ {0,3}=+[ \t]*$/
const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/
const IMAGE = /^\s*!\[[^\]]*\]\([^)]*\)\s*$/
const HTML = /^ {0,3}<(?:\/?[a-z][\w-]*(?=[\s/>]|$)|!--)/i
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const INDENTED = /^(?: {4}| {0,3}\t)/

let lastId = 0

function nextId(): string {
  lastId += 1
  return `b${String(lastId)}`
}

export function newBlock(kind: NoteBlockKind, text = '', isDone = false): NoteBlock {
  const prefix = NEW_PREFIXES[kind]
  return { id: nextId(), kind, text, isDone, prefix, suffix: '', source: null, gap: null }
}

// Bloc modifié : sa source du fichier ne vaut plus. Un autre genre reprend une
// marque neuve.
export function editBlock(
  block: NoteBlock,
  changes: Partial<Pick<NoteBlock, 'kind' | 'text' | 'isDone'>>
): NoteBlock {
  const kind = changes.kind ?? block.kind
  const isSameKind = kind === block.kind
  return {
    ...block,
    ...changes,
    kind,
    isDone: kind === 'c' && (changes.isDone ?? block.isDone),
    prefix: isSameKind ? block.prefix : NEW_PREFIXES[kind],
    suffix: isSameKind ? block.suffix : '',
    source: null
  }
}

type Parsed = Pick<NoteBlock, 'kind' | 'text' | 'isDone' | 'prefix' | 'suffix'>

// Une ligne seule, hors code, tableau et HTML. isInList : elle suit une liste,
// où un retrait n'est pas du code.
function parseLine(line: string, isInList: boolean): Parsed {
  const block = (kind: NoteBlockKind, prefix: string, rest: string, isDone = false): Parsed => {
    const text = rest.trimEnd()
    return { kind, text, isDone, prefix, suffix: rest.slice(text.length) }
  }
  const raw = block('raw', '', line)
  if (RULE.test(line) || IMAGE.test(line)) return raw
  if (!isInList && INDENTED.test(line)) return raw
  const heading = HEADING.exec(line)
  if (heading) return block('h2', heading[1] ?? '', heading[2] ?? '')
  const check = CHECK.exec(line)
  if (check) return block('c', check[1] ?? '', check[3] ?? '', check[2] !== ' ')
  const item = ITEM.exec(line)
  if (item) return block('li', item[1] ?? '', item[2] ?? '')
  const quote = QUOTE.exec(line)
  if (quote) return block('q', quote[1] ?? '', quote[2] ?? '')
  const indent = /^\s*/.exec(line)?.[0] ?? ''
  return block('p', indent, line.slice(indent.length))
}

interface Line {
  text: string
  eol: string
}

function splitLines(body: string): Line[] {
  const lines: Line[] = []
  for (const [, text = '', eol = ''] of body.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
    if (text !== '' || eol !== '') lines.push({ text, eol })
  }
  return lines
}

// Nombre de lignes du bloc montré tel quel qui commence ici (code, tableau,
// HTML), 0 si la ligne se lit seule.
function rawLength(lines: readonly Line[], start: number, isInList: boolean): number {
  const at = (index: number): string => lines[index]?.text ?? ''
  const isBlank = (index: number): boolean => index >= lines.length || at(index).trim() === ''
  const first = at(start)
  const fence = FENCE.exec(first)?.[1]
  if (fence !== undefined) {
    const mark = fence.charAt(0)
    const isClosing = (line: string): boolean => {
      const text = line.trim()
      return text.length >= fence.length && text === mark.repeat(text.length)
    }
    for (let i = start + 1; i < lines.length; i++) if (isClosing(at(i))) return i - start + 1
    return lines.length - start
  }
  if (first.trimStart().startsWith('<!--')) {
    for (let i = start; i < lines.length; i++) if (at(i).includes('-->')) return i - start + 1
    return lines.length - start
  }
  const isTable =
    first.includes('|') && at(start + 1).includes('-') && TABLE_RULE.test(at(start + 1))
  const isCode = !isInList && INDENTED.test(first)
  if (!isTable && !isCode && !HTML.test(first)) return 0
  let end = start + 1
  while (!isBlank(end) && (!isCode || INDENTED.test(at(end)))) end++
  return end - start
}

const joinLines = (lines: readonly Line[]): string =>
  lines.map(({ text, eol }) => text + eol).join('')

export function parseNote(body: string): NoteDocument {
  const lines = splitLines(body)
  const blocks: NoteBlock[] = []
  let head = ''
  // Fin de la ligne du bloc d'avant, puis lignes vides qui la suivent.
  let space: string[] = []
  const add = (parsed: Parsed, source: string): void => {
    const previous = blocks.at(-1)
    const gap = previous ? { after: previous.id, text: space.join('') } : null
    if (!previous) head = space.join('')
    blocks.push({ id: nextId(), ...parsed, source, gap })
    space = []
  }
  // Deux blocs séparés par trois lignes vides ou plus : l'écart d'une ligne
  // vide de chaque côté d'un ou plusieurs paragraphes vides.
  const addEmpty = (): void => {
    if (blocks.length === 0) return
    while (space.length >= 4) {
      const rest = space.slice(2)
      space = space.slice(0, 2)
      add({ kind: 'p', text: '', isDone: false, prefix: '', suffix: '' }, '')
      space = rest
    }
  }

  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    if (!line) break
    if (line.text.trim() === '') {
      space.push(line.text + line.eol)
      i++
      continue
    }
    addEmpty()
    const previous = blocks.at(-1)
    const isInList =
      previous !== undefined &&
      (previous.kind === 'li' || previous.kind === 'c' || /^[ \t]/.test(previous.prefix))
    const length = Math.max(1, rawLength(lines, i, isInList))
    const taken = lines.slice(i, i + length)
    const last = taken.at(-1)
    const source = joinLines(taken).slice(0, last && last.eol !== '' ? -last.eol.length : undefined)
    const isRaw = rawLength(lines, i, isInList) > 0
    add(
      isRaw
        ? { kind: 'raw', text: source, isDone: false, prefix: '', suffix: '' }
        : parseLine(line.text, isInList),
      source
    )
    if (last && last.eol !== '') space.push(last.eol)
    i += length
  }
  const eol = lines.find((line) => line.eol !== '')?.eol ?? '\n'
  // Note vide : ce qu'on y écrira finira par une fin de ligne.
  if (blocks.length === 0) return { head: space.join(''), tail: eol, eol, blocks }
  return { head, tail: space.join(''), eol, blocks }
}

// Ligne d'un bloc dans le fichier. Un texte qui serait pris pour une marque
// (« # » au début d'un paragraphe, « --- » dans une liste) est protégé par « \ ».
function blockSource(block: NoteBlock): string {
  if (block.source !== null) return block.source
  const { kind, text, prefix, suffix } = block
  if (kind === 'raw') return text
  if (kind === 'p' && text === '') return ''
  const isSpaced = kind === 'p' || text === '' || /\s$/.test(prefix)
  const box = kind === 'c' ? `[${block.isDone ? 'x' : ' '}] ` : ''
  const start = `${prefix}${isSpaced ? '' : ' '}${box}`
  const line = `${start}${text}`
  const isRead = parseLine(line, true).kind === kind && !FENCE.test(line) && !HTML.test(line)
  return `${start}${isRead ? '' : '\\'}${text}${suffix}`
}

const isListed = ({ kind }: NoteBlock): boolean => kind === 'li' || kind === 'c'

function separator(previous: NoteBlock, block: NoteBlock, eol: string): string {
  if (block.gap?.after === previous.id) return block.gap.text
  const isTight =
    (isListed(previous) && isListed(block)) || (previous.kind === 'q' && block.kind === 'q')
  return isTight ? eol : eol + eol
}

export function isEmptyBlock({ kind, text }: NoteBlock): boolean {
  return kind === 'p' && text === ''
}

// Les paragraphes vides de la fin ne sont pas écrits : ce sont des lignes où
// l'on n'a encore rien écrit.
export function serializeNote({ head, tail, eol, blocks }: NoteDocument): string {
  let count = blocks.length
  while (count > 0 && isEmptyBlock(blocks[count - 1] as NoteBlock)) count--
  let output = head
  blocks.slice(0, count).forEach((block, index) => {
    const previous = blocks[index - 1]
    if (previous) output += separator(previous, block, eol)
    output += blockSource(block)
  })
  return count === 0 ? output : output + tail
}

// Texte affiché d'un bloc, sans signe de Markdown.
export function blockText({ kind, text }: NoteBlock): string {
  return kind === 'raw' ? text : runsText(parseInline(text))
}

// Longueur du début d'une note lu pour son extrait.
const EXCERPT_SOURCE_LENGTH = 2000
const EXCERPT_LENGTH = 140

// Premiers mots d'une note, pour la liste.
export function noteExcerpt(body: string): string {
  const { blocks } = parseNote(body.slice(0, EXCERPT_SOURCE_LENGTH))
  const first = blocks.find((block) => block.kind !== 'raw' && blockText(block).trim() !== '')
  return (first ? blockText(first) : '').slice(0, EXCERPT_LENGTH).trim()
}

// Texte où chercher : ce qu'on lit, sans les signes de Markdown.
export function noteText(body: string): string {
  return parseNote(body).blocks.map(blockText).join('\n')
}
