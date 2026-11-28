// Versions publiées d'Electron, lues dans https://releases.electronjs.org/releases.json :
// de quoi dire si la version utilisée par Plume est à jour. Utilisé par la
// section « À propos » des paramètres (src/main/about.ts) et par le workflow
// planifié qui ouvre une issue GitHub quand Electron est en retard
// (scripts/check-electron.mjs).
//
// Ce fichier est aussi lu directement par Node (sans compilation) depuis le
// workflow : il n'importe rien et n'utilise que des types effaçables (ni enum,
// ni namespace).

export const ELECTRON_RELEASES_URL = 'https://releases.electronjs.org/releases.json'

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
  // Dernière version corrective stable de la même version majeure, quand elle
  // est plus récente que la version utilisée (souvent des correctifs de
  // sécurité de Chromium) ; null si la version utilisée est la dernière.
  patch: ElectronRelease | null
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

// Compare la version utilisée (« 45.4.1 ») aux versions publiées. null si la
// version utilisée n'est pas une version stable.
export function checkElectron(
  version: string,
  releases: readonly ElectronRelease[]
): ElectronCheck | null {
  const current = stableParts(version)
  if (!current) return null
  let latest: { parts: [number, number, number]; release: ElectronRelease } | null = null
  let patch: { parts: [number, number, number]; release: ElectronRelease } | null = null
  for (const release of releases) {
    const parts = stableParts(release.version)
    if (!parts) continue
    if (!latest || compareVersions(parts, latest.parts) > 0) latest = { parts, release }
    if (
      parts[0] === current[0] &&
      compareVersions(parts, current) > 0 &&
      (!patch || compareVersions(parts, patch.parts) > 0)
    ) {
      patch = { parts, release }
    }
  }
  const latestMajor = latest ? latest.parts[0] : current[0]
  return {
    patch: patch?.release ?? null,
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
