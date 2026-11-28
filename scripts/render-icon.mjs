// Dessine l'icône de Plume (build/icon.png, 512 × 512) à partir de sa source
// vectorielle (build/icon.svg). electron-builder en tire l'icône de
// l'installeur et de Plume.exe. À relancer après chaque retouche du SVG :
//
//   npx electron scripts/render-icon.mjs
//
// Le SVG est affiché dans une fenêtre Electron hors écran (rien n'apparaît),
// dont on enregistre la dernière image peinte.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'

const SIZE = 512
const BUILD_DIR = join(import.meta.dirname, '..', 'build')

app.disableHardwareAcceleration()

// Pas de « await app.whenReady() » au niveau du module : Electron n'émet
// « ready » qu'une fois le module principal entièrement chargé.
void app.whenReady().then(async () => {
  const window = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    useContentSize: true,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true }
  })
  let lastImage = null
  window.webContents.on('paint', (_event, _dirty, image) => {
    if (!image.isEmpty()) lastImage = image
  })
  const svg = readFileSync(join(BUILD_DIR, 'icon.svg'), 'utf8').replace(
    '<svg ',
    `<svg width="${SIZE}" height="${SIZE}" `
  )
  const html = `<body style="margin:0;background:transparent;overflow:hidden">${svg}</body>`
  await window.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
  // Laisse le temps à la page d'être peinte en entier.
  await new Promise((resolve) => setTimeout(resolve, 1500))
  if (!lastImage) {
    console.error("L'icône n'a pas pu être dessinée.")
    app.exit(1)
    return
  }
  writeFileSync(
    join(BUILD_DIR, 'icon.png'),
    lastImage.resize({ width: SIZE, height: SIZE }).toPNG()
  )
  console.log('build/icon.png enregistré.')
  app.exit(0)
})
