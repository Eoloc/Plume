// Tests de la liaison avec une application de bureau (native-host.ts), lancés
// par npm test (lanceur de tests intégré à Node, sans Electron). Le programme
// est un petit script Node, lancé pour de vrai.

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import {
  encodeMessage,
  findHost,
  isHostName,
  launchHost,
  manifestPathsFromRegistry,
  MAX_HOST_MESSAGE_BYTES,
  messageReader,
  NativeHostError,
  openHost,
  parseHostManifest,
  shownPath,
  type NativeFailure,
  type NativeHost
} from './native-host.ts'

const ORIGIN = `chrome-extension://${'a'.repeat(32)}/`
const ACCENTS = { motDePasse: 'été à Nîmes, 日本 🪶' }

const failsWith =
  (failure: NativeFailure, detail = /./) =>
  (error: unknown): boolean =>
    error instanceof NativeHostError && error.failure === failure && detail.test(error.message)

describe('messages', () => {
  test('la taille est comptée en octets, pas en caractères', () => {
    const data = encodeMessage('é🪶')
    assert.equal(data.readUInt32LE(0), Buffer.byteLength('"é🪶"'))
    assert.equal(data.length, 4 + data.readUInt32LE(0))
  })

  test('messages collés, puis découpés octet par octet', () => {
    const messages = [ACCENTS, 'deux', null, { trois: [3] }]
    const data = Buffer.concat(messages.map(encodeMessage))
    assert.deepEqual([...messageReader()(data)], messages)
    const read = messageReader()
    const received = [...data].flatMap((byte) => [...read(Buffer.from([byte]))])
    assert.deepEqual(received, messages)
  })

  test('un message et demi, puis la fin', () => {
    const read = messageReader()
    const data = Buffer.concat([encodeMessage('un'), encodeMessage(ACCENTS)])
    const cut = data.length - 9
    assert.deepEqual([...read(data.subarray(0, cut))], ['un'])
    assert.deepEqual([...read(data.subarray(cut))], [ACCENTS])
  })

  test('un message trop gros est refusé, sans attendre sa fin', () => {
    const header = Buffer.alloc(4)
    header.writeUInt32LE(MAX_HOST_MESSAGE_BYTES + 1, 0)
    assert.throws(() => [...messageReader()(header)], failsWith('message_illisible'))
  })

  test('l’erreur d’un message illisible ne cite pas son contenu', () => {
    const body = Buffer.from('secret123')
    const data = Buffer.concat([Buffer.from([body.length, 0, 0, 0]), body])
    assert.throws(
      () => [...messageReader()(data)],
      (error) => failsWith('message_illisible')(error) && !String(error).includes('secret')
    )
  })
})

describe('registre de Windows', () => {
  const answer = (label: string, value: string, type = 'REG_SZ'): string =>
    `\r\nHKEY_CURRENT_USER\\Software\\Google\\Chrome\\NativeMessagingHosts\\com.essai\r\n    ${label}    ${type}    ${value}\r\n\r\n`

  test('la valeur par défaut est lue dans toutes les langues', () => {
    for (const label of [
      '(Default)',
      '(par défaut)',
      '(Standard)',
      '(既定)',
      '(par d\uFFFDfaut)'
    ]) {
      assert.deepEqual(manifestPathsFromRegistry(answer(label, 'C:\\Élo  ïse\\hôte.json')), [
        'C:\\Élo  ïse\\hôte.json'
      ])
    }
  })

  test('ordre gardé, doublons et valeurs vides écartés', () => {
    const output =
      answer('(par défaut)', 'C:\\a.json') +
      answer('(par défaut)', '(valeur non définie)') +
      answer('(par défaut)', 'C:\\b.json') +
      answer('(par défaut)', 'C:\\a.json')
    assert.deepEqual(manifestPathsFromRegistry(output), ['C:\\a.json', 'C:\\b.json'])
    assert.deepEqual(manifestPathsFromRegistry(''), [])
  })

  test('REG_EXPAND_SZ : les variables sont remplacées', () => {
    const output = answer('(par défaut)', '%DOSSIER%\\a.json', 'REG_EXPAND_SZ')
    assert.deepEqual(manifestPathsFromRegistry(output, { DOSSIER: 'D:\\Apps' }), [
      'D:\\Apps\\a.json'
    ])
  })
})

describe('manifeste', () => {
  test('noms acceptés, et rien qui puisse sortir d’une commande', () => {
    assert.ok(isHostName('com.8bit.bitwarden'))
    for (const name of ['', 'a..b', '.a', 'a b', 'a&calc', '..\\a', 'a"', 'É', 3, undefined]) {
      assert.equal(isHostName(name), false, String(name))
    }
  })

  test('chemin relatif au manifeste sous Windows', { skip: process.platform !== 'win32' }, () => {
    const text = JSON.stringify({
      name: 'com.essai',
      type: 'stdio',
      path: 'BrowserCore.exe',
      allowed_origins: [ORIGIN]
    })
    assert.deepEqual(
      parseHostManifest(String.fromCharCode(0xfeff) + text, 'com.essai', 'C:\\Apps\\m.json'),
      {
        path: 'C:\\Apps\\BrowserCore.exe',
        allowedOrigins: [ORIGIN]
      }
    )
    assert.equal(parseHostManifest(text, 'com.autre', 'C:\\Apps\\m.json'), null)
    assert.equal(parseHostManifest('{', 'com.essai', 'C:\\Apps\\m.json'), null)
  })
})

test('le journal ne montre pas le nom du compte', () => {
  const home = 'C:\\Users\\eloise'
  assert.equal(shownPath('c:\\users\\Eloise\\App\\m.json', home), '~\\App\\m.json')
  assert.equal(shownPath('C:\\Apps\\m.json', home), 'C:\\Apps\\m.json')
})

describe('programme', () => {
  let dir = ''
  let script = ''

  // Renvoie chaque message, avec les arguments reçus. « stop » : s'arrête avec
  // le code 3. « bavard » : écrit autre chose que du JSON.
  const SOURCE = `
    let data = Buffer.alloc(0)
    const reply = (value) => {
      const body = Buffer.from(JSON.stringify(value))
      const header = Buffer.alloc(4)
      header.writeUInt32LE(body.length)
      process.stdout.write(Buffer.concat([header, body]))
    }
    process.stdin.on('data', (chunk) => {
      data = Buffer.concat([data, chunk])
      while (data.length >= 4 && data.length >= 4 + data.readUInt32LE(0)) {
        const end = 4 + data.readUInt32LE(0)
        const message = JSON.parse(data.subarray(4, end).toString())
        data = data.subarray(end)
        if (message === 'stop') process.exit(3)
        if (message === 'bavard') process.stdout.write('bonjour, secret123')
        else reply({ message, args: process.argv.slice(2) })
      }
    })
  `

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'plume-hôte-'))
    script = join(dir, 'hôte.cjs')
    await writeFile(script, SOURCE)
  })
  after(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })

  // Attend count messages, ou l'échec.
  function talk(
    launch: Parameters<typeof openHost>[0],
    sent: unknown[],
    count: number
  ): Promise<{ received: unknown[]; error: NativeHostError | null }> {
    return new Promise((done) => {
      const received: unknown[] = []
      const host: NativeHost = openHost(launch, {
        onMessage: (message) => {
          received.push(message)
          if (received.length < count) return
          host.close()
          done({ received, error: null })
        },
        onFailure: (error) => {
          done({ received, error })
        }
      })
      for (const message of sent) host.send(message)
    })
  }
  const runScript = () =>
    Promise.resolve(spawn(process.execPath, [script, ORIGIN], { stdio: 'pipe' }))

  test('accents et gros message, aller et retour', async () => {
    const big = 'é'.repeat(400_000)
    const { received, error } = await talk(runScript, [ACCENTS, big, 'fin'], 3)
    assert.equal(error, null)
    assert.deepEqual(
      received.map((answer) => (answer as { message: unknown }).message),
      [ACCENTS, big, 'fin']
    )
  })

  test('l’arrêt du programme donne son code', async () => {
    const { error } = await talk(runScript, ['stop'], 1)
    assert.ok(failsWith('arrêt', /^code 3$/)(error))
  })

  test('une sortie qui n’est pas un message coupe la conversation', async () => {
    const { error } = await talk(runScript, ['bavard'], 1)
    assert.ok(failsWith('message_illisible')(error))
    assert.doesNotMatch(String(error), /secret/)
  })

  test('un programme impossible à lancer', async () => {
    const { error } = await talk(
      () => Promise.resolve(spawn(join(dir, 'absent.exe'), [], { stdio: 'pipe' })),
      ['a'],
      1
    )
    assert.ok(failsWith('lancement_impossible', /^ENOENT$/)(error))
  })

  test('recherche : manifeste, autorisation, programme', async () => {
    const manifest = async (name: string, content: object): Promise<string> => {
      const path = join(dir, name, 'manifeste.json')
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, JSON.stringify({ name: 'com.essai', type: 'stdio', ...content }))
      return path
    }
    const good = await manifest('bon', { path: script, allowed_origins: [ORIGIN] })
    const other = await manifest('autre', { path: script, allowed_origins: [] })
    const gone = await manifest('parti', {
      path: join(dir, 'parti.exe'),
      allowed_origins: [ORIGIN]
    })
    const find = (...paths: string[]) =>
      findHost('com.essai', ORIGIN, dir, () => Promise.resolve(paths))

    assert.equal(await find(join(dir, 'absent.json'), good), script)
    await assert.rejects(find(), failsWith('introuvable'))
    await assert.rejects(find(other), failsWith('non_autorisée'))
    await assert.rejects(find(gone), failsWith('introuvable', /programme absent/))
    await assert.rejects(findHost('a&b', ORIGIN, dir), failsWith('introuvable'))
  })

  test(
    'un script .bat dans un dossier avec espaces et accents',
    { skip: process.platform !== 'win32' },
    async () => {
      const bat = join(dir, 'mon hôte.bat')
      await writeFile(bat, `@"${process.execPath}" "%~dp0h.cjs" %*\r\n`)
      await writeFile(join(dir, 'h.cjs'), SOURCE)
      const { received, error } = await talk(
        () => Promise.resolve(launchHost(bat, ORIGIN)),
        [ACCENTS],
        1
      )
      assert.equal(error, null)
      assert.deepEqual(received, [{ message: ACCENTS, args: [ORIGIN, '--parent-window=0'] }])
    }
  )
})
