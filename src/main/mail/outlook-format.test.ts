// Tests de la traduction de Microsoft Graph pour Plume Mail
// (src/main/mail/outlook-format.ts, PLU-49), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  asGmailMessage,
  formatRecipient,
  graphSearch,
  messageLabels,
  replyThreadIndex,
  searchParam,
  toGraphId,
  toLocalId,
  type GraphMessage,
  type OutlookFolders
} from './outlook-format.ts'

const FOLDERS: OutlookFolders = {
  inbox: 'F-inbox',
  sentitems: 'F-sent',
  deleteditems: 'F-deleted',
  junkemail: 'F-junk',
  drafts: 'F-drafts',
  archive: 'F-archive',
  outbox: 'F-outbox'
}

const ID = 'AAkALgAAAAAAHYQDEapmEc2byACqAC-EWg0Azu_ZG3n5RU2Zx-2bA=='

describe('identifiants', () => {
  test('un identifiant de Graph perd ses « - » et les retrouve', () => {
    const local = toLocalId(ID)
    assert.equal(local.includes('-'), false)
    assert.equal(toGraphId(local), ID)
  })
})

describe('libellés', () => {
  test('boîte de réception, non lu, suivi', () => {
    const message: GraphMessage = {
      id: ID,
      parentFolderId: 'F-inbox',
      isRead: false,
      flag: { flagStatus: 'flagged' }
    }
    assert.deepEqual(messageLabels(message, FOLDERS), ['INBOX', 'UNREAD', 'STARRED'])
  })

  test('archivé : aucun libellé de dossier', () => {
    const message: GraphMessage = { id: ID, parentFolderId: 'F-archive', isRead: true }
    assert.deepEqual(messageLabels(message, FOLDERS), [])
  })

  test('envoyés, éléments supprimés, brouillon', () => {
    assert.deepEqual(messageLabels({ id: ID, parentFolderId: 'F-sent' }, FOLDERS), ['SENT'])
    assert.deepEqual(messageLabels({ id: ID, parentFolderId: 'F-deleted' }, FOLDERS), ['TRASH'])
    assert.deepEqual(
      messageLabels({ id: ID, parentFolderId: 'F-drafts', isDraft: true }, FOLDERS),
      ['DRAFT']
    )
  })
})

describe('adresses', () => {
  test('nom et adresse, nom entre guillemets s’il contient une virgule', () => {
    assert.equal(
      formatRecipient({ emailAddress: { name: 'Jean Dupont', address: 'jean@exemple.fr' } }),
      'Jean Dupont <jean@exemple.fr>'
    )
    assert.equal(
      formatRecipient({ emailAddress: { name: 'Dupont, Jean', address: 'jean@exemple.fr' } }),
      '"Dupont, Jean" <jean@exemple.fr>'
    )
    assert.equal(
      formatRecipient({ emailAddress: { name: 'jean@exemple.fr', address: 'jean@exemple.fr' } }),
      'jean@exemple.fr'
    )
  })
})

describe('message présenté comme un message de Gmail', () => {
  test('en-têtes, libellés, heure et extrait', () => {
    const gmail = asGmailMessage(
      {
        id: ID,
        conversationId: 'AAQkAD-conv=',
        subject: 'Bonjour',
        bodyPreview: 'Salut\r\n  à toi',
        from: { emailAddress: { name: 'Jean', address: 'jean@exemple.fr' } },
        toRecipients: [
          { emailAddress: { name: 'Léa', address: 'lea@exemple.fr' } },
          { emailAddress: { address: 'paul@exemple.fr' } }
        ],
        receivedDateTime: '2026-12-09T10:00:00Z',
        parentFolderId: 'F-inbox',
        isRead: false,
        internetMessageId: '<abc@exemple.fr>',
        singleValueExtendedProperties: [
          { id: 'String 0x1042', value: '<parent@exemple.fr>' },
          { id: 'String 0x1045', value: '<mailto:stop@exemple.fr>' }
        ],
        internetMessageHeaders: [
          { name: 'Received', value: 'from x' },
          { name: 'Authentication-Results', value: 'spf=pass smtp.mailfrom=exemple.fr' }
        ]
      },
      FOLDERS
    )
    assert.equal(gmail.id, toLocalId(ID))
    assert.equal(gmail.threadId, 'AAQkAD.conv=')
    assert.deepEqual(gmail.labelIds, ['INBOX', 'UNREAD'])
    assert.equal(gmail.snippet, 'Salut à toi')
    assert.equal(gmail.internalDate, String(Date.parse('2026-12-09T10:00:00Z')))
    const headers = Object.fromEntries(
      (gmail.payload?.headers ?? []).map(({ name, value }) => [name, value])
    )
    assert.deepEqual(headers, {
      From: 'Jean <jean@exemple.fr>',
      To: 'Léa <lea@exemple.fr>, paul@exemple.fr',
      Subject: 'Bonjour',
      'Message-ID': '<abc@exemple.fr>',
      'In-Reply-To': '<parent@exemple.fr>',
      'List-Unsubscribe': '<mailto:stop@exemple.fr>',
      'Authentication-Results': 'spf=pass smtp.mailfrom=exemple.fr'
    })
  })

  test('Auto-Submitted, quelle que soit l’écriture du nom (PLU-136)', () => {
    for (const name of ['Auto-Submitted', 'auto-submitted']) {
      const gmail = asGmailMessage(
        {
          id: ID,
          singleValueExtendedProperties: [
            {
              id: `String {00020386-0000-0000-c000-000000000046} Name ${name}`,
              value: 'auto-generated'
            }
          ]
        },
        FOLDERS
      )
      const header = gmail.payload?.headers?.find((item) => item.name === 'Auto-Submitted')
      assert.equal(header?.value, 'auto-generated')
    }
  })

  test('en-têtes de désabonnement des en-têtes Internet (PLU-79)', () => {
    const gmail = asGmailMessage(
      {
        id: ID,
        conversationId: 'AAQkAD-conv=',
        parentFolderId: 'F-junk',
        singleValueExtendedProperties: [{ id: 'String 0x1045', value: '<mailto:stop@exemple.fr>' }],
        internetMessageHeaders: [
          { name: 'List-Unsubscribe', value: '<https://autre.exemple.fr/u>' },
          { name: 'list-unsubscribe-post', value: 'List-Unsubscribe=One-Click' },
          { name: 'List-Id', value: 'Nouvelles <nouvelles.exemple.fr>' }
        ]
      },
      FOLDERS
    )
    const headers = (gmail.payload?.headers ?? []).filter(({ name }) => name.startsWith('List-'))
    // List-Unsubscribe des propriétés MAPI d'abord, sans doublon.
    assert.deepEqual(headers, [
      { name: 'List-Unsubscribe', value: '<mailto:stop@exemple.fr>' },
      { name: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
      { name: 'List-Id', value: 'Nouvelles <nouvelles.exemple.fr>' }
    ])
    // Courrier indésirable : jamais de désabonnement.
    assert.ok(gmail.labelIds?.includes('SPAM'))
  })
})

describe('recherche', () => {
  test('rfc822msgid: devient un filtre sur internetMessageId', () => {
    assert.deepEqual(graphSearch('rfc822msgid:abc@exemple.fr', 'moi@outlook.com'), {
      filter: "internetMessageId eq '<abc@exemple.fr>'"
    })
    assert.deepEqual(graphSearch("rfc822msgid:<l'id@x.fr>", 'moi@outlook.com'), {
      filter: "internetMessageId eq '<l''id@x.fr>'"
    })
  })

  test('from:, subject:"…" et me', () => {
    assert.deepEqual(graphSearch('from:jean@x.fr subject:"Le projet"', 'moi@outlook.com'), {
      search: 'from:jean@x.fr subject:"Le projet"'
    })
    assert.deepEqual(graphSearch('from:me to:me', 'moi@outlook.com'), {
      search: 'from:moi@outlook.com to:moi@outlook.com'
    })
  })

  test('{a b} : l’un ou l’autre', () => {
    assert.deepEqual(graphSearch('{to:a@x.fr cc:a@x.fr bcc:a@x.fr}', 'moi@outlook.com'), {
      search: '(to:a@x.fr OR cc:a@x.fr OR bcc:a@x.fr)'
    })
  })

  test('ce qui n’a pas d’équivalent est laissé de côté', () => {
    assert.deepEqual(graphSearch('facture is:unread has:attachment', 'moi@outlook.com'), {
      search: 'facture hasattachments:true'
    })
    assert.equal(graphSearch('is:unread', 'moi@outlook.com'), null)
    assert.equal(graphSearch('  ', 'moi@outlook.com'), null)
  })

  test('guillemets protégés dans $search', () => {
    assert.equal(searchParam('subject:"Le projet"'), '"subject:\\"Le projet\\""')
  })
})

describe('Thread-Index d’une réponse', () => {
  // Bloc d'en-tête : 0x01, l'heure (40 bits de poids fort du FILETIME), un GUID.
  const start = Date.parse('2026-12-01T08:00:00Z')
  const filetime = (BigInt(start) + 11644473600000n) * 10000n
  const header = Buffer.alloc(22)
  header[0] = 1
  header.write((filetime >> 24n).toString(16).padStart(10, '0'), 1, 'hex')
  Buffer.from('0123456789abcdef0123456789abcdef', 'hex').copy(header, 6)
  const parent = header.toString('base64')

  test('l’index du parent, suivi d’un bloc de 5 octets', () => {
    const index = replyThreadIndex(parent, start + 60 * 60 * 1000, 0.5)
    assert.ok(index !== null)
    const bytes = Buffer.from(index, 'base64')
    assert.equal(bytes.length, 27)
    assert.deepEqual(bytes.subarray(0, 22), header)
    // Une heure plus tard : code 0, écart en unités de 2^18 × 100 ns.
    const block = bytes.readUInt32BE(22)
    assert.equal(block >>> 31, 0)
    const delta = BigInt(block) << 18n
    const hour = 60n * 60n * 10000000n
    const gap = delta > hour ? delta - hour : hour - delta
    assert.ok(gap < 1n << 25n)
    assert.equal(bytes[26], 0x80)
  })

  test('un index illisible ne donne rien', () => {
    assert.equal(replyThreadIndex('', Date.now(), 0), null)
    assert.equal(replyThreadIndex(Buffer.alloc(24).toString('base64'), Date.now(), 0), null)
  })
})
