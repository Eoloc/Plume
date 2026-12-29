// L'éditeur d'une note (PLU-131) : une ligne est un bloc. Toute la note est un
// seul élément modifiable (contenteditable), pour choisir plusieurs lignes et
// garder le clavier et le correcteur du système. Le navigateur n'y écrit
// lui-même que dans une ligne ; tout ce qui touche à la structure (Entrée,
// effacer, coller, gras…) est retenu avant (beforeinput), fait sur les blocs
// (notes-editor-model.ts), puis redessiné. Les blocs font foi, pas le DOM.

import { isNoteLink, parseInline, plainRun, serializeInline } from '../shared/notes-inline'
import {
  editBlock,
  parseNote,
  serializeNote,
  type NoteBlock,
  type NoteDocument
} from '../shared/notes-markdown'
import type { SpellingApi } from '../shared/spelling'
import {
  createBlock,
  hasForeignNodes,
  markBlock,
  pointIn,
  readRuns,
  renderRuns,
  sameRuns,
  typedRuns,
  updateBlock,
  type BlockElement
} from './notes-editor-dom'
import {
  caretAt,
  deleteRange,
  editable,
  insertRuns,
  insertText,
  isCollapsed,
  lengthOf,
  linkRange,
  markdownOf,
  mergeBackward,
  mergeForward,
  NoteHistory,
  pasteText,
  plainTextOf,
  replaceWord,
  runsOf,
  setKind,
  splitBlock,
  toggleDone,
  toggleMark,
  typedKind,
  type NoteEdit,
  type NoteMark,
  type NotePoint,
  type NoteRange
} from './notes-editor-model'
import { LineLanguages } from './notes-line-languages'
import { setupSlashMenu } from './notes-slash-menu'
import { DICTIONARY_DELAY_MS, forgetChecked, recheck, setupFocus } from './notes-spelling'

// Markdown copié depuis une note : collé dans une autre, il garde tout.
const NOTE_CLIPBOARD = 'text/x-plume-note'

const DELETE_BACKWARD = new Set([
  'deleteContentBackward',
  'deleteWordBackward',
  'deleteSoftLineBackward',
  'deleteHardLineBackward'
])
const DELETE_FORWARD = new Set([
  'deleteContentForward',
  'deleteWordForward',
  'deleteSoftLineForward',
  'deleteHardLineForward'
])

// Le correcteur met un instant à changer de langue : relancé trop tôt, il
// répondrait encore dans l'ancienne.
const LANGUAGE_DELAY_MS = 300

export interface NoteEditorOptions {
  root: HTMLElement
  // Cadre où poser le menu « / ».
  frame: HTMLElement
  onChange: (body: string) => void
  // Une frappe : un peu de vent dans le ciel.
  onType: () => void
  onCheck: (check: HTMLElement) => void
  // Haut du texte, en remontant : retour au titre.
  onLeaveTop: () => void
  openLink: (url: string) => void
  spelling: SpellingApi
}

export interface NoteEditor {
  // Montre une note : l'historique d'annulation repart de zéro.
  open: (body: string) => void
  // Le fichier a changé ailleurs : la ligne où l'on est reste la même.
  reload: (body: string) => void
  close: () => void
  focus: (place: 'start' | 'end') => void
}

export function setupNoteEditor(options: NoteEditorOptions): NoteEditor {
  const { root, frame, onChange, onType, onCheck, onLeaveTop, openLink, spelling } = options
  const takeFocus = setupFocus(root, spelling)
  const languages = new LineLanguages()
  // Mots que le système ajoute à son dictionnaire en ce moment.
  const accepting = new Set<string>()
  let note: NoteDocument = parseNote('')
  let blocks: readonly NoteBlock[] = editable(note.blocks)
  let history = new NoteHistory()
  const elements = new Map<string, BlockElement & { block: NoteBlock }>()
  // Note avant la frappe en cours : ce qu'« annuler » rendra.
  let before: NoteEdit | null = null
  // Juste après « **gras** » tapé en Markdown : la suite n'est plus en gras.
  let plainAt: { id: string; offset: number } | null = null

  // ----- Du DOM à la note -----

  const indexOf = (node: Node): number => {
    const element = (node instanceof Element ? node : node.parentElement)?.closest('.note-block')
    if (!(element instanceof HTMLElement)) return -1
    return blocks.findIndex(({ id }) => id === element.dataset['id'])
  }

  const pointFrom = (node: Node, offset: number, isEnd: boolean): NotePoint => {
    if (node === root) {
      const isPast = offset >= blocks.length
      if (offset > 0 && (isEnd || isPast)) {
        const block = Math.min(offset, blocks.length) - 1
        return { block, offset: lengthOf(blocks[block]) }
      }
      return { block: Math.max(0, offset), offset: 0 }
    }
    const index = Math.max(0, indexOf(node))
    const block = blocks[index]
    const text = block && elements.get(block.id)?.text
    if (!block || !text) return { block: index, offset: 0 }
    if (block.kind === 'raw') return { block: index, offset: isEnd ? 1 : 0 }
    if (!text.contains(node)) {
      // À côté du texte (la case à cocher) : au début ou à la fin.
      const isAfter =
        (text.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ||
        (node.contains(text) && offset > [...node.childNodes].indexOf(text))
      return { block: index, offset: isAfter ? lengthOf(block) : 0 }
    }
    const part = document.createRange()
    part.setStart(text, 0)
    part.setEnd(node, offset)
    return { block: index, offset: part.toString().length }
  }

  // Sélection de la page, null hors du texte.
  const readRange = (): NoteRange | null => {
    const selection = document.getSelection()
    if (!selection || selection.rangeCount === 0) return null
    const range = selection.getRangeAt(0)
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
    const from = pointFrom(range.startContainer, range.startOffset, false)
    if (range.collapsed) return { from, to: from }
    return { from, to: pointFrom(range.endContainer, range.endOffset, true) }
  }

  const current = (): NoteEdit => ({ blocks, range: readRange() ?? caretAt(0, 0) })

  // Seul un bloc montré tel quel est choisi.
  const pickedRaw = ({ from, to }: NoteRange): boolean =>
    from.block === to.block && blocks[from.block]?.kind === 'raw' && from.offset !== to.offset

  // ----- De la note au DOM -----

  const placeRange = ({ from, to }: NoteRange): void => {
    const pointOf = ({ block: index, offset }: NotePoint): [Node, number] => {
      const block = blocks[index]
      const element = block && elements.get(block.id)
      if (!element) return [root, 0]
      return block.kind === 'raw' ? [root, index + offset] : pointIn(element.text, offset)
    }
    document.getSelection()?.setBaseAndExtent(...pointOf(from), ...pointOf(to))
    if (!isCollapsed({ from, to })) return
    const block = blocks[from.block]
    if (block) elements.get(block.id)?.root.scrollIntoView({ block: 'nearest' })
  }

  // Une ligne d'une autre langue que celle du clavier n'est pas vérifiée, ni
  // celle dont un mot est en train de rejoindre le dictionnaire.
  const showLanguage = (block: NoteBlock, line: HTMLElement): void => {
    if (block.kind === 'raw') return
    const isSkipped =
      languages.isOther(block.id) || [...accepting].some((word) => block.text.includes(word))
    if (isSkipped === line.hasAttribute('spellcheck')) return
    if (isSkipped) line.setAttribute('spellcheck', 'false')
    else line.removeAttribute('spellcheck')
  }

  const showLanguages = (): void => {
    for (const { block, root: line } of elements.values()) showLanguage(block, line)
  }

  // Toujours suivi de la remise en place du curseur, qui relance le correcteur.
  const render = (): void => {
    const kept = new Set(blocks.map(({ id }) => id))
    for (const [id, element] of elements) {
      if (kept.has(id)) continue
      element.root.remove()
      elements.delete(id)
    }
    // Ce que le navigateur aurait ajouté entre les lignes.
    for (const node of [...root.childNodes]) {
      const id = node instanceof HTMLElement ? node.dataset['id'] : undefined
      if (id === undefined || elements.get(id)?.root !== node) node.remove()
    }
    blocks.forEach((block, index) => {
      let element = elements.get(block.id)
      if (!element) {
        element = { ...createBlock(block), block }
      } else if (element.block.kind !== block.kind || element.block.prefix !== block.prefix) {
        const fresh = createBlock(block)
        element.root.replaceWith(fresh.root)
        element = { ...fresh, block }
      } else if (element.block !== block) {
        updateBlock(element, block)
        element.block = block
      }
      elements.set(block.id, element)
      showLanguage(block, element.root)
      const there = root.childNodes[index]
      if (there !== element.root) root.insertBefore(element.root, there ?? null)
    })
    // « Écris, ou tape / … » : seulement dans une note encore vide.
    root.classList.toggle(
      'is-blank',
      blocks.length === 1 && blocks[0]?.kind === 'p' && blocks[0].text === ''
    )
    forgetChecked()
  }

  const bodyOf = (): string => serializeNote({ ...note, blocks })

  const changed = (): void => {
    onChange(bodyOf())
    slash.update(readRange())
  }

  // Lignes changées par un geste : écrites à l'instant, ou seulement déplacées.
  const followLanguages = (from: NoteEdit, to: NoteEdit, isWritten: boolean): void => {
    const same = new Set(from.blocks)
    const known = new Set(from.blocks.map(({ id }) => id))
    const source = from.blocks[from.range.from.block]
    for (const block of to.blocks) {
      if (same.has(block)) continue
      if (isWritten) languages.write(block.id)
      else if (source && !known.has(block.id) && block.text !== '') {
        languages.follow(block.id, source.id)
      }
    }
  }

  // Applique un geste, et le garde pour « annuler ». isWritten : il apporte du
  // texte.
  const apply = (from: NoteEdit, to: NoteEdit, { isWind = true, isWritten = false } = {}): void => {
    if (to.blocks !== from.blocks) {
      history.record(from, null, performance.now())
      followLanguages(from, to, isWritten)
      blocks = editable(to.blocks)
      render()
    }
    placeRange(to.range)
    if (to.blocks === from.blocks) return
    if (isWind) onType()
    changed()
  }

  const travel = (edit: NoteEdit | null): void => {
    if (!edit) return
    blocks = edit.blocks
    render()
    placeRange(edit.range)
    changed()
  }
  const undo = (): void => {
    travel(history.undo(current()))
  }
  const redo = (): void => {
    travel(history.redo(current()))
  }

  // ----- Les menus et les marques -----

  const slash = setupSlashMenu({
    root,
    frame,
    // Le texte tapé après « / », null si la ligne n'en est pas là.
    queryAt: (range) => {
      if (!range || !isCollapsed(range)) return null
      const block = blocks[range.from.block]
      if (block?.kind !== 'p' || !block.text.startsWith('/')) return null
      const element = elements.get(block.id)
      return element ? { line: element.root, text: block.text.slice(1) } : null
    },
    pick: (kind) => {
      const edit = current()
      const { block: index } = edit.range.from
      const block = blocks[index]
      if (!block) return
      const cleared = blocks.toSpliced(index, 1, editBlock(block, { text: '' }))
      apply(edit, { blocks: setKind(cleared, index, kind), range: caretAt(index, 0) })
    }
  })

  const mark = (name: NoteMark): void => {
    const edit = current()
    if (isCollapsed(edit.range)) {
      // Sans sélection, le navigateur retient la mise en forme de la
      // prochaine lettre : lui seul sait le faire.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      document.execCommand(name === 'isBold' ? 'bold' : 'italic')
    } else apply(edit, toggleMark(edit, name), { isWind: false })
  }

  const toggle = (index: number): void => {
    const block = blocks[index]
    if (block?.kind !== 'c') return
    const range = readRange()
    const edit = current()
    history.record(edit, null, performance.now())
    blocks = toggleDone(blocks, index)
    render()
    if (range) placeRange(range)
    const check = elements.get(block.id)?.root.querySelector<HTMLElement>('.note-check')
    if (check && !block.isDone) onCheck(check)
    changed()
  }

  const linkAt = ({ from, to }: NoteRange): string | null => {
    const block = blocks[from.block]
    if (!block || from.block !== to.block) return null
    let start = 0
    for (const run of runsOf(block)) {
      const end = start + run.text.length
      if (run.href !== null && from.offset >= start && to.offset <= end) return run.href
      start = end
    }
    return null
  }

  // ----- Écrire -----

  // Ce que le navigateur vient d'écrire dans une ligne rejoint son bloc.
  const syncTyping = (typed: string | null): void => {
    const range = readRange()
    const index = range?.from.block ?? -1
    const block = blocks[index]
    const element = block && elements.get(block.id)
    const isWhole = root.childNodes.length === blocks.length
    if (!range || !block || !element || block.kind === 'raw' || !isWhole) {
      render()
      return
    }
    const runs = readRuns(element.text)
    const text = serializeInline(runs)
    const start: NoteEdit = before ?? { blocks, range }
    before = null
    if (text === block.text && !hasForeignNodes(element.text)) return
    const { offset } = range.from

    // « # », « - », « [] », « > », puis une espace.
    const plain = runs.map((run) => run.text).join('')
    const kind = typed === ' ' && block.kind === 'p' ? typedKind(plain) : null
    if (kind?.length === offset) {
      const rest = plain.length === offset ? '' : text.slice(kind.length)
      const next = blocks.toSpliced(index, 1, editBlock(block, { text: rest }))
      apply(start, {
        blocks: setKind(next, index, kind.kind, kind.isDone),
        range: caretAt(index, 0)
      })
      return
    }

    history.record(start, block.id, performance.now())
    languages.write(block.id)
    const updated = editBlock(block, { text })
    blocks = blocks.toSpliced(index, 1, updated)
    elements.set(block.id, { ...element, block: updated })
    markBlock(element.root, updated)
    root.classList.remove('is-blank')

    // « **gras** » devient gras ; une adresse finie devient un lien.
    const applied = typedRuns(runs, typed)
    const shown = applied ?? parseInline(text)
    const isAddress = (typed === ' ' || typed === null) && !sameRuns(shown, runs)
    if (applied) {
      const typedEdit = { blocks, range }
      const length = plain.length - shown.reduce((sum, run) => sum + run.text.length, 0)
      const formatted = editBlock(updated, { text: serializeInline(applied) })
      apply(typedEdit, {
        blocks: blocks.toSpliced(index, 1, formatted),
        range: caretAt(index, offset - length)
      })
      plainAt = { id: block.id, offset: offset - length }
      return
    }
    const wasSkipped = element.root.hasAttribute('spellcheck')
    showLanguage(updated, element.root)
    if (isAddress || hasForeignNodes(element.text)) {
      renderRuns(element.text, shown)
      forgetChecked()
      placeRange(range)
    } else if (wasSkipped && !element.root.hasAttribute('spellcheck')) recheck(root)
    if (blocks.length === 1 && text === '') render()
    onType()
    changed()
  }

  // Fin d'un lien ou d'un code : ce qu'on tape ensuite n'en fait plus partie.
  // Une adresse écrite telle quelle continue.
  const isAfterWhole = (block: NoteBlock, offset: number): boolean => {
    let end = 0
    const run = runsOf(block).find(({ text }) => (end += text.length) >= offset)
    if (!run || end !== offset) return false
    return run.isVerbatim || (run.href !== null && run.href !== run.text)
  }

  const onBeforeInput = (event: InputEvent): void => {
    // Un accent ou un idéogramme se compose dans la ligne.
    if (event.isComposing || event.inputType === 'insertCompositionText') return
    const edit = current()
    const { range } = edit
    const { from, to } = range
    const block = blocks[from.block]
    const isInLine = from.block === to.block && block !== undefined && block.kind !== 'raw'
    const take = (next: NoteEdit, isWritten = false): void => {
      event.preventDefault()
      apply(edit, next, { isWritten })
    }

    // Une correction choisie au clic droit (PLU-144) : une étape à elle pour
    // « annuler ».
    if (event.inputType === 'insertReplacementText') {
      plainAt = null
      take(replaceWord(edit, event.data ?? event.dataTransfer?.getData('text/plain') ?? ''), true)
      return
    }
    if (event.inputType === 'insertText') {
      const text = event.data ?? ''
      const isPlain = isInLine && plainAt?.id === block.id && plainAt.offset === to.offset
      plainAt = null
      if (isPlain) take(insertRuns(edit, [plainRun(text)]), true)
      else if (isInLine && !isAfterWhole(block, to.offset)) before = edit
      else take(insertText(edit, text), true)
      return
    }
    if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
      event.preventDefault()
      if (slash.pickSelected()) return
      // Entrée sur un tableau choisi ajoute une ligne, sans l'effacer.
      const start = pickedRaw(range) ? { blocks, range: caretAt(from.block, 1) } : edit
      apply(edit, splitBlock(start))
      return
    }
    const isBackward = DELETE_BACKWARD.has(event.inputType)
    if (isBackward || DELETE_FORWARD.has(event.inputType)) {
      if (!isCollapsed(range)) take(deleteRange(blocks, range))
      else if (!isInLine) event.preventDefault()
      else if (isBackward && from.offset === 0) take(mergeBackward(blocks, from.block))
      else if (!isBackward && from.offset >= lengthOf(block)) take(mergeForward(blocks, from.block))
      else before = edit
      return
    }
    switch (event.inputType) {
      case 'formatBold':
        if (!isCollapsed(range)) take(toggleMark(edit, 'isBold'))
        return
      case 'formatItalic':
        if (!isCollapsed(range)) take(toggleMark(edit, 'isItalic'))
        return
      case 'historyUndo':
        event.preventDefault()
        undo()
        return
      case 'historyRedo':
        event.preventDefault()
        redo()
        return
      default:
        event.preventDefault()
    }
  }

  root.addEventListener('beforeinput', onBeforeInput)
  root.addEventListener('input', (event) => {
    if (event.isComposing) return
    syncTyping(event.data)
  })
  root.addEventListener('compositionstart', () => {
    before = current()
  })
  root.addEventListener('compositionend', (event) => {
    syncTyping(event.data)
  })

  // ----- Clavier et souris -----

  root.addEventListener('keydown', (event) => {
    if (event.target instanceof Element && event.target.closest('.note-check')) return
    if (event.isComposing && event.key !== 'Dead') return
    if (slash.onKey(event)) return
    const isCommand = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    const edit = current()
    const { from, to } = edit.range

    // Ces touches composent leur lettre dans la page : la sélection doit
    // tenir dans une ligne avant.
    if (event.key === 'Dead' || event.key === 'Process') {
      if (from.block !== to.block || pickedRaw(edit.range)) {
        apply(edit, deleteRange(blocks, edit.range))
      }
      return
    }
    if (isCommand && !event.altKey) {
      if (key === 'z') {
        event.preventDefault()
        if (event.shiftKey) redo()
        else undo()
      } else if (key === 'y') {
        event.preventDefault()
        redo()
      } else if ((key === 'b' || key === 'i') && !event.shiftKey) {
        event.preventDefault()
        mark(key === 'b' ? 'isBold' : 'isItalic')
      } else if (event.key === 'Enter') {
        // Au clavier : ouvre le lien, sinon coche la case.
        event.preventDefault()
        const link = linkAt(edit.range)
        if (link !== null) openLink(link)
        else toggle(from.block)
      }
      return
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      if (!pickedRaw(edit.range)) return
      event.preventDefault()
      apply(edit, deleteRange(blocks, edit.range))
    } else if (event.key === 'ArrowUp' && !event.shiftKey && from.block === 0) {
      const element = blocks[0] && elements.get(blocks[0].id)
      const caret = document.getSelection()?.getRangeAt(0).getClientRects()[0]
      const top = element?.text.getBoundingClientRect().top ?? 0
      // Seulement depuis la première ligne à l'écran.
      if (caret && caret.top - top > caret.height) return
      event.preventDefault()
      onLeaveTop()
    }
  })

  root.addEventListener('click', (event) => {
    const target = event.target as Element
    const check = target.closest('.note-check')
    if (check) {
      toggle(indexOf(check))
      return
    }
    const link = target.closest<HTMLElement>('a[data-href]')
    const isSelecting = document.getSelection()?.isCollapsed === false
    if (link && !isSelecting) {
      event.preventDefault()
      openLink(link.dataset['href'] ?? '')
      return
    }
    const index = indexOf(target)
    if (blocks[index]?.kind !== 'raw' || isSelecting) return
    // Un clic choisit un bloc montré tel quel.
    takeFocus()
    placeRange({ from: { block: index, offset: 0 }, to: { block: index, offset: 1 } })
  })
  // Sans quoi la case prendrait le curseur du texte.
  root.addEventListener('mousedown', (event) => {
    if ((event.target as Element).closest('.note-check')) event.preventDefault()
  })

  document.addEventListener('selectionchange', () => {
    const range = readRange()
    blocks.forEach((block, index) => {
      if (block.kind !== 'raw') return
      const isIn =
        range !== null &&
        !isCollapsed(range) &&
        (index > range.from.block || (index === range.from.block && range.from.offset === 0)) &&
        (index < range.to.block || (index === range.to.block && range.to.offset > 0))
      elements.get(block.id)?.root.classList.toggle('is-picked', isIn)
    })
    slash.update(range)
  })

  // ----- Copier, coller, glisser -----

  const copy = (event: ClipboardEvent): boolean => {
    const edit = current()
    if (!event.clipboardData || !readRange() || isCollapsed(edit.range)) return false
    event.preventDefault()
    event.clipboardData.setData('text/plain', plainTextOf(edit))
    event.clipboardData.setData(NOTE_CLIPBOARD, markdownOf(edit))
    return true
  }
  root.addEventListener('copy', copy)
  root.addEventListener('cut', (event) => {
    const edit = current()
    if (copy(event)) apply(edit, deleteRange(blocks, edit.range))
  })
  root.addEventListener('paste', (event) => {
    event.preventDefault()
    const data = event.clipboardData
    const text = data?.getData(NOTE_CLIPBOARD) || data?.getData('text/plain')
    if (!text) return
    const edit = current()
    const address = text.trim()
    const isLink = !isCollapsed(edit.range) && isNoteLink(address) && !/\s/.test(address)
    if (isLink) apply(edit, linkRange(edit, address))
    else apply(edit, pasteText(edit, text), { isWritten: true })
  })
  // Un texte glissé depuis ailleurs se pose sous la souris ; celui de la note
  // ne se glisse pas.
  root.addEventListener('dragstart', (event) => {
    event.preventDefault()
  })
  root.addEventListener('drop', (event) => {
    event.preventDefault()
    const text = event.dataTransfer?.getData('text/plain')
    const place = document.caretPositionFromPoint(event.clientX, event.clientY)
    if (!text || !place || !root.contains(place.offsetNode)) return
    const point = pointFrom(place.offsetNode, place.offset, false)
    takeFocus()
    const range = { from: point, to: point }
    apply(current(), pasteText({ blocks, range }, text), { isWritten: true })
  })

  // ----- Le correcteur (PLU-144) -----

  spelling.onChange((change) => {
    if (change.type === 'language') {
      const ids = blocks.map(({ id }) => id)
      languages.change(change.previous, change.language, ids)
      showLanguages()
      setTimeout(recheck, LANGUAGE_DELAY_MS, root)
      return
    }
    // Un mot de plus au dictionnaire : ses lignes ne sont plus vérifiées le temps
    // que le système en tienne compte.
    accepting.add(change.word)
    showLanguages()
    setTimeout(() => {
      accepting.delete(change.word)
      showLanguages()
      recheck(root)
    }, DICTIONARY_DELAY_MS)
  })

  // ----- Ouvrir -----

  const load = (body: string): void => {
    note = parseNote(body)
    blocks = editable(note.blocks)
    history = new NoteHistory()
    languages.clear()
    before = null
    elements.clear()
    root.replaceChildren()
    render()
    slash.update(null)
  }

  return {
    open: load,
    reload: (body) => {
      const range = root.contains(document.activeElement) ? readRange() : null
      load(body)
      if (!range) return
      const block = Math.min(range.from.block, blocks.length - 1)
      placeRange(caretAt(block, Math.min(range.from.offset, lengthOf(blocks[block]))))
    },
    close: () => {
      load('')
    },
    focus: (place) => {
      takeFocus()
      const last = blocks.length - 1
      placeRange(place === 'start' ? caretAt(0, 0) : caretAt(last, lengthOf(blocks[last])))
    }
  }
}
