// Compile le module natif du retour haptique (PLU-100,
// native/haptics/haptics.m) en native/haptics/build/plume_haptics.node, sous
// macOS seulement : ailleurs, ce script ne fait rien (Windows et Linux n'ont
// pas de module natif, src/main/haptics.ts n'y charge rien).
//
// Lancé par « npm install » (postinstall) et par « npm run build:mac ». Un
// seul fichier pour les deux processeurs des Mac (arm64 et x86_64), comme le
// .dmg universel : electron-builder le copie tel quel dans les deux moitiés
// de l'application (electron-builder.yml, extraResources et x64ArchFiles).
//
// Pas de node-gyp ni de dépendance : clang (outils en ligne de commande de
// Xcode, « xcode-select --install ») et les en-têtes de Node-API livrés avec
// Node (include/node). Le module n'utilise que Node-API, stable d'une version
// à l'autre : compilé avec les en-têtes de Node, il se charge dans Electron.
//
// Sans clang ou sans en-têtes, « npm install » continue avec un avertissement
// (Plume marche, sans retour haptique) ; « npm run build:mac » passe
// --required et s'arrête : une version publiée doit avoir son retour haptique.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'native', 'haptics', 'haptics.m')
const output = join(root, 'native', 'haptics', 'build', 'plume_haptics.node')
const isRequired = process.argv.includes('--required')

function fail(reason) {
  if (isRequired) {
    console.error(`Retour haptique : ${reason}.`)
    process.exit(1)
  }
  console.warn(`  ⚠ Retour haptique non compilé : ${reason}. Plume marche sans.`)
  process.exit(0)
}

if (process.platform !== 'darwin') process.exit(0)

// En-têtes de Node-API : ceux du Node qui lance ce script (…/bin/node →
// …/include/node), ou ceux d'un dossier donné à npm (--nodedir).
const headers = [
  process.env.npm_config_nodedir && join(process.env.npm_config_nodedir, 'include', 'node'),
  join(dirname(process.execPath), '..', 'include', 'node')
].find((folder) => folder && existsSync(join(folder, 'node_api.h')))
if (!headers) fail('en-têtes de Node (include/node/node_api.h) introuvables')

mkdirSync(dirname(output), { recursive: true })
const result = spawnSync(
  'xcrun',
  [
    'clang',
    // Un module que Node charge (comme node-gyp) : les fonctions de Node-API
    // sont trouvées dans Electron au chargement.
    '-bundle',
    '-undefined',
    'dynamic_lookup',
    '-arch',
    'arm64',
    '-arch',
    'x86_64',
    // Version de macOS minimale d'Electron 45.
    '-mmacosx-version-min=12.0',
    '-fobjc-arc',
    '-O2',
    '-Wall',
    '-I',
    headers,
    '-framework',
    'AppKit',
    '-o',
    output,
    source
  ],
  { stdio: 'inherit' }
)
if (result.error || result.status !== 0) {
  fail('clang a échoué (outils de Xcode : xcode-select --install)')
}
console.log(`  • Retour haptique compilé : ${output}`)
