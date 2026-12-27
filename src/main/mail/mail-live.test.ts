// Tests de Plume Mail en direct (src/shared/mail-live.ts) : délais entre deux
// regards, tri des nouveaux mails, regroupement des sons et texte de la
// notification, lancés par npm test (lanceur de tests intégré à Node, sans
// Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  checkDelay,
  isReceived,
  MAIL_CHECK_HIDDEN_MS,
  MAIL_CHECK_SHOWN_MS,
  MAIL_SOUND_GAP_MS,
  mailAlert,
  newMails,
  notificationText,
  receivedMessages,
  type IncomingMessage,
  type NewMail
} from '../../shared/mail-live.ts'

const OWN = 'devtestalex57@gmail.com'

const incoming = (overrides: Partial<IncomingMessage> = {}): IncomingMessage => ({
  id: 'm1',
  threadId: 't1',
  labelIds: ['INBOX', 'UNREAD'],
  from: 'Paul Martin <paul@exemple.fr>',
  subject: 'Dîner samedi',
  snippet: 'Tu es libre ?',
  isNewsletter: false,
  ...overrides
})

const mail = (overrides: Partial<NewMail> = {}): NewMail => ({
  ...incoming(),
  accountId: 'a1',
  account: 'Perso',
  ...overrides
})

const ALL_ON = { sound: true, newsletterSound: false, notifications: true }
const NOW = 1_000_000

describe('checkDelay', () => {
  test('30 s onglet affiché, 60 s sinon', () => {
    assert.equal(checkDelay(true, 0), MAIL_CHECK_SHOWN_MS)
    assert.equal(checkDelay(false, 0), MAIL_CHECK_HIDDEN_MS)
    assert.equal(MAIL_CHECK_SHOWN_MS, 30_000)
    assert.equal(MAIL_CHECK_HIDDEN_MS, 60_000)
  })

  test('après une erreur : 1, 2, puis 5 min, sans aller plus loin', () => {
    assert.equal(checkDelay(true, 1), 60_000)
    assert.equal(checkDelay(false, 2), 120_000)
    assert.equal(checkDelay(true, 3), 300_000)
    assert.equal(checkDelay(true, 12), 300_000)
  })
})

describe('isReceived', () => {
  test('boîte de réception seulement', () => {
    assert.equal(isReceived(['INBOX', 'UNREAD']), true)
    assert.equal(isReceived(['UNREAD', 'CATEGORY_UPDATES']), false)
  })

  test('ni envoyé, ni brouillon, ni indésirable, ni corbeille', () => {
    assert.equal(isReceived(['INBOX', 'SENT']), false)
    assert.equal(isReceived(['INBOX', 'DRAFT']), false)
    assert.equal(isReceived(['INBOX', 'SPAM']), false)
    assert.equal(isReceived(['INBOX', 'TRASH']), false)
  })
})

describe('receivedMessages', () => {
  test('garde les messages reçus, chacun une fois', () => {
    const added = [
      { id: 'a', threadId: 't', labelIds: ['INBOX', 'UNREAD'] },
      { id: 'b', threadId: 't', labelIds: ['SENT'] },
      { id: 'a', threadId: 't', labelIds: ['INBOX', 'UNREAD'] },
      { id: 'c', threadId: 'u', labelIds: ['DRAFT'] },
      { id: 'd', threadId: 'v', labelIds: ['SPAM', 'UNREAD'] }
    ]
    assert.deepEqual(
      receivedMessages(added).map(({ id }) => id),
      ['a']
    )
  })

  test('rien ajouté : rien à signaler', () => {
    assert.deepEqual(receivedMessages([]), [])
  })
})

describe('newMails', () => {
  test('seule Principale prévient (PLU-136)', () => {
    for (const label of ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES']) {
      assert.deepEqual(newMails([incoming({ labelIds: ['INBOX', 'UNREAD', label] })], OWN), [])
    }
    for (const label of ['CATEGORY_PERSONAL', 'CATEGORY_FORUMS']) {
      const mail = incoming({ labelIds: ['INBOX', 'UNREAD', label] })
      assert.equal(newMails([mail], OWN).length, 1)
    }
  })

  test('un mail reçu et non lu est nouveau', () => {
    assert.equal(newMails([incoming()], OWN).length, 1)
  })

  test("pas un message envoyé par le compte lui-même (même s'il arrive dans la boîte)", () => {
    const own = incoming({ from: `Alex <${OWN.toUpperCase()}>` })
    assert.deepEqual(newMails([own], OWN), [])
  })

  test('pas un message déjà lu ailleurs, ni passé entre-temps en indésirable', () => {
    assert.deepEqual(newMails([incoming({ labelIds: ['INBOX'] })], OWN), [])
    assert.deepEqual(newMails([incoming({ labelIds: ['INBOX', 'UNREAD', 'SPAM'] })], OWN), [])
  })
})

describe('mailAlert', () => {
  test('trois mails d’un coup : un seul son', () => {
    const mails = [mail({ id: '1' }), mail({ id: '2' }), mail({ id: '3' })]
    const alert = mailAlert(mails, ALL_ON, NOW, 0)
    assert.equal(alert.sound, true)
    assert.equal(alert.notify.length, 3)
  })

  test('au plus un son toutes les 10 s', () => {
    assert.equal(mailAlert([mail()], ALL_ON, NOW, NOW - 4_000).sound, false)
    assert.equal(mailAlert([mail()], ALL_ON, NOW, NOW - MAIL_SOUND_GAP_MS).sound, true)
  })

  test('son désactivé : silence', () => {
    assert.equal(mailAlert([mail()], { ...ALL_ON, sound: false }, NOW, 0).sound, false)
  })

  test('lettre d’information : pas de son par défaut, sauf réglage', () => {
    const letter = mail({ isNewsletter: true })
    assert.equal(mailAlert([letter], ALL_ON, NOW, 0).sound, false)
    assert.equal(mailAlert([letter], { ...ALL_ON, newsletterSound: true }, NOW, 0).sound, true)
    // Avec un vrai mail à côté, le son joue.
    assert.equal(mailAlert([letter, mail({ id: '2' })], ALL_ON, NOW, 0).sound, true)
  })

  test('notification désactivée : rien à notifier', () => {
    assert.deepEqual(mailAlert([mail()], { ...ALL_ON, notifications: false }, NOW, 0).notify, [])
  })

  test('aucun mail : ni son ni notification', () => {
    assert.deepEqual(mailAlert([], ALL_ON, NOW, 0), { sound: false, notify: [] })
  })
})

describe('notificationText', () => {
  test('un mail : expéditeur, puis objet, première ligne et compte', () => {
    assert.deepEqual(notificationText([mail()]), {
      title: 'Paul Martin',
      body: 'Dîner samedi\nTu es libre ?\nPerso'
    })
  })

  test('sans objet ni extrait', () => {
    assert.deepEqual(notificationText([mail({ subject: ' ', snippet: '', from: 'x@y.fr' })]), {
      title: 'x@y.fr',
      body: '(sans objet)\nPerso'
    })
  })

  test('plusieurs mails : « 3 nouveaux messages »', () => {
    const text = notificationText([
      mail({ id: '1' }),
      mail({ id: '2', from: 'Lea <lea@x.fr>', account: 'Travail' }),
      mail({ id: '3' })
    ])
    assert.equal(text.title, '3 nouveaux messages')
    assert.equal(text.body, 'Paul Martin, Lea\nPerso, Travail')
  })
})
