// L'éditeur de Notes (PLU-131), sans DOM : ce que chaque geste (Entrée, Retour
// arrière, coller, mettre en gras…) fait aux blocs d'une note. Chaque
// fonction renvoie de nouveaux blocs et la sélection qui suit ; les blocs pas
// touchés sont les mêmes objets, et gardent leur source exacte. Le DOM est
// dans notes-editor.ts. Testé par notes-editor-model.test.ts.

import {
  isNoteLink,
  mergeRuns,
  parseInline,
  plainRun,
  runsText,
  serializeInline,
  sliceRuns,
  type NoteRun
} from '../shared/notes-inline.ts'
import {
  editBlock,
  newBlock,
  parseNote,
  serializeNote,
  type NoteBlock,
  type NoteBlockKind
} from '../shared/notes-markdown.ts'

// Place dans la note : rang du bloc, et position dans son texte affiché. Un
// bloc montré tel quel n'a que deux places : avant (0) et après (1).
export interface NotePoint {
  block: number
  offset: number
}

// from vient toujours avant to.
export interface NoteRange {
  from: NotePoint
  to: NotePoint
}

export interface NoteEdit {
  blocks: readonly NoteBlock[]
  range: NoteRange
}

export type NoteMark = 'isBold' | 'isItalic'

const RAW_LENGTH = 1

export const runsOf = (block: NoteBlock): NoteRun[] =>
  block.kind === 'raw' ? [] : parseInline(block.text)

export function lengthOf(block: NoteBlock | undefined): number {
  if (!block) return 0
  return block.kind === 'raw' ? RAW_LENGTH : runsText(runsOf(block)).length
}

export const caretAt = (block: number, offset: number): NoteRange => ({
  from: { block, offset },
  to: { block, offset }
})

export function isCollapsed({ from, to }: NoteRange): boolean {
  return from.block === to.block && from.offset === to.offset
}

const withRuns = (block: NoteBlock, runs: readonly NoteRun[]): NoteBlock => {
  const text = serializeInline(runs)
  return text === block.text ? block : editBlock(block, { text })
}

function replaced(
  blocks: readonly NoteBlock[],
  from: number,
  count: number,
  ...added: readonly NoteBlock[]
): NoteBlock[] {
  return blocks.toSpliced(from, count, ...added)
}

// Il reste toujours une ligne où écrire.
function filled(blocks: readonly NoteBlock[]): readonly NoteBlock[] {
  return blocks.length > 0 ? blocks : [newBlock('p')]
}

// Note telle que l'éditeur la montre : au moins une ligne, et une ligne vide
// après un dernier bloc tel quel (elle n'est pas écrite dans le fichier).
export function editable(blocks: readonly NoteBlock[]): readonly NoteBlock[] {
  return blocks.at(-1)?.kind === 'raw' ? [...blocks, newBlock('p')] : filled(blocks)
}

// Bloc suivant d'une liste : même marque, même retrait.
function nextInList(block: NoteBlock): NoteBlock {
  return { ...newBlock(block.kind), prefix: block.prefix }
}

export function deleteRange(blocks: readonly NoteBlock[], { from, to }: NoteRange): NoteEdit {
  const first = blocks[from.block]
  const last = blocks[to.block]
  if (!first || !last) return { blocks, range: caretAt(from.block, from.offset) }
  const before = first.kind === 'raw' ? [] : sliceRuns(runsOf(first), 0, from.offset)
  const after = last.kind === 'raw' ? [] : sliceRuns(runsOf(last), to.offset)
  const kept: NoteBlock[] = []
  let caret = { block: from.block, offset: from.offset }
  if (first.kind === 'raw' && from.offset > 0) kept.push(first)
  if (last.kind === 'raw' && to.offset === 0) {
    // Le dernier bloc n'est pas touché ; le premier garde son début.
    if (first.kind !== 'raw') kept.push(withRuns(first, before))
    if (first !== last) kept.push(last)
    else kept.splice(0, kept.length, first)
  } else if (first.kind !== 'raw') {
    kept.push(withRuns(first, [...before, ...after]))
  } else if (last.kind !== 'raw') {
    kept.push(withRuns(last, after))
    caret = { block: from.block + kept.length - 1, offset: 0 }
  } else if (kept.length === 0) {
    kept.push(newBlock('p'))
    caret = { block: from.block, offset: 0 }
  }
  return {
    blocks: filled(replaced(blocks, from.block, to.block - from.block + 1, ...kept)),
    range: caretAt(caret.block, caret.offset)
  }
}

function withoutSelection(edit: NoteEdit): NoteEdit {
  return isCollapsed(edit.range) ? edit : deleteRange(edit.blocks, edit.range)
}

// Mise en forme du texte autour d'une place : celle de ce qui la précède.
function marksAt(runs: readonly NoteRun[], offset: number): Pick<NoteRun, NoteMark> {
  const run = sliceRuns(runs, Math.max(0, offset - 1), Math.max(1, offset))[0]
  return { isBold: run?.isBold ?? false, isItalic: run?.isItalic ?? false }
}

export function insertRuns(edit: NoteEdit, added: readonly NoteRun[]): NoteEdit {
  const { blocks, range } = withoutSelection(edit)
  const { block: index, offset } = range.from
  const block = blocks[index]
  if (!block) return edit
  if (block.kind === 'raw') {
    // Avant ou après un bloc tel quel : sur une ligne à elle.
    const line = withRuns(newBlock('p'), added)
    const at = index + (offset === 0 ? 0 : 1)
    return { blocks: replaced(blocks, at, 0, line), range: caretAt(at, lengthOf(line)) }
  }
  const runs = runsOf(block)
  const next = withRuns(
    block,
    mergeRuns([...sliceRuns(runs, 0, offset), ...added, ...sliceRuns(runs, offset)])
  )
  return {
    blocks: replaced(blocks, index, 1, next),
    range: caretAt(index, Math.min(lengthOf(next), offset + runsText(added).length))
  }
}

// Texte tapé : il prend la mise en forme de ce qui le précède.
export function insertText(edit: NoteEdit, text: string): NoteEdit {
  const { block, offset } = edit.range.from
  const before = edit.blocks[block]
  const marks = before ? marksAt(runsOf(before), offset) : {}
  return insertRuns(edit, [{ ...plainRun(text), ...marks }])
}

// Mot remplacé par une correction : le nouveau garde sa mise en forme et son
// lien.
export function replaceWord(edit: NoteEdit, text: string): NoteEdit {
  const { from, to } = edit.range
  const block = edit.blocks[from.block]
  const [run] =
    block && from.block === to.block ? sliceRuns(runsOf(block), from.offset, to.offset) : []
  return run ? insertRuns(edit, [{ ...run, text }]) : insertText(edit, text)
}

// Entrée : une ligne de plus. Sur une ligne de liste vide, elle rend sa mise
// en forme ; après un titre ou une citation, on revient au texte.
export function splitBlock(edit: NoteEdit): NoteEdit {
  const { blocks, range } = withoutSelection(edit)
  const { block: index, offset } = range.from
  const block = blocks[index]
  if (!block) return edit
  if (block.kind === 'raw') {
    const at = index + (offset === 0 ? 0 : 1)
    return { blocks: replaced(blocks, at, 0, newBlock('p')), range: caretAt(at, 0) }
  }
  const runs = runsOf(block)
  if (runs.length === 0 && block.kind !== 'p') {
    return { blocks: setKind(blocks, index, 'p'), range: caretAt(index, 0) }
  }
  const isList = block.kind === 'li' || block.kind === 'c'
  const fresh = isList ? nextInList(block) : newBlock('p')
  if (offset === 0 && runs.length > 0) {
    return { blocks: replaced(blocks, index, 0, fresh), range: caretAt(index + 1, 0) }
  }
  const first = withRuns(block, sliceRuns(runs, 0, offset))
  const second = withRuns(fresh, sliceRuns(runs, offset))
  return { blocks: replaced(blocks, index, 1, first, second), range: caretAt(index + 1, 0) }
}

// Retour arrière au début d'une ligne : elle rend d'abord sa mise en forme,
// puis rejoint la ligne d'avant. Avant un bloc tel quel, elle le choisit : un
// second appui le retire.
export function mergeBackward(blocks: readonly NoteBlock[], index: number): NoteEdit {
  const block = blocks[index]
  const previous = blocks[index - 1]
  if (!block) return { blocks, range: caretAt(0, 0) }
  if (block.kind !== 'p' && block.kind !== 'raw') {
    return { blocks: setKind(blocks, index, 'p'), range: caretAt(index, 0) }
  }
  if (!previous) return { blocks, range: caretAt(index, 0) }
  if (previous.kind === 'raw' || block.kind === 'raw') {
    const target = previous.kind === 'raw' ? index - 1 : index
    return {
      blocks,
      range: { from: { block: target, offset: 0 }, to: { block: target, offset: RAW_LENGTH } }
    }
  }
  const end = lengthOf(previous)
  if (end === 0 && previous.kind === 'p') {
    return { blocks: replaced(blocks, index - 1, 1), range: caretAt(index - 1, 0) }
  }
  const joined = withRuns(previous, [...runsOf(previous), ...runsOf(block)])
  return { blocks: replaced(blocks, index - 1, 2, joined), range: caretAt(index - 1, end) }
}

// Suppr à la fin d'une ligne : la suivante la rejoint.
export function mergeForward(blocks: readonly NoteBlock[], index: number): NoteEdit {
  const block = blocks[index]
  const next = blocks[index + 1]
  const here = caretAt(index, lengthOf(block))
  if (!block || !next) return { blocks, range: here }
  if (block.kind === 'raw' || next.kind === 'raw') {
    const target = block.kind === 'raw' ? index : index + 1
    return {
      blocks,
      range: { from: { block: target, offset: 0 }, to: { block: target, offset: RAW_LENGTH } }
    }
  }
  if (block.kind === 'p' && lengthOf(block) === 0) {
    return { blocks: replaced(blocks, index, 1), range: caretAt(index, 0) }
  }
  const joined = withRuns(block, [...runsOf(block), ...runsOf(next)])
  return { blocks: replaced(blocks, index, 2, joined), range: here }
}

export function setKind(
  blocks: readonly NoteBlock[],
  index: number,
  kind: NoteBlockKind,
  isDone = false
): readonly NoteBlock[] {
  const block = blocks[index]
  if (!block || block.kind === 'raw') return blocks
  return replaced(blocks, index, 1, editBlock(block, { kind, isDone }))
}

export function toggleDone(blocks: readonly NoteBlock[], index: number): readonly NoteBlock[] {
  const block = blocks[index]
  if (block?.kind !== 'c') return blocks
  return replaced(blocks, index, 1, editBlock(block, { isDone: !block.isDone }))
}

// Marque tapée au début d'une ligne de texte : « # », « - », « [] », « > »,
// suivie d'une espace. null si ce n'en est pas une.
const TYPED_KINDS: readonly [RegExp, NoteBlockKind, boolean][] = [
  [/^#{1,6} /, 'h2', false],
  [/^(?:- )?\[ ?\] /, 'c', false],
  [/^(?:- )?\[[xX]\] /, 'c', true],
  [/^[-*+] /, 'li', false],
  [/^> /, 'q', false]
]

export function typedKind(
  text: string
): { kind: NoteBlockKind; isDone: boolean; length: number } | null {
  for (const [mark, kind, isDone] of TYPED_KINDS) {
    const length = mark.exec(text)?.[0].length
    if (length !== undefined) return { kind, isDone, length }
  }
  return null
}

// Change chaque morceau sélectionné.
function mapRange(
  { blocks, range }: NoteEdit,
  change: (runs: NoteRun[]) => NoteRun[]
): readonly NoteBlock[] {
  const { from, to } = range
  return blocks.map((block, index) => {
    if (index < from.block || index > to.block || block.kind === 'raw') return block
    const runs = runsOf(block)
    const start = index === from.block ? from.offset : 0
    const end = index === to.block ? to.offset : Infinity
    return withRuns(block, [
      ...sliceRuns(runs, 0, start),
      ...change(sliceRuns(runs, start, end)),
      ...sliceRuns(runs, end)
    ])
  })
}

function selectedRuns({ blocks, range }: NoteEdit): NoteRun[] {
  const { from, to } = range
  return blocks
    .slice(from.block, to.block + 1)
    .flatMap((block, index) =>
      sliceRuns(
        runsOf(block),
        index === 0 ? from.offset : 0,
        from.block + index === to.block ? to.offset : Infinity
      )
    )
    .filter((run) => run.text.trim() !== '')
}

// Gras ou italique : mis si une partie ne l'est pas, retiré sinon.
export function toggleMark(edit: NoteEdit, mark: NoteMark): NoteEdit {
  const runs = selectedRuns(edit)
  if (runs.length === 0) return edit
  const isOn = !runs.every((run) => run[mark])
  const blocks = mapRange(edit, (selected) => selected.map((run) => ({ ...run, [mark]: isOn })))
  return { blocks, range: edit.range }
}

export function linkRange(edit: NoteEdit, href: string): NoteEdit {
  const blocks = mapRange(edit, (selected) => selected.map((run) => ({ ...run, href })))
  return { blocks, range: edit.range }
}

// Markdown de la sélection, pour la copier.
export function markdownOf({ blocks, range }: NoteEdit): string {
  const { from, to } = range
  if (isCollapsed(range)) return ''
  const first = blocks[from.block]
  if (from.block === to.block && first && first.kind !== 'raw') {
    const all = from.offset === 0 && to.offset >= lengthOf(first)
    if (!all) return serializeInline(sliceRuns(runsOf(first), from.offset, to.offset))
  }
  const selected = blocks.slice(from.block, to.block + 1).flatMap((block, index) => {
    const isLast = from.block + index === to.block
    if (block.kind === 'raw') {
      const isOut = (index === 0 && from.offset > 0) || (isLast && to.offset === 0)
      return isOut ? [] : [block]
    }
    const start = index === 0 ? from.offset : 0
    const end = isLast ? to.offset : Infinity
    const isWhole = start === 0 && end >= lengthOf(block)
    return [isWhole ? block : withRuns(block, sliceRuns(runsOf(block), start, end))]
  })
  return serializeNote({ head: '', tail: '', eol: '\n', blocks: selected })
}

// Ce qu'on lit de la sélection : une partie de ligne se colle ailleurs sans
// signe de Markdown.
export function plainTextOf(edit: NoteEdit): string {
  const { from, to } = edit.range
  const block = edit.blocks[from.block]
  if (from.block !== to.block || !block || block.kind === 'raw') return markdownOf(edit)
  return runsText(sliceRuns(runsOf(block), from.offset, to.offset))
}

// Colle du texte simple ou du Markdown.
export function pasteText(edit: NoteEdit, text: string): NoteEdit {
  const source = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '')
  if (source === '') return withoutSelection(edit)
  // Une adresse collée sur un texte choisi : il devient un lien.
  if (!isCollapsed(edit.range) && isNoteLink(source) && !/\s/.test(source)) {
    if (selectedRuns(edit).length > 0) return linkRange(edit, source)
  }
  const pasted = parseNote(source).blocks
  const [only] = pasted
  const target = withoutSelection(edit)
  if (pasted.length === 1 && only?.kind === 'p') {
    return insertRuns(target, parseInline(source))
  }
  const { block: index, offset } = target.range.from
  const block = target.blocks[index]
  if (!block || !only) return target
  if (block.kind === 'raw') {
    const at = index + (offset === 0 ? 0 : 1)
    return {
      blocks: replaced(target.blocks, at, 0, ...pasted),
      range: caretAt(at + pasted.length - 1, lengthOf(pasted.at(-1)))
    }
  }
  const runs = runsOf(block)
  const added = [...pasted]
  // La première ligne collée continue celle où l'on est ; vide, celle-ci
  // laisse sa place.
  const before = sliceRuns(runs, 0, offset)
  if (before.length > 0) {
    if (only.kind === 'p') added[0] = withRuns(block, [...before, ...runsOf(only)])
    else added.unshift(withRuns(block, before))
  } else if (block.kind !== 'p' && only.kind === 'p') {
    added[0] = withRuns(block, runsOf(only))
  }
  const after = sliceRuns(runs, offset)
  const last = added.at(-1)
  const caret = { block: index + added.length - 1, offset: lengthOf(last) }
  if (after.length > 0 && last) {
    if (last.kind === 'raw') added.push(withRuns(newBlock('p'), after))
    else added[added.length - 1] = withRuns(last, [...runsOf(last), ...after])
  }
  return {
    blocks: replaced(target.blocks, index, 1, ...added),
    range: caretAt(caret.block, caret.offset)
  }
}

// --- Annuler et rétablir ---

const MAX_UNDO = 200
// Les frappes rapprochées ne font qu'une étape.
const TYPING_PAUSE_MS = 900

export class NoteHistory {
  #past: NoteEdit[] = []
  #future: NoteEdit[] = []
  #lastTyping = { at: -Infinity, block: '' }

  // before : la note avant le changement. typed : le bloc où l'on tape, null
  // pour tout autre geste.
  record(before: NoteEdit, typed: string | null, now: number): void {
    const { at, block } = this.#lastTyping
    const isSame = typed !== null && typed === block && now - at < TYPING_PAUSE_MS
    this.#lastTyping = { at: typed === null ? -Infinity : now, block: typed ?? '' }
    this.#future = []
    if (isSame) return
    this.#past.push(before)
    if (this.#past.length > MAX_UNDO) this.#past.shift()
  }

  undo(current: NoteEdit): NoteEdit | null {
    return this.#step(this.#past, this.#future, current)
  }

  redo(current: NoteEdit): NoteEdit | null {
    return this.#step(this.#future, this.#past, current)
  }

  #step(from: NoteEdit[], to: NoteEdit[], current: NoteEdit): NoteEdit | null {
    const edit = from.pop()
    if (!edit) return null
    to.push(current)
    this.#lastTyping = { at: -Infinity, block: '' }
    return edit
  }
}
