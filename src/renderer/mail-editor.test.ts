// Tests de la zone d'écriture de Plume Mail (src/renderer/mail-editor.ts),
// lancés par npm test. Node n'a pas de DOM : linkedom (dépendance de
// développement seulement) analyse le HTML que Chromium produit dans un
// élément contenteditable.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { DOMParser as LinkedomParser } from 'linkedom'
import { editorContent, enterAction, setEditorText, type EnterKey } from './mail-editor.ts'

function editor(html: string): Element {
  const doc = new LinkedomParser().parseFromString(
    `<!doctype html><html><body><div id="editor">${html}</div></body></html>`,
    'text/html'
  ) as unknown as Document
  const root = doc.getElementById('editor')
  assert.ok(root)
  return root
}

describe('editorContent', () => {
  test('lignes de Chromium (div, br) en texte et en HTML', () => {
    const content = editorContent(
      editor('Bonjour<div>à demain</div><div><br></div><div>Alex</div>')
    )
    assert.equal(content.text, 'Bonjour\nà demain\n\nAlex')
    assert.equal(
      content.html,
      '<div dir="ltr">Bonjour<div>à demain</div><div><br></div><div>Alex</div></div>'
    )
    assert.equal(content.isEmpty, false)
  })

  test('gras, italique, lien et liste ; le reste est retiré', () => {
    const content = editorContent(
      editor(
        '<b style="color:red">gras</b> <i>it</i> <span class="x" onclick="alert(1)">simple</span> ' +
          '<a href="https://exemple.fr" onmouseover="x()">site</a>' +
          '<ul><li>un</li><li>deux</li></ul><ol><li>premier</li></ol>'
      )
    )
    assert.equal(
      content.html,
      '<div dir="ltr"><b>gras</b> <i>it</i> simple <a href="https://exemple.fr/">site</a>' +
        '<ul><li>un</li><li>deux</li></ul><ol><li>premier</li></ol></div>'
    )
    assert.equal(
      content.text,
      'gras it simple site (https://exemple.fr/)\n- un\n- deux\n1. premier'
    )
  })

  test('lien javascript: retiré, texte échappé', () => {
    const content = editorContent(editor('<a href="javascript:alert(1)">piège</a> &lt;b&gt;'))
    assert.equal(content.html, '<div dir="ltr">piège &lt;b&gt;</div>')
    assert.equal(content.text, 'piège <b>')
  })

  test('zone vide', () => {
    const content = editorContent(editor('<div><br></div>  '))
    assert.equal(content.isEmpty, true)
    assert.equal(content.html, '')
  })
})

describe('setEditorText', () => {
  test('un texte de plusieurs lignes', () => {
    const root = editor('ancien')
    setEditorText(root, 'Bonjour\n\nà bientôt')
    assert.equal(editorContent(root).text, 'Bonjour\n\nà bientôt')
  })
})

describe('editorContent : sauts de ligne', () => {
  test('Maj+Entrée (saut de ligne dans le texte) devient <br>', () => {
    const content = editorContent(editor('Ligne 1\nLigne 2'))
    assert.equal(content.text, 'Ligne 1\nLigne 2')
    assert.equal(content.html, '<div dir="ltr">Ligne 1<br>Ligne 2</div>')
  })
})

describe('enterAction', () => {
  const plain: EnterKey = {
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false
  }
  const reply = { sendOnEnter: true, inList: false, isMac: false }

  test('réponse : Entrée envoie, Maj+Entrée va à la ligne', () => {
    assert.equal(enterAction(plain, reply), 'send')
    assert.equal(enterAction({ ...plain, shiftKey: true }, reply), 'default')
  })

  test('Ctrl+Entrée envoie toujours (Cmd+Entrée sous macOS)', () => {
    assert.equal(enterAction({ ...plain, ctrlKey: true }, reply), 'send')
    assert.equal(enterAction({ ...plain, ctrlKey: true }, { ...reply, sendOnEnter: false }), 'send')
    assert.equal(enterAction({ ...plain, metaKey: true }, { ...reply, isMac: true }), 'send')
    assert.equal(enterAction({ ...plain, ctrlKey: true }, { ...reply, isMac: true }), 'default')
  })

  test('liste à puces : Entrée crée une puce', () => {
    assert.equal(enterAction(plain, { ...reply, inList: true }), 'default')
  })

  test('composition IME : Entrée lui appartient', () => {
    assert.equal(enterAction({ ...plain, isComposing: true }, reply), 'default')
    assert.equal(enterAction({ ...plain, isComposing: true, ctrlKey: true }, reply), 'default')
  })

  test('nouveau message : Entrée va à la ligne', () => {
    assert.equal(enterAction(plain, { ...reply, sendOnEnter: false }), 'default')
  })
})
