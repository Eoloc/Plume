// Tests de la lecture des messages bruts (src/main/mail/mime-read.ts), de la
// reconstruction des fils et de la traduction des recherches pour IMAP
// (src/main/mail/imap-format.ts), PLU-73, lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  asGmailMessage,
  imapSearch,
  messageKey,
  messageLabels,
  messageLocalId,
  threadIndex,
  type IndexedMessage
} from './imap-format.ts'
import {
  decodeWords,
  findPartById,
  headerParams,
  parseMessage,
  partText,
  snippetOf,
  textPart
} from './mime-read.ts'

// Message de l'index, avec ses champs par défaut.
function message(fields: Partial<IndexedMessage> & { messageId: string }): IndexedMessage {
  const key = messageKey(fields.messageId, `inbox:1:${fields.messageId}`)
  return {
    id: messageLocalId(key),
    key,
    inReplyTo: '',
    references: '',
    subject: 'Sujet',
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
    places: [{ box: 'inbox', uid: 1 }],
    ...fields
  }
}

describe('fils', () => {
  test('une réponse rejoint son message, par References ou In-Reply-To', () => {
    const first = message({ messageId: '<1@x>', date: 1 })
    const reply = message({ messageId: '<2@x>', references: '<1@x>', date: 2 })
    const second = message({ messageId: '<3@x>', inReplyTo: '<2@x>', date: 3 })
    const other = message({ messageId: '<4@x>', subject: 'Autre', date: 4 })
    const threads = threadIndex([second, reply, other, first])
    assert.equal(threads.get(reply.id), threads.get(first.id))
    assert.equal(threads.get(second.id), threads.get(first.id))
    assert.notEqual(threads.get(other.id), threads.get(first.id))
  })

  test('un message cité mais absent relie quand même ses réponses', () => {
    const a = message({ messageId: '<a@x>', references: '<absent@x>', date: 1 })
    const b = message({ messageId: '<b@x>', references: '<absent@x>', date: 2 })
    const threads = threadIndex([a, b])
    assert.equal(threads.get(a.id), threads.get(b.id))
  })

  test('l’objet changé ne sépare pas une réponse de son fil', () => {
    const first = message({ messageId: '<1@x>', subject: 'Réunion', date: 1 })
    const reply = message({
      messageId: '<2@x>',
      subject: 'Nouvel objet',
      inReplyTo: '<1@x>',
      references: '<1@x>',
      date: 2
    })
    const threads = threadIndex([first, reply])
    assert.equal(threads.get(reply.id), threads.get(first.id))
  })

  test('une réponse sans References rejoint le fil du même objet', () => {
    const first = message({ messageId: '<1@x>', subject: 'Devis', date: 1 })
    const orphan = message({ messageId: '<2@x>', subject: 'RE: Devis', date: 2 })
    const unrelated = message({ messageId: '<3@x>', subject: 'Devis', date: 3 })
    const threads = threadIndex([first, orphan, unrelated])
    assert.equal(threads.get(orphan.id), threads.get(first.id))
    // Deux messages du même objet qui ne sont pas des réponses restent séparés.
    assert.notEqual(threads.get(unrelated.id), threads.get(first.id))
  })

  test('les boucles de References ne font pas tourner en rond', () => {
    const a = message({ messageId: '<a@x>', references: '<b@x>', date: 1 })
    const b = message({ messageId: '<b@x>', references: '<a@x>', date: 2 })
    const threads = threadIndex([a, b])
    assert.equal(threads.get(a.id), threads.get(b.id))
  })

  test('identifiants stables, compatibles avec les motifs de Plume Mail', () => {
    const first = message({ messageId: '<1@x>' })
    assert.match(first.id, /^[a-f0-9]{16}$/)
    assert.equal(messageLocalId(messageKey('<1@X>', 'autre')), first.id)
    assert.match(messageKey('', 'inbox:7:42'), /^uid:/)
    const threads = threadIndex([first])
    assert.match(threads.get(first.id) ?? '', /^[a-f0-9]{16}$/)
  })

  test('libellés et en-têtes à la façon de Gmail', () => {
    const unread = message({
      messageId: '<1@x>',
      seen: false,
      flagged: true,
      places: [
        { box: 'inbox', uid: 3 },
        { box: 'sent', uid: 9 }
      ]
    })
    assert.deepEqual(messageLabels(unread), ['INBOX', 'SENT', 'UNREAD', 'STARRED'])
    assert.deepEqual(
      messageLabels(message({ messageId: '<2@x>', places: [{ box: 'archive', uid: 1 }] })),
      []
    )
    assert.deepEqual(
      messageLabels(message({ messageId: '<3@x>', places: [{ box: 'trash', uid: 1 }] })),
      ['TRASH']
    )
    const gmail = asGmailMessage(unread, 'abc')
    assert.equal(gmail.threadId, 'abc')
    assert.ok(
      gmail.payload?.headers?.some(({ name, value }) => name === 'Message-ID' && value === '<1@x>')
    )
  })
})

describe('recherche', () => {
  test('les recherches de Plume Mail', () => {
    assert.deepEqual(imapSearch('rfc822msgid:abc@x.fr', 'moi@x.fr'), {
      header: { 'Message-ID': '<abc@x.fr>' }
    })
    assert.deepEqual(imapSearch('subject:"Devis 2026"', 'moi@x.fr'), { subject: 'Devis 2026' })
    assert.deepEqual(imapSearch('{to:a@x.fr cc:a@x.fr bcc:a@x.fr}', 'moi@x.fr'), {
      or: [{ to: 'a@x.fr' }, { cc: 'a@x.fr' }, { bcc: 'a@x.fr' }]
    })
    assert.deepEqual(imapSearch('from:me facture', 'moi@x.fr'), {
      from: 'moi@x.fr',
      text: 'facture'
    })
  })

  test('les autres syntaxes de Gmail', () => {
    assert.deepEqual(imapSearch('in:inbox label:pro', 'moi@x.fr'), null)
    assert.deepEqual(imapSearch('is:unread', 'moi@x.fr'), { seen: false })
    assert.equal(imapSearch('   ', 'moi@x.fr'), null)
  })
})

const CRLF = (lines: string[]): Buffer => Buffer.from(lines.join('\r\n'), 'utf8')

describe('MIME', () => {
  test('mots encodés et paramètres RFC 2231', () => {
    assert.equal(decodeWords('=?UTF-8?B?w4l0w6k=?= =?UTF-8?Q?_=C3=A0_Paris?='), 'Été à Paris')
    assert.equal(decodeWords('=?ISO-8859-1?Q?Caf=E9?='), 'Café')
    const params = headerParams(
      "attachment; filename*0*=UTF-8''r%C3%A9sum%C3%A9; filename*1=.pdf"
    ).params
    assert.equal(params.get('filename'), 'résumé.pdf')
  })

  test('multipart : texte, HTML et pièce jointe', () => {
    const raw = CRLF([
      'From: =?UTF-8?Q?Ren=C3=A9?= <rene@x.fr>',
      'Subject: Bonjour',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      'préambule',
      '--b1',
      'Content-Type: multipart/alternative; boundary=b2',
      '',
      '--b2',
      'Content-Type: text/plain; charset=iso-8859-1',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Caf=E9 cr=E8me',
      '--b2',
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('<p>Café <b>crème</b></p>').toString('base64'),
      '--b2--',
      '--b1',
      'Content-Type: application/pdf; name="devis.pdf"',
      'Content-Disposition: attachment',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('%PDF-1.4').toString('base64'),
      '--b1--',
      ''
    ])
    const root = parseMessage(raw)
    assert.equal(root.mimeType, 'multipart/mixed')
    assert.ok(root.headers?.some(({ value }) => value === 'René <rene@x.fr>'))
    const plain = textPart(root, 'text/plain')
    assert.ok(plain)
    assert.equal(partText(plain), 'Café crème')
    const html = textPart(root, 'text/html')
    assert.ok(html)
    assert.equal(partText(html), '<p>Café <b>crème</b></p>')
    const pdf = findPartById(root, '2')
    assert.ok(pdf)
    assert.equal(pdf.filename, 'devis.pdf')
    assert.equal(Buffer.from(pdf.body?.data ?? '', 'base64url').toString(), '%PDF-1.4')
    assert.equal(snippetOf(root), 'Café crème')
  })

  test('message simple, et message tronqué (index : seulement le début)', () => {
    const simple = parseMessage(CRLF(['Subject: x', '', 'Bonjour,', 'à demain']))
    assert.equal(simple.partId, '1')
    assert.equal(snippetOf(simple), 'Bonjour, à demain')
    const truncated = parseMessage(
      CRLF([
        'Content-Type: multipart/alternative; boundary=z',
        '',
        '--z',
        'Content-Type: text/html',
        '',
        '<html><style>p{}</style><p>Début &amp; suite',
        ''
      ])
    )
    assert.equal(snippetOf(truncated), 'Début & suite')
  })
})
