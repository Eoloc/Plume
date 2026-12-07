// Tests du texte des bulles de Plume Mail (src/shared/mail-text.ts), lancés
// par npm test (lanceur de tests intégré à Node, sans Electron). Les messages
// reprennent ce qu'envoient vraiment Gmail, Outlook et Apple Mail.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  countLabel,
  initials,
  isTrackingPixel,
  lineText,
  linkify,
  newText,
  safeHref,
  snippetText,
  textLines,
  textToHtml
} from '../../shared/mail-text.ts'

// Nouveau texte d'un message en texte brut, ligne par ligne.
const cut = (text: string): string[] => newText(textLines(text)).map(lineText)

describe('newText', () => {
  test('retire la réponse citée de Gmail en français', () => {
    const text = [
      'Merci, ça me va pour jeudi.',
      '',
      'Le jeu. 4 déc. 2026 à 10:12, Jean Dupont <jean@exemple.fr> a écrit :',
      '> On se voit jeudi ?',
      '>',
      '> Jean'
    ].join('\n')
    assert.deepEqual(cut(text), ['Merci, ça me va pour jeudi.'])
  })

  test("retire l'annonce de Gmail en anglais, coupée sur deux lignes", () => {
    const text = [
      'Sounds good.',
      '',
      'On Thu, Dec 4, 2026 at 10:12 AM Jean Dupont <',
      'jean@exemple.fr> wrote:',
      '',
      '> See you Thursday?'
    ].join('\r\n')
    assert.deepEqual(cut(text), ['Sounds good.'])
  })

  test("retire l'en-tête du message cité d'Outlook, et son trait", () => {
    const text = [
      'Bonjour,',
      '',
      'Le document est en pièce jointe.',
      '',
      '________________________________',
      'De : Alexandre <alexandre@exemple.fr>',
      'Envoyé : jeudi 4 décembre 2026 10:12',
      'À : Marie <marie@exemple.fr>',
      'Objet : Document',
      '',
      'Peux-tu m’envoyer le document ?'
    ].join('\n')
    assert.deepEqual(cut(text), ['Bonjour,', '', 'Le document est en pièce jointe.'])
  })

  test('retire « Original Message »', () => {
    const text = 'OK\n\n-----Original Message-----\nFrom: x@y.fr\nSent: today\n\nQuestion'
    assert.deepEqual(cut(text), ['OK'])
  })

  test('garde le contenu d’un message transféré', () => {
    const text = [
      'Pour info.',
      '',
      '---------- Forwarded message ---------',
      'De : Banque <info@banque.fr>',
      'Date: jeu. 4 déc. 2026 à 09:00',
      'Subject: Relevé',
      '',
      'Votre relevé est disponible.'
    ].join('\n')
    assert.deepEqual(cut(text), text.split('\n'))
  })

  test('retire la signature après « -- »', () => {
    const text = 'À demain.\n\n-- \nAlexandre\n06 00 00 00 00'
    assert.deepEqual(cut(text), ['À demain.'])
  })

  test('garde les réponses entre les lignes citées', () => {
    const text = '> Tu viens ?\nOui.\n> À quelle heure ?\n18 h.'
    assert.deepEqual(cut(text), ['Oui.', '18 h.'])
  })

  test('réduit les lignes vides et retire celles des bords', () => {
    assert.deepEqual(cut('\n\nUn\n\n\n\nDeux\n\n'), ['Un', '', 'Deux'])
  })

  test('ne coupe pas une phrase qui commence par « Le »', () => {
    assert.deepEqual(cut('Le rendez-vous est confirmé.\nÀ jeudi.'), [
      'Le rendez-vous est confirmé.',
      'À jeudi.'
    ])
  })
})

describe('linkify', () => {
  test('fait des adresses web des liens, sans la ponctuation qui suit', () => {
    const runs = linkify('Voir https://exemple.fr/page. Ou (https://exemple.fr/a).')
    assert.deepEqual(
      runs.map(({ text, href }) => [text, href]),
      [
        ['Voir ', null],
        ['https://exemple.fr/page', 'https://exemple.fr/page'],
        ['. Ou (', null],
        ['https://exemple.fr/a', 'https://exemple.fr/a'],
        [').', null]
      ]
    )
  })

  test('garde une parenthèse qui fait partie de l’adresse', () => {
    const [, link] = linkify('Lire https://fr.wikipedia.org/wiki/Plume_(oiseau) ici')
    assert.equal(link?.href, 'https://fr.wikipedia.org/wiki/Plume_(oiseau)')
  })
})

describe('safeHref', () => {
  test('accepte http, https et mailto seulement', () => {
    assert.equal(safeHref('https://exemple.fr'), 'https://exemple.fr/')
    assert.equal(safeHref('mailto:jean@exemple.fr'), 'mailto:jean@exemple.fr')
    assert.equal(safeHref('javascript:alert(1)'), null)
    assert.equal(safeHref(' JavaScript:alert(1)'), null)
    assert.equal(safeHref('data:text/html,<b>x</b>'), null)
    assert.equal(safeHref('file:///C:/Windows'), null)
    assert.equal(safeHref('pas une adresse'), null)
  })
})

describe('snippetText', () => {
  test("coupe l'annonce de Gmail en anglais", () => {
    assert.equal(
      snippetText(
        'Oui ! J’apporte des chips. On Fri, Dec 04, 2026 08:33 PM, Alexandre <eoloc57@gmail.com> wrote: Coucou'
      ),
      'Oui ! J’apporte des chips.'
    )
  })

  test("coupe l'annonce de Gmail en français, pas un « on » du texte", () => {
    assert.equal(
      snippetText(
        'On se voit jeudi, le matin. Le jeu. 4 déc. 2026 à 10:12, Jean Dupont <jean@exemple.fr> a écrit : Salut'
      ),
      'On se voit jeudi, le matin.'
    )
  })

  test("coupe l'en-tête d'Outlook et le message d'origine", () => {
    assert.equal(
      snippetText('Bien reçu. De : Jean Dupont Envoyé : jeudi 4 décembre 2026 À : Moi'),
      'Bien reçu.'
    )
    assert.equal(snippetText('Ok. -----Original Message----- From: Jean'), 'Ok.')
  })

  test('coupe une annonce tronquée en fin d’extrait (Gmail coupe vers 200 caractères)', () => {
    const text =
      'Parfait, on part là-dessus : tests de Plume Mail demain, correctifs jusqu’au 12 ' +
      'décembre, sortie de la 0.2 le 15 décembre. La synchronisation passe en 0.3. On Fri, Dec 0'
    assert.equal(snippetText(text), text.slice(0, text.indexOf(' On Fri')))
    const french = `${'Merci pour tout, à très vite. '.repeat(5)}Le jeu. 4 déc`
    assert.equal(snippetText(french), french.slice(0, french.indexOf(' Le jeu')))
    // Un extrait court n'est pas tronqué : rien ne part.
    assert.equal(snippetText('Ok. On Fri, Dec 0'), 'Ok. On Fri, Dec 0')
  })

  test('laisse un extrait sans historique tel quel', () => {
    const text = 'Il a écrit : « à bientôt », on verra lundi.'
    assert.equal(snippetText(text), text)
    assert.equal(snippetText('  Bonjour  '), 'Bonjour')
  })

  test('garde tout si le message ne contient que la citation', () => {
    const text = 'On Fri, Dec 04, 2026 08:33 PM, Jean <jean@exemple.fr> wrote: Coucou'
    assert.equal(snippetText(text), text)
  })
})

describe('textToHtml', () => {
  test('échappe le texte et rend les liens cliquables', () => {
    const html = textToHtml('<script>alert(1)</script>\nhttps://exemple.fr/?a=1&b=2')
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.ok(!html.includes('<script>'))
    assert.ok(html.includes('<a href="https://exemple.fr/?a=1&amp;b=2">'))
  })
})

describe('isTrackingPixel', () => {
  test('reconnaît les pixels de suivi', () => {
    assert.equal(isTrackingPixel('1', '1', ''), true)
    assert.equal(isTrackingPixel('', '', 'display: none'), true)
    assert.equal(isTrackingPixel('', '', 'width:1px;height:1px'), true)
    assert.equal(isTrackingPixel('', '', 'opacity: 0'), true)
    assert.equal(isTrackingPixel('600', '', ''), false)
    assert.equal(isTrackingPixel('', '', 'width: 100%; max-width: 600px'), false)
  })
})

describe('libellés', () => {
  test('countLabel accorde au pluriel', () => {
    assert.equal(countLabel(1, 'image', 'images'), '1 image')
    assert.equal(countLabel(3, 'pièce jointe', 'pièces jointes'), '3 pièces jointes')
  })

  test('initials prend la première et la dernière initiale', () => {
    assert.equal(initials('Jean Dupont'), 'JD')
    assert.equal(initials('Marie-Anne de La Fontaine'), 'MF')
    assert.equal(initials('jean.dupont@exemple.fr'), 'JD')
    assert.equal(initials('moi'), 'M')
    assert.equal(initials(''), '?')
  })
})
