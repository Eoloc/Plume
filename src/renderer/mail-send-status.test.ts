// Tests de la ligne d'envoi de Plume Mail (src/renderer/mail-send-status.ts),
// lancés par npm test. linkedom fournit le DOM ; les minuteries et l'horloge
// de Node sont simulées (mock.timers) pour faire passer les secondes.

import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, mock, test } from 'node:test'
import { parseHTML } from 'linkedom'
import { startSend, type SendApi } from './mail-send-status.ts'

const DELAY_MS = 5000

// Le message et le résultat, réduits à ce que la ligne regarde.
interface Outgoing {
  sendId: string
}
type SendResult = { status: 'sent' } | { status: 'cancelled' } | { status: 'failed'; error: string }

const page = parseHTML(
  '<!doctype html><html><body><div data-toasts></div><div id="conversation"></div></body></html>'
)
Object.assign(globalThis, { document: page.document })

function outgoing(sendId: string): Outgoing {
  return { sendId }
}

// Le main simulé : chaque envoi attend qu'un test donne son résultat ;
// « Annuler » réussit tant que le délai court (sauf late).
function fakeMain(options: { late?: boolean } = {}): {
  api: SendApi<Outgoing, SendResult>
  cancelled: string[]
  finish: (sendId: string, result: SendResult) => void
} {
  const pending = new Map<string, (result: SendResult) => void>()
  const cancelled: string[] = []
  const finish = (sendId: string, result: SendResult): void => {
    pending.get(sendId)?.(result)
    pending.delete(sendId)
  }
  return {
    cancelled,
    finish,
    api: {
      send: (message) =>
        new Promise((resolve) => {
          pending.set(message.sendId, resolve)
        }),
      cancelSend: (sendId) => {
        cancelled.push(sendId)
        if (options.late) return Promise.resolve(false)
        finish(sendId, { status: 'cancelled' })
        return Promise.resolve(true)
      }
    }
  }
}

// Laisse passer les promesses en attente.
async function settle(): Promise<void> {
  for (let index = 0; index < 5; index++) await Promise.resolve()
}

const shownText = (line: HTMLElement): string =>
  line.querySelector('.mail-send-status__text')?.textContent ?? ''
const spokenText = (line: HTMLElement): string =>
  line.querySelector('.mail-sr-only')?.textContent ?? ''

function cancelButton(line: HTMLElement): HTMLButtonElement {
  const button = line.querySelector<HTMLButtonElement>('.mail-send-status__cancel')
  assert.ok(button)
  return button
}

function click(element: HTMLElement): void {
  element.dispatchEvent(new page.window.Event('click'))
}

// Une bulle en attente, comme dans la conversation, avec sa ligne dessous.
function bubbleWith(line: HTMLElement): HTMLElement {
  const bubble = page.document.createElement('article')
  bubble.className = 'mail-bubble is-pending'
  bubble.append(line)
  page.document.getElementById('conversation')?.append(bubble)
  return bubble
}

const toasts = (): number => page.document.querySelector('[data-toasts]')?.children.length ?? -1

describe('startSend', () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] })
    page.document.getElementById('conversation')?.replaceChildren()
  })
  afterEach(() => {
    mock.timers.reset()
  })

  test('la ligne apparaît sous la bulle et son décompte descend', () => {
    const { api } = fakeMain()
    const status = startSend(outgoing('a'), api, DELAY_MS)
    const bubble = bubbleWith(status.line)
    assert.equal(status.line.parentElement, bubble)
    assert.equal(status.line.getAttribute('aria-live'), 'polite')
    assert.equal(shownText(status.line), 'Envoi dans 5 s')
    assert.equal(cancelButton(status.line).hidden, false)
    mock.timers.tick(1000)
    assert.equal(shownText(status.line), 'Envoi dans 4 s')
    mock.timers.tick(3000)
    assert.equal(shownText(status.line), 'Envoi dans 1 s')
    // Le délai est passé : on attend Gmail, « Annuler » n'a plus de sens.
    mock.timers.tick(1000)
    assert.equal(shownText(status.line), 'Envoi…')
    assert.equal(cancelButton(status.line).hidden, true)
  })

  test('le lecteur d’écran n’entend que le début et le résultat', async () => {
    const { api, finish } = fakeMain()
    const status = startSend(outgoing('a'), api, DELAY_MS)
    mock.timers.tick(100)
    assert.equal(spokenText(status.line), 'Envoi du message dans 5 secondes.')
    mock.timers.tick(3000)
    // Le décompte change à l'écran, pas dans l'annonce.
    assert.equal(spokenText(status.line), 'Envoi du message dans 5 secondes.')
    mock.timers.tick(2000)
    finish('a', { status: 'sent' })
    await settle()
    assert.equal(spokenText(status.line), 'Envoyé')
  })

  test('« Annuler » appelle cancelSend avec le bon sendId', async () => {
    const { api, cancelled } = fakeMain()
    const status = startSend(outgoing('envoi-42'), api, DELAY_MS)
    bubbleWith(status.line)
    mock.timers.tick(3000)
    click(cancelButton(status.line))
    assert.deepEqual(cancelled, ['envoi-42'])
    assert.deepEqual(await status.result, { status: 'cancelled' })
    // Annulé : la ligne s'en va, la page retire la bulle.
    assert.equal(status.line.isConnected, false)
  })

  test('deux envois rapides : deux lignes indépendantes', async () => {
    const { api, cancelled, finish } = fakeMain()
    const first = startSend(outgoing('premier'), api, DELAY_MS)
    bubbleWith(first.line)
    mock.timers.tick(2000)
    const second = startSend(outgoing('second'), api, DELAY_MS)
    bubbleWith(second.line)
    assert.equal(shownText(first.line), 'Envoi dans 3 s')
    assert.equal(shownText(second.line), 'Envoi dans 5 s')
    // Seul le premier est annulé ; le second continue son décompte.
    click(cancelButton(first.line))
    assert.deepEqual(cancelled, ['premier'])
    assert.deepEqual(await first.result, { status: 'cancelled' })
    mock.timers.tick(1000)
    assert.equal(shownText(second.line), 'Envoi dans 4 s')
    assert.equal(cancelButton(second.line).hidden, false)
    mock.timers.tick(4000)
    finish('second', { status: 'sent' })
    assert.deepEqual(await second.result, { status: 'sent' })
    assert.equal(shownText(second.line), 'Envoyé')
  })

  test('« Envoyé » quelques secondes, puis la ligne s’efface en gardant sa place', async () => {
    const { api, finish } = fakeMain()
    const status = startSend(outgoing('a'), api, DELAY_MS)
    bubbleWith(status.line)
    mock.timers.tick(DELAY_MS)
    finish('a', { status: 'sent' })
    await status.result
    assert.equal(shownText(status.line), 'Envoyé')
    assert.equal(cancelButton(status.line).hidden, true)
    assert.equal(status.line.classList.contains('is-done'), false)
    mock.timers.tick(2500)
    await status.finished
    assert.equal(status.line.classList.contains('is-done'), true)
    assert.equal(status.line.isConnected, true)
  })

  test('trop tard : « Trop tard : le message est parti »', async () => {
    const { api, cancelled, finish } = fakeMain({ late: true })
    const status = startSend(outgoing('a'), api, DELAY_MS)
    bubbleWith(status.line)
    mock.timers.tick(4900)
    click(cancelButton(status.line))
    await settle()
    assert.deepEqual(cancelled, ['a'])
    assert.equal(status.isLate(), true)
    assert.equal(shownText(status.line), 'Trop tard : le message est parti')
    finish('a', { status: 'sent' })
    await status.result
    // Le message est parti : on ne dit pas « Envoyé » à la place.
    assert.equal(shownText(status.line), 'Trop tard : le message est parti')
    assert.equal(spokenText(status.line), 'Trop tard : le message est parti')
  })

  test('erreur : la ligne laisse la place au message d’erreur de la bulle', async () => {
    const { api, finish } = fakeMain()
    const status = startSend(outgoing('a'), api, DELAY_MS)
    bubbleWith(status.line)
    mock.timers.tick(DELAY_MS)
    finish('a', { status: 'failed', error: 'offline' })
    assert.deepEqual(await status.result, { status: 'failed', error: 'offline' })
    assert.equal(status.line.isConnected, false)
  })

  test('aucune notification en bas de la page pour un envoi', async () => {
    const { api, finish } = fakeMain()
    const sent = startSend(outgoing('a'), api, DELAY_MS)
    const undone = startSend(outgoing('b'), api, DELAY_MS)
    const failed = startSend(outgoing('c'), api, DELAY_MS)
    click(cancelButton(undone.line))
    mock.timers.tick(DELAY_MS)
    finish('a', { status: 'sent' })
    finish('c', { status: 'failed', error: 'unknown' })
    await Promise.all([sent.result, undone.result, failed.result])
    mock.timers.tick(5000)
    assert.equal(toasts(), 0)
  })
})
