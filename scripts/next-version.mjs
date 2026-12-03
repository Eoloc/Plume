// Numéro de la prochaine version de Plume, calculé par le workflow
// .github/workflows/auto-release.yml (« Version automatique ») avant de créer
// son tag. Aucun commit sur main : package.json garde seulement la « base »
// (majeure.mineure), les tags v<version> déjà poussés donnent la suite.
//
// Règles (niveau « patch », celui de chaque fusion sur main) :
//   - aucun tag : version de package.json + 1 au correctif (0.1.0 -> 0.1.1,
//     plus récente que le 0.1.0 déjà installé) ;
//   - sinon : plus grand tag + 1 au correctif (v0.1.4 -> 0.1.5) ;
//   - package.json plus récent que tous les tags (après un « npm version
//     minor » fusionné sur main) : exactement sa version (0.2.0).
// Les niveaux « minor » et « major » (publication à la main) montent la
// mineure ou la majeure de la même façon : v0.1.4 -> 0.2.0, ou 1.0.0.
// Le résultat est toujours plus récent que tous les tags : jamais deux fois
// le même numéro, jamais une version plus ancienne que celle déjà publiée.
// Les tags qui ne sont pas de la forme vX.Y.Z (v1.0.0-beta, essai…) sont ignorés.
//
// Ligne de commande (depuis la racine du dépôt) :
//   node scripts/next-version.mjs [patch|minor|major]
// lit package.json et les tags du dépôt (git tag), et écrit la version, sans « v ».
// Tests : scripts/next-version.test.mjs (npm test).

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const LEVELS = ['patch', 'minor', 'major']

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

// « 1.2.3 » -> [1, 2, 3] ; null si ce n'est pas une version X.Y.Z.
export function parseVersion(text) {
  const match = SEMVER.exec(text)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}

// Négatif si a < b, 0 si égales, positif si a > b.
export function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

function bump([major, minor, patch], level) {
  if (level === 'major') return [major + 1, 0, 0]
  if (level === 'minor') return [major, minor + 1, 0]
  return [major, minor, patch + 1]
}

// base : version de package.json ; tags : noms des tags du dépôt (v0.1.1…).
export function nextVersion(base, tags, level = 'patch') {
  const parsedBase = parseVersion(base)
  if (!parsedBase) throw new Error(`Version de package.json invalide : « ${base} ».`)
  if (!LEVELS.includes(level)) {
    throw new Error(`Niveau inconnu : « ${level} » (attendu : ${LEVELS.join(', ')}).`)
  }

  const released = tags
    .map((tag) => (tag.startsWith('v') ? parseVersion(tag.slice(1)) : null))
    .filter((version) => version !== null)
    .sort(compareVersions)
  const latest = released.at(-1)

  let next = bump(latest ?? parsedBase, level)
  // Base plus récente que tous les tags : c'est elle qu'on publie.
  if (latest && compareVersions(parsedBase, next) > 0) next = parsedBase
  return next.join('.')
}

function main() {
  const level = process.argv[2] ?? 'patch'
  const root = new URL('../', import.meta.url)
  const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .map((tag) => tag.trim())
    .filter(Boolean)
  console.log(nextVersion(version, tags, level))
}

// Lancé en ligne de commande (et non importé par les tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
