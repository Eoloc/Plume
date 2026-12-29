// Paquets du Chrome Web Store (fichiers .crx, format CRX3) : lecture,
// vérification et décompression (PLU-142). Plume télécharge lui-même les
// extensions (src/main/extension-store.ts) : c'est ici qu'un paquet est accepté
// ou refusé. Sans Electron, testé par extension-crx.test.ts.
//
// Un fichier CRX3 : « Cr24 », la version du format (3), la taille de
// l'en-tête, l'en-tête, puis l'archive zip de l'extension. L'en-tête est un
// message protobuf (crx3.proto de Chromium) :
//   CrxFileHeader { sha256_with_rsa = 2 (répété) : { public_key = 1, signature = 2 },
//                   signed_header_data = 10000 : SignedData { crx_id = 1 } }
//
// L'identifiant d'une extension est tiré de sa clé publique. Le paquet est
// accepté si l'identifiant qu'il déclare est celui demandé, si une de ses clés
// donne cet identifiant, et si la signature faite avec cette clé couvre bien
// l'archive : un paquet modifié en route est refusé, même quand un logiciel
// inspecte la connexion.

import AdmZip from 'adm-zip'
import { createHash, createPublicKey, createVerify, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setImmediate as nextTurn } from 'node:timers/promises'

const CRX_MAGIC = 'Cr24'
const CRX_VERSION = 3
const PREFIX_SIZE = 12
const CRX_ID_SIZE = 16

// La signature est calculée par morceaux : un gros paquet (150 Mo pour Keeper)
// ne fige pas l'interface.
const VERIFY_CHUNK_SIZE = 8 * 1024 * 1024

export interface CrxPackage {
  id: string
  // Clé publique de l'extension (DER) : écrite dans son manifeste, elle fait
  // retrouver le même identifiant à Electron.
  publicKey: Buffer
  zip: Buffer
}

// Identifiant en lettres (a à p) d'une suite d'octets : un chiffre
// hexadécimal par lettre.
function idFromBytes(bytes: Buffer): string {
  return bytes
    .toString('hex')
    .replace(/./g, (digit) => 'abcdefghijklmnop'.charAt(Number.parseInt(digit, 16)))
}

function idFromPublicKey(publicKey: Buffer): string {
  return idFromBytes(createHash('sha256').update(publicKey).digest().subarray(0, CRX_ID_SIZE))
}

// Champs « suite d'octets » d'un message protobuf, par numéro : les seuls
// qu'utilise l'en-tête d'un CRX. Tout autre type de champ est refusé.
function readFields(message: Buffer): Map<number, Buffer[]> {
  const fields = new Map<number, Buffer[]>()
  let position = 0
  const varint = (): number => {
    let value = 0
    for (let factor = 1; factor <= 2 ** 28; factor *= 128) {
      const byte = message[position++]
      if (byte === undefined) break
      value += (byte & 0x7f) * factor
      if (byte < 0x80) return value
    }
    throw new Error('Paquet CRX illisible (en-tête)')
  }
  while (position < message.length) {
    const tag = varint()
    const size = varint()
    if (tag % 8 !== 2 || position + size > message.length) {
      throw new Error('Paquet CRX illisible (en-tête)')
    }
    const field = Math.floor(tag / 8)
    fields.set(field, [...(fields.get(field) ?? []), message.subarray(position, position + size)])
    position += size
  }
  return fields
}

async function isSigned(
  publicKey: Buffer,
  signature: Buffer,
  signedHeader: Buffer,
  zip: Buffer
): Promise<boolean> {
  const size = Buffer.alloc(4)
  size.writeUInt32LE(signedHeader.length)
  const verifier = createVerify('sha256')
  verifier.update('CRX3 SignedData\0').update(size).update(signedHeader)
  for (let start = 0; start < zip.length; start += VERIFY_CHUNK_SIZE) {
    verifier.update(zip.subarray(start, start + VERIFY_CHUNK_SIZE))
    await nextTurn()
  }
  return verifier.verify(
    createPublicKey({ key: publicKey, format: 'der', type: 'spki' }),
    signature
  )
}

// Lit un paquet et le vérifie ; lève une erreur s'il n'est pas celui de
// l'extension demandée.
export async function readCrx(file: Buffer, expectedId: string): Promise<CrxPackage> {
  if (file.length < PREFIX_SIZE || file.toString('latin1', 0, 4) !== CRX_MAGIC) {
    throw new Error('Paquet CRX illisible (format)')
  }
  const version = file.readUInt32LE(4)
  if (version !== CRX_VERSION) {
    throw new Error(`Paquet CRX refusé (format ${String(version)} au lieu de 3)`)
  }
  const zipStart = PREFIX_SIZE + file.readUInt32LE(8)
  if (zipStart >= file.length) throw new Error('Paquet CRX illisible (incomplet)')
  const header = readFields(file.subarray(PREFIX_SIZE, zipStart))
  const zip = file.subarray(zipStart)

  const signedHeader = header.get(10000)?.[0]
  const declared = signedHeader && readFields(signedHeader).get(1)?.[0]
  if (!signedHeader || declared?.length !== CRX_ID_SIZE) {
    throw new Error('Paquet CRX illisible (identifiant absent)')
  }
  const id = idFromBytes(declared)
  if (id !== expectedId) {
    throw new Error(`Paquet CRX refusé (identifiant ${id} au lieu de ${expectedId})`)
  }
  // Une preuve par clé : celle de l'extension, et souvent celle du store.
  for (const proof of header.get(2) ?? []) {
    const fields = readFields(proof)
    const publicKey = fields.get(1)?.[0]
    const signature = fields.get(2)?.[0]
    if (!publicKey || !signature || idFromPublicKey(publicKey) !== id) continue
    if (!(await isSigned(publicKey, signature, signedHeader, zip))) {
      throw new Error('Paquet CRX refusé (signature invalide)')
    }
    return { id, publicKey, zip }
  }
  throw new Error('Paquet CRX refusé (aucune clé ne correspond à son identifiant)')
}

// Décompresse un paquet vérifié dans <dossier>\<identifiant>\<version>_0 et
// renvoie ce chemin. Il passe par un dossier provisoire : une décompression
// interrompue ne laisse jamais une extension incomplète à la place d'une autre.
export async function unpackCrx(crx: CrxPackage, extensionsDir: string): Promise<string> {
  const temporary = join(extensionsDir, crx.id, randomUUID())
  await mkdir(temporary, { recursive: true })
  try {
    // adm-zip refuse les chemins qui sortent du dossier.
    await new AdmZip(crx.zip).extractAllToAsync(temporary, true)
    const path = join(temporary, 'manifest.json')
    // TextDecoder retire la marque d'ordre des octets (BOM) de certains manifestes.
    const text = new TextDecoder().decode(await readFile(path))
    const manifest = JSON.parse(text) as Record<string, unknown> | null
    const version = manifest?.['version']
    // La version devient un nom de dossier : seulement des nombres et des points.
    if (typeof version !== 'string' || !/^\d+(\.\d+)*$/.test(version)) {
      throw new Error('Manifeste de l’extension sans version valide')
    }
    await writeFile(
      path,
      JSON.stringify({ ...manifest, key: crx.publicKey.toString('base64') }, null, 2)
    )
    const target = join(extensionsDir, crx.id, `${version}_0`)
    await rm(target, { recursive: true, force: true })
    await rename(temporary, target)
    return target
  } catch (error) {
    await rm(temporary, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}
