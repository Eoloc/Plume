// Fabrique de paquets CRX3 pour les tests (extension-crx.test.ts et
// extension-store.test.ts) : de vraies clés, une vraie signature.

import AdmZip from 'adm-zip'
import { createHash, createSign, generateKeyPairSync, type KeyObject } from 'node:crypto'

export interface TestKey {
  id: string
  idBytes: Buffer
  publicKey: Buffer
  privateKey: KeyObject
}

export function testKey(): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const der = publicKey.export({ format: 'der', type: 'spki' })
  const idBytes = createHash('sha256').update(der).digest().subarray(0, 16)
  const id = Array.from(idBytes.toString('hex'), (digit) =>
    'abcdefghijklmnop'.charAt(Number.parseInt(digit, 16))
  ).join('')
  return { id, idBytes, publicKey: der, privateKey }
}

function varint(value: number): Buffer {
  const bytes: number[] = []
  let rest = value
  while (rest >= 128) {
    bytes.push((rest % 128) + 128)
    rest = Math.floor(rest / 128)
  }
  return Buffer.from([...bytes, rest])
}

function field(number: number, content: Buffer): Buffer {
  return Buffer.concat([varint(number * 8 + 2), varint(content.length), content])
}

export function testZip(files: Record<string, string>): Buffer {
  const zip = new AdmZip()
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content))
  return zip.toBuffer()
}

// Paquet qui déclare l'identifiant declared, signé par chacune des clés.
export function testCrx(
  zip: Buffer,
  keys: readonly TestKey[],
  declared: Buffer | undefined = keys[0]?.idBytes
): Buffer {
  const signedHeader = declared ? field(1, declared) : Buffer.alloc(0)
  const size = Buffer.alloc(4)
  size.writeUInt32LE(signedHeader.length)
  const proofs = keys.map(({ publicKey, privateKey }) => {
    const signature = createSign('sha256')
      .update('CRX3 SignedData\0')
      .update(size)
      .update(signedHeader)
      .update(zip)
      .sign(privateKey)
    return field(2, Buffer.concat([field(1, publicKey), field(2, signature)]))
  })
  const header = Buffer.concat([...proofs, field(10000, signedHeader)])
  const prefix = Buffer.alloc(12)
  prefix.write('Cr24', 'latin1')
  prefix.writeUInt32LE(3, 4)
  prefix.writeUInt32LE(header.length, 8)
  return Buffer.concat([prefix, header, zip])
}
