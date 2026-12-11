// Tests du fichier des comptes de Plume Mail (src/main/mail/accounts-file.ts) :
// migration de la version 1 à la version 2 (PLU-73), lancés par npm test.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { accountsFileData, parseAccountsFile } from './accounts-file.ts'

const secret = (text: string): string => Buffer.from(text).toString('base64')

describe('mail-accounts.json', () => {
  test('version 1 : les comptes deviennent Gmail ou Outlook, rien n’est perdu', () => {
    const v1 = {
      version: 1,
      client: secret('client'),
      outlookClient: secret('outlook'),
      accounts: [
        {
          id: '0123456789abcdef',
          email: 'alex@gmail.com',
          name: 'Perso',
          color: 'green',
          refreshToken: secret('jeton-gmail')
        },
        {
          id: 'fedcba9876543210',
          email: 'alex@outlook.fr',
          name: 'Pro',
          color: 'blue',
          service: 'outlook',
          needsReconnect: true,
          refreshToken: secret('jeton-outlook')
        }
      ]
    }
    const file = parseAccountsFile(v1)
    assert.equal(file.client?.toString(), 'client')
    const [gmail, outlook] = file.accounts
    assert.equal(file.accounts.length, 2)
    assert.ok(gmail && outlook)
    assert.equal(gmail.service, 'gmail')
    assert.equal(gmail.secret.toString(), 'jeton-gmail')
    assert.equal(outlook.service, 'outlook')
    assert.equal(outlook.needsReconnect, true)
    assert.deepEqual(file.domains, {})
    const v2 = accountsFileData(file)
    assert.equal(v2['version'], 2)
    const [first, second] = v2['accounts'] as Record<string, unknown>[]
    assert.ok(first && second)
    assert.equal(first['refreshToken'], secret('jeton-gmail'))
    assert.equal(first['service'], 'gmail')
    assert.equal(second['refreshToken'], secret('jeton-outlook'))
    // Relu, le fichier de la version 2 donne les mêmes comptes.
    assert.deepEqual(parseAccountsFile(v2), file)
  })

  test('version 2 : compte IMAP, mot de passe chiffré à part, réglages par domaine', () => {
    const server = {
      imap: { host: 'ssl0.ovh.net', port: 993, security: 'tls' },
      smtp: { host: 'ssl0.ovh.net', port: 465, security: 'tls' },
      username: 'alex@asousa.eu'
    }
    const file = parseAccountsFile({
      version: 2,
      accounts: [
        {
          id: '0123456789abcdef',
          email: 'alex@asousa.eu',
          name: 'alex',
          color: 'blue',
          service: 'imap',
          server: { ...server, certificate: null },
          password: secret('mot-de-passe')
        },
        // Sans réglages valides : ignoré.
        {
          id: '1123456789abcdef',
          email: 'x@y.fr',
          service: 'imap',
          server: { ...server, imap: { host: 'ssl0.ovh.net', port: 993, security: 'none' } },
          password: secret('x')
        }
      ],
      domains: { 'asousa.eu': { ...server, username: '%EMAILADDRESS%' }, 'pas un domaine': server }
    })
    const [account] = file.accounts
    assert.equal(file.accounts.length, 1)
    assert.ok(account)
    assert.equal(account.server?.imap.host, 'ssl0.ovh.net')
    assert.equal(account.secret.toString(), 'mot-de-passe')
    assert.deepEqual(Object.keys(file.domains), ['asousa.eu'])
    const [written] = accountsFileData(file)['accounts'] as Record<string, unknown>[]
    assert.ok(written)
    assert.equal(written['password'], secret('mot-de-passe'))
    assert.equal(written['refreshToken'], undefined)
  })

  test('signature (PLU-78) : facultative, nettoyée à la lecture, gardée à l’écriture', () => {
    const account = {
      id: '0123456789abcdef',
      email: 'alex@gmail.com',
      name: 'Perso',
      color: 'green',
      refreshToken: secret('jeton')
    }
    const file = parseAccountsFile({
      version: 2,
      accounts: [
        account,
        {
          ...account,
          id: 'fedcba9876543210',
          email: 'pro@gmail.com',
          signature: { html: '<b onclick="x()">Alex</b><script>x()</script>', withReplies: false }
        }
      ]
    })
    const [without, withSignature] = file.accounts
    assert.ok(without && withSignature)
    // Un fichier d'avant la signature : aucune, ajoutée aux réponses par défaut.
    assert.deepEqual(without.signature, { html: '', withReplies: true })
    assert.deepEqual(withSignature.signature, { html: '<b>Alex</b>', withReplies: false })
    const written = accountsFileData(file)
    const [, second] = written['accounts'] as Record<string, unknown>[]
    assert.deepEqual(second?.['signature'], { html: '<b>Alex</b>', withReplies: false })
    assert.deepEqual(parseAccountsFile(written), file)
  })

  test('une version inconnue n’est pas lue', () => {
    assert.deepEqual(parseAccountsFile({ version: 3, accounts: [] }).accounts, [])
  })
})
