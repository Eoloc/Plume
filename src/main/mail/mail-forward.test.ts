// Tests des transferts de Plume Mail (src/shared/mail-forward.ts, PLU-67),
// lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { MailThread } from '../../shared/mail.ts'
import {
  citedOrder,
  forwardedSearch,
  forwardedStart,
  forwardLineText,
  isForwardMessage,
  isForwardText,
  matchesForwarded,
  parseForwardDate,
  parseForwarded,
  pieceId,
  plainText,
  splitThread,
  threadOfPiece,
  type SplitMessage
} from '../../shared/mail-forward.ts'
import { groupByPeople, groupThreads } from '../../shared/mail-list.ts'

const GMAIL_EN = [
  'Pour info.',
  '',
  '---------- Forwarded message ---------',
  'From: Jean Dupont <jean@exemple.fr>',
  'Date: Mon, Dec 7, 2026 at 10:00 AM',
  'Subject: Projet',
  'To: <moi@exemple.fr>',
  '',
  'Bonjour,',
  'Voici le devis.',
  'À bientôt'
].join('\n')

const PLUME_FR = [
  'Regarde ça',
  '',
  '---------- Message transféré ---------',
  'De : Jean Dupont <jean@exemple.fr>',
  'Date : lun. 7 déc. 2026, 10:00',
  'Objet : Re: Projet',
  'À : moi@exemple.fr',
  '',
  'Le devis est prêt.'
].join('\n')

const OUTLOOK_FR = [
  'Je te transfère.',
  '',
  '________________________________',
  'De : Jean Dupont <jean@exemple.fr>',
  'Envoyé : lundi 7 décembre 2026 10:00',
  'À : Moi <moi@exemple.fr>',
  'Objet : Projet',
  '',
  'Le devis est prêt.'
].join('\n')

describe('reconnaître un transfert', () => {
  test('par le préfixe de son objet', () => {
    for (const subject of ['Fwd: Projet', 'Fw: Projet', 'TR: Projet', 'WG: Projet', 'RV: Projet']) {
      assert.equal(isForwardMessage(subject, ''), true, subject)
    }
    assert.equal(isForwardMessage('Re: Projet', ''), false)
    assert.equal(isForwardMessage('Projet', ''), false)
  })

  test('par le bloc d’en-tête de Gmail, de Plume ou d’Apple Mail', () => {
    assert.equal(isForwardMessage('Projet', GMAIL_EN), true)
    assert.equal(isForwardMessage('Projet', PLUME_FR), true)
    assert.equal(isForwardText('Begin forwarded message:\n\nFrom: a@b.fr'), true)
    // L'extrait de Gmail met tout sur une ligne.
    assert.equal(isForwardText('Pour info ---------- Forwarded message --------- From: Jean'), true)
  })

  test('une réponse qui cite un transfert n’en est pas un', () => {
    assert.equal(isForwardMessage('Re: Fwd: Projet', ''), false)
    assert.equal(isForwardMessage('Re: Projet', GMAIL_EN), false)
  })

  test('l’en-tête d’Outlook seul ne suffit pas (c’est aussi celui d’une réponse)', () => {
    assert.equal(isForwardMessage('Projet', OUTLOOK_FR), false)
    assert.equal(isForwardMessage('TR: Projet', OUTLOOK_FR), true)
  })
})

describe('parseForwarded', () => {
  test('bloc de Gmail (anglais)', () => {
    const header = parseForwarded(GMAIL_EN, false)
    assert.ok(header)
    assert.equal(header.from, 'Jean Dupont <jean@exemple.fr>')
    assert.equal(header.subject, 'Projet')
    assert.equal(header.date, new Date(2026, 11, 7, 10, 0).getTime())
    assert.deepEqual(header.excerpt, ['Bonjour,', 'Voici le devis.'])
    assert.equal(header.start, 2)
  })

  test('bloc de Plume (français)', () => {
    const header = parseForwarded(PLUME_FR, false)
    assert.ok(header)
    assert.equal(header.from, 'Jean Dupont <jean@exemple.fr>')
    assert.equal(header.subject, 'Re: Projet')
    assert.equal(header.date, new Date(2026, 11, 7, 10, 0).getTime())
    assert.deepEqual(header.excerpt, ['Le devis est prêt.'])
  })

  test('en-tête d’Outlook, seulement pour un objet de transfert', () => {
    assert.equal(parseForwarded(OUTLOOK_FR, false), null)
    const header = parseForwarded(OUTLOOK_FR, true)
    assert.ok(header)
    assert.equal(header.from, 'Jean Dupont <jean@exemple.fr>')
    assert.equal(header.subject, 'Projet')
    assert.equal(header.date, new Date(2026, 11, 7, 10, 0).getTime())
    // Le trait d'Outlook fait partie du bloc.
    assert.equal(header.start, 2)
  })

  test('sans bloc, ou sans expéditeur : null', () => {
    assert.equal(parseForwarded('Bonjour', false), null)
    assert.equal(parseForwarded('---------- Forwarded message ---------\n\nTexte', false), null)
  })

  test('début du bloc, pour la bulle', () => {
    assert.equal(forwardedStart(GMAIL_EN.split('\n'), false), 2)
    assert.equal(forwardedStart(['Bonjour'], false), 1)
  })

  test('le texte brut d’un message HTML garde ses lignes', () => {
    const text = plainText(
      '<div>Pour info</div><div class="gmail_quote">---------- Forwarded message ---------<br>' +
        'From: Jean &lt;jean@exemple.fr&gt;<br>Subject: Projet<br></div><style>p{}</style>'
    )
    const header = parseForwarded(text, false)
    assert.ok(header)
    assert.equal(header.from, 'Jean <jean@exemple.fr>')
    assert.equal(header.subject, 'Projet')
  })
})

describe('parseForwardDate', () => {
  const local = (hour: number, minute: number): number =>
    new Date(2026, 11, 7, hour, minute).getTime()

  test('formats de Gmail, de Plume et d’Outlook, à l’heure locale', () => {
    assert.equal(parseForwardDate('Mon, Dec 7, 2026 at 3:05 PM'), local(15, 5))
    assert.equal(parseForwardDate('lun. 7 déc. 2026 à 15:05'), local(15, 5))
    assert.equal(parseForwardDate('lun. 7 déc. 2026, 15:05'), local(15, 5))
    assert.equal(parseForwardDate('lundi 7 décembre 2026 15:05'), local(15, 5))
    assert.equal(parseForwardDate('Monday, December 7, 2026 12:30 AM'), local(0, 30))
    assert.equal(parseForwardDate('7 juin 2026 08h15'), new Date(2026, 5, 7, 8, 15).getTime())
    assert.equal(parseForwardDate('7 juil. 2026 08:15'), new Date(2026, 6, 7, 8, 15).getTime())
  })

  test('avec un fuseau (RFC 2822)', () => {
    assert.equal(parseForwardDate('Mon, 7 Dec 2026 10:00:00 +0100'), Date.UTC(2026, 11, 7, 9, 0))
  })

  test('illisible : null', () => {
    assert.equal(parseForwardDate(''), null)
    assert.equal(parseForwardDate('hier'), null)
    assert.equal(parseForwardDate('7 déc. 2026'), null)
  })
})

describe('retrouver l’original par le bloc', () => {
  const header = parseForwarded(GMAIL_EN, false)
  assert.ok(header)
  const date = new Date(2026, 11, 7, 10, 0, 40).getTime()

  test('même expéditeur, même objet, date à quelques minutes près', () => {
    assert.equal(
      matchesForwarded(header, { from: 'jean@exemple.fr', subject: 'Re: projet', date }),
      true
    )
    assert.equal(
      matchesForwarded(header, { from: 'paul@exemple.fr', subject: 'Projet', date }),
      false
    )
    assert.equal(
      matchesForwarded(header, { from: 'jean@exemple.fr', subject: 'Autre', date }),
      false
    )
    assert.equal(
      matchesForwarded(header, {
        from: 'jean@exemple.fr',
        subject: 'Projet',
        date: date + 60 * 60 * 1000
      }),
      false
    )
  })

  test('recherche Gmail par expéditeur et objet', () => {
    assert.equal(forwardedSearch(header), 'from:jean@exemple.fr subject:"projet"')
    assert.equal(forwardedSearch({ ...header, subject: '' }), 'from:jean@exemple.fr')
    assert.equal(forwardedSearch({ ...header, from: 'Jean' }), null)
  })

  test('messages cités, du plus proche au plus lointain', () => {
    assert.deepEqual(citedOrder('<c@x>', '<a@x> <b@x> <c@x>'), ['c@x', 'b@x', 'a@x'])
  })
})

describe('splitThread : un fil Gmail découpé en morceaux', () => {
  const message = (
    id: string,
    from: string,
    to: string,
    subject: string,
    replyTo = '',
    more: Partial<SplitMessage> = {}
  ): SplitMessage => ({
    from,
    to,
    cc: '',
    subject,
    text: '',
    messageId: `<${id}@x>`,
    inReplyTo: replyTo === '' ? '' : `<${replyTo}@x>`,
    references: replyTo === '' ? '' : `<${replyTo}@x>`,
    ...more
  })
  const own = 'moi@exemple.fr'

  test('un transfert à d’autres personnes forme son morceau, avec ses réponses', () => {
    const roots = splitThread(
      [
        message('a', 'Jean <jean@exemple.fr>', own, 'Projet'),
        message('b', own, 'jean@exemple.fr', 'Re: Projet', 'a'),
        message('c', own, 'Paul <paul@exemple.fr>', 'Fwd: Projet', 'b'),
        message('d', 'jean@exemple.fr', own, 'Re: Projet', 'b'),
        message('e', 'paul@exemple.fr', own, 'Re: Fwd: Projet', 'c')
      ],
      own
    )
    assert.deepEqual(roots, [0, 0, 2, 0, 2])
  })

  test('un transfert aux mêmes personnes reste dans le fil', () => {
    const roots = splitThread(
      [
        message('a', 'jean@exemple.fr', `${own}, paul@exemple.fr`, 'Projet'),
        message('b', own, 'paul@exemple.fr', 'Fwd: Projet', 'a')
      ],
      own
    )
    assert.deepEqual(roots, [0, 0])
  })

  test('un transfert reconnu à son bloc (extrait), sans préfixe', () => {
    const roots = splitThread(
      [
        message('a', 'jean@exemple.fr', own, 'Projet'),
        message('b', own, 'paul@exemple.fr', 'Projet', 'a', {
          text: 'Pour info ---------- Forwarded message --------- From: Jean'
        })
      ],
      own
    )
    assert.deepEqual(roots, [0, 1])
  })

  test('identifiants des morceaux', () => {
    assert.equal(pieceId('18a', null), '18a')
    assert.equal(pieceId('18a', '18c'), '18a-18c')
    assert.equal(threadOfPiece('18a-18c'), '18a')
    assert.equal(threadOfPiece('18a'), '18a')
  })
})

describe('regroupement de la liste (PLU-67)', () => {
  const piece = (id: string, more: Partial<MailThread>): MailThread => ({
    accountId: 'perso',
    id,
    threadIds: [id],
    subject: 'Projet',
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
    correspondents: ['jean@exemple.fr'],
    isNewsletter: false,
    messageIds: [`${id}@x`],
    citedIds: [],
    firstSender: 'jean@exemple.fr',
    isForward: false,
    forwardTo: [],
    folders: [],
    category: 'primary',
    categorySender: '',
    categoryDate: 0,
    ...more
  })
  const origin = piece('t', {})
  const forward = piece('t-f', {
    subject: 'Fwd: Projet',
    date: 2,
    firstDate: 2,
    correspondents: ['paul@exemple.fr'],
    citedIds: ['t@x'],
    firstSender: 'moi@exemple.fr',
    isForward: true
  })

  test('un transfert découpé reste une conversation à part', () => {
    assert.equal(groupThreads([origin, forward]).length, 2)
  })

  test('transféré à Jean et à Paul quand seul Jean était là : à part aussi', () => {
    const both = { ...forward, correspondents: ['jean@exemple.fr', 'paul@exemple.fr'] }
    assert.equal(groupThreads([origin, both]).length, 2)
  })

  test('par personne, le transfert va chez ses destinataires', () => {
    const rows = groupByPeople([origin, forward])
    assert.equal(rows.length, 2)
    assert.deepEqual(rows.map(({ correspondents }) => correspondents).sort(), [
      ['jean@exemple.fr'],
      ['paul@exemple.fr']
    ])
  })
})

describe('forwardLineText', () => {
  test('par le compte : le nom entier d’un seul destinataire', () => {
    assert.equal(
      forwardLineText(true, 'moi', ['Paul Martin']),
      'Tu as transféré ce message à Paul Martin'
    )
    assert.equal(
      forwardLineText(true, 'moi', ['Paul Martin', 'Léa Durand']),
      'Tu as transféré ce message à Paul et Léa'
    )
  })

  test('par un autre participant : les prénoms', () => {
    assert.equal(
      forwardLineText(false, 'Jean Dupont', ['Paul Martin']),
      'Jean a transféré ce message à Paul'
    )
  })

  test('sans destinataire visible (Cci)', () => {
    assert.equal(forwardLineText(true, 'moi', []), 'Tu as transféré ce message')
  })
})
