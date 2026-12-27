// Tests des dossiers de chaque compte (src/shared/mail-folders.ts, PLU-89) :
// arborescence depuis les noms Gmail et les chemins IMAP, boîtes spéciales
// laissées de côté, dossiers Outlook, et ce que devient un fil classé
// (src/shared/mail-list.ts), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { MailThread, MailUserFolder } from '../../shared/mail.ts'
import {
  flatFolders,
  folderLabel,
  folderTree,
  gmailFolders,
  gmailLabelPath,
  imapBoxPath,
  imapFolderId,
  imapFolderPath,
  imapFolders,
  isFolderLabel,
  isMailFolderName,
  outlookFolders,
  type MailFolderNode
} from '../../shared/mail-folders.ts'
import { applyFiling, matchesFolder } from '../../shared/mail-list.ts'
import { messageLabels, messageKey, messageLocalId } from './imap-format.ts'

const ACCOUNT = '0123456789abcdef'

function folder(id: string, path: string[]): MailUserFolder {
  return {
    kind: 'folder',
    accountId: ACCOUNT,
    id,
    name: path.at(-1) ?? '',
    path,
    color: null,
    unread: null
  }
}

// Arborescence résumée : « nom » pour un dossier, « (nom) » pour un groupe.
function shape(nodes: readonly MailFolderNode[]): unknown[] {
  return nodes.map((node) => {
    const name = node.folder ? node.name : `(${node.name})`
    return node.children.length > 0 ? { [name]: shape(node.children) } : name
  })
}

function thread(more: Partial<MailThread> = {}): MailThread {
  return {
    accountId: ACCOUNT,
    id: 't1',
    threadIds: ['t1'],
    subject: 'Facture',
    snippet: '',
    senders: [],
    recipients: [],
    date: 1,
    firstDate: 1,
    messageCount: 1,
    lastIsOwn: false,
    unread: false,
    starred: false,
    inInbox: true,
    inTrash: false,
    addresses: [],
    correspondents: [],
    isNewsletter: false,
    messageIds: [],
    citedIds: [],
    firstSender: '',
    isForward: false,
    forwardTo: [],
    folders: [],
    category: 'primary',
    categorySender: '',
    categoryDate: 1,
    ...more
  }
}

describe('Gmail', () => {
  test('chemin d’un libellé découpé aux « / »', () => {
    assert.deepEqual(gmailLabelPath('Factures/2026/Janvier'), ['Factures', '2026', 'Janvier'])
    assert.deepEqual(gmailLabelPath(' Perso / Voyages '), ['Perso', 'Voyages'])
    assert.deepEqual(gmailLabelPath('a//b/'), ['a', 'b'])
  })

  test('seuls les libellés de l’utilisateur sont des dossiers, avec leur couleur', () => {
    const folders = gmailFolders([
      { id: 'INBOX', name: 'INBOX', type: 'system' },
      { id: 'CATEGORY_PROMOTIONS', name: 'CATEGORY_PROMOTIONS', type: 'system' },
      { id: 'Label_1', name: 'Factures/2026', type: 'user', color: { backgroundColor: '#fb4c2f' } },
      { id: 'Label_2', name: 'Perso', type: 'user', color: { backgroundColor: 'red;x' } },
      { id: 'Label_3', name: '   ', type: 'user' }
    ])
    assert.deepEqual(folders, [
      { id: 'Label_1', path: ['Factures', '2026'], color: '#fb4c2f' },
      { id: 'Label_2', path: ['Perso'], color: null }
    ])
  })

  test('libellés de boîte et d’état ne sont pas des dossiers', () => {
    for (const label of ['INBOX', 'SENT', 'TRASH', 'SPAM', 'UNREAD', 'STARRED', 'IMPORTANT']) {
      assert.equal(isFolderLabel(label), false, label)
    }
    assert.equal(isFolderLabel('CATEGORY_SOCIAL'), false)
    assert.equal(isFolderLabel('Label_12'), true)
    assert.equal(isFolderLabel('#INBOX.Factures'), true)
  })

  test('arborescence a/b/c, parents absents réunis en groupes, triée par nom', () => {
    const tree = folderTree([
      folder('3', ['a', 'b', 'c']),
      folder('1', ['a']),
      folder('4', ['Zèbre']),
      folder('5', ['éclair']),
      folder('6', ['x', 'y'])
    ])
    assert.deepEqual(shape(tree), [{ a: [{ '(b)': ['c'] }] }, 'éclair', { '(x)': ['y'] }, 'Zèbre'])
  })

  test('liste à plat dans l’ordre de l’arborescence', () => {
    const flat = flatFolders([folder('2', ['a', 'b']), folder('1', ['a']), folder('0', ['0'])])
    assert.deepEqual(
      flat.map(({ id }) => id),
      ['0', '1', '2']
    )
    assert.equal(folderLabel(folder('2', ['a', 'b'])), 'a / b')
  })
})

describe('IMAP', () => {
  test('chemin découpé au délimiteur du serveur (« . » ou « / »)', () => {
    assert.deepEqual(imapBoxPath('Factures.2026', '.'), ['Factures', '2026'])
    assert.deepEqual(imapBoxPath('Factures/2026', '/'), ['Factures', '2026'])
    assert.deepEqual(imapBoxPath('Factures.2026', '/'), ['Factures.2026'])
    assert.deepEqual(imapBoxPath('Seul', null), ['Seul'])
  })

  test('préfixe INBOX retiré (serveurs Courier)', () => {
    assert.deepEqual(imapBoxPath('INBOX.Factures.2026', '.'), ['Factures', '2026'])
    assert.deepEqual(imapBoxPath('INBOX', '.'), ['INBOX'])
  })

  test('identifiant « # » + chemin', () => {
    assert.equal(imapFolderId('Factures/2026'), '#Factures/2026')
    assert.equal(imapFolderPath('#Factures/2026'), 'Factures/2026')
    assert.equal(imapFolderPath('Label_1'), null)
    assert.equal(imapFolderPath('#'), null)
  })

  test('boîte de réception, boîtes spéciales et \\Noselect laissées de côté', () => {
    const folders = imapFolders(
      [
        { path: 'INBOX', delimiter: '.' },
        { path: 'INBOX.Sent', delimiter: '.', specialUse: '\\Sent' },
        { path: 'Corbeille', delimiter: '.' },
        { path: 'Archives', delimiter: '.', specialUse: '\\Archive' },
        { path: 'Spam', delimiter: '.', specialUse: '\\Junk' },
        { path: 'Projets', delimiter: '.', flags: new Set(['\\Noselect', '\\HasChildren']) },
        { path: 'Projets.Plume', delimiter: '.', flags: new Set(['\\HasNoChildren']) },
        { path: 'INBOX.Factures', delimiter: '.' },
        { path: 'Fantôme', delimiter: '.', flags: ['\\NonExistent'] }
      ],
      new Set(['Corbeille'])
    )
    assert.deepEqual(folders, [
      { id: '#Projets.Plume', path: ['Projets', 'Plume'], boxPath: 'Projets.Plume' },
      { id: '#INBOX.Factures', path: ['Factures'], boxPath: 'INBOX.Factures' }
    ])
    // Le parent \Noselect devient un groupe de l'arborescence.
    const tree = folderTree(folders.map(({ id, path }) => folder(id, path)))
    assert.deepEqual(shape(tree), ['Factures', { '(Projets)': ['Plume'] }])
  })

  test('un message dans un dossier porte son libellé, sans INBOX', () => {
    const key = messageKey('<m1@x.fr>', 'inbox:1:1')
    const labels = messageLabels({
      id: messageLocalId(key),
      key,
      messageId: '<m1@x.fr>',
      inReplyTo: '',
      references: '',
      subject: 'Facture',
      from: 'a@x.fr',
      to: 'b@x.fr',
      cc: '',
      replyTo: '',
      date: 0,
      snippet: '',
      listUnsubscribe: false,
      autoSubmitted: '',
      authenticationResults: [],
      seen: true,
      flagged: false,
      draft: false,
      places: [{ box: '#Factures', uid: 3 }]
    })
    assert.deepEqual(labels, ['#Factures'])
  })
})

describe('Outlook', () => {
  test('chemin d’après les parents, dossiers connus laissés de côté', () => {
    const folders = outlookFolders(
      [
        { id: 'root-inbox', displayName: 'Boîte de réception', parentFolderId: 'root' },
        { id: 'f1', displayName: 'Factures', parentFolderId: 'root', unreadItemCount: 2 },
        { id: 'f2', displayName: '2026', parentFolderId: 'f1', unreadItemCount: 0 },
        { id: 'f3', displayName: 'Clients', parentFolderId: 'root-inbox' }
      ],
      new Set(['root-inbox'])
    )
    assert.deepEqual(folders, [
      { id: 'f1', path: ['Factures'], unread: 2 },
      { id: 'f2', path: ['Factures', '2026'], unread: 0 },
      { id: 'f3', path: ['Boîte de réception', 'Clients'], unread: null }
    ])
  })
})

describe('noms de dossiers', () => {
  test('un seul niveau, sans caractère de contrôle', () => {
    assert.equal(isMailFolderName('Factures 2026'), true)
    assert.equal(isMailFolderName('  '), false)
    assert.equal(isMailFolderName('a/b'), false)
    assert.equal(isMailFolderName('a\\b'), false)
    assert.equal(isMailFolderName('a\nb'), false)
    assert.equal(isMailFolderName('x'.repeat(201)), false)
  })
})

describe('classer un fil', () => {
  const box = { kind: 'folder', accountId: ACCOUNT, id: 'Label_1' } as const

  test('Gmail : libellés ajoutés et retirés, archiver aussi', () => {
    const filed = applyFiling(thread({ folders: ['Label_2'] }), {
      add: ['Label_1'],
      remove: ['Label_2', 'INBOX']
    })
    assert.deepEqual(filed.folders, ['Label_1'])
    assert.equal(filed.inInbox, false)
    assert.equal(matchesFolder(filed, box), true)
    assert.equal(matchesFolder(filed, 'primary'), false)
  })

  test('IMAP, Outlook : déplacé, puis remis où il était', () => {
    const moved = applyFiling(thread(), { move: '#Factures' })
    assert.deepEqual(moved.folders, ['#Factures'])
    assert.equal(moved.inInbox, false)
    assert.equal(matchesFolder(moved, 'primary'), false)
    const back = applyFiling(moved, { move: 'inbox' })
    assert.deepEqual(back.folders, [])
    assert.equal(back.inInbox, true)
    const archived = applyFiling(moved, { move: 'archive' })
    assert.equal(archived.inInbox, false)
    assert.deepEqual(archived.folders, [])
  })

  test('un dossier ne garde que les fils de son compte, hors corbeille', () => {
    assert.equal(matchesFolder(thread({ folders: ['Label_1'] }), box), true)
    assert.equal(matchesFolder(thread({ folders: ['Label_1'], inTrash: true }), box), false)
    assert.equal(
      matchesFolder(thread({ folders: ['Label_1'], accountId: 'fedcba9876543210' }), box),
      false
    )
  })
})
