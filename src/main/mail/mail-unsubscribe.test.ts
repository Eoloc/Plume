// Tests du désabonnement d'une lettre d'information (src/shared/mail-unsubscribe.ts,
// PLU-79), lancés par npm test. Les en-têtes reprennent ceux de vraies
// lettres (RFC 2369, RFC 8058).

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  httpsUrl,
  isOneClick,
  listUnsubscribeUris,
  requestedLabel,
  unsubscribeAction,
  unsubscribeKey,
  unsubscribeMail,
  unsubscribeOffer
} from '../../shared/mail-unsubscribe.ts'

const ONE_CLICK = 'List-Unsubscribe=One-Click'

describe('en-tête List-Unsubscribe', () => {
  test('plusieurs adresses entre chevrons, dans l’ordre', () => {
    assert.deepEqual(
      listUnsubscribeUris(
        '<mailto:stop@liste.exemple.fr?subject=unsubscribe>, <https://exemple.fr/u/123>'
      ),
      ['mailto:stop@liste.exemple.fr?subject=unsubscribe', 'https://exemple.fr/u/123']
    )
  })

  test('un en-tête replié garde son adresse entière', () => {
    assert.deepEqual(listUnsubscribeUris('<https://exemple.fr/u/\r\n 123?x=1>'), [
      'https://exemple.fr/u/123?x=1'
    ])
  })

  test('rien entre chevrons : aucune adresse', () => {
    assert.deepEqual(listUnsubscribeUris('https://exemple.fr/u'), [])
    assert.deepEqual(listUnsubscribeUris('<>'), [])
  })

  test('List-Unsubscribe-Post : seulement la valeur de la RFC 8058', () => {
    assert.equal(isOneClick(ONE_CLICK), true)
    assert.equal(isOneClick(' list-unsubscribe = one-click '), true)
    assert.equal(isOneClick(''), false)
    assert.equal(isOneClick('List-Unsubscribe=Two-Clicks'), false)
  })

  test('seulement https, sans identifiants dans l’adresse', () => {
    assert.equal(httpsUrl('https://exemple.fr/u?id=1'), 'https://exemple.fr/u?id=1')
    assert.equal(httpsUrl('http://exemple.fr/u'), null)
    assert.equal(httpsUrl('https://moi:secret@exemple.fr/u'), null)
    assert.equal(httpsUrl('javascript:alert(1)'), null)
    assert.equal(httpsUrl('pas une adresse'), null)
  })
})

describe('lien mailto: de désabonnement', () => {
  test('adresse, objet et texte repris du lien', () => {
    assert.deepEqual(
      unsubscribeMail('mailto:stop@liste.exemple.fr?subject=Désinscription%20123&body=stop'),
      { to: 'stop@liste.exemple.fr', subject: 'Désinscription 123', body: 'stop' }
    )
  })

  test('sans objet ni texte : « unsubscribe »', () => {
    assert.deepEqual(unsubscribeMail('mailto:stop@liste.exemple.fr'), {
      to: 'stop@liste.exemple.fr',
      subject: 'unsubscribe',
      body: 'unsubscribe'
    })
  })

  test('une seule adresse : ni copie, ni plusieurs destinataires, ni adresse invalide', () => {
    assert.deepEqual(
      unsubscribeMail('mailto:stop@exemple.fr?cc=autre@exemple.fr')?.to,
      'stop@exemple.fr'
    )
    assert.equal(unsubscribeMail('mailto:stop@exemple.fr?to=autre@exemple.fr'), null)
    assert.equal(unsubscribeMail('mailto:a@exemple.fr,b@exemple.fr'), null)
    assert.equal(unsubscribeMail('mailto:pas-une-adresse'), null)
    assert.equal(unsubscribeMail('https://exemple.fr'), null)
  })

  test('aucun retour à la ligne dans l’objet', () => {
    assert.equal(
      unsubscribeMail('mailto:stop@exemple.fr?subject=a%0D%0ABcc:%20x@y.fr')?.subject,
      'a Bcc: x@y.fr'
    )
  })
})

describe('choix de la méthode', () => {
  const both = '<mailto:stop@exemple.fr>, <https://exemple.fr/u/1>'

  test('un clic : https et List-Unsubscribe-Post', () => {
    assert.deepEqual(unsubscribeAction(both, ONE_CLICK), {
      method: 'oneClick',
      url: 'https://exemple.fr/u/1'
    })
  })

  test('http: n’est jamais pris pour le clic unique', () => {
    assert.deepEqual(
      unsubscribeAction('<http://exemple.fr/u/1>, <mailto:stop@exemple.fr>', ONE_CLICK),
      {
        method: 'mailto',
        to: 'stop@exemple.fr',
        subject: 'unsubscribe',
        body: 'unsubscribe'
      }
    )
    assert.equal(unsubscribeAction('<http://exemple.fr/u/1>', ONE_CLICK), null)
  })

  test('sans List-Unsubscribe-Post : par mail d’abord', () => {
    assert.equal(unsubscribeAction(both, '')?.method, 'mailto')
  })

  test('lien seul : https sans List-Unsubscribe-Post ni mailto', () => {
    assert.deepEqual(unsubscribeAction('<https://exemple.fr/u/1>', ''), {
      method: 'link',
      url: 'https://exemple.fr/u/1'
    })
  })

  test('un mailto: invalide laisse la place au lien', () => {
    assert.equal(
      unsubscribeAction('<mailto:a@x.fr,b@x.fr>, <https://exemple.fr/u/1>', '')?.method,
      'link'
    )
  })

  test('rien d’utilisable : null', () => {
    assert.equal(unsubscribeAction('', ONE_CLICK), null)
    assert.equal(unsubscribeAction('<ftp://exemple.fr/u>', ''), null)
  })
})

describe('offre remise à la page', () => {
  const context = { isOwn: false, isUnverified: false, isSpam: false }

  test('le site pour un lien, l’adresse pour un mail, la date déjà demandée', () => {
    assert.deepEqual(
      unsubscribeOffer(
        { method: 'oneClick', url: 'https://news.exemple.fr/u?id=1' },
        context,
        null
      ),
      { method: 'oneClick', target: 'news.exemple.fr', requestedAt: null }
    )
    assert.deepEqual(
      unsubscribeOffer(
        { method: 'mailto', to: 'stop@exemple.fr', subject: 'unsubscribe', body: 'unsubscribe' },
        context,
        42
      ),
      { method: 'mailto', target: 'stop@exemple.fr', requestedAt: 42 }
    )
  })

  test('jamais pour un expéditeur non vérifié, un spam ou un message à soi', () => {
    const action = { method: 'link', url: 'https://exemple.fr/u' } as const
    assert.equal(unsubscribeOffer(action, { ...context, isUnverified: true }, null), null)
    assert.equal(unsubscribeOffer(action, { ...context, isSpam: true }, null), null)
    assert.equal(unsubscribeOffer(action, { ...context, isOwn: true }, null), null)
    assert.equal(unsubscribeOffer(null, context, null), null)
  })
})

describe('désabonnement retenu', () => {
  test('par List-Id, sinon par expéditeur', () => {
    assert.equal(
      unsubscribeKey('Nouvelles <Nouvelles.Exemple.fr>', 'X <a@b.fr>'),
      'list:nouvelles.exemple.fr'
    )
    assert.equal(unsubscribeKey('', 'Exemple <News@Exemple.fr>'), 'from:news@exemple.fr')
  })

  test('« Désabonnement demandé le 9 déc. », avec l’année si ce n’est pas celle-ci', () => {
    const now = new Date(2026, 11, 11).getTime()
    assert.equal(
      requestedLabel(new Date(2026, 11, 9).getTime(), now),
      'Désabonnement demandé le 9 déc.'
    )
    assert.equal(
      requestedLabel(new Date(2025, 11, 9).getTime(), now),
      'Désabonnement demandé le 9 déc. 2025'
    )
  })
})
