// Tests de l'écriture d'un message dans Plume Mail (src/shared/mail-compose.ts) :
// adresses, objets, destinataires d'une réponse, liens mailto:, historique
// cité. Lancés par npm test (lanceur de tests intégré à Node, sans Electron).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  forwardSubject,
  hasOtherRecipients,
  htmlBody,
  parseMailto,
  parseRecipient,
  parseRecipients,
  quoteForward,
  quoteReply,
  recipientsSummary,
  replyRecipients,
  replySubject
} from '../../shared/mail-compose.ts'

const received = {
  from: 'Jean Dupont <jean@exemple.fr>',
  to: 'Alexandre <alex@exemple.fr>, Marie <marie@exemple.fr>',
  cc: 'Paul <paul@exemple.fr>, alex@exemple.fr',
  replyTo: '',
  isOwn: false
}

describe('parseRecipient', () => {
  test('nom et adresse, nom entre guillemets, adresse seule', () => {
    assert.deepEqual(parseRecipient('Jean Dupont <jean@x.fr>'), {
      name: 'Jean Dupont',
      email: 'jean@x.fr'
    })
    assert.deepEqual(parseRecipient('"Dupont, Jean" <jean@x.fr>'), {
      name: 'Dupont, Jean',
      email: 'jean@x.fr'
    })
    assert.deepEqual(parseRecipient(' jean@x.fr '), { name: '', email: 'jean@x.fr' })
  })

  test('refuse une adresse invalide ou un retour à la ligne', () => {
    assert.equal(parseRecipient('jean'), null)
    assert.equal(parseRecipient('jean@x'), null)
    assert.equal(parseRecipient('Jean <jean@x.fr>\r\nBcc: pirate@x.fr'), null)
  })

  test('une liste, aux virgules et points-virgules ; null si une adresse est fausse', () => {
    assert.equal(parseRecipients('a@x.fr; "B, C" <b@x.fr>, ')?.length, 2)
    assert.equal(parseRecipients('a@x.fr, pas une adresse'), null)
    assert.deepEqual(parseRecipients(''), [])
  })
})

describe('objets', () => {
  test('Re: et Fwd: sans redoublement', () => {
    assert.equal(replySubject('Bonjour'), 'Re: Bonjour')
    assert.equal(replySubject('RE : Bonjour'), 'RE : Bonjour')
    assert.equal(replySubject('Réf. : Bonjour'), 'Réf. : Bonjour')
    assert.equal(forwardSubject('Bonjour'), 'Fwd: Bonjour')
    assert.equal(forwardSubject('TR: Bonjour'), 'TR: Bonjour')
  })
})

describe('replyRecipients', () => {
  test('Répondre : à l’expéditeur seulement', () => {
    assert.deepEqual(replyRecipients(received, 'alex@exemple.fr', false), {
      to: 'Jean Dupont <jean@exemple.fr>',
      cc: ''
    })
  })

  test('Répondre à tous : sans sa propre adresse ni doublon', () => {
    assert.deepEqual(replyRecipients(received, 'ALEX@exemple.fr', true), {
      to: 'Jean Dupont <jean@exemple.fr>, Marie <marie@exemple.fr>',
      cc: 'Paul <paul@exemple.fr>'
    })
    assert.equal(hasOtherRecipients(received, 'alex@exemple.fr'), true)
  })

  test('Reply-To passe avant l’expéditeur', () => {
    const list = { ...received, replyTo: 'Liste <liste@exemple.fr>' }
    assert.equal(replyRecipients(list, 'alex@exemple.fr', false).to, 'Liste <liste@exemple.fr>')
  })

  test('répondre à son propre message : à ses destinataires', () => {
    const own = { ...received, from: 'alex@exemple.fr', to: 'jean@exemple.fr', cc: '', isOwn: true }
    assert.deepEqual(replyRecipients(own, 'alex@exemple.fr', false), {
      to: 'jean@exemple.fr',
      cc: ''
    })
    assert.equal(hasOtherRecipients(own, 'alex@exemple.fr'), false)
  })
})

describe('parseMailto', () => {
  test('destinataires, copie, objet et texte décodés', () => {
    assert.deepEqual(
      parseMailto(
        'mailto:jean@x.fr,marie@x.fr?cc=paul@x.fr&subject=R%C3%A9union%20%C3%A9t%C3%A9&body=Bonjour%0Aà%20demain'
      ),
      {
        to: 'jean@x.fr,marie@x.fr',
        cc: 'paul@x.fr',
        bcc: '',
        subject: 'Réunion été',
        body: 'Bonjour\nà demain'
      }
    )
  })

  test('to= en plus de l’adresse, et rien d’autre qu’un lien mailto:', () => {
    assert.equal(parseMailto('mailto:?to=a@x.fr&to=b@x.fr')?.to, 'a@x.fr, b@x.fr')
    assert.equal(parseMailto('https://exemple.fr'), null)
  })

  test('aucun retour à la ligne dans l’objet ni les adresses', () => {
    assert.equal(
      parseMailto('mailto:a@x.fr?subject=a%0D%0ABcc:%20b@x.fr')?.subject,
      'a Bcc: b@x.fr'
    )
  })
})

describe('historique cité', () => {
  const original = {
    from: 'Jean <jean@x.fr>',
    to: 'alex@x.fr',
    cc: '',
    subject: 'Bonjour',
    date: 0,
    text: 'Ligne 1\n> ancienne citation',
    html: '<html><head><style>p{}</style></head><body><p>Ligne 1</p></body></html>'
  }

  test('réponse : « Le … a écrit : » puis le message cité', () => {
    const quote = quoteReply(original, 'jeu. 5 déc. 2026 14:03')
    assert.equal(
      quote.text,
      '\n\nLe jeu. 5 déc. 2026 14:03, Jean <jean@x.fr> a écrit :\n> Ligne 1\n>> ancienne citation\n'
    )
    assert.ok(quote.html.includes('Jean &lt;jean@x.fr&gt; a écrit'))
    assert.ok(quote.html.includes('<blockquote class="gmail_quote"'))
    assert.ok(quote.html.includes('<p>Ligne 1</p>'))
    assert.ok(!quote.html.includes('<style>'))
  })

  test('message sans HTML : son texte échappé', () => {
    const quote = quoteReply({ ...original, html: '', text: '<b>pas du HTML</b>' }, 'hier')
    assert.ok(quote.html.includes('&lt;b&gt;pas du HTML&lt;/b&gt;'))
  })

  test('transfert : en-tête du message d’origine', () => {
    const quote = quoteForward(original, 'hier')
    assert.ok(quote.text.includes('---------- Message transféré ---------\nDe : Jean <jean@x.fr>'))
    assert.ok(quote.text.includes('Objet : Bonjour'))
    assert.ok(!quote.text.includes('Cc :'))
  })

  test('htmlBody : le contenu de <body>', () => {
    assert.equal(htmlBody('<html><body class="x"><p>a</p></body></html>'), '<p>a</p>')
    assert.equal(htmlBody('<p>b</p>'), '<p>b</p>')
  })
})

describe('recipientsSummary', () => {
  test('une, deux, puis plusieurs personnes, par leur nom', () => {
    assert.equal(recipientsSummary('Jean Dupont <jean@x.fr>', '', false), 'À Jean Dupont')
    assert.equal(
      recipientsSummary('Jean Dupont <jean@x.fr>, marie@x.fr', '', false),
      'À Jean Dupont et marie@x.fr'
    )
    assert.equal(
      recipientsSummary('Jean <jean@x.fr>, Marie <marie@x.fr>', 'Paul <paul@x.fr>', false),
      'À Jean et 2 autres'
    )
  })

  test('Répondre à tous : le nombre, À et Cc ensemble', () => {
    assert.equal(
      recipientsSummary('Jean <jean@x.fr>, Marie <marie@x.fr>', 'Paul <paul@x.fr>', true),
      'À tous (3)'
    )
  })

  test('personne : vide', () => {
    assert.equal(recipientsSummary('', ' ', false), '')
  })
})
