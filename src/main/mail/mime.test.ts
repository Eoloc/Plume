// Tests du message construit pour l'envoi (src/main/mail/mime.ts), lancés par
// npm test (lanceur de tests intégré à Node, sans Electron). Le message est
// relu ici comme le ferait un logiciel de messagerie : en-têtes décodés,
// parties base64 décodées.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  buildMime,
  encodeHeaderText,
  formatAddress,
  messageBody,
  replyReferences,
  uploadBody,
  type MimeMessage
} from './mime.ts'

function message(overrides: Partial<MimeMessage> = {}): MimeMessage {
  return {
    from: { name: 'Alexandre', email: 'alex@exemple.fr' },
    to: [{ name: '', email: 'jean@exemple.fr' }],
    cc: [],
    bcc: [],
    subject: 'Bonjour',
    text: 'Salut Jean',
    html: '<div dir="ltr">Salut <b>Jean</b></div>',
    attachments: [],
    inReplyTo: null,
    references: null,
    date: new Date(Date.UTC(2026, 11, 5, 14, 3)),
    ...overrides
  }
}

// Décode les mots encodés RFC 2047 d'un en-tête (repli de ligne compris).
function decodeWords(value: string): string {
  return value
    .replace(/\?=\r\n =\?/g, '?==?')
    .replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_match, data: string) =>
      Buffer.from(data, 'base64').toString('utf8')
    )
}

// En-tête d'un message (ou d'une partie), lignes repliées réunies.
function headerOf(raw: string, name: string): string {
  const unfolded = raw.split('\r\n\r\n')[0]?.replace(/\r\n /g, ' ') ?? ''
  const line = unfolded.split('\r\n').find((item) => item.startsWith(`${name}: `))
  return line?.slice(name.length + 2) ?? ''
}

// Parties d'un multipart, par sa frontière.
function partsOf(raw: string): string[] {
  const separator = /boundary="([^"]+)"/.exec(raw)?.[1]
  assert.ok(separator, 'frontière du multipart')
  return raw
    .split(`--${separator}`)
    .slice(1, -1)
    .map((part) => part.replace(/^\r\n/, ''))
}

function decodedBody(part: string): string {
  const body = part.split('\r\n\r\n').slice(1).join('\r\n\r\n')
  return Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8')
}

describe('encodeHeaderText', () => {
  test('laisse un texte ASCII tel quel', () => {
    assert.equal(encodeHeaderText('Hello world'), 'Hello world')
  })

  test('encode les accents en mots UTF-8, sans couper un caractère', () => {
    const subject = 'Réunion été : ordre du jour, café ☕ et '.repeat(4)
    const encoded = encodeHeaderText(subject)
    assert.match(encoded, /^=\?UTF-8\?B\?/)
    for (const word of encoded.split('\r\n ')) assert.ok(word.length <= 75, word)
    assert.equal(decodeWords(encoded), subject)
  })

  test('aucun retour à la ligne ne passe dans un en-tête', () => {
    assert.equal(
      encodeHeaderText('Objet\r\nBcc: pirate@exemple.fr'),
      'Objet Bcc: pirate@exemple.fr'
    )
  })
})

describe('formatAddress', () => {
  test('nom simple, nom avec caractères spéciaux, nom accentué', () => {
    assert.equal(formatAddress({ name: 'Jean', email: 'jean@x.fr' }), 'Jean <jean@x.fr>')
    assert.equal(
      formatAddress({ name: 'Dupont, Jean', email: 'jean@x.fr' }),
      '"Dupont, Jean" <jean@x.fr>'
    )
    const encoded = formatAddress({ name: 'Hélène', email: 'h@x.fr' })
    assert.match(encoded, /^=\?UTF-8\?B\?.+\?= <h@x\.fr>$/)
    assert.equal(decodeWords(encoded), 'Hélène <h@x.fr>')
  })
})

describe('buildMime', () => {
  test('texte et HTML en multipart/alternative, en-têtes de base', () => {
    const raw = buildMime(message()).toString('utf8')
    assert.equal(headerOf(raw, 'From'), 'Alexandre <alex@exemple.fr>')
    assert.equal(headerOf(raw, 'To'), 'jean@exemple.fr')
    assert.equal(headerOf(raw, 'Subject'), 'Bonjour')
    assert.equal(headerOf(raw, 'Date'), 'Sat, 05 Dec 2026 14:03:00 +0000')
    assert.match(headerOf(raw, 'Content-Type'), /^multipart\/alternative;/)
    const [plain, html] = partsOf(raw)
    assert.match(plain ?? '', /^Content-Type: text\/plain; charset="UTF-8"/)
    assert.equal(decodedBody(plain ?? ''), 'Salut Jean')
    assert.equal(decodedBody(html ?? ''), '<div dir="ltr">Salut <b>Jean</b></div>')
    assert.equal(headerOf(raw, 'In-Reply-To'), '')
  })

  test('objet et pièce jointe accentués restent intacts', () => {
    const raw = buildMime(
      message({
        subject: 'Réunion été',
        text: 'Voici le compte rendu.\nÀ bientôt',
        attachments: [
          {
            filename: 'Réunion été.pdf',
            mimeType: 'application/pdf',
            data: Buffer.from('%PDF-1.4')
          }
        ]
      })
    ).toString('utf8')
    assert.equal(decodeWords(headerOf(raw, 'Subject')), 'Réunion été')
    assert.match(headerOf(raw, 'Content-Type'), /^multipart\/mixed;/)
    const [alternative, attachment] = partsOf(raw)
    const [plain] = partsOf(alternative ?? '')
    assert.equal(decodedBody(plain ?? ''), 'Voici le compte rendu.\r\nÀ bientôt')
    const disposition = headerOf(attachment ?? '', 'Content-Disposition')
    assert.equal(decodeWords(disposition), 'attachment; filename="Réunion été.pdf"')
    assert.match(headerOf(attachment ?? '', 'Content-Type'), /^application\/pdf; name="=\?UTF-8/)
    assert.equal(decodedBody(attachment ?? ''), '%PDF-1.4')
  })

  test('réponse : In-Reply-To, References, Cc et Cci', () => {
    const raw = buildMime(
      message({
        cc: [{ name: 'Marie', email: 'marie@x.fr' }],
        bcc: [{ name: '', email: 'cache@x.fr' }],
        subject: 'Re: Bonjour',
        inReplyTo: '<b@mail.gmail.com>',
        references: '<a@mail.gmail.com> <b@mail.gmail.com>'
      })
    ).toString('utf8')
    assert.equal(headerOf(raw, 'In-Reply-To'), '<b@mail.gmail.com>')
    assert.equal(headerOf(raw, 'References'), '<a@mail.gmail.com> <b@mail.gmail.com>')
    assert.equal(headerOf(raw, 'Cc'), 'Marie <marie@x.fr>')
    assert.equal(headerOf(raw, 'Bcc'), 'cache@x.fr')
  })

  test('lignes base64 de 76 caractères au plus', () => {
    const raw = buildMime(message({ text: 'é'.repeat(500) })).toString('utf8')
    for (const line of raw.split('\r\n')) {
      if (!line.includes(':')) assert.ok(line.length <= 76, line)
    }
  })
})

describe('signature (PLU-78)', () => {
  const signature = '<div dir="ltr"><b>Alex</b><br><a href="https://plume.app">plume.app</a></div>'

  test('sous le texte, après « -- » (tiret, tiret, espace), en texte et en HTML', () => {
    const [plain, html] = partsOf(buildMime(message({ signature })).toString('utf8'))
    assert.equal(
      decodedBody(plain ?? ''),
      'Salut Jean\r\n\r\n-- \r\nAlex\r\nplume.app (https://plume.app/)'
    )
    assert.equal(
      decodedBody(html ?? ''),
      '<div dir="ltr">Salut <b>Jean</b></div><br>' +
        '<div class="gmail_signature_prefix">-- </div>' +
        '<div dir="ltr" class="gmail_signature">' +
        '<b>Alex</b><br><a href="https://plume.app/">plume.app</a></div>'
    )
  })

  test('des tirets au début de la signature ne doublent pas le séparateur', () => {
    for (const dashes of ['-- <br>Alex', '<div>--</div><div>Alex</div>', '<div>— <br>Alex</div>']) {
      const body = messageBody({ text: 'Salut', html: '<div>Salut</div>', signature: dashes })
      assert.equal(body.text, 'Salut\n\n-- \nAlex')
    }
  })

  test('avant l’historique cité d’une réponse', () => {
    const body = messageBody({
      text: 'Merci',
      html: '<div>Merci</div>',
      signature: '<b>Alex</b>',
      quote: { text: '\n\nLe … a écrit :\n> Bonjour\n', html: '<div class="gmail_quote">…</div>' }
    })
    assert.equal(body.text, 'Merci\n\n-- \nAlex\n\nLe … a écrit :\n> Bonjour\n')
    assert.equal(
      body.html,
      '<div>Merci</div><br><div class="gmail_signature_prefix">-- </div>' +
        '<div dir="ltr" class="gmail_signature"><b>Alex</b></div><div class="gmail_quote">…</div>'
    )
  })

  test('transfert sans message : la signature commence le texte', () => {
    const body = messageBody({ text: '', html: '', signature: 'Alex' })
    assert.equal(body.text, '-- \nAlex')
    assert.match(body.html, /^<div class="gmail_signature_prefix">/)
  })

  test('signature vide ou retirée pour ce mail : rien n’est ajouté', () => {
    for (const empty of [null, undefined, '', '<div dir="ltr"><br></div>']) {
      const body = messageBody({ text: 'Salut', html: '<div>Salut</div>', signature: empty })
      assert.deepEqual(body, { text: 'Salut', html: '<div>Salut</div>' })
    }
  })

  test('HTML nettoyé avant l’envoi', () => {
    const body = messageBody({
      text: 'Salut',
      html: '<div>Salut</div>',
      signature:
        '<img src="https://pixel.exemple/t.gif"><script>x()</script><span style="x">Alex</span>'
    })
    assert.ok(body.html.endsWith('<div dir="ltr" class="gmail_signature">Alex</div>'))
    assert.equal(body.text, 'Salut\n\n-- \nAlex')
  })
})

describe('replyReferences', () => {
  test('ajoute le Message-ID aux références, sans doublon', () => {
    assert.equal(replyReferences('<a@x> <b@x>', '<c@x>'), '<a@x> <b@x> <c@x>')
    assert.equal(replyReferences('<a@x>', '<a@x>'), '<a@x>')
    assert.equal(replyReferences('', '<c@x>'), '<c@x>')
    assert.equal(replyReferences('', ''), null)
  })
})

describe('uploadBody', () => {
  test('métadonnées JSON puis message en message/rfc822', () => {
    const raw = Buffer.from('Subject: test\r\n\r\ncorps')
    const { body, contentType } = uploadBody({ threadId: 'abc' }, raw)
    const separator = /boundary=(.+)$/.exec(contentType)?.[1] ?? ''
    const text = body.toString('utf8')
    assert.ok(text.startsWith(`--${separator}\r\nContent-Type: application/json`))
    assert.ok(text.includes('{"threadId":"abc"}'))
    assert.ok(text.includes('Content-Type: message/rfc822\r\n\r\nSubject: test'))
    assert.ok(text.endsWith(`--${separator}--`))
  })
})
