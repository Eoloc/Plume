// Tests des lignes fines de Plume Mail (src/renderer/mail-note.ts, PLU-72),
// lancés par npm test. linkedom fournit le DOM ; les minuteries de Node sont
// simulées (mock.timers) pour faire passer les secondes.
//
// La page (mail.ts) ne se charge pas sous Node (elle parle au main) : une
// petite liste rejoue ce qu'elle fait. Chaque rendu refait toutes les
// conversations (replaceChildren), puis remet les lignes fines à leur place.

import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { parseHTML } from 'linkedom'
import {
  createListNotes,
  createNote,
  NOTE_DURATION_MS,
  threadActionLabel,
  undoLast,
  type ListNotes,
  type Note
} from './mail-note.ts'

const page = parseHTML(
  '<!doctype html><html><body>' +
    '<div data-threads></div>' +
    '<div data-conversation></div>' +
    '<header><div data-compose-note></div><button data-compose-open></button></header>' +
    '<div data-toasts></div>' +
    '</body></html>'
)
Object.assign(globalThis, { document: page.document })

function element(selector: string): HTMLElement {
  const found = page.document.querySelector<HTMLElement>(selector)
  assert.ok(found, selector)
  return found
}

const threadsList = element('[data-threads]')

function click(target: HTMLElement): void {
  target.dispatchEvent(new page.window.Event('click'))
}

function actionOf(note: HTMLElement): HTMLButtonElement {
  const button = note.querySelector<HTMLButtonElement>('.mail-note__action')
  assert.ok(button)
  return button
}

const textOf = (note: Element): string => note.querySelector('.mail-note__text')?.textContent ?? ''

// Une conversation de la liste : sa date, et si elle est encore dans la boîte.
interface Row {
  id: string
  date: number
  inBox: boolean
}

// La liste, comme mail.ts : les conversations de la boîte, de la plus
// récente à la plus ancienne, puis les lignes fines.
function fakeList(ids: readonly string[]): {
  rows: Row[]
  notes: ListNotes
  render: () => void
  shown: () => string[]
  archive: (targets: readonly Row[]) => Note
  fail: (target: Row, retry: () => void) => Note
} {
  const rows = ids.map((id, index) => ({ id, date: 1000 - index * 10, inBox: true }))
  const render = (): void => {
    threadsList.replaceChildren(
      ...rows
        .filter(({ inBox }) => inBox)
        .map(({ id, date }) => {
          const row = page.document.createElement('div')
          row.dataset['thread'] = id
          row.dataset['date'] = String(date)
          return row
        })
    )
    notes.place()
  }
  const notes = createListNotes(threadsList, render)
  // Ce que la liste montre : l'identifiant des conversations, et le texte
  // des lignes fines entre crochets.
  const shown = (): string[] =>
    [...threadsList.children].map((child) =>
      child.hasAttribute('data-thread')
        ? (child.getAttribute('data-thread') ?? '')
        : `[${textOf(child)}]`
    )
  // Archiver : les conversations quittent la liste, une seule ligne fine
  // prend la place de la première ; « Annuler » les fait revenir.
  const archive = (targets: readonly Row[]): Note => {
    for (const row of targets) row.inBox = false
    const [first] = targets
    assert.ok(first)
    const label = threadActionLabel('archive', targets.length, null)
    assert.ok(label)
    const note = notes.add(
      {
        text: label,
        isUndo: true,
        action: {
          label: 'Annuler',
          run: () => {
            for (const row of targets) row.inBox = true
            render()
          }
        }
      },
      first.date
    )
    render()
    return note
  }
  // Gmail refuse : la conversation est revenue, la raison sous elle.
  const fail = (target: Row, retry: () => void): Note => {
    target.inBox = true
    const note = notes.add(
      {
        text: 'Gmail a refusé : Gmail refuse cette demande.',
        tone: 'error',
        action: { label: 'Réessayer', run: retry }
      },
      target.date
    )
    render()
    return note
  }
  render()
  return { rows, notes, render, shown, archive, fail }
}

function row(rows: readonly Row[], id: string): Row {
  const found = rows.find((item) => item.id === id)
  assert.ok(found, id)
  return found
}

describe('lignes fines de la liste', () => {
  let list: ReturnType<typeof fakeList>

  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] })
    list = fakeList(['a', 'b', 'c', 'd'])
  })
  afterEach(() => {
    list.notes.clear()
    mock.timers.reset()
  })

  test('archiver donne une ligne fine à sa place, « Annuler » la remet à la même position', () => {
    const note = list.archive([row(list.rows, 'b')])
    assert.deepEqual(list.shown(), ['a', '[Conversation archivée]', 'c', 'd'])
    assert.equal(note.element.getAttribute('aria-live'), 'polite')
    assert.equal(note.element.getAttribute('role'), 'listitem')
    click(actionOf(note.element))
    assert.deepEqual(list.shown(), ['a', 'b', 'c', 'd'])
    assert.equal(note.isOpen(), false)
  })

  test('trois conversations choisies : une seule ligne, à la place de la première', () => {
    list.archive([row(list.rows, 'b'), row(list.rows, 'c'), row(list.rows, 'd')])
    assert.deepEqual(list.shown(), ['a', '[3 conversations archivées]'])
  })

  test('deux actions de suite : deux lignes, chacune annule seulement la sienne', () => {
    const first = list.archive([row(list.rows, 'b')])
    const second = list.archive([row(list.rows, 'c')])
    assert.deepEqual(list.shown(), ['a', '[Conversation archivée]', '[Conversation archivée]', 'd'])
    click(actionOf(first.element))
    assert.deepEqual(list.shown(), ['a', 'b', '[Conversation archivée]', 'd'])
    assert.equal(second.isOpen(), true)
  })

  test('Z annule la dernière action', () => {
    list.archive([row(list.rows, 'a')])
    list.archive([row(list.rows, 'c')])
    assert.equal(undoLast(), true)
    assert.deepEqual(list.shown(), ['[Conversation archivée]', 'b', 'c', 'd'])
    assert.equal(undoLast(), true)
    assert.deepEqual(list.shown(), ['a', 'b', 'c', 'd'])
    // Plus rien à annuler : la touche est laissée à la page.
    assert.equal(undoLast(), false)
  })

  test('une actualisation de la liste garde la ligne fine à sa place', () => {
    const note = list.archive([row(list.rows, 'b')])
    // La liste relue (PLU-68) : b n'y est plus, un nouveau mail arrive en haut.
    list.rows.splice(1, 1)
    list.rows.unshift({ id: 'nouveau', date: 2000, inBox: true })
    list.render()
    assert.deepEqual(list.shown(), ['nouveau', 'a', '[Conversation archivée]', 'c', 'd'])
    assert.equal(note.isOpen(), true)
  })

  test('changer de boîte retire les lignes fines', () => {
    const note = list.archive([row(list.rows, 'b')])
    list.notes.clear()
    list.render()
    assert.deepEqual(list.shown(), ['a', 'c', 'd'])
    assert.equal(note.isOpen(), false)
    assert.equal(undoLast(), false)
  })

  test('un échec fait revenir la conversation, avec la raison en dessous', () => {
    const archived = list.archive([row(list.rows, 'b')])
    // Gmail refuse : la ligne fine s'en va, la conversation revient.
    archived.close()
    let retried = 0
    const failure = list.fail(row(list.rows, 'b'), () => {
      retried++
    })
    assert.deepEqual(list.shown(), [
      'a',
      'b',
      '[Gmail a refusé : Gmail refuse cette demande.]',
      'c',
      'd'
    ])
    assert.ok(failure.element.classList.contains('mail-note--error'))
    assert.equal(actionOf(failure.element).textContent, 'Réessayer')
    // « Réessayer » n'annule rien : Z ne le lance pas.
    assert.equal(undoLast(), false)
    click(actionOf(failure.element))
    assert.equal(retried, 1)
    assert.deepEqual(list.shown(), ['a', 'b', 'c', 'd'])
  })

  test('la ligne s’efface après 8 s, mais pas tant que la souris est dessus', () => {
    const note = list.archive([row(list.rows, 'b')])
    note.element.dispatchEvent(new page.window.Event('mouseenter'))
    mock.timers.tick(NOTE_DURATION_MS + 5000)
    assert.equal(note.isOpen(), true)
    note.element.dispatchEvent(new page.window.Event('mouseleave'))
    mock.timers.tick(2000)
    // En fondu, puis la liste se refait sans elle.
    assert.equal(note.isOpen(), false)
    mock.timers.tick(1000)
    assert.deepEqual(list.shown(), ['a', 'c', 'd'])
  })

  test('sans la souris, elle s’efface d’elle-même', () => {
    const note = list.archive([row(list.rows, 'b')])
    mock.timers.tick(NOTE_DURATION_MS - 1)
    assert.equal(note.isOpen(), true)
    mock.timers.tick(1)
    assert.ok(note.element.classList.contains('is-leaving'))
    mock.timers.tick(1000)
    assert.deepEqual(list.shown(), ['a', 'c', 'd'])
  })

  test('le lecteur d’écran entend la ligne une fois insérée', () => {
    const note = list.archive([row(list.rows, 'b')])
    const spoken = note.element.querySelector('.mail-sr-only')
    assert.ok(spoken)
    assert.equal(spoken.textContent, '')
    mock.timers.tick(100)
    assert.equal(spoken.textContent, 'Conversation archivée')
    assert.equal(
      actionOf(note.element).getAttribute('aria-label'),
      'Annuler : Conversation archivée'
    )
  })
})

describe('libellés', () => {
  test('une, plusieurs, ou toutes celles d’une personne', () => {
    assert.equal(threadActionLabel('archive', 1, null), 'Conversation archivée')
    assert.equal(threadActionLabel('archive', 3, null), '3 conversations archivées')
    assert.equal(
      threadActionLabel('trash', 1, '12 conversations avec Jean'),
      '12 conversations avec Jean placées dans la corbeille'
    )
    assert.equal(threadActionLabel('untrash', 2, null), '2 conversations restaurées')
    assert.equal(
      threadActionLabel('unarchive', 1, null),
      'Conversation remise dans la boîte de réception'
    )
    assert.equal(threadActionLabel('read', 1, null), null)
  })
})

describe('message mis à la corbeille', () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] })
  })
  afterEach(() => {
    mock.timers.reset()
  })

  // Une conversation de trois bulles, comme mail-conversation.ts : la bulle
  // laisse la place à la ligne, et « Annuler » la fait revenir au même endroit.
  test('la ligne remplace la bulle, puis « Annuler » la remet', () => {
    const conversation = element('[data-conversation]')
    const bubbles = ['m1', 'm2', 'm3'].map((id) => {
      const bubble = page.document.createElement('article')
      bubble.dataset['message'] = id
      return bubble
    })
    conversation.replaceChildren(...bubbles)
    const [, middle] = bubbles
    assert.ok(middle)
    const note = createNote({
      text: 'Message placé dans la corbeille',
      isUndo: true,
      action: {
        label: 'Annuler',
        run: () => {
          note.element.replaceWith(middle)
        }
      }
    })
    middle.replaceWith(note.element)
    assert.deepEqual(
      [...conversation.children].map((child) => child.getAttribute('data-message') ?? 'ligne'),
      ['m1', 'ligne', 'm3']
    )
    click(actionOf(note.element))
    assert.deepEqual(
      [...conversation.children].map((child) => child.getAttribute('data-message') ?? 'ligne'),
      ['m1', 'm2', 'm3']
    )
  })

  test('quitter la conversation ferme la ligne : Z ne l’annule plus', () => {
    let undone = 0
    const note = createNote({
      text: 'Message placé dans la corbeille',
      isUndo: true,
      action: {
        label: 'Annuler',
        run: () => {
          undone++
        }
      }
    })
    note.close()
    assert.equal(undoLast(), false)
    assert.equal(undone, 0)
  })
})

describe('brouillons', () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] })
  })
  afterEach(() => {
    mock.timers.reset()
  })

  // Comme mail-new-message.ts : la ligne va dans la zone à côté du bouton
  // « Nouveau message », pendant 5 s.
  test('« Brouillon enregistré · Rouvrir » s’affiche à côté du bouton « Nouveau message »', () => {
    const box = element('[data-compose-note]')
    let reopened = 0
    const note = createNote({
      text: 'Brouillon enregistré',
      durationMs: 5000,
      action: {
        label: 'Rouvrir',
        run: () => {
          reopened++
        }
      }
    })
    box.replaceChildren(note.element)
    assert.equal(box.nextElementSibling, element('[data-compose-open]'))
    assert.equal(textOf(note.element), 'Brouillon enregistré')
    click(actionOf(note.element))
    assert.equal(reopened, 1)
    assert.equal(box.children.length, 0)
    assert.equal(element('[data-toasts]').children.length, 0)
  })

  test('« Brouillon supprimé », sans bouton, s’efface après 5 s', () => {
    const box = element('[data-compose-note]')
    const note = createNote({ text: 'Brouillon supprimé', durationMs: 5000 })
    box.replaceChildren(note.element)
    assert.equal(note.element.querySelector('button'), null)
    mock.timers.tick(5000)
    mock.timers.tick(1000)
    assert.equal(box.children.length, 0)
  })
})
