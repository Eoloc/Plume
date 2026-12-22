// Compile le module natif qui vérifie l'identité avant de montrer un mot de
// passe (PLU-120), en native/user-verification/build/plume_user_verification.node :
// Windows Hello sous Windows (windows.cpp, x64), présence d'un mot de passe de
// session sous macOS (macos.m, arm64 et x86_64 dans un même fichier). Ailleurs,
// ce script ne fait rien. Le main le charge à la première utilisation
// (src/main/user-verification.ts) ; electron-builder le copie dans les
// ressources de Plume, hors de app.asar.
//
// Lancé par « npm install » (postinstall), « npm run build » et « npm run
// build:mac ». Pas de node-gyp (ni Python, ni téléchargement) : le compilateur
// du système et les en-têtes de Node-API du paquet node-api-headers. Sous
// Windows, il faut les outils C++ de Visual Studio (« Développement Desktop en
// C++ », avec un SDK de Windows) ; sous macOS, ceux de Xcode.
//
// Sans ces outils, « npm install » continue avec un avertissement : en
// développement, Plume montre alors les mots de passe sans rien demander. La
// construction de l'application passe --required et s'arrête : une version
// installée sans ce module refuserait de les montrer.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sources = join(root, 'native', 'user-verification')
const build = join(sources, 'build')
const output = join(build, 'plume_user_verification.node')
const nodeApi = join(root, 'node_modules', 'node-api-headers')
const isRequired = process.argv.includes('--required')

function fail(reason) {
  if (isRequired) {
    console.error(`Vérification de l'identité : ${reason}.`)
    process.exit(1)
  }
  console.warn(
    `  ⚠ Vérification de l'identité non compilée : ${reason}. Plume marche, sans demander Windows Hello ni Touch ID.`
  )
  process.exit(0)
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: build, stdio: 'inherit', ...options })
  if (result.error || result.status !== 0) fail(`${command} a échoué`)
}

// Variables d'environnement du compilateur de Visual Studio (chemins des
// en-têtes, des bibliothèques et de cl.exe), données par son vcvars64.bat.
// vswhere, à une adresse fixe, trouve le Visual Studio le plus récent.
function visualStudioEnvironment() {
  const vswhere = join(
    process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    'Microsoft Visual Studio',
    'Installer',
    'vswhere.exe'
  )
  const missing = 'outils C++ de Visual Studio introuvables (« Développement Desktop en C++ »)'
  if (!existsSync(vswhere)) fail(missing)
  const found = spawnSync(
    vswhere,
    [
      '-latest',
      '-products',
      '*',
      '-requires',
      'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
      '-property',
      'installationPath',
      '-utf8'
    ],
    { encoding: 'utf8' }
  )
  const folder = found.stdout?.trim()
  const vcvars = folder && join(folder, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat')
  if (!vcvars || !existsSync(vcvars)) fail(missing)
  // chcp 65001 : les chemins avec des accents sortent en UTF-8.
  const { status, stdout } = spawnSync(
    'cmd.exe',
    ['/d', '/s', '/c', `"chcp 65001 >nul && call "${vcvars}" >nul && set"`],
    { encoding: 'utf8', windowsVerbatimArguments: true }
  )
  if (status !== 0) fail('vcvars64.bat a échoué')
  return Object.fromEntries(
    stdout
      .split(/\r?\n/)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
      .filter(([name]) => name)
  )
}

function buildForWindows() {
  const env = visualStudioEnvironment()
  // Bibliothèque d'import de Node-API, faite à partir de sa liste de fonctions.
  run(
    'lib.exe',
    [
      '/nologo',
      '/machine:x64',
      `/def:${join(nodeApi, 'def', 'node_api.def')}`,
      '/out:node_api.lib'
    ],
    { env }
  )
  run(
    'cl.exe',
    [
      '/nologo',
      '/LD',
      // Bibliothèques C++ incluses : rien à installer sur le PC.
      '/MT',
      '/O2',
      '/W4',
      '/WX',
      '/EHsc',
      '/std:c++17',
      '/permissive-',
      '/utf-8',
      '/DUNICODE',
      '/D_UNICODE',
      '/DNOMINMAX',
      '/DWIN32_LEAN_AND_MEAN',
      `/I${join(nodeApi, 'include')}`,
      join(sources, 'windows.cpp'),
      '/link',
      `/OUT:${output}`,
      '/guard:cf',
      // Node-API est cherché dans Plume.exe, pas dans node.exe (windows.cpp).
      '/DELAYLOAD:node.exe',
      'node_api.lib',
      'delayimp.lib',
      'runtimeobject.lib'
    ],
    { env }
  )
}

function buildForMac() {
  run('xcrun', [
    'clang',
    // Un module que Node charge : les fonctions de Node-API sont trouvées
    // dans Electron au chargement.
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
    join(nodeApi, 'include'),
    '-framework',
    'Foundation',
    '-framework',
    'LocalAuthentication',
    '-o',
    output,
    join(sources, 'macos.m')
  ])
}

if (process.platform === 'win32' || process.platform === 'darwin') {
  if (!existsSync(join(nodeApi, 'include', 'node_api.h'))) fail('paquet node-api-headers absent')
  mkdirSync(build, { recursive: true })
  if (process.platform === 'win32') buildForWindows()
  else buildForMac()
  console.log(`  • Vérification de l'identité compilée : ${output}`)
}
