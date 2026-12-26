// Tests de la note rapide (PLU-133), lancés par npm test.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import {
  clampQuickNote,
  cornerView,
  finishedNote,
  isInCorner,
  isOnCornerPaper,
  isPassage,
  isQuickNoteBox,
  isQuickNoteText,
  passageBody,
  placeQuickNote,
  QUICK_NOTE_SHADOW,
  QUICK_NOTE_SIZE,
  quickNoteView
} from './quick-note.ts'

const AREA = { x: 240, y: 8, width: 1000, height: 700 }

describe('place de la carte', () => {
  test('en bas à droite de la page, entière', () => {
    assert.deepEqual(placeQuickNote(AREA), { x: 862, y: 342, width: 360, height: 348 })
  })

  test('déplacée, elle ne sort jamais de la page', () => {
    for (const x of [-5000, -300, 0, 400, 5000]) {
      for (const y of [-5000, -100, 0, 300, 5000]) {
        const card = placeQuickNote(AREA, { x, y })
        assert.ok(card.x >= AREA.x && card.x + card.width <= AREA.x + AREA.width)
        assert.ok(card.y >= AREA.y && card.y + card.height <= AREA.y + AREA.height)
      }
    }
    assert.deepEqual(clampQuickNote({ x: 9999, y: 9999 }, AREA), { x: 868, y: 348 })
  })

  test('une petite page la resserre', () => {
    const small = { x: 0, y: 0, width: 300, height: 260 }
    assert.deepEqual(placeQuickNote(small), { x: 18, y: 18, width: 264, height: 224 })
  })

  test('elle garde sa place quand la page change de taille', () => {
    const wider = { ...AREA, width: 1200 }
    const moved = { x: -100, y: -50 }
    assert.equal(placeQuickNote(wider, moved).x - placeQuickNote(AREA, moved).x, 200)
  })

  test('sa vue ajoute la place de son ombre, comme tokens.css', () => {
    const tokens = readFileSync(new URL('../renderer/styles/tokens.css', import.meta.url), 'utf8')
    const { top, side, bottom } = QUICK_NOTE_SHADOW
    for (const [name, value] of [
      ['--quick-shadow-top', top],
      ['--quick-shadow-side', side],
      ['--quick-shadow-bottom', bottom]
    ] as const) {
      assert.ok(tokens.includes(`${name}: ${String(value)}px;`), name)
    }
    const { width, height } = quickNoteView({ x: 0, y: 0, ...QUICK_NOTE_SIZE })
    assert.deepEqual([width, height], [360 + 2 * side, 348 + top + bottom])
  })
})

describe('coin de la page', () => {
  test('les douze derniers pixels, pas plus', () => {
    assert.ok(isInCorner({ x: 1239, y: 707 }, AREA))
    assert.ok(isInCorner({ x: 1228, y: 696 }, AREA))
    assert.ok(!isInCorner({ x: 1227, y: 707 }, AREA))
    assert.ok(!isInCorner({ x: 1239, y: 695 }, AREA))
    assert.ok(!isInCorner({ x: 1240, y: 707 }, AREA))
  })

  test('la feuille est un triangle dans le coin', () => {
    assert.ok(isOnCornerPaper({ x: 1230, y: 690 }, AREA))
    assert.ok(!isOnCornerPaper({ x: 1205, y: 673 }, AREA))
    assert.deepEqual(cornerView(AREA), { x: 1182, y: 650, width: 58, height: 58 })
  })
})

describe('passage gardé d’une page', () => {
  test('une citation, puis le lien', () => {
    const body = passageBody({
      text: '  Un bon lecteur\n\n se   fait oublier. ',
      url: 'https://www.exemple.fr/article?a=1'
    })
    assert.equal(
      body,
      '> Un bon lecteur\n> se fait oublier.\n\n[exemple.fr](https://www.exemple.fr/article?a=1)\n'
    )
  })

  test('le texte du site reste du texte', () => {
    const body = passageBody({
      text: '# [clic](https://piege.fr) <img src=x> **gras**',
      url: 'https://exemple.fr/'
    })
    assert.equal(finishedNote({ title: '', body }).title, 'Passage gardé')
    assert.ok(!/[^\\]\[clic|[^\\]<img|[^\\]\*\*gras/.test(body), body)
  })

  test('seules les pages web', () => {
    assert.ok(isPassage({ text: 'a', url: 'https://exemple.fr' }))
    for (const url of ['file:///C:/a', 'javascript:1', 'plume://mail', '']) {
      assert.ok(!isPassage({ text: 'a', url }), url)
    }
    assert.ok(!isPassage({ text: ' ', url: 'https://exemple.fr' }))
  })
})

describe('note refermée', () => {
  test('la première ligne devient le titre', () => {
    assert.deepEqual(finishedNote({ title: '', body: 'Une idée\n\nLa suite\n' }), {
      title: 'Une idée',
      body: 'La suite\n'
    })
    assert.deepEqual(finishedNote({ title: '', body: 'Une idée\n' }), {
      title: 'Une idée',
      body: ''
    })
    assert.deepEqual(finishedNote({ title: ' Titre ', body: 'Texte\n' }), {
      title: 'Titre',
      body: 'Texte\n'
    })
  })

  test('sous un passage, ce qu’on a écrit devient le titre', () => {
    const passage = passageBody({ text: 'Un passage', url: 'https://exemple.fr/' })
    assert.deepEqual(finishedNote({ title: '', body: passage }), {
      title: 'Passage gardé',
      body: passage
    })
    const { title, body } = finishedNote({ title: '', body: `${passage}\nÀ relire\n` })
    assert.equal(title, 'À relire')
    assert.ok(body.startsWith('> Un passage') && !body.includes('À relire'))
  })

  test('une liste donne son titre sans rien perdre', () => {
    assert.deepEqual(finishedNote({ title: '', body: '- lait\n- pain\n' }), {
      title: 'lait',
      body: '- lait\n- pain\n'
    })
  })

  test('une ligne trop longue reste dans le texte', () => {
    const long = 'mot '.repeat(80).trim()
    const { title, body } = finishedNote({ title: '', body: `${long}\n` })
    assert.ok(title.length <= 200 && title.endsWith('…'))
    assert.equal(body, `${long}\n`)
  })

  test('vide, elle reste vide', () => {
    assert.deepEqual(finishedNote({ title: ' ', body: '\n' }), { title: '', body: '\n' })
  })
})

test('messages de la carte', () => {
  assert.ok(isQuickNoteText({ openId: 1, title: '', body: '' }))
  assert.ok(!isQuickNoteText({ openId: 1.5, title: '', body: '' }))
  assert.ok(!isQuickNoteText({ openId: 1, title: 'a'.repeat(201), body: '' }))
  assert.ok(!isQuickNoteText(null))
})

describe('à côté de la page (PLU-134)', () => {
  test('posée, sa vue est exactement sa place, sans ombre', () => {
    const place = { x: 828, y: 8, width: 420, height: 700 }
    assert.deepEqual(quickNoteView(place, 1), place)
  })

  test('place reçue de la carte : seulement des nombres possibles', () => {
    const box = { x: -20, y: 8.5, width: 360, height: 348, docked: 0.4 }
    assert.equal(isQuickNoteBox(box), true)
    for (const wrong of [
      null,
      { x: 1, y: 2 },
      { ...box, width: 0 },
      { ...box, height: Infinity },
      { ...box, height: 1e6 },
      { ...box, docked: 1.2 },
      { ...box, docked: '1' }
    ]) {
      assert.equal(isQuickNoteBox(wrong), false)
    }
  })
})
