// Tests de l'éditeur de Notes sans DOM, lancés par npm test (PLU-131).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { parseNote, serializeNote } from '../shared/notes-markdown.ts'
import {
  caretAt,
  deleteRange,
  editable,
  insertText,
  lengthOf,
  markdownOf,
  mergeBackward,
  mergeForward,
  NoteHistory,
  pasteText,
  plainTextOf,
  replaceWord,
  splitBlock,
  toggleDone,
  toggleMark,
  typedKind,
  type NoteEdit,
  type NoteRange
} from './notes-editor-model.ts'

// Note en Markdown, avec sa sélection.
function note(body: string, range: NoteRange): NoteEdit {
  return { blocks: editable(parseNote(body).blocks), range }
}

const span = (block: number, offset: number, toBlock: number, to: number): NoteRange => ({
  from: { block, offset },
  to: { block: toBlock, offset: to }
})

const write = ({ blocks }: Pick<NoteEdit, 'blocks'>): string =>
  serializeNote({ head: '', tail: '', eol: '\n', blocks })

const RAW = '| a | b |\n|---|---|\n| 1 | 2 |'

describe('Entrée', () => {
  test('coupe la ligne, et garde le gras de chaque côté', () => {
    const edit = splitBlock(note('un **gras** ici', caretAt(0, 5)))
    assert.equal(write(edit), 'un **gr**\n\n**as** ici')
    assert.deepEqual(edit.range, caretAt(1, 0))
  })

  test('continue une liste, avec son retrait et sa marque', () => {
    assert.equal(write(splitBlock(note('* a\n  * b', caretAt(1, 1)))), '* a\n  * b\n  * ')
    assert.equal(write(splitBlock(note('- [x] fait', caretAt(0, 4)))), '- [x] fait\n- [ ] ')
  })

  test('après un titre ou une citation, revient au texte', () => {
    assert.deepEqual(
      splitBlock(note('# T', caretAt(0, 1))).blocks.map(({ kind }) => kind),
      ['h2', 'p']
    )
  })

  test('sur une ligne de liste vide, rend la mise en forme', () => {
    const edit = splitBlock(note('- a\n- ', caretAt(1, 0)))
    assert.deepEqual(
      edit.blocks.map(({ kind }) => kind),
      ['li', 'p']
    )
  })
})

describe('Retour arrière et Suppr', () => {
  test('rend d’abord la mise en forme, puis rejoint la ligne d’avant', () => {
    const first = mergeBackward(parseNote('a\n\n# b').blocks, 1)
    assert.equal(write(first), 'a\n\nb')
    const second = mergeBackward(first.blocks, 1)
    assert.equal(write(second), 'ab')
    assert.deepEqual(second.range, caretAt(0, 1))
  })

  test('un tableau est d’abord choisi, puis retiré', () => {
    const { blocks } = parseNote(`${RAW}\n\nsuite`)
    const picked = mergeBackward(blocks, 1)
    assert.equal(picked.blocks, blocks)
    assert.deepEqual(picked.range, span(0, 0, 0, 1))
    assert.equal(write(deleteRange(blocks, picked.range)), '\n\nsuite')
  })

  test('Suppr à la fin fait remonter la ligne suivante', () => {
    assert.equal(write(mergeForward(parseNote('a\n\n- b').blocks, 0)), 'ab')
    assert.equal(write(mergeForward(parseNote('a').blocks, 0)), 'a')
  })
})

describe('plusieurs lignes', () => {
  test('effacées d’un coup, le reste ne change pas d’un octet', () => {
    const body = `début\n\nun\n\n- deux\n- trois\n\n${RAW}\n\n\n\nfin  `
    const { blocks } = parseNote(body)
    const edit = deleteRange(blocks, span(1, 1, 3, 2))
    assert.equal(write(edit), `début\n\nuois\n\n${RAW}\n\n\n\nfin  `)
    assert.deepEqual(edit.range, caretAt(1, 1))
  })

  test('tout effacer laisse une ligne où écrire', () => {
    const { blocks } = parseNote(`${RAW}\n\na`)
    const edit = deleteRange(blocks, span(0, 0, 1, 1))
    assert.equal(edit.blocks.length, 1)
    assert.equal(write(edit), '')
  })

  test('jusqu’au bord d’un tableau, le tableau reste', () => {
    const { blocks } = parseNote(`a\n\nb\n\n${RAW}\n\nc`)
    assert.equal(write(deleteRange(blocks, span(0, 1, 2, 0))), `a\n\n${RAW}\n\nc`)
    assert.equal(write(deleteRange(blocks, span(2, 1, 3, 1))), `a\n\nb\n\n${RAW}`)
  })

  test('taper sur une sélection la remplace', () => {
    const edit = insertText(note('abc\n\ndef', span(0, 1, 1, 2)), 'X')
    assert.equal(write(edit), 'aXf')
    assert.deepEqual(edit.range, caretAt(0, 2))
  })

  test('en gras, puis plus en gras', () => {
    const start = note('un\n\n- deux', span(0, 0, 1, 4))
    const bold = toggleMark(start, 'isBold')
    assert.equal(write(bold), '**un**\n\n- **deux**')
    assert.equal(write(toggleMark(bold, 'isBold')), 'un\n\n- deux')
  })
})

describe('copier et coller', () => {
  test('la copie est du Markdown, une partie de ligne du texte', () => {
    const edit = note('# T\n\n- **a** b\n- c', span(1, 0, 2, 1))
    assert.equal(markdownOf(edit), '- **a** b\n- c')
    const part = note('un **gras** ici', span(0, 3, 0, 7))
    assert.equal(plainTextOf(part), 'gras')
    assert.equal(markdownOf(part), '**gras**')
  })

  test('une partie de ligne se colle dans la ligne', () => {
    const edit = pasteText(note('ab', caretAt(0, 1)), ' **x** ')
    assert.equal(write(edit), 'a **x** b')
    assert.deepEqual(edit.range, caretAt(0, 4))
  })

  test('du Markdown garde ses blocs, et la fin de la ligne le suit', () => {
    const edit = pasteText(note('avant après', caretAt(0, 6)), `un\r\n\r\n- deux\r\n- trois`)
    assert.equal(write(edit), 'avant un\n\n- deux\n- troisaprès')
    assert.deepEqual(edit.range, caretAt(2, 5))
  })

  test('sur une ligne vide, un tableau reste entier', () => {
    assert.equal(write(pasteText(note('', caretAt(0, 0)), `${RAW}\n`)), RAW)
    const html = pasteText(note('a', caretAt(0, 1)), '<img src=x onerror=alert(1)>')
    assert.equal(write(html), 'a\n\n<img src=x onerror=alert(1)>')
  })

  test('une adresse sur un texte choisi en fait un lien', () => {
    const edit = pasteText(note('voir ici', span(0, 5, 0, 8)), 'https://exemple.fr/a')
    assert.equal(write(edit), 'voir [ici](https://exemple.fr/a)')
    const unsafe = pasteText(note('voir ici', span(0, 5, 0, 8)), 'javascript:alert(1)')
    assert.equal(write(unsafe), 'voir javascript:alert(1)')
  })
})

describe('correction d’un mot', () => {
  test('garde le gras, le lien et la ligne', () => {
    const bold = replaceWord(note('un **mto** ici', span(0, 3, 0, 6)), 'mot')
    assert.equal(write(bold), 'un **mot** ici')
    assert.deepEqual(bold.range, caretAt(0, 6))
    assert.equal(
      write(replaceWord(note('- [ ] un *mto* [là bsa](https://a.fr)', span(0, 10, 0, 13)), 'bas')),
      '- [ ] un *mto* [là bas](https://a.fr)'
    )
  })

  test('ne prend pas la mise en forme d’à côté', () => {
    assert.equal(write(replaceWord(note('**un** mto', span(0, 3, 0, 6)), 'mot')), '**un** mot')
    assert.equal(write(replaceWord(note('**un**mto', span(0, 2, 0, 5)), 'mot')), '**un**mot')
  })
})

describe('marques tapées', () => {
  test('une marque et une espace changent la ligne', () => {
    const kinds = ['# ', '- ', '[] ', '[ ] ', '- [x] ', '> '].map((text) => typedKind(text)?.kind)
    assert.deepEqual(kinds, ['h2', 'li', 'c', 'c', 'c', 'q'])
    for (const text of ['#', '-', '#a', 'a # ', '1. ']) assert.equal(typedKind(text), null)
  })

  test('cocher ne touche que la case', () => {
    assert.equal(
      write({ blocks: toggleDone(parseNote('- [ ] a  \n- b').blocks, 0) }),
      '- [x] a  \n- b'
    )
  })
})

describe('annuler', () => {
  test('les frappes rapprochées ne font qu’une étape', () => {
    const history = new NoteHistory()
    const start = note('', caretAt(0, 0))
    const id = start.blocks[0]?.id ?? ''
    const one = insertText(start, 'a')
    history.record(start, id, 0)
    const two = insertText(one, 'b')
    history.record(one, id, 100)
    const three = insertText(two, 'c')
    history.record(two, id, 5000)
    assert.equal(history.undo(three), two)
    assert.equal(history.undo(two), start)
    assert.equal(history.undo(start), null)
    assert.equal(history.redo(start), two)
    assert.equal(lengthOf(three.blocks[0]), 3)
  })
})
