// Tests des quatre boîtes de la boîte de réception (PLU-136,
// src/shared/mail-categories.ts) : libellés de Gmail, message qui décide de la
// boîte d'une conversation, et les six règles d'IMAP et d'Outlook dans leur
// ordre. Lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  categoryOfLabels,
  classifyMessage,
  decidingMessage,
  gmailCategoryChange,
  gmailCategorySearch,
  isAutomaticAddress,
  isAutoSubmitted,
  isSocialAddress,
  labelsOfCategory,
  MAIL_CATEGORIES,
  type ClassifiedMessage,
  type MailCategory
} from '../../shared/mail-categories.ts'

describe('Gmail', () => {
  test('la boîte suit le libellé', () => {
    assert.equal(categoryOfLabels(['INBOX', 'CATEGORY_PROMOTIONS']), 'promotions')
    assert.equal(categoryOfLabels(['INBOX', 'CATEGORY_SOCIAL']), 'social')
    assert.equal(categoryOfLabels(['INBOX', 'CATEGORY_UPDATES']), 'updates')
  })

  test('Principale est tout le reste : sans catégorie, Forums, personnel', () => {
    assert.equal(categoryOfLabels(['INBOX']), 'primary')
    assert.equal(categoryOfLabels(['INBOX', 'CATEGORY_FORUMS']), 'primary')
    assert.equal(categoryOfLabels(['INBOX', 'CATEGORY_PERSONAL']), 'primary')
  })

  test('recherche de chaque boîte ; Principale par exclusion', () => {
    assert.equal(gmailCategorySearch('promotions'), 'category:promotions')
    assert.equal(
      gmailCategorySearch('primary'),
      '-category:promotions -category:social -category:updates'
    )
  })

  test('vers Principale : les trois retirés, CATEGORY_PERSONAL ajouté', () => {
    assert.deepEqual(gmailCategoryChange('primary'), {
      add: ['CATEGORY_PERSONAL'],
      remove: ['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES']
    })
  })

  test('après un changement, les libellés donnent la boîte voulue', () => {
    for (const from of MAIL_CATEGORIES) {
      for (const to of MAIL_CATEGORIES) {
        const { add, remove } = gmailCategoryChange(to)
        const labels = ['INBOX', ...labelsOfCategory(from)].filter((id) => !remove.includes(id))
        assert.equal(categoryOfLabels([...labels, ...add]), to)
      }
    }
  })
})

describe('message qui décide de la boîte', () => {
  interface Sample {
    id: string
    inbox?: boolean
    own?: boolean
  }
  const decide = (...messages: Sample[]): string | undefined =>
    decidingMessage(
      messages,
      ({ inbox }) => inbox === true,
      ({ own }) => own === true
    )?.id

  test('le dernier reçu ; une réponse envoyée n’y change rien', () => {
    assert.equal(decide({ id: 'a', inbox: true }, { id: 'b', inbox: true }), 'b')
    assert.equal(decide({ id: 'a', inbox: true }, { id: 'b', own: true }), 'a')
    assert.equal(decide({ id: 'a', inbox: true }, { id: 'b', own: true, inbox: true }), 'a')
  })

  test('un message archivé passe après ceux de la boîte de réception', () => {
    assert.equal(decide({ id: 'a', inbox: true }, { id: 'b' }), 'a')
    assert.equal(decide({ id: 'a' }, { id: 'b' }), 'b')
  })

  test('un mail à soi-même ; rien de reçu', () => {
    assert.equal(decide({ id: 'a', own: true, inbox: true }), 'a')
    assert.equal(decide({ id: 'a', own: true }), undefined)
  })
})

describe('classifyMessage (IMAP, Outlook)', () => {
  const classify = (
    message: Partial<ClassifiedMessage>,
    chosen: Readonly<Record<string, MailCategory>> = {},
    known: readonly string[] = []
  ): MailCategory =>
    classifyMessage(
      { sender: 'jean@exemple.fr', isNewsletter: false, autoSubmitted: '', ...message },
      {
        chosen: (address) => chosen[address] ?? null,
        isKnown: (address) => known.includes(address)
      }
    )
  const everything = {
    sender: 'no-reply@facebookmail.com',
    isNewsletter: true,
    autoSubmitted: 'auto-generated'
  }

  test('1. la boîte choisie à la main l’emporte sur tout', () => {
    const { sender } = everything
    assert.equal(classify(everything, { [sender]: 'updates' }, [sender]), 'updates')
    assert.equal(classify({}, { 'jean@exemple.fr': 'promotions' }), 'promotions')
    assert.equal(classify({ sender: 'Jean@Exemple.fr' }, { 'jean@exemple.fr': 'social' }), 'social')
  })

  test('2. quelqu’un à qui on a déjà écrit : Principale', () => {
    assert.equal(classify(everything, {}, [everything.sender]), 'primary')
  })

  test('3. un réseau social, même avec un désabonnement', () => {
    assert.equal(classify(everything), 'social')
  })

  test('4. une lettre d’information : Promotions, même envoyée par no-reply', () => {
    assert.equal(classify({ ...everything, sender: 'no-reply@boutique.fr' }), 'promotions')
  })

  test('5. un envoi automatique : Notifications', () => {
    assert.equal(classify({ autoSubmitted: 'auto-generated' }), 'updates')
    assert.equal(classify({ sender: 'no-reply@banque.fr' }), 'updates')
  })

  test('6. le reste, et dans le doute : Principale', () => {
    assert.equal(classify({}), 'primary')
    assert.equal(classify({ autoSubmitted: 'no' }), 'primary')
    assert.equal(classify({ sender: '' }), 'primary')
  })

  test('domaines des réseaux sociaux : sous-domaines compris, pas les ressemblances', () => {
    assert.equal(isSocialAddress('invitations@linkedin.com'), true)
    assert.equal(isSocialAddress('a@e.linkedin.com'), true)
    assert.equal(isSocialAddress('a@notlinkedin.com'), false)
    assert.equal(isSocialAddress('a@netflix.com'), false)
  })

  test('adresses automatiques, et noms de personnes laissés tranquilles', () => {
    for (const local of [
      'no-reply',
      'noreply',
      'security-noreply',
      'do-not-reply',
      'ne-pas-repondre',
      'notification',
      'notifications+abc'
    ]) {
      assert.equal(isAutomaticAddress(`${local}@x.fr`), true, local)
    }
    for (const local of ['jean', 'noreen', 'contact', 'renotify']) {
      assert.equal(isAutomaticAddress(`${local}@x.fr`), false, local)
    }
    assert.equal(isAutomaticAddress('jean@notifications.x.fr'), false)
  })

  test('Auto-Submitted : tout sauf « no » ou absent', () => {
    assert.equal(isAutoSubmitted('auto-replied; owner-email="a@x.fr"'), true)
    assert.equal(isAutoSubmitted('No'), false)
    assert.equal(isAutoSubmitted(''), false)
  })
})
