// Tests de la liste des fils et des en-têtes de Plume Mail (src/shared/mail-list.ts),
// lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import {
  applyThreadAction,
  decodeEntities,
  displayName,
  emailAddress,
  matchesFolder,
  mergeThreads,
  splitAddresses
} from '../../shared/mail-list.ts'

function thread(accountId: string, id: string, date: number): MailThread {
  return {
    accountId,
    id,
    subject: id,
    snippet: '',
    senders: [],
    recipients: [],
    date,
    messageCount: 1,
    unread: false,
    starred: false,
    inInbox: true,
    inTrash: false,
    addresses: []
  }
}

const ids = (threads: readonly MailThread[]): string[] => threads.map(({ id }) => id)

describe('mergeThreads', () => {
  test('réunit les comptes, du plus récent au plus ancien', () => {
    const perso = [thread('perso', 'p1', 50), thread('perso', 'p2', 10)]
    const pro = [thread('pro', 'b1', 40), thread('pro', 'b2', 20)]
    const merged = mergeThreads([
      { threads: perso, hasMore: false },
      { threads: pro, hasMore: false }
    ])
    assert.deepEqual(ids(merged), ['p1', 'b1', 'b2', 'p2'])
  })

  test("s'arrête au plus ancien fil chargé d'un compte qui en a encore", () => {
    // Le compte pro a d'autres fils, plus anciens que 30 mais peut-être plus
    // récents que 10 : le fil p2 (10) attend le chargement suivant.
    const merged = mergeThreads([
      { threads: [thread('perso', 'p1', 50), thread('perso', 'p2', 10)], hasMore: false },
      { threads: [thread('pro', 'b1', 40), thread('pro', 'b2', 30)], hasMore: true }
    ])
    assert.deepEqual(ids(merged), ['p1', 'b1', 'b2'])
  })

  test('prend la limite la plus récente quand plusieurs comptes en ont encore', () => {
    const merged = mergeThreads([
      { threads: [thread('perso', 'p1', 50), thread('perso', 'p2', 35)], hasMore: true },
      { threads: [thread('pro', 'b1', 40), thread('pro', 'b2', 20)], hasMore: true }
    ])
    assert.deepEqual(ids(merged), ['p1', 'b1', 'p2'])
  })

  test('ignore un compte sans fil', () => {
    const merged = mergeThreads([
      { threads: [], hasMore: true },
      { threads: [thread('pro', 'b1', 40)], hasMore: false }
    ])
    assert.deepEqual(ids(merged), ['b1'])
  })
})

describe('en-têtes', () => {
  test('nom affiché', () => {
    assert.equal(displayName('Jean Dupont <jean@exemple.fr>'), 'Jean Dupont')
    assert.equal(displayName('"Dupont, Jean" <jean@exemple.fr>'), 'Dupont, Jean')
    assert.equal(displayName('<jean@exemple.fr>'), 'jean@exemple.fr')
    assert.equal(displayName('jean@exemple.fr'), 'jean@exemple.fr')
  })

  test('adresse e-mail', () => {
    assert.equal(emailAddress('Jean <Jean@Exemple.fr>'), 'jean@exemple.fr')
    assert.equal(emailAddress('jean@exemple.fr'), 'jean@exemple.fr')
  })

  test('liste d’adresses, virgules entre guillemets comprises', () => {
    assert.deepEqual(splitAddresses('"Dupont, Jean" <j@x.fr>, Marie <m@x.fr>'), [
      '"Dupont, Jean" <j@x.fr>',
      'Marie <m@x.fr>'
    ])
    assert.deepEqual(splitAddresses(''), [])
  })

  test('entités HTML des extraits', () => {
    assert.equal(decodeEntities('L&#39;été &amp; l&apos;hiver'), "L'été & l'hiver")
    assert.equal(decodeEntities('&lt;b&gt; &#x41; &inconnue;'), '<b> A &inconnue;')
  })
})

describe('matchesFolder et applyThreadAction', () => {
  test('un fil archivé quitte la boîte de réception, pas « Tous les messages »', () => {
    const archived = applyThreadAction(thread('perso', 'a', 1), 'archive')
    assert.equal(matchesFolder(archived, 'inbox'), false)
    assert.equal(matchesFolder(archived, 'all'), true)
    assert.equal(matchesFolder(applyThreadAction(archived, 'unarchive'), 'inbox'), true)
  })

  test('un fil à la corbeille n’apparaît que dans la corbeille', () => {
    const trashed = applyThreadAction(thread('perso', 't', 1), 'trash')
    for (const folder of ['inbox', 'unread', 'sent', 'all'] as const) {
      assert.equal(matchesFolder(trashed, folder), false, folder)
    }
    assert.equal(matchesFolder(trashed, 'trash'), true)
  })

  test('restaurer un fil le remet dans la boîte de réception', () => {
    const archived = { ...thread('perso', 'r', 1), inInbox: false, inTrash: true }
    const restored = applyThreadAction(archived, 'untrash')
    assert.equal(matchesFolder(restored, 'inbox'), true)
    assert.equal(matchesFolder(restored, 'trash'), false)
  })

  test('lu, non lu, suivi : le fil reste où il est', () => {
    const base = thread('perso', 'l', 1)
    assert.equal(applyThreadAction(base, 'unread').unread, true)
    assert.equal(applyThreadAction({ ...base, unread: true }, 'read').unread, false)
    assert.equal(applyThreadAction(base, 'star').starred, true)
    assert.equal(applyThreadAction({ ...base, starred: true }, 'unstar').starred, false)
    assert.equal(matchesFolder(applyThreadAction(base, 'star'), 'inbox'), true)
  })
})
