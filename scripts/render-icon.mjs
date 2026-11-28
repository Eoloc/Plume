// Dessine les icônes de Plume à partir de leur source vectorielle
// (build/icon.svg) :
// - build/icon.png (512 × 512), pour Windows : electron-builder en tire
//   l'icône de l'installeur et de Plume.exe ;
// - build/icon.icns, pour macOS (Dock, Finder, image disque) : la même
//   icône, réduite pour suivre la grille des icônes du Mac (le carré arrondi
//   y occupe 824 pixels sur 1024, au centre), en plusieurs tailles.
// À relancer après chaque retouche du SVG :
//
//   npx electron scripts/render-icon.mjs
//
// Le SVG est affiché dans une fenêtre Electron hors écran (rien n'apparaît),
// dont on enregistre la dernière image peinte.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'

const BUILD_DIR = join(import.meta.dirname, '..', 'build')
const WINDOWS_SIZE = 512
const MAC_SIZE = 1024
// Carré arrondi de l'icône : 480 pixels sur les 512 du SVG. Sur Mac, il en
// occupe 824 sur 1024.
const SVG_SQUARE = 480 / 512
const MAC_SQUARE = 824 / 1024

// Entrées d'un fichier .icns : leur type, et la taille de l'image PNG qu'elles
// contiennent. Les types « @2x » servent aux écrans Retina.
const ICNS_ENTRIES = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024], // 512 @2x
  ['ic11', 32], // 16 @2x
  ['ic12', 64], // 32 @2x
  ['ic13', 256], // 128 @2x
  ['ic14', 512] // 256 @2x
]

app.disableHardwareAcceleration()
// Chaque image a sa fenêtre, fermée une fois dessinée : Electron ne doit pas
// quitter quand la première se ferme.
app.on('window-all-closed', () => {})

// Image du SVG dessiné sur un carré transparent de `size` pixels, l'icône
// réduite à `scale` de ce carré et centrée.
async function render(size, scale) {
  const window = new BrowserWindow({
    width: size,
    height: size,
    useContentSize: true,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true }
  })
  let lastImage = null
  window.webContents.on('paint', (_event, _dirty, image) => {
    if (!image.isEmpty()) lastImage = image
  })
  const iconSize = Math.round(size * scale)
  const svg = readFileSync(join(BUILD_DIR, 'icon.svg'), 'utf8').replace(
    '<svg ',
    `<svg width="${iconSize}" height="${iconSize}" `
  )
  const html =
    `<body style="margin:0;background:transparent;overflow:hidden;` +
    `display:grid;place-items:center;width:${size}px;height:${size}px">${svg}</body>`
  await window.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
  // Laisse le temps à la page d'être peinte en entier.
  await new Promise((resolve) => setTimeout(resolve, 1500))
  window.destroy()
  if (!lastImage) throw new Error("L'icône n'a pas pu être dessinée.")
  return lastImage.resize({ width: size, height: size, quality: 'best' })
}

// Fichier .icns : l'en-tête « icns » et sa taille, puis chaque entrée avec
// son type, sa taille (en-tête de 8 octets compris) et son image PNG.
function icns(entries) {
  const chunk = (type, data) => {
    const header = Buffer.alloc(8)
    header.write(type, 0, 'ascii')
    header.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([header, data])
  }
  return chunk('icns', Buffer.concat(entries.map(([type, png]) => chunk(type, png))))
}

// Pas de « await app.whenReady() » au niveau du module : Electron n'émet
// « ready » qu'une fois le module principal entièrement chargé.
void app.whenReady().then(async () => {
  try {
    const windowsIcon = await render(WINDOWS_SIZE, 1)
    writeFileSync(join(BUILD_DIR, 'icon.png'), windowsIcon.toPNG())
    console.log('build/icon.png enregistré.')

    const macIcon = await render(MAC_SIZE, MAC_SQUARE / SVG_SQUARE)
    const entries = ICNS_ENTRIES.map(([type, size]) => [
      type,
      macIcon.resize({ width: size, height: size, quality: 'best' }).toPNG()
    ])
    writeFileSync(join(BUILD_DIR, 'icon.icns'), icns(entries))
    console.log('build/icon.icns enregistré.')
    app.exit(0)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    app.exit(1)
  }
})
