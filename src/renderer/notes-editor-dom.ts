// L'éditeur de Notes (PLU-131) : d'un bloc à son élément, et retour. Le texte
// est toujours posé comme du texte (Text), jamais comme du HTML ; un lien
// n'a pas de href, seul un clic l'ouvre (notes-editor.ts). Testé par
// notes-editor-dom.test.ts.

import {
  applyTypedMarks,
  mergeRuns,
  parseInline,
  plainRun,
  type NoteRun
} from '../shared/notes-inline.ts'
import type { NoteBlock } from '../shared/notes-markdown.ts'

const CHECK_PATH = 'M2.5 6.4l2.4 2.4 4.7-5.2'
const SVG_NS = 'http://www.w3.org/2000/svg'

// Éléments que l'éditeur ou le navigateur (Ctrl+B) peut mettre dans un texte.
const KNOWN_TAGS = new Set(['A', 'STRONG', 'B', 'EM', 'I', 'CODE', 'BR'])

function runNode(run: NoteRun): Node {
  let node: Node = document.createTextNode(run.text)
  const wrap = (tag: string): HTMLElement => {
    const element = document.createElement(tag)
    element.append(node)
    node = element
    return element
  }
  // Montré tel quel : code, image, balise. Ce n'est pas du texte à corriger.
  if (run.isVerbatim) {
    const code = wrap('code')
    code.className = 'note-verbatim'
    code.setAttribute('spellcheck', 'false')
  }
  if (run.isItalic) wrap('em')
  if (run.isBold) wrap('strong')
  if (run.href !== null) {
    const link = wrap('a')
    link.className = 'note-link'
    link.dataset['href'] = run.href
    link.title = run.href
    // Une adresse écrite telle quelle : la modifier modifie le lien.
    if (run.href === run.text) link.dataset['bare'] = ''
  }
  return node
}

export function renderRuns(target: HTMLElement, runs: readonly NoteRun[]): void {
  target.replaceChildren(...runs.map(runNode))
  // Une ligne vide garde sa hauteur, et la place du curseur.
  if (runs.length === 0) target.append(document.createElement('br'))
}

function textNodes(root: Node): Text[] {
  const found: Text[] = []
  const visit = (node: Node): void => {
    if (node.nodeType === 3) found.push(node as Text)
    else for (const child of node.childNodes) visit(child)
  }
  visit(root)
  return found
}

function readNode(node: Text, root: HTMLElement): NoteRun[] {
  const run = plainRun(node.data)
  let isCode = false
  for (let parent = node.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (parent.tagName === 'STRONG' || parent.tagName === 'B') run.isBold = true
    if (parent.tagName === 'EM' || parent.tagName === 'I') run.isItalic = true
    if (parent.tagName === 'CODE') isCode = true
    if (parent.tagName === 'A' && parent.dataset['bare'] === undefined) {
      run.href = parent.dataset['href'] ?? null
    }
  }
  if (!isCode) return [run]
  // Le code modifié est relu : il peut ne plus en être.
  return parseInline(node.data).map((part) => ({
    ...part,
    isBold: run.isBold || part.isBold,
    isItalic: run.isItalic || part.isItalic,
    href: run.href ?? part.href
  }))
}

// Ce qui est écrit dans l'élément.
export function readRuns(root: HTMLElement): NoteRun[] {
  return mergeRuns(textNodes(root).flatMap((node) => readNode(node, root)))
}

// Vrai si le navigateur y a laissé autre chose que ce que l'éditeur y met.
export function hasForeignNodes(root: HTMLElement): boolean {
  return [...root.querySelectorAll('*')].some(
    ({ tagName, attributes }) =>
      !KNOWN_TAGS.has(tagName) || [...attributes].some(({ name }) => name === 'style')
  )
}

export const sameRuns = (a: readonly NoteRun[], b: readonly NoteRun[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b)

// Signes qui finissent une mise en forme : « **gras** », « `code` ».
const CLOSING_MARKS = new Set(['*', '_', '`', ')', '>'])

// Mise en forme tapée en Markdown, une fois son dernier signe écrit ; null si
// rien ne change.
export function typedRuns(runs: readonly NoteRun[], typed: string | null): NoteRun[] | null {
  if (typed === null || !CLOSING_MARKS.has(typed.slice(-1))) return null
  const applied = applyTypedMarks(runs)
  return sameRuns(applied, runs) ? null : applied
}

// Position dans le texte affiché → nœud et position du DOM. Entre deux
// morceaux, à la fin du premier : ce qu'on tape prend sa mise en forme.
export function pointIn(root: HTMLElement, offset: number): [Node, number] {
  const nodes = textNodes(root).filter(({ data }) => data !== '')
  let left = offset
  for (const node of nodes) {
    if (left <= node.data.length) return [node, left]
    left -= node.data.length
  }
  const last = nodes.at(-1)
  return last ? [last, last.data.length] : [root, 0]
}

function createCheck(): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'note-check'
  button.contentEditable = 'false'
  button.setAttribute('role', 'checkbox')
  button.setAttribute('aria-label', 'Fait')
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 12 12')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG_NS, 'path')
  path.setAttribute('d', CHECK_PATH)
  svg.append(path)
  button.append(svg)
  return button
}

export interface BlockElement {
  root: HTMLElement
  text: HTMLElement
}

// Élément d'un bloc : <div data-id> avec son texte, et sa case à cocher.
export function createBlock(block: NoteBlock): BlockElement {
  const root = document.createElement('div')
  root.className = `note-block note-block--${block.kind}`
  root.dataset['id'] = block.id
  const text = document.createElement(block.kind === 'raw' ? 'pre' : 'div')
  text.className = 'note-block__text'
  if (block.kind === 'raw') {
    root.contentEditable = 'false'
    root.setAttribute('spellcheck', 'false')
  }
  if (block.kind === 'c') root.append(createCheck())
  // Le retrait d'une liste dans une autre : deux espaces, quatre ou une tabulation.
  const indent = /^\s*/.exec(block.prefix)?.[0].replaceAll('\t', '    ').length ?? 0
  if (indent > 0) root.style.setProperty('--niveau', String(Math.min(6, Math.ceil(indent / 4))))
  if (block.kind === 'h2') {
    root.setAttribute('role', 'heading')
    root.setAttribute('aria-level', '2')
  }
  root.append(text)
  const element = { root, text }
  updateBlock(element, block)
  return element
}

// Remet le texte et la case d'un bloc du même genre.
export function updateBlock({ root, text }: BlockElement, block: NoteBlock): void {
  if (block.kind === 'raw') text.textContent = block.text
  else renderRuns(text, parseInline(block.text))
  markBlock(root, block)
}

// Ce qui dépend du bloc sans toucher à son texte : case cochée, ligne vide.
export function markBlock(root: HTMLElement, block: NoteBlock): void {
  root.classList.toggle('is-done', block.isDone)
  root.classList.toggle('is-empty', block.kind !== 'raw' && block.text === '')
  root.querySelector('.note-check')?.setAttribute('aria-checked', String(block.isDone))
}
