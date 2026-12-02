// Pastille de la couleur d'un profil, pour le menu natif des profils
// (commande profile.menu) : comme dans la barre, celle du profil affiché est
// pleine, les autres plus petites et estompées.
//
// Un menu natif n'affiche que des images bitmap : la pastille est dessinée
// pixel par pixel, puis enregistrée au format PNG (le seul que nativeImage lit
// partout de la même façon), en taille normale et en double pour les écrans
// haute densité.

import { deflateSync } from 'node:zlib'
import { nativeImage } from 'electron'

// Taille de l'image, en pixels à l'échelle 1, et diamètres de la pastille.
const ICON_SIZE = 16
const ACTIVE_DIAMETER = 10
const INACTIVE_DIAMETER = 8
const INACTIVE_OPACITY = 0.55

// Images déjà dessinées, par couleur et état.
const cache = new Map<string, Electron.NativeImage>()

// Table du CRC-32 des blocs PNG.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}

// Image PNG RVBA de size × size pixels : un disque de la couleur donnée
// (« #rrggbb »), aux bords adoucis.
function dotPng(color: string, size: number, diameter: number, opacity: number): Buffer {
  const red = parseInt(color.slice(1, 3), 16)
  const green = parseInt(color.slice(3, 5), 16)
  const blue = parseInt(color.slice(5, 7), 16)
  const center = size / 2
  const radius = diameter / 2
  // Chaque ligne commence par l'octet du filtre PNG (0 : aucun).
  const pixels = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1)
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - center, y + 0.5 - center)
      const coverage = Math.min(1, Math.max(0, radius - distance + 0.5))
      const offset = row + 1 + x * 4
      pixels[offset] = red
      pixels[offset + 1] = green
      pixels[offset + 2] = blue
      pixels[offset + 3] = Math.round(coverage * opacity * 255)
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // 8 bits par canal
  header[9] = 6 // RVBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// Pastille d'un profil, de sa couleur (swatch de src/shared/space-colors.ts).
export function spaceDotImage(color: string, isActive: boolean): Electron.NativeImage {
  const key = `${color}:${String(isActive)}`
  const cached = cache.get(key)
  if (cached) return cached
  const diameter = isActive ? ACTIVE_DIAMETER : INACTIVE_DIAMETER
  const opacity = isActive ? 1 : INACTIVE_OPACITY
  const image = nativeImage.createEmpty()
  for (const scaleFactor of [1, 2]) {
    image.addRepresentation({
      scaleFactor,
      buffer: dotPng(color, ICON_SIZE * scaleFactor, diameter * scaleFactor, opacity)
    })
  }
  cache.set(key, image)
  return image
}
