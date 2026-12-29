// Compilation d'un module natif de Plume, sous Windows (x64) et macOS (arm64 et
// x86_64 dans un même fichier) : la partie commune de
// build-user-verification.mjs (PLU-120) et de build-keyboard-language.mjs
// (PLU-144). Ailleurs, elle ne fait rien. native/<folder>/windows.cpp et
// macos.m donnent native/<folder>/build/<name>.node, qu'electron-builder copie
// dans les ressources de Plume, hors de app.asar.
//
// Pas de node-gyp (ni Python, ni téléchargement) : le compilateur du système et
// les en-têtes de Node-API du paquet node-api-headers. Sous Windows, il faut les
// outils C++ de Visual Studio (« Développement Desktop en C++ », avec un SDK de
// Windows) ; sous macOS, ceux de Xcode.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nodeApi = join(root, 'node_modules', 'node-api-headers')
const isRequired = process.argv.includes('--required')

// label : ce que fait le module. without : ce que devient Plume sans lui, dit
// quand il manque un outil. libraries et frameworks : ceux du système à lier.
export function buildNativeModule({ folder, name, label, without, libraries, frameworks }) {
  const sources = join(root, 'native', folder)
  const build = join(sources, 'build')
  const output = join(build, `${name}.node`)

  function fail(reason) {
    if (isRequired) {
      console.error(`${label} : ${reason}.`)
      process.exit(1)
    }
    console.warn(`  ⚠ ${label} : module non compilé, ${reason}. ${without}`)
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
    const installation = found.stdout?.trim()
    const vcvars = installation && join(installation, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat')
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
        ...libraries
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
      ...frameworks.flatMap((framework) => ['-framework', framework]),
      '-o',
      output,
      join(sources, 'macos.m')
    ])
  }

  if (process.platform !== 'win32' && process.platform !== 'darwin') return
  if (!existsSync(join(nodeApi, 'include', 'node_api.h'))) fail('paquet node-api-headers absent')
  mkdirSync(build, { recursive: true })
  if (process.platform === 'win32') buildForWindows()
  else buildForMac()
  console.log(`  • ${label} : module compilé, ${output}`)
}
