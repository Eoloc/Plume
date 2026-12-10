// Tests de la recherche des réglages d'une adresse (src/main/mail/discover.ts)
// et de la table des fournisseurs (src/shared/mail-providers.ts), PLU-73,
// lancés par npm test, sans réseau : DiscoverNet est simulé.
// Fichiers d'exemple : fixtures/*.xml, copiés de l'ISPDB de Mozilla le 09/12/2026.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import type { MailServer } from '../../shared/mail'
import { providerOfDomain, providerOfMx } from '../../shared/mail-providers.ts'
import {
  baseDomain,
  discoverMail,
  fillPlaceholders,
  ISPDB_URL,
  parseAutodiscover,
  parseClientConfig,
  serversUnder,
  settingsFromConfig,
  type DiscoverNet
} from './discover.ts'

const fixture = (name: string): string =>
  readFileSync(new URL(`./fixtures/${name}.xml`, import.meta.url), 'utf8')

// Réseau simulé : des réponses par adresse, des MX et SRV par nom, et les
// serveurs qui répondent en TLS. Chaque adresse demandée est notée.
function fakeNet(options: {
  pages?: Record<string, { status?: number; contentType?: string; text: string }>
  mx?: Record<string, string[]>
  srv?: Record<string, { name: string; port: number }[]>
  tls?: string[]
}): DiscoverNet & { requested: string[] } {
  const requested: string[] = []
  return {
    requested,
    fetchText: (url) => {
      requested.push(url)
      const page = options.pages?.[url]
      return Promise.resolve(
        page
          ? {
              status: page.status ?? 200,
              contentType: page.contentType ?? 'text/xml',
              text: page.text
            }
          : { status: 404, contentType: 'text/html', text: '<html>introuvable</html>' }
      )
    },
    resolveMx: (domain) =>
      Promise.resolve(
        (options.mx?.[domain] ?? []).map((exchange, index) => ({ exchange, priority: index * 10 }))
      ),
    resolveSrv: (name) =>
      Promise.resolve(
        (options.srv?.[name] ?? []).map((record) => ({ ...record, priority: 0, weight: 0 }))
      ),
    probeTls: (server: MailServer) =>
      Promise.resolve(options.tls?.includes(`${server.host}:${String(server.port)}`) ?? false)
  }
}

describe('clientConfig', () => {
  test('OVH : SSL/TLS, utilisateur = adresse complète, POP3 ignoré', () => {
    const servers = parseClientConfig(fixture('ovh'))
    assert.ok(servers)
    assert.deepEqual(settingsFromConfig(servers, 'alex@asousa.eu'), {
      settings: {
        imap: { host: 'ssl0.ovh.net', port: 993, security: 'tls' },
        smtp: { host: 'ssl0.ovh.net', port: 465, security: 'tls' },
        username: 'alex@asousa.eu'
      }
    })
  })

  test('iCloud : SMTP en STARTTLS, utilisateur = début de l’adresse', () => {
    const servers = parseClientConfig(fixture('icloud'))
    assert.ok(servers)
    assert.deepEqual(settingsFromConfig(servers, 'jean.dupont@icloud.com'), {
      settings: {
        imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' },
        smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' },
        username: 'jean.dupont'
      }
    })
  })

  test('Orange', () => {
    const servers = parseClientConfig(fixture('orange'))
    assert.ok(servers)
    const found = settingsFromConfig(servers, 'marie@orange.fr')
    assert.ok(found && 'settings' in found)
    assert.equal(found.settings.imap.host, 'imap.orange.fr')
    assert.equal(found.settings.smtp.host, 'smtp.orange.fr')
    assert.equal(found.settings.smtp.security, 'tls')
  })

  test('une page HTML servie en 200 n’est pas un clientConfig', () => {
    assert.equal(parseClientConfig('<!doctype html><html><body>Mon site</body></html>'), null)
    assert.equal(parseClientConfig('<html><clientConfig></clientConfig></html>'), null)
  })

  test('%EMAILADDRESS%, %EMAILLOCALPART% et %EMAILDOMAIN%', () => {
    assert.equal(
      fillPlaceholders('%EMAILLOCALPART%+%EMAILDOMAIN% / %EMAILADDRESS%', 'Alex@Asousa.eu'),
      'Alex+asousa.eu / Alex@Asousa.eu'
    )
    const xml = `<clientConfig version="1.1"><emailProvider id="x">
      <incomingServer type="imap"><hostname>imap.%EMAILDOMAIN%</hostname><port>993</port>
      <socketType>SSL</socketType><username>%EMAILLOCALPART%</username></incomingServer>
      <outgoingServer type="smtp"><hostname>smtp.%EMAILDOMAIN%</hostname><port>587</port>
      <socketType>STARTTLS</socketType><username>%EMAILADDRESS%</username></outgoingServer>
      </emailProvider></clientConfig>`
    const servers = parseClientConfig(xml)
    assert.ok(servers)
    assert.deepEqual(settingsFromConfig(servers, 'bob@exemple.fr'), {
      settings: {
        imap: { host: 'imap.exemple.fr', port: 993, security: 'tls' },
        smtp: { host: 'smtp.exemple.fr', port: 587, security: 'starttls' },
        username: 'bob'
      }
    })
  })

  test('SSL/TLS est préféré à STARTTLS ; un serveur sans chiffrement est refusé', () => {
    const config = (imap: string): string => `<clientConfig version="1.1">
      ${imap}
      <outgoingServer type="smtp"><hostname>smtp.x.fr</hostname><port>465</port>
      <socketType>SSL</socketType><username>%EMAILADDRESS%</username></outgoingServer>
      </clientConfig>`
    const both = parseClientConfig(
      config(`<incomingServer type="imap"><hostname>a.x.fr</hostname><port>143</port>
        <socketType>STARTTLS</socketType></incomingServer>
        <incomingServer type="imap"><hostname>b.x.fr</hostname><port>993</port>
        <socketType>SSL</socketType></incomingServer>`)
    )
    assert.ok(both)
    const found = settingsFromConfig(both, 'a@x.fr')
    assert.ok(found && 'settings' in found)
    assert.equal(found.settings.imap.host, 'b.x.fr')
    const plain = parseClientConfig(
      config(`<incomingServer type="imap"><hostname>a.x.fr</hostname><port>143</port>
        <socketType>plain</socketType></incomingServer>`)
    )
    assert.ok(plain)
    assert.deepEqual(settingsFromConfig(plain, 'a@x.fr'), { reason: 'insecure' })
  })

  test('un serveur qui ne prend que OAuth2', () => {
    const servers = parseClientConfig(`<clientConfig version="1.1">
      <incomingServer type="imap"><hostname>imap.x.fr</hostname><port>993</port>
      <socketType>SSL</socketType><authentication>OAuth2</authentication></incomingServer>
      <outgoingServer type="smtp"><hostname>smtp.x.fr</hostname><port>465</port>
      <socketType>SSL</socketType><authentication>OAuth2</authentication></outgoingServer>
      </clientConfig>`)
    assert.ok(servers)
    assert.deepEqual(settingsFromConfig(servers, 'a@x.fr'), { reason: 'oauthOnly' })
  })
})

describe('Autodiscover', () => {
  test('protocoles IMAP et SMTP', () => {
    const xml = `<?xml version="1.0"?><Autodiscover><Response><Account>
      <Protocol><Type>IMAP</Type><Server>ssl0.ovh.net</Server><Port>993</Port><SSL>on</SSL>
      <LoginName>a@asousa.eu</LoginName></Protocol>
      <Protocol><Type>SMTP</Type><Server>ssl0.ovh.net</Server><Port>587</Port><SSL>on</SSL></Protocol>
      </Account></Response></Autodiscover>`
    assert.deepEqual(parseAutodiscover(xml, 'a@asousa.eu'), {
      settings: {
        imap: { host: 'ssl0.ovh.net', port: 993, security: 'tls' },
        smtp: { host: 'ssl0.ovh.net', port: 587, security: 'starttls' },
        username: 'a@asousa.eu'
      }
    })
  })
})

describe('domaines', () => {
  test('domaine de base d’un MX', () => {
    assert.equal(baseDomain('mx0.mail.ovh.net'), 'ovh.net')
    assert.equal(baseDomain('mx1.mail.exemple.co.uk.'), 'exemple.co.uk')
    assert.equal(baseDomain('ovh.net'), 'ovh.net')
  })

  test('serveurs sous le domaine de l’adresse ou de son MX', () => {
    const settings = {
      imap: { host: 'imap.x.fr', port: 993, security: 'tls' as const },
      smtp: { host: 'smtp.mail.ovh.net', port: 465, security: 'tls' as const },
      username: 'a@x.fr'
    }
    assert.equal(serversUnder(settings, ['x.fr', 'ovh.net']), true)
    assert.equal(serversUnder(settings, ['x.fr']), false)
    assert.equal(serversUnder(settings, ['evilx.fr']), false)
  })

  test('fournisseurs reconnus par le domaine', () => {
    assert.equal(providerOfDomain('gmail.com')?.id, 'google')
    assert.equal(providerOfDomain('hotmail.fr')?.id, 'microsoft')
    assert.equal(providerOfDomain('outlook.com')?.id, 'microsoft')
    assert.equal(providerOfDomain('me.com')?.id, 'icloud')
    assert.equal(providerOfDomain('yahoo.co.uk')?.id, 'yahoo')
    assert.equal(providerOfDomain('pm.me')?.id, 'proton')
    assert.equal(providerOfDomain('orange.fr'), null)
    assert.equal(providerOfDomain('notgmail.com'), null)
  })

  test('fournisseurs reconnus par le MX', () => {
    assert.equal(providerOfMx('aspmx.l.google.com')?.id, 'google')
    assert.equal(providerOfMx('alt1.aspmx.l.google.com.')?.id, 'google')
    assert.equal(providerOfMx('smtp.google.com')?.id, 'google')
    assert.equal(providerOfMx('asousa-eu.mail.protection.outlook.com')?.id, 'microsoft')
    assert.equal(providerOfMx('mx01.mail.icloud.com')?.id, 'icloud')
    assert.equal(providerOfMx('mail.protonmail.ch')?.id, 'proton')
    assert.equal(providerOfMx('mx0.mail.ovh.net'), null)
  })
})

describe('recherche', () => {
  test('Gmail : bouton Google, sans aucune requête', async () => {
    const net = fakeNet({})
    assert.deepEqual(await discoverMail('a@gmail.com', net), { kind: 'oauth', service: 'gmail' })
    assert.deepEqual(net.requested, [])
  })

  test('domaine personnel chez Google ou Microsoft : reconnu par son MX', async () => {
    const google = fakeNet({ mx: { 'exemple.fr': ['aspmx.l.google.com'] } })
    assert.deepEqual(await discoverMail('a@exemple.fr', google), {
      kind: 'oauth',
      service: 'gmail'
    })
    const microsoft = fakeNet({ mx: { 'exemple.fr': ['exemple-fr.mail.protection.outlook.com'] } })
    assert.deepEqual(await discoverMail('a@exemple.fr', microsoft), {
      kind: 'oauth',
      service: 'outlook'
    })
  })

  test('asousa.eu : pas dans l’ISPDB, trouvé par son MX chez OVH', async () => {
    const net = fakeNet({
      // Le site répond 200 avec sa page d'accueil : ignoré.
      pages: {
        'https://asousa.eu/.well-known/autoconfig/mail/config-v1.1.xml': {
          contentType: 'text/html',
          text: '<!doctype html><html><body>Alexandre</body></html>'
        },
        [`${ISPDB_URL}ovh.net`]: { text: fixture('ovh') }
      },
      mx: { 'asousa.eu': ['mx0.mail.ovh.net', 'mx1.mail.ovh.net'] }
    })
    assert.deepEqual(await discoverMail('alex@asousa.eu', net), {
      kind: 'imap',
      provider: null,
      settings: {
        imap: { host: 'ssl0.ovh.net', port: 993, security: 'tls' },
        smtp: { host: 'ssl0.ovh.net', port: 465, security: 'tls' },
        username: 'alex@asousa.eu'
      }
    })
    // L'ISPDB ne reçoit que des domaines, jamais l'adresse.
    for (const url of net.requested.filter((item) => item.startsWith(ISPDB_URL))) {
      assert.ok(!url.includes('alex'), url)
    }
  })

  test('ordre de confiance : le domaine passe avant l’ISPDB', async () => {
    const own = `<clientConfig version="1.1">
      <incomingServer type="imap"><hostname>imap.x.fr</hostname><port>993</port>
      <socketType>SSL</socketType></incomingServer>
      <outgoingServer type="smtp"><hostname>smtp.x.fr</hostname><port>465</port>
      <socketType>SSL</socketType></outgoingServer></clientConfig>`
    const net = fakeNet({
      pages: {
        'https://autoconfig.x.fr/mail/config-v1.1.xml?emailaddress=a%40x.fr': { text: own },
        [`${ISPDB_URL}x.fr`]: { text: fixture('orange') }
      }
    })
    const found = await discoverMail('a@x.fr', net)
    assert.equal(found.kind === 'imap' && found.settings.imap.host, 'imap.x.fr')
  })

  test('iCloud : étape « mot de passe pour app », aussi pour un domaine iCloud+', async () => {
    const icloud = fakeNet({ pages: { [`${ISPDB_URL}icloud.com`]: { text: fixture('icloud') } } })
    const found = await discoverMail('a@icloud.com', icloud)
    assert.equal(found.kind === 'imap' && found.provider, 'icloud')
    const custom = fakeNet({
      mx: { 'famille.fr': ['mx01.mail.icloud.com'] },
      srv: {
        '_imaps._tcp.famille.fr': [{ name: 'imap.mail.me.com', port: 993 }],
        '_submission._tcp.famille.fr': [{ name: 'smtp.mail.me.com', port: 587 }]
      }
    })
    const viaMx = await discoverMail('a@famille.fr', custom)
    assert.ok(viaMx.kind === 'imap')
    assert.equal(viaMx.provider, 'icloud')
    assert.equal(viaMx.settings.smtp.security, 'starttls')
  })

  test('Proton : Proton Mail Bridge en local', async () => {
    const found = await discoverMail('a@proton.me', fakeNet({}))
    assert.deepEqual(found, {
      kind: 'imap',
      provider: 'proton',
      settings: {
        imap: { host: '127.0.0.1', port: 1143, security: 'starttls' },
        smtp: { host: '127.0.0.1', port: 1025, security: 'starttls' },
        username: 'a@proton.me'
      }
    })
  })

  test('devinette validée par TLS', async () => {
    const net = fakeNet({ tls: ['mail.x.fr:993', 'smtp.x.fr:587'] })
    const found = await discoverMail('a@x.fr', net)
    assert.deepEqual(found.kind === 'imap' && found.settings, {
      imap: { host: 'mail.x.fr', port: 993, security: 'tls' },
      smtp: { host: 'smtp.x.fr', port: 587, security: 'starttls' },
      username: 'a@x.fr'
    })
  })

  test('autoconfig en HTTP : seulement sous le domaine de l’adresse', async () => {
    const config = (host: string): string => `<clientConfig version="1.1">
      <incomingServer type="imap"><hostname>${host}</hostname><port>993</port>
      <socketType>SSL</socketType></incomingServer>
      <outgoingServer type="smtp"><hostname>${host}</hostname><port>465</port>
      <socketType>SSL</socketType></outgoingServer></clientConfig>`
    const url = 'http://autoconfig.x.fr/mail/config-v1.1.xml'
    const trapped = fakeNet({ pages: { [url]: { text: config('mail.piege.com') } } })
    assert.deepEqual(await discoverMail('a@x.fr', trapped), {
      kind: 'notFound',
      reason: 'none',
      provider: null
    })
    const own = fakeNet({ pages: { [url]: { text: config('mail.x.fr') } } })
    assert.equal((await discoverMail('a@x.fr', own)).kind, 'imap')
  })

  test('rien trouvé, ou seulement un serveur sans chiffrement', async () => {
    assert.deepEqual(await discoverMail('a@inconnu.fr', fakeNet({})), {
      kind: 'notFound',
      reason: 'none',
      provider: null
    })
    const plain = `<clientConfig version="1.1">
      <incomingServer type="imap"><hostname>imap.x.fr</hostname><port>143</port>
      <socketType>plain</socketType></incomingServer>
      <outgoingServer type="smtp"><hostname>smtp.x.fr</hostname><port>25</port>
      <socketType>plain</socketType></outgoingServer></clientConfig>`
    const net = fakeNet({ pages: { [`${ISPDB_URL}x.fr`]: { text: plain } } })
    assert.deepEqual(await discoverMail('a@x.fr', net), {
      kind: 'notFound',
      reason: 'insecure',
      provider: null
    })
  })
})
