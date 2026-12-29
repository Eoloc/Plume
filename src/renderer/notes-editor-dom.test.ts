// Tests des lignes de l'éditeur de Notes, lancés par npm test (PLU-131).

import assert from 'node:assert/strict'
import { before, describe, test } from 'node:test'
import { parseHTML } from 'linkedom'
import { parseInline, plainRun, serializeInline } from '../shared/notes-inline.ts'
import { newBlock, parseNote } from '../shared/notes-markdown.ts'
import { createBlock, hasForeignNodes, pointIn, readRuns, typedRuns } from './notes-editor-dom.ts'

before(() => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>')
  Object.assign(globalThis, { document })
})

const written = (text: string): HTMLElement => createBlock(newBlock('p', text)).text

describe('du bloc au DOM, et retour', () => {
  test('ce qui est montré se réécrit à l’identique', () => {
    for (const text of [
      'simple',
      'un **gras** et *italique* `code` fin',
      '[lien](https://a.fr/b) et https://plume.fr.',
      '***tout***',
      '![image](a.png) <kbd>Ctrl</kbd> [[interne]]'
    ]) {
      assert.equal(serializeInline(readRuns(written(text))), text)
    }
  })

  test('un texte n’est jamais du HTML', () => {
    const text = '<img src=x onerror=alert(1)> <script>alert(1)</script>'
    const element = written(text)
    assert.equal(element.textContent, text)
    assert.equal(element.querySelector('img, script'), null)
    const raw = parseNote('<img src=x onerror=alert(1)>').blocks[0]
    assert.ok(raw)
    assert.equal(createBlock(raw).root.querySelector('img'), null)
  })

  test('un lien n’a pas de href', () => {
    const link = written('[a](https://a.fr)').querySelector('a')
    assert.ok(link)
    assert.equal(link.hasAttribute('href'), false)
    assert.equal(link.dataset['href'], 'https://a.fr')
  })

  test('une adresse modifiée reste une adresse', () => {
    const element = written('https://a.fr')
    const link = element.querySelector('a')
    assert.ok(link)
    link.textContent = 'https://a.fr/page'
    assert.equal(serializeInline(readRuns(element)), 'https://a.fr/page')
  })

  test('le code modifié reste du code, ou redevient du texte', () => {
    const element = written('`ab`')
    const code = element.querySelector('code')
    assert.ok(code)
    code.textContent = '`abc`'
    assert.equal(serializeInline(readRuns(element)), '`abc`')
    code.textContent = '`abc` suite'
    assert.deepEqual(readRuns(element), parseInline('`abc` suite'))
  })

  test('une balise venue d’ailleurs est repérée', () => {
    const element = written('a **b**')
    assert.equal(hasForeignNodes(element), false)
    element.append(document.createElement('span'))
    assert.equal(hasForeignNodes(element), true)
  })
})

describe('correcteur', () => {
  test('ne regarde ni le code, ni un bloc montré tel quel', () => {
    const element = written('un `cdoe` là')
    assert.equal(element.querySelector('code')?.getAttribute('spellcheck'), 'false')
    assert.equal(element.hasAttribute('spellcheck'), false)
    const [table, text] = parseNote('| a |\n|---|\n\ntexte').blocks.map(createBlock)
    assert.equal(table?.root.getAttribute('spellcheck'), 'false')
    assert.equal(text?.root.hasAttribute('spellcheck'), false)
  })
})

describe('mise en forme tapée', () => {
  test('appliquée au dernier signe seulement', () => {
    const bold = typedRuns([plainRun('un **gras**')], '*')
    assert.equal(bold?.at(-1)?.isBold, true)
    assert.equal(typedRuns([plainRun('un **gras**')], 'x'), null)
    assert.equal(typedRuns([plainRun('2 * 3 *')], '*'), null)
    assert.equal(typedRuns([plainRun('`code`')], '`')?.[0]?.isVerbatim, true)
  })
})

describe('place du curseur', () => {
  test('entre deux morceaux, à la fin du premier', () => {
    const element = written('ab**cd**')
    const [node, offset] = pointIn(element, 2)
    assert.equal(node.textContent, 'ab')
    assert.equal(offset, 2)
    assert.equal(pointIn(element, 3)[0].textContent, 'cd')
    assert.equal(pointIn(written(''), 0)[1], 0)
  })
})
