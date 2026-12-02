// Fichiers des extensions installées (src/main/extensions.ts). Chaque profil a
// son dossier dans celui des données de Plume (%APPDATA%\Plume\Extensions\
// commun, profil-travail…), avec un dossier par extension et par version
// (<identifiant>\<version>_0), tel que le prépare electron-chrome-web-store.
//
// Ce module lit les manifestes (nom traduit, icône, autorisations) et prépare
// l'installation depuis la palette : le paquet est d'abord téléchargé dans un
// dossier d'attente, lu, puis rangé dans le dossier du profil seulement si
// l'installation est acceptée.

import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { app, nativeImage } from 'electron'
import { downloadExtension } from 'electron-chrome-web-store'
import {
  isContentBlocker,
  isExtensionId,
  permissionWarnings,
  type ExtensionId
} from '../shared/extensions'

// Taille de l'icône envoyée aux interfaces (le double de son affichage, pour
// les écrans à haute densité).
const ICON_SIZE = 32

// Ce que Plume retient du manifeste d'une extension installée.
export interface ExtensionManifest {
  // Version du format du manifeste (Plume n'accepte que la 3).
  manifestVersion: number
  // Nom et description, traduits dans la langue de Windows si l'extension le permet.
  name: string
  description: string
  version: string
  // Chemin de son icône sur le disque, null si elle n'en a pas.
  iconPath: string | null
  // Page d'options, relative au dossier de l'extension ; null sans options.
  optionsPage: string | null
  permissions: string[]
  blocksContent: boolean
}

function extensionsRoot(): string {
  return join(app.getPath('userData'), 'Extensions')
}

// Dossier des extensions d'un profil, par la clé de sa session ('' : la
// session par défaut, dossier « commun »). Le préfixe évite qu'une session
// nommée « commun » ne partage celui de la session par défaut.
export function profileExtensionsPath(key: string): string {
  return join(extensionsRoot(), key === '' ? 'commun' : `profil-${key}`)
}

// Clés des profils qui ont au moins une extension installée : leurs sessions
// sont préparées au démarrage, avant d'ouvrir la première page.
export async function profilesWithExtensions(): Promise<string[]> {
  const entries = await readdir(extensionsRoot(), { withFileTypes: true }).catch(() => [])
  const keys: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const key =
      entry.name === 'commun'
        ? ''
        : entry.name.startsWith('profil-')
          ? entry.name.slice('profil-'.length)
          : null
    if (key === null) continue
    if ((await installedExtensions(key)).size > 0) keys.push(key)
  }
  return keys
}

// Compare deux versions d'extension (« 4.9.86 »), nombre par nombre.
function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

// Extensions installées dans un profil : le dossier de leur version la plus
// récente (une mise à jour range la nouvelle version à côté de l'ancienne,
// effacée ensuite).
export async function installedExtensions(key: string): Promise<Map<ExtensionId, string>> {
  const root = profileExtensionsPath(key)
  const installed = new Map<ExtensionId, string>()
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory() || !isExtensionId(entry.name)) continue
    const versions = await readdir(join(root, entry.name), { withFileTypes: true }).catch(() => [])
    const latest = versions
      .filter((version) => version.isDirectory() && /^[\d.]+_0$/.test(version.name))
      .map((version) => version.name.slice(0, -'_0'.length))
      .sort(compareVersions)
      .at(-1)
    if (latest !== undefined) installed.set(entry.name, join(root, entry.name, `${latest}_0`))
  }
  return installed
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

// Messages traduits de l'extension (_locales/<langue>/messages.json), dans
// la langue de Windows si elle existe, sinon dans sa langue par défaut.
async function readMessages(
  dir: string,
  defaultLocale: string
): Promise<Map<string, string> | null> {
  const locale = app.getLocale().replace('-', '_')
  const candidates = [locale, locale.split('_')[0] ?? '', defaultLocale].filter(
    (candidate) => candidate !== ''
  )
  for (const candidate of candidates) {
    try {
      const data: unknown = JSON.parse(
        await readFile(join(dir, '_locales', candidate, 'messages.json'), 'utf8')
      )
      if (typeof data !== 'object' || data === null) continue
      const messages = new Map<string, string>()
      for (const [name, entry] of Object.entries(data)) {
        const message: unknown =
          typeof entry === 'object' && entry !== null
            ? (entry as Record<string, unknown>)['message']
            : undefined
        // Comme dans Chrome, le nom d'un message ne tient pas compte des majuscules.
        if (typeof message === 'string') messages.set(name.toLowerCase(), message)
      }
      return messages
    } catch {
      // Pas de traduction dans cette langue : on essaie la suivante.
    }
  }
  return null
}

// Remplace un texte « __MSG_nom__ » du manifeste par sa traduction.
function localize(text: string, messages: Map<string, string> | null): string {
  const match = /^__MSG_(\w+)__$/.exec(text)
  if (!match?.[1]) return text
  return messages?.get(match[1].toLowerCase()) ?? text
}

// Icône la plus proche de la taille affichée, parmi celles du manifeste
// ({ "16": "icon16.png", "128": "icon128.png" }).
function bestIcon(icons: unknown): string | null {
  if (typeof icons !== 'object' || icons === null) return null
  const sizes = Object.entries(icons)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([size, path]) => ({ size: Number(size), path }))
    .filter(({ size }) => Number.isFinite(size))
    .sort((a, b) => a.size - b.size)
  return (sizes.find(({ size }) => size >= ICON_SIZE) ?? sizes.at(-1))?.path ?? null
}

// Lit le manifeste d'une extension décompressée ; null s'il est illisible.
export async function readExtensionManifest(dir: string): Promise<ExtensionManifest | null> {
  let manifest: Record<string, unknown>
  try {
    const data: unknown = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
    if (typeof data !== 'object' || data === null) return null
    manifest = data as Record<string, unknown>
  } catch {
    return null
  }
  const messages = await readMessages(dir, stringOf(manifest['default_locale']))
  const icon = bestIcon(manifest['icons'])
  const optionsUi = manifest['options_ui'] as Record<string, unknown> | undefined
  const optionsPage = stringOf(optionsUi?.['page']) || stringOf(manifest['options_page'])
  const manifestVersion = manifest['manifest_version']
  return {
    manifestVersion: typeof manifestVersion === 'number' ? manifestVersion : 0,
    name: localize(stringOf(manifest['name']), messages),
    description: localize(stringOf(manifest['description']), messages),
    version: stringOf(manifest['version']),
    // Le chemin vient du manifeste : il doit rester dans le dossier de l'extension.
    iconPath: icon && !icon.includes('..') ? join(dir, icon) : null,
    optionsPage: optionsPage && !optionsPage.includes('..') ? optionsPage : null,
    permissions: permissionWarnings(manifest),
    blocksContent: isContentBlocker(manifest)
  }
}

// Icône d'une extension, réduite, prête pour les interfaces (data:image/png).
export function extensionIconUrl(path: string | null): string | null {
  if (path === null) return null
  const image = nativeImage.createFromPath(path)
  if (image.isEmpty()) return null
  return image.resize({ width: ICON_SIZE, height: ICON_SIZE, quality: 'best' }).toDataURL()
}

function stagingPath(): string {
  return join(extensionsRoot(), 'en-attente')
}

// Extension téléchargée, en attente de confirmation.
export interface StagedExtension {
  id: ExtensionId
  dir: string
  manifest: ExtensionManifest
}

// Télécharge une extension du Chrome Web Store dans le dossier d'attente, et
// lit son manifeste. Le paquet est vérifié par la bibliothèque : il doit
// porter l'identifiant demandé.
export async function stageExtension(id: ExtensionId): Promise<StagedExtension> {
  await rm(join(stagingPath(), id), { recursive: true, force: true })
  const dir = await downloadExtension(id, stagingPath())
  const manifest = await readExtensionManifest(dir)
  if (!manifest) {
    await discardStagedExtension(id)
    throw new Error('Manifeste illisible')
  }
  return { id, dir, manifest }
}

// Range une extension acceptée dans le dossier du profil.
export async function keepStagedExtension(staged: StagedExtension, key: string): Promise<void> {
  const target = join(profileExtensionsPath(key), staged.id, `${staged.manifest.version}_0`)
  await rm(join(profileExtensionsPath(key), staged.id), { recursive: true, force: true })
  await mkdir(join(profileExtensionsPath(key), staged.id), { recursive: true })
  await rename(staged.dir, target)
  await discardStagedExtension(staged.id)
}

export async function discardStagedExtension(id: ExtensionId): Promise<void> {
  await rm(join(stagingPath(), id), { recursive: true, force: true })
}
