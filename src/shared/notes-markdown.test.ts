// Tests du texte des notes (notes-markdown.ts, notes-inline.ts), lancés par
// npm test : l'aller-retour doit être identique, à l'octet près.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  applyTypedMarks,
  hasTypedMarks,
  mergeRuns,
  parseInline,
  plainRun,
  runsText,
  serializeInline,
  sliceRuns,
  type NoteRun
} from './notes-inline.ts'
import {
  blockText,
  editBlock,
  newBlock,
  noteExcerpt,
  parseNote,
  serializeNote,
  type NoteBlock
} from './notes-markdown.ts'

const RICH = `
# Courses

Un texte **gras**, _italique_ et [un lien](https://exemple.fr/a_(b)).
Une deuxième ligne, collée à la première.  

- lait
- pain
  - complet
* étoile
- [ ] à faire
- [x] fait
- [X] fait aussi

> Une citation
> sur deux lignes

| Nom | Prix |
| --- | ---: |
| Thé | 3 €  |

\`\`\`python
def f(x):

    return "# pas un titre"
\`\`\`

    code en retrait

![photo](images/a.png)

<details>
<summary>HTML</summary>
</details>

1. premier
2. second

Titre souligné
===

---



Après trois lignes vides.



Fin, avec [[un lien interne]] et une note[^1].

[^1]: la note
`

const roundTrip = (body: string): string => serializeNote(parseNote(body))

const find = (blocks: readonly NoteBlock[], text: string): NoteBlock => {
  const block = blocks.find((other) => other.text.includes(text))
  assert.ok(block, text)
  return block
}

describe('aller-retour d’une note', () => {
  test('rien ne change, quelle que soit la fin de ligne', () => {
    const bodies = [
      RICH,
      RICH.replaceAll('\n', '\r\n'),
      `${RICH}\r\nmélange\nde fins`,
      '',
      '\n',
      '\n\n\n',
      'sans fin de ligne',
      'a\n\n\n\n\n\n\nb',
      '```\ncode jamais refermé\n\n# dedans',
      '-\n#\n>\n- [ ]\n*\n+ x',
      '\ttabulation\n   \n   trois espaces',
      '<!-- commentaire\n\nsur trois lignes --> suite\ntexte',
      'a | b\n--- | ---\n1 | 2\nfin'
    ]
    for (const body of bodies) assert.equal(roundTrip(body), body, JSON.stringify(body))
  })

  test('mille textes au hasard', () => {
    const pieces = [
      ...['# ', '- ', '- [ ] ', '> ', '**', '_', '`', '```', '|', '---', '\n', '\n\n', '\r\n'],
      ...[
        '    ',
        '\t',
        ' ',
        'mot',
        'été',
        '[a](http://b.c)',
        '![i](x.png)',
        '<b>',
        '\\',
        '*',
        '1. '
      ]
    ]
    let seed = 7
    const random = (): number => (seed = (seed * 48271) % 2147483647)
    for (let i = 0; i < 1000; i++) {
      const count = random() % 24
      const body = Array.from({ length: count }, () => pieces[random() % pieces.length]).join('')
      assert.equal(roundTrip(body), body, JSON.stringify(body))
    }
  })

  test('une modification ne touche que sa ligne', () => {
    for (const body of [RICH, RICH.replaceAll('\n', '\r\n')]) {
      const note = parseNote(body)
      const target = find(note.blocks, 'deuxième')
      const blocks = note.blocks.map((block) =>
        block === target ? editBlock(block, { text: 'Changée.' }) : block
      )
      assert.equal(
        serializeNote({ ...note, blocks }),
        body.replace('Une deuxième ligne, collée à la première.', 'Changée.')
      )
    }
  })

  test('une ligne ajoutée ou retirée laisse les autres intactes', () => {
    const note = parseNote('a\n\n| x | y |\n|---|---|\n| 1 | 2 |\n\nb\n')
    const [a, table, b] = note.blocks
    assert.ok(a && table && b)
    assert.equal(table.kind, 'raw')
    const added = [a, newBlock('p', 'nouveau'), table, b]
    assert.equal(
      serializeNote({ ...note, blocks: added }),
      'a\n\nnouveau\n\n| x | y |\n|---|---|\n| 1 | 2 |\n\nb\n'
    )
    assert.equal(serializeNote({ ...note, blocks: [a, b] }), 'a\n\nb\n')
  })
})

describe('blocs', () => {
  test('chaque ligne a son genre', () => {
    const kinds = parseNote('# T\n\ntexte\n- a\n  - b\n- [ ] c\n- [x] d\n> q\n---\n#mot\n1. un')
    assert.deepEqual(
      kinds.blocks.map(({ kind, text, isDone }) => [kind, text, isDone]),
      [
        ['h2', 'T', false],
        ['p', 'texte', false],
        ['li', 'a', false],
        ['li', 'b', false],
        ['c', 'c', false],
        ['c', 'd', true],
        ['q', 'q', false],
        ['raw', '---', false],
        ['p', '#mot', false],
        ['p', '1. un', false]
      ]
    )
  })

  test('des blocs neufs s’écrivent en Markdown ordinaire', () => {
    const blocks = [
      newBlock('p', 'Bonjour'),
      newBlock('h2', 'Titre'),
      newBlock('li', 'un'),
      newBlock('li', 'deux'),
      newBlock('c', 'à faire'),
      newBlock('c', 'fait', true),
      newBlock('q', 'cité'),
      newBlock('p')
    ]
    assert.equal(
      serializeNote({ ...parseNote('\n'), blocks }),
      '\nBonjour\n\n# Titre\n\n- un\n- deux\n- [ ] à faire\n- [x] fait\n\n> cité\n'
    )
  })

  test('les lignes vides écrites entre deux textes reviennent', () => {
    const blocks = [newBlock('p', 'a'), newBlock('p'), newBlock('p'), newBlock('p', 'b')]
    const body = serializeNote({ ...parseNote(''), blocks })
    assert.deepEqual(
      parseNote(body).blocks.map(({ text }) => text),
      ['a', '', '', 'b']
    )
  })

  test('un texte qui ressemble à une marque reste un texte', () => {
    for (const text of [
      '# pas un titre',
      '- pas une liste',
      '> non',
      '---',
      '```',
      '<div>',
      '[ ] x'
    ]) {
      for (const kind of ['p', 'li'] as const) {
        const body = serializeNote({ ...parseNote(''), blocks: [newBlock(kind, text)] })
        const [block] = parseNote(body).blocks
        assert.ok(block)
        assert.equal(block.kind, kind, body)
      }
    }
  })

  test('cocher ne change que la case, et la marque d’origine reste', () => {
    const note = parseNote('* [ ] a\n### Petit titre\n')
    const [check, title] = note.blocks
    assert.ok(check && title)
    const blocks = [editBlock(check, { isDone: true }), editBlock(title, { text: 'Autre' })]
    assert.equal(serializeNote({ ...note, blocks }), '* [x] a\n### Autre\n')
  })

  test('extrait : le premier texte, sans ses signes', () => {
    assert.equal(
      noteExcerpt('\n\n---\n\n- **Clients** et [liens](https://a.fr)\n'),
      'Clients et liens'
    )
    assert.equal(noteExcerpt(''), '')
  })
})

const run = (text: string, marks: Partial<NoteRun> = {}): NoteRun => ({
  ...plainRun(text),
  ...marks
})

describe('gras, italique et liens', () => {
  test('lecture', () => {
    assert.deepEqual(parseInline('a **b** _c_ ***d***'), [
      run('a '),
      run('b', { isBold: true }),
      run(' '),
      run('c', { isItalic: true }),
      run(' '),
      run('d', { isBold: true, isItalic: true })
    ])
    assert.deepEqual(parseInline('[a **b**](https://c.fr)'), [
      run('a ', { href: 'https://c.fr' }),
      run('b', { href: 'https://c.fr', isBold: true })
    ])
    assert.deepEqual(parseInline('Voir https://a.fr/b_c_d.'), [
      run('Voir '),
      run('https://a.fr/b_c_d', { href: 'https://a.fr/b_c_d' }),
      run('.')
    ])
  })

  test('ce qui n’est pas une mise en forme reste un texte', () => {
    for (const text of [
      '2 * 3 * 4',
      'mon_nom_de_fichier',
      '** a **',
      'un * seul',
      '[x] y',
      'a < b'
    ]) {
      assert.deepEqual(parseInline(text), [run(text)], text)
      assert.equal(serializeInline([run(text)]), text, text)
    }
  })

  test('code, image, balise et lien dangereux : tels quels', () => {
    for (const text of [
      '`a*b*`',
      '![i](a.png)',
      '<b>',
      '[x](javascript:alert(1))',
      '[x](note.md)'
    ]) {
      assert.deepEqual(parseInline(text), [run(text, { isVerbatim: true })], text)
    }
  })

  test('écriture : se relit à l’identique', () => {
    const samples: NoteRun[][] = [
      [run('gras', { isBold: true }), run('collé')],
      [run('a', { isBold: true }), run('b', { isBold: true, isItalic: true }), run('c')],
      [run('a', { isItalic: true }), run('b', { isBold: true, isItalic: true })],
      [run('*étoiles* et _soulignés_ `et code`')],
      [run('[crochets](x)')],
      [run('lien', { href: 'https://a.fr/(b' }), run(' fin')],
      [run('antislash \\* fin')]
    ]
    for (const runs of samples) {
      const text = serializeInline(runs)
      assert.deepEqual(parseInline(text), mergeRuns(runs), text)
    }
  })

  test('écriture au hasard : aucun signe ne s’ajoute au texte', () => {
    const words = ['a', 'b c', '*', '_', 'x_y', '**', ' ', '`', '[z]', '\\', '(', 'é', '<']
    let seed = 11
    const random = (count: number): number => (seed = (seed * 48271) % 2147483647) % count
    let exact = 0
    for (let i = 0; i < 2000; i++) {
      const runs = Array.from({ length: 1 + random(5) }, () =>
        run(words[random(words.length)] ?? '', {
          isBold: random(3) === 0,
          isItalic: random(3) === 0,
          href: random(6) === 0 ? 'https://a.fr' : null
        })
      )
      const read = parseInline(serializeInline(runs))
      if (runsText(read) === runsText(runs)) exact++
    }
    assert.equal(exact, 2000)
  })

  test('une adresse tapée devient un lien, sans signe ajouté', () => {
    assert.equal(serializeInline([run('voir https://a.fr/b_c_d ok')]), 'voir https://a.fr/b_c_d ok')
    assert.equal(serializeInline([run('*a* https://a.fr/b_c')]), '\\*a\\* https://a.fr/b_c')
  })

  test('une espace au bord du gras passe à côté', () => {
    assert.equal(serializeInline([run('a'), run(' b ', { isBold: true }), run('c')]), 'a **b** c')
  })

  test('texte tapé avec ses signes', () => {
    const typed = [run('un **mot**')]
    assert.equal(hasTypedMarks(typed), true)
    assert.equal(runsText(applyTypedMarks(typed)), 'un mot')
    assert.equal(hasTypedMarks([run('2 * 3')]), false)
  })

  test('couper un texte garde sa mise en forme', () => {
    const runs = parseInline('ab **cd** ef')
    assert.equal(serializeInline(sliceRuns(runs, 1, 4)), 'b **c**')
    assert.equal(serializeInline(sliceRuns(runs, 4)), '**d** ef')
  })

  test('texte affiché', () => {
    const [block] = parseNote('- un **mot** \\*ici\\*').blocks
    assert.ok(block)
    assert.equal(blockText(block), 'un mot *ici*')
  })
})
