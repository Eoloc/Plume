// Tests de la vérification et de la décompression des paquets du Chrome Web
// Store (extension-crx.ts, PLU-142), lancés par npm test, sans Electron.

import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { testCrx, testKey, testZip } from './extension-crx-fixture.ts'
import { readCrx, unpackCrx } from './extension-crx.ts'

const key = testKey()
const otherKey = testKey()
const manifest = JSON.stringify({ manifest_version: 3, name: 'Essai', version: '1.2.3' })
const zip = testZip({ 'manifest.json': manifest, 'js/fond.js': '// été' })

describe('readCrx', () => {
  test('accepte un paquet signé par la clé de l’extension demandée', async () => {
    const crx = await readCrx(testCrx(zip, [key]), key.id)
    assert.equal(crx.id, key.id)
    assert.deepEqual(crx.publicKey, key.publicKey)
    assert.deepEqual(crx.zip, zip)
  })

  test('trouve la bonne clé parmi plusieurs (celle du store vient souvent avant)', async () => {
    const crx = await readCrx(testCrx(zip, [otherKey, key], key.idBytes), key.id)
    assert.deepEqual(crx.publicKey, key.publicKey)
  })

  test('refuse le paquet d’une autre extension', async () => {
    await assert.rejects(
      readCrx(testCrx(zip, [otherKey]), key.id),
      new RegExp(`identifiant ${otherKey.id} au lieu de ${key.id}`)
    )
  })

  test('refuse un identifiant déclaré qui ne vient d’aucune clé', async () => {
    await assert.rejects(readCrx(testCrx(zip, [otherKey], key.idBytes), key.id), /aucune clé/)
    await assert.rejects(readCrx(testCrx(zip, [], key.idBytes), key.id), /aucune clé/)
  })

  test('refuse une archive modifiée après la signature', async () => {
    const file = testCrx(zip, [key])
    file.writeUInt8(file.readUInt8(file.length - 1) ^ 1, file.length - 1)
    await assert.rejects(readCrx(file, key.id), /signature invalide/)
  })

  test('refuse un fichier qui n’est pas un CRX3 complet', async () => {
    const file = testCrx(zip, [key])
    await assert.rejects(readCrx(Buffer.from('<html>portail Wi-Fi</html>'), key.id), /format/)
    await assert.rejects(readCrx(Buffer.alloc(0), key.id), /format/)
    await assert.rejects(readCrx(file.subarray(0, 100), key.id), /incomplet/)
    const crx2 = Buffer.from(file)
    crx2.writeUInt32LE(2, 4)
    await assert.rejects(readCrx(crx2, key.id), /format 2 au lieu de 3/)
    await assert.rejects(
      readCrx(testCrx(zip, [key], Buffer.alloc(3)), key.id),
      /identifiant absent/
    )
  })
})

describe('unpackCrx', () => {
  let root = ''
  before(async () => {
    root = await mkdtemp(join(tmpdir(), 'plume-crx-'))
  })
  after(async () => {
    await rm(root, { recursive: true, force: true })
  })
  const crxOf = (files: Record<string, string>): Parameters<typeof unpackCrx>[0] => ({
    id: key.id,
    publicKey: key.publicKey,
    zip: testZip(files)
  })

  // Marque d'ordre des octets, qu'un éditeur Windows ajoute parfois.
  const withBom = String.fromCharCode(0xfeff) + manifest

  test('range l’extension par version, avec sa clé dans le manifeste', async () => {
    const dir = await unpackCrx(crxOf({ 'manifest.json': withBom, 'a/b.js': 'x' }), root)
    assert.equal(dir, join(root, key.id, '1.2.3_0'))
    assert.equal(await readFile(join(dir, 'a', 'b.js'), 'utf8'), 'x')
    const written = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as unknown
    assert.deepEqual(written, {
      manifest_version: 3,
      name: 'Essai',
      version: '1.2.3',
      key: key.publicKey.toString('base64')
    })
  })

  test('remplace une version abîmée, sans dossier provisoire restant', async () => {
    const old = join(root, key.id, '1.2.3_0')
    await mkdir(old, { recursive: true })
    await writeFile(join(old, 'reste.js'), 'x')
    await unpackCrx(crxOf({ 'manifest.json': manifest }), root)
    assert.deepEqual(await readdir(old), ['manifest.json'])
    assert.deepEqual(await readdir(join(root, key.id)), ['1.2.3_0'])
  })

  test('refuse un manifeste absent ou une version qui n’en est pas une', async () => {
    const before = await readdir(join(root, key.id))
    await assert.rejects(unpackCrx(crxOf({ 'a.js': 'x' }), root))
    for (const version of ['../../ailleurs', '', '1.', undefined]) {
      const files = { 'manifest.json': JSON.stringify({ version }) }
      await assert.rejects(unpackCrx(crxOf(files), root), /sans version valide/)
    }
    assert.deepEqual(await readdir(join(root, key.id)), before)
  })
})
