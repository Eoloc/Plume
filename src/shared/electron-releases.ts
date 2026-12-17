// Versions publiées d'Electron, lues dans https://releases.electronjs.org/releases.json :
// de quoi dire si la version utilisée par Plume est à jour. Utilisé par la
// section « À propos » des paramètres (src/main/about.ts) et par le workflow
// planifié qui ouvre une issue GitHub quand Electron est en retard
// (scripts/check-electron.mjs).
//
// Plume utilise l'Electron de castlabs (ECS, PLU-94), qui apporte Widevine
// pour les vidéos protégées. ECS reprend chaque version d'Electron, avec un
// peu de retard, et la publie dans les releases GitHub de
// castlabs/electron-releases avec le suffixe « +wvcus » (v45.5.0+wvcus) : une
// version corrective n'est installable qu'une fois publiée par castlabs. Les
// versions officielles restent la référence pour le reste : versions
// majeures maintenues, Chromium embarqué et sa date de sortie.
//
// Ce fichier est aussi lu directement par Node (sans compilation) depuis le
// workflow : il n'importe rien et n'utilise que des types effaçables (ni enum,
// ni namespace).

export const ELECTRON_RELEASES_URL = 'https://releases.electronjs.org/releases.json'

// Releases d'ECS (API GitHub, sans authentification : 60 requêtes par heure,
// largement assez pour une vérification par heure au plus).
export const ECS_RELEASES_URL =
  'https://api.github.com/repos/castlabs/electron-releases/releases?per_page=100'
// Suffixe des versions d'ECS avec Widevine (« wvcus » : Widevine installé par
// le Component Updater Service de Chromium).
export const ECS_SUFFIX = '+wvcus'

// Electron ne maintient que ses trois dernières versions majeures stables.
export const SUPPORTED_MAJORS = 3

export interface ElectronRelease {
  // « 45.5.0 », ou « 46.0.0-beta.3 » pour une préversion.
  version: string
  // Date de publication (AAAA-MM-JJ).
  date: string
  // Version de Chromium embarquée.
  chrome: string
}

export interface ElectronCheck {
  // Dernière version corrective stable de la même version majeure qu'on peut
  // installer (publiée par castlabs), quand elle est plus récente que la
  // version utilisée (souvent des correctifs de sécurité de Chromium) ; null
  // si la version utilisée est la dernière.
  patch: ElectronRelease | null
  // Version corrective plus récente publiée par Electron, mais pas encore
  // par castlabs : elle arrivera plus tard. null s'il n'y en a pas.
  pending: ElectronRelease | null
  // Dernière version majeure stable publiée, et la dernière version de celle-ci.
  latestMajor: number
  latest: ElectronRelease | null
  // Faux quand la version majeure utilisée ne reçoit plus de correctifs.
  isSupported: boolean
}

// Version découpée en nombres, null pour une préversion ou un texte invalide.
function stableParts(version: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function compareVersions(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

// Garde, d'une réponse de releases.json, les versions bien formées : la
// réponse vient du réseau, rien n'y est supposé.
export function parseReleases(json: unknown): ElectronRelease[] {
  if (!Array.isArray(json)) return []
  return json.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const { version, date, chrome } = item as Record<string, unknown>
    if (typeof version !== 'string' || typeof date !== 'string' || typeof chrome !== 'string') {
      return []
    }
    return [{ version, date, chrome }]
  })
}

// « 45.5.0+wvcus » → « 45.5.0 » : la version d'Electron reprise par ECS
// (c'est aussi celle de process.versions.electron).
export function withoutEcsSuffix(version: string): string {
  return version.endsWith(ECS_SUFFIX) ? version.slice(0, -ECS_SUFFIX.length) : version
}

// Commande qui installe une version d'ECS (« 45.6.1 ») : ECS n'est pas publié
// sur npm, mais dans les releases GitHub de castlabs.
export function ecsInstallCommand(version: string): string {
  return `npm install --save-dev "https://github.com/castlabs/electron-releases#v${version}${ECS_SUFFIX}"`
}

// Garde, d'une réponse de l'API GitHub (releases de castlabs), les versions
// publiées d'ECS avec Widevine, sans leur suffixe. Leur Chromium est celui de
// la même version d'Electron (official, releases.json) ; vide s'il n'y est
// pas encore. La réponse vient du réseau, rien n'y est supposé.
export function parseEcsReleases(
  json: unknown,
  official: readonly ElectronRelease[]
): ElectronRelease[] {
  if (!Array.isArray(json)) return []
  return json.flatMap((item: unknown) => {
    if (typeof item !== 'object' || item === null) return []
    const { tag_name: tag, published_at: published, draft } = item as Record<string, unknown>
    if (draft === true || typeof tag !== 'string' || typeof published !== 'string') return []
    if (!tag.startsWith('v') || !tag.endsWith(ECS_SUFFIX)) return []
    if (!/^\d{4}-\d{2}-\d{2}T/.test(published)) return []
    const version = withoutEcsSuffix(tag.slice(1))
    const chrome = official.find((release) => release.version === version)?.chrome ?? ''
    return [{ version, date: published.slice(0, 10), chrome }]
  })
}

type Found = { parts: [number, number, number]; release: ElectronRelease } | null

// Version stable la plus récente de la même majeure que current, plus
// récente que lui ; null s'il n'y en a pas.
function newestPatch(
  current: [number, number, number],
  releases: readonly ElectronRelease[]
): Found {
  let found: Found = null
  for (const release of releases) {
    const parts = stableParts(release.version)
    if (
      parts &&
      parts[0] === current[0] &&
      compareVersions(parts, current) > 0 &&
      (!found || compareVersions(parts, found.parts) > 0)
    ) {
      found = { parts, release }
    }
  }
  return found
}

// Compare la version utilisée (« 45.4.1 », suffixe d'ECS accepté) aux
// versions publiées : releases pour celles d'Electron, builds pour celles
// qu'on peut installer (ECS ; par défaut, celles d'Electron). null si la
// version utilisée n'est pas une version stable.
export function checkElectron(
  version: string,
  releases: readonly ElectronRelease[],
  builds: readonly ElectronRelease[] = releases
): ElectronCheck | null {
  const current = stableParts(withoutEcsSuffix(version))
  if (!current) return null
  let latest: Found = null
  for (const release of releases) {
    const parts = stableParts(release.version)
    if (parts && (!latest || compareVersions(parts, latest.parts) > 0)) latest = { parts, release }
  }
  const patch = newestPatch(current, builds)
  const official = newestPatch(current, releases)
  const latestMajor = latest ? latest.parts[0] : current[0]
  return {
    patch: patch?.release ?? null,
    pending:
      official && compareVersions(official.parts, patch?.parts ?? current) > 0
        ? official.release
        : null,
    latestMajor,
    latest: latest?.release ?? null,
    isSupported: current[0] > latestMajor - SUPPORTED_MAJORS
  }
}

// Date de sortie d'une version de Chromium dans Electron : celle de la
// première version d'Electron (préversions comprises) qui l'embarque. null si
// elle n'apparaît dans aucune.
export function chromiumReleaseDate(
  chrome: string,
  releases: readonly ElectronRelease[]
): string | null {
  let first: string | null = null
  for (const release of releases) {
    if (release.chrome === chrome && (first === null || release.date < first)) first = release.date
  }
  return first
}
