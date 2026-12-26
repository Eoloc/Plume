// Mise en forme dans une ligne de note (PLU-131) : gras, italique et liens du
// Markdown, lus en morceaux de texte (parseInline) et réécrits (serializeInline).
// Ce que Plume ne met pas en forme (code, image, balise HTML, lien interne…)
// reste un morceau « tel quel », montré et réécrit à l'identique. Sans DOM ni
// Node : partagé par l'éditeur (src/renderer/notes-editor.ts), le main
// (extraits, recherche) et les tests.

export interface NoteRun {
  text: string
  isBold: boolean
  isItalic: boolean
  // Adresse d'un lien (http, https, mailto), null hors d'un lien.
  href: string | null
  // Écrit tel quel dans le fichier : `code`, image, balise.
  isVerbatim: boolean
}

type Marks = Pick<NoteRun, 'isBold' | 'isItalic' | 'href'>

const NO_MARKS: Marks = { isBold: false, isItalic: false, href: null }

const PUNCTUATION = /[!-/:-@[-`{-~]/
const WORD = /[\p{L}\p{N}]/u
const LINK_TARGET = /^\((?:<([^<>\n]*)>|([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*))\)/
const IMAGE = /^!\[[^\]\n]*\]\([^)\n]*\)/
const TAG = /^<(?:\/?[a-z][^<>\n]*|!--.*?--)>/i
const BARE_URL = /^https?:\/\/[^\s<>]+/i
// Ponctuation qui suit une adresse dans une phrase, sans en faire partie.
const URL_END = /[.,;:!?'"»…*_]+$/

// Adresse qu'un lien de note peut ouvrir.
export function isNoteLink(address: string): boolean {
  if (!/^(https?|mailto):/i.test(address)) return false
  try {
    return new URL(address).href !== ''
  } catch {
    return false
  }
}

export function plainRun(text: string): NoteRun {
  return { text, ...NO_MARKS, isVerbatim: false }
}

function sameMarks(a: NoteRun, b: NoteRun): boolean {
  return (
    a.isBold === b.isBold &&
    a.isItalic === b.isItalic &&
    a.href === b.href &&
    a.isVerbatim === b.isVerbatim
  )
}

// Réunit les morceaux voisins de même mise en forme, sans morceau vide.
export function mergeRuns(runs: readonly NoteRun[]): NoteRun[] {
  const merged: NoteRun[] = []
  for (const run of runs) {
    if (run.text === '') continue
    const last = merged.at(-1)
    if (last && !run.isVerbatim && sameMarks(last, run)) {
      merged[merged.length - 1] = { ...last, text: last.text + run.text }
    } else merged.push(run)
  }
  return merged
}

export function runsText(runs: readonly NoteRun[]): string {
  return runs.map(({ text }) => text).join('')
}

// Fin d'un `code` qui commence à `start`, -1 s'il n'est pas refermé.
function codeEnd(source: string, start: number): number {
  const ticks = /^`+/.exec(source.slice(start))?.[0] ?? ''
  for (let i = start + ticks.length; i < source.length; i++) {
    if (source[i] !== '`') continue
    const run = /^`+/.exec(source.slice(i))?.[0] ?? ''
    if (run.length === ticks.length) return i + run.length
    i += run.length - 1
  }
  return -1
}

// Fin (exclue) de ce qui se lit d'un bloc à cet endroit : un caractère
// protégé par « \ », un code. Sinon, le caractère suivant.
function skip(source: string, index: number): number {
  if (source[index] === '\\') return index + 2
  if (source[index] === '`') {
    const end = codeEnd(source, index)
    if (end !== -1) return end
  }
  return index + 1
}

// Crochet qui referme celui ouvert à `start`, -1 s'il n'y en a pas.
function closingBracket(source: string, start: number): number {
  let depth = 0
  for (let i = start; i < source.length; i = skip(source, i)) {
    if (source[i] === '[') depth++
    if (source[i] === ']' && --depth === 0) return i
  }
  return -1
}

function markLength(source: string, index: number): number {
  const mark = source[index]
  let end = index
  while (source[end] === mark) end++
  return end - index
}

const isSpace = (char: string | undefined): boolean => char === undefined || /\s/.test(char)
const isWord = (char: string | undefined): boolean => char !== undefined && WORD.test(char)

// Étoiles ou soulignés qui referment ceux ouverts juste avant `from`. Ceux
// ouverts entre-temps se referment d'abord : « **a *b*** ».
function closingMark(source: string, from: number, mark: string, length: number): number {
  const inner: number[] = []
  for (let i = from; i < source.length;) {
    if (source[i] !== mark) {
      i = skip(source, i)
      continue
    }
    const run = markLength(source, i)
    const isAny = mark === '*'
    let rest = run
    if (!isSpace(source[i - 1]) && (isAny || !isWord(source[i + run]))) {
      for (let last = inner.at(-1); last !== undefined && last <= rest; last = inner.at(-1)) {
        rest -= last
        inner.pop()
      }
      if (inner.length === 0 && rest === length) return i + run - rest
    }
    const isOpening = !isSpace(source[i + run]) && (isAny || !isWord(source[i - 1]))
    if (rest === run && isOpening) inner.push(run)
    i += run
  }
  return -1
}

// Adresse écrite telle quelle à cet endroit d'un texte, '' s'il n'y en a pas.
function bareUrl(source: string, index: number): string {
  if (!/h/i.test(source.charAt(index)) || isWord(source[index - 1])) return ''
  let url = BARE_URL.exec(source.slice(index))?.[0].replace(URL_END, '') ?? ''
  // Une parenthèse fermante sans ouvrante appartient à la phrase.
  while (url.endsWith(')') && url.split('(').length < url.split(')').length) {
    url = url.slice(0, -1).replace(URL_END, '')
  }
  return isNoteLink(url) ? url : ''
}

// Une adresse tapée dans un texte est un lien.
function linkUrls(runs: readonly NoteRun[]): NoteRun[] {
  return runs.flatMap((run) => {
    if (run.href !== null || run.isVerbatim) return [run]
    const parts: NoteRun[] = []
    let start = 0
    for (let i = 0; i < run.text.length; i++) {
      const url = bareUrl(run.text, i)
      if (url === '') continue
      parts.push({ ...run, text: run.text.slice(start, i) }, { ...run, text: url, href: url })
      start = i + url.length
      i = start - 1
    }
    return [...parts, { ...run, text: run.text.slice(start) }]
  })
}

function parse(source: string, marks: Marks): NoteRun[] {
  const runs: NoteRun[] = []
  let text = ''
  const flush = (): void => {
    if (text !== '') runs.push({ text, ...marks, isVerbatim: false })
    text = ''
  }
  const verbatim = (end: number): void => {
    flush()
    runs.push({ text: source.slice(i, end), ...marks, isVerbatim: true })
    i = end
  }
  let i = 0
  while (i < source.length) {
    const char = source.charAt(i)
    const rest = source.slice(i)
    if (char === '\\' && PUNCTUATION.test(source.charAt(i + 1))) {
      text += source.charAt(i + 1)
      i += 2
      continue
    }
    if (char === '`') {
      const end = codeEnd(source, i)
      if (end !== -1) {
        verbatim(end)
        continue
      }
      const ticks = markLength(source, i)
      text += source.slice(i, i + ticks)
      i += ticks
      continue
    }
    if (char === '!' || char === '<') {
      const found = (char === '!' ? IMAGE : TAG).exec(rest)
      if (found) {
        verbatim(i + found[0].length)
        continue
      }
    }
    if (char === '[' && marks.href === null) {
      const close = closingBracket(source, i)
      const target = close === -1 ? null : LINK_TARGET.exec(source.slice(close + 1))
      if (target) {
        const href = target[1] ?? target[2] ?? ''
        const end = close + 1 + target[0].length
        const label = source.slice(i + 1, close)
        if (!isNoteLink(href) || label === '') {
          verbatim(end)
          continue
        }
        flush()
        runs.push(...parse(label, { ...marks, href }))
        i = end
        continue
      }
    }
    if (marks.href === null) {
      const url = bareUrl(source, i)
      if (url !== '') {
        flush()
        runs.push({ text: url, ...marks, href: url, isVerbatim: false })
        i += url.length
        continue
      }
    }
    if (char === '*' || char === '_') {
      const length = markLength(source, i)
      const start = i + length
      const isOpening = !isSpace(source[start]) && (char === '*' || !isWord(source[i - 1]))
      const close = isOpening && length <= 3 ? closingMark(source, start, char, length) : -1
      if (close !== -1) {
        flush()
        runs.push(
          ...parse(source.slice(start, close), {
            ...marks,
            isBold: marks.isBold || length >= 2,
            isItalic: marks.isItalic || length !== 2
          })
        )
        i = close + length
        continue
      }
      text += source.slice(i, start)
      i = start
      continue
    }
    text += char
    i++
  }
  flush()
  return runs
}

export function parseInline(source: string): NoteRun[] {
  return mergeRuns(parse(source, NO_MARKS))
}

// Le gras et l'italique ne commencent ni ne finissent par une espace en
// Markdown : elle passe à côté, sans mise en forme.
function trimMarks(runs: readonly NoteRun[]): NoteRun[] {
  return mergeRuns(
    mergeRuns(runs).flatMap((run, index, all) => {
      if (run.isVerbatim || (!run.isBold && !run.isItalic)) return [run]
      const before = all[index - 1]
      const after = all[index + 1]
      const isInside = (other: NoteRun | undefined): boolean =>
        other !== undefined &&
        (!run.isBold || other.isBold) &&
        (!run.isItalic || other.isItalic) &&
        run.href === other.href
      const start = isInside(before) ? '' : (/^\s+/.exec(run.text)?.[0] ?? '')
      const middle = run.text.slice(start.length)
      const end = isInside(after) ? '' : (/\s+$/.exec(middle)?.[0] ?? '')
      const bare = { ...run, isBold: false, isItalic: false }
      return [
        { ...bare, text: start },
        { ...run, text: middle.slice(0, middle.length - end.length) },
        { ...bare, text: end }
      ]
    })
  )
}

const escapeText = (text: string): string => text.replace(/[\\`*_[\]<]/g, '\\$&')

// Gras et italique d'une suite de morceaux d'un même lien (ou hors d'un lien).
function writeMarks(
  runs: readonly NoteRun[],
  italic: string,
  write: (text: string) => string
): string {
  let output = ''
  let open: ('**' | 'italic')[] = []
  const sign = (mark: '**' | 'italic'): string => (mark === '**' ? '**' : italic)
  const keep = (wanted: (mark: '**' | 'italic') => boolean): void => {
    const first = open.findIndex((mark) => !wanted(mark))
    if (first === -1) return
    for (const mark of open.slice(first).reverse()) output += sign(mark)
    open = open.slice(0, first)
  }
  const has = (run: NoteRun, mark: '**' | 'italic'): boolean =>
    mark === '**' ? run.isBold : run.isItalic
  runs.forEach((run, index) => {
    keep((mark) => has(run, mark))
    // Celle qui dure le plus longtemps s'ouvre la première.
    const span = (mark: '**' | 'italic'): number => {
      const end = runs.findIndex((other, at) => at > index && !has(other, mark))
      return end === -1 ? runs.length : end
    }
    const marks = (['**', 'italic'] as const).toSorted((a, b) => span(b) - span(a))
    for (const mark of marks) {
      if (!has(run, mark) || open.includes(mark)) continue
      open.push(mark)
      output += sign(mark)
    }
    output += run.isVerbatim ? run.text : write(run.text)
  })
  keep(() => false)
  return output
}

function write(runs: readonly NoteRun[], italic: string, text: (value: string) => string): string {
  let output = ''
  for (let i = 0; i < runs.length;) {
    const href = runs[i]?.href ?? null
    let end = i + 1
    while (end < runs.length && (runs[end]?.href ?? null) === href) end++
    const group = runs.slice(i, end)
    if (href === null) output += writeMarks(group, italic, text)
    else if (runsText(group) === href) output += writeMarks(group, italic, (value) => value)
    else {
      const target = LINK_TARGET.exec(`(${href})`)?.[0] === `(${href})` ? href : `<${href}>`
      output += `[${writeMarks(group, italic, text)}](${target})`
    }
    i = end
  }
  return output
}

const isSame = (a: readonly NoteRun[], b: readonly NoteRun[]): boolean =>
  a.length === b.length &&
  a.every((run, index) => {
    const other = b[index]
    return other !== undefined && run.text === other.text && sameMarks(run, other)
  })

// Écrit le Markdown le plus simple qui se relit à l'identique : les signes du
// texte ne sont protégés (« \* ») que s'ils seraient pris pour une mise en
// forme. Si aucune écriture ne convient (gras collé au milieu d'un signe), le
// texte passe avant sa mise en forme.
export function serializeInline(runs: readonly NoteRun[]): string {
  const wanted = trimMarks(linkUrls(mergeRuns(runs)))
  const text = runsText(wanted)
  const candidates = [(value: string) => value, escapeText].flatMap((escape) =>
    ['*', '_'].map((italic) => write(wanted, italic, escape))
  )
  const read = candidates.map(parseInline)
  const exact = read.findIndex((found) => isSame(found, wanted))
  const close = exact === -1 ? read.findIndex((found) => runsText(found) === text) : exact
  return candidates[close] ?? escapeText(text)
}

// Vrai si le texte tapé contient une mise en forme pas encore appliquée :
// « **gras** » devient gras dès que le dernier signe est écrit.
export function hasTypedMarks(runs: readonly NoteRun[]): boolean {
  const typed = parseInline(write(runs, '*', (value) => value))
  return runsText(typed) !== runsText(runs)
}

// Texte tapé, sa mise en forme appliquée.
export function applyTypedMarks(runs: readonly NoteRun[]): NoteRun[] {
  return parseInline(write(runs, '*', (value) => value))
}

// Morceaux entre deux positions du texte affiché.
export function sliceRuns(runs: readonly NoteRun[], from: number, to = Infinity): NoteRun[] {
  let start = 0
  const kept: NoteRun[] = []
  for (const run of runs) {
    const end = start + run.text.length
    const text = run.text.slice(Math.max(0, from - start), Math.max(0, to - start))
    // Un morceau « tel quel » coupé n'est plus qu'un texte ordinaire.
    if (text !== '') kept.push({ ...run, text, isVerbatim: run.isVerbatim && text === run.text })
    start = end
  }
  return mergeRuns(kept)
}
