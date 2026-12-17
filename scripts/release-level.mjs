// Niveau de la prochaine version de Plume (patch, minor ou major), déduit des
// labels « version: … » des pull requests qu'elle publie (PLU-98). Utilisé par
// le workflow .github/workflows/auto-release.yml (« Version automatique »)
// avant scripts/next-version.mjs ; la règle est dans « Numéros de version »
// (CLAUDE.md).
//
// Règles :
//   - le niveau d'une PR est le plus haut de ses labels « version: … » (deux
//     labels : le plus haut) ; une PR sans label compte comme « patch », avec
//     un avertissement ;
//   - le niveau de la version est le plus haut de ses PR : major > minor >
//     patch (une PR patch et une PR minor publiées ensemble : minor) ;
//   - aucune PR (commit poussé directement sur main) : patch.
//
// Les PR d'une version : celles dont le commit de fusion est sur main (premier
// parent) entre la dernière release publiée et le commit à publier, la même
// plage que celle qui décide s'il y a quelque chose à publier. Chaque commit
// est retrouvé par l'API de GitHub (commits/<sha>/pulls), ce qui marche pour un
// commit de fusion (« Merge pull request #N ») comme pour un squash.
//
// Ligne de commande (depuis la racine du dépôt, avec gh connecté) :
//   node scripts/release-level.mjs v0.1.46 origin/main
// affiche les PR de la plage, leur niveau, le niveau retenu et le numéro qu'il
// donnerait, sans rien publier (pensez à « git fetch --tags » avant). Dans le
// workflow (GITHUB_ACTIONS), écrit aussi niveau=<niveau> dans GITHUB_OUTPUT,
// le détail dans le résumé de l'exécution et un avertissement par PR sans label.
// Tests : scripts/release-level.test.mjs (npm test).

import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { LEVELS, nextVersion } from './next-version.mjs'

// Labels des pull requests GitHub, dans l'ordre de LEVELS (patch < minor < major).
export const LEVEL_LABELS = LEVELS.map((level) => `version: ${level}`)

// Le plus haut de deux niveaux.
function higher(a, b) {
  return LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b
}

// Niveau d'une PR d'après ses labels ; null si elle n'a aucun label « version: … ».
export function levelFromLabels(labels) {
  return labels
    .filter((label) => LEVEL_LABELS.includes(label))
    .map((label) => LEVELS[LEVEL_LABELS.indexOf(label)])
    .reduce((level, other) => (level ? higher(level, other) : other), null)
}

// Niveau d'une version d'après les labels de chacune de ses PR
// (labelsParPR : [['version: minor'], ['dependencies', 'version: patch'], []]).
export function highestLevel(labelsParPR) {
  return labelsParPR.map((labels) => levelFromLabels(labels) ?? 'patch').reduce(higher, 'patch')
}

// Détail d'une version : chaque PR (numéro, titre, labels) avec son niveau, et
// le niveau retenu. sansLabel : la PR n'avait aucun label « version: … ».
export function releaseLevel(prs) {
  const details = prs.map((pr) => {
    const level = levelFromLabels(pr.labels)
    return { number: pr.number, title: pr.title, level: level ?? 'patch', sansLabel: !level }
  })
  return { level: highestLevel(prs.map((pr) => pr.labels)), details }
}

// PR fusionnées dont le commit est sur main (premier parent) entre from et to,
// dans l'ordre des fusions, sans doublon.
function mergedPullRequests(root, repo, from, to) {
  const options = { cwd: root, encoding: 'utf8' }
  const range = `${from}..${to}`
  const commits = execFileSync('git', ['rev-list', '--first-parent', '--reverse', range], options)
    .split('\n')
    .filter(Boolean)
  const prs = new Map()
  for (const sha of commits) {
    const associees = JSON.parse(
      execFileSync('gh', ['api', `repos/${repo}/commits/${sha}/pulls`], options)
    )
    for (const pr of associees) {
      if (!pr.merged_at || prs.has(pr.number)) continue
      prs.set(pr.number, {
        number: pr.number,
        title: pr.title,
        labels: pr.labels.map((label) => label.name)
      })
    }
  }
  return [...prs.values()]
}

function main() {
  const [from, to] = process.argv.slice(2)
  if (!from || !to)
    throw new Error('Usage : node scripts/release-level.mjs <dernière release> <commit>')
  const root = new URL('../', import.meta.url)
  // {owner}/{repo} : gh le remplace par le dépôt du remote git (depuis le PC).
  const repo = process.env.GITHUB_REPOSITORY || '{owner}/{repo}'
  const { level, details } = releaseLevel(mergedPullRequests(root, repo, from, to))
  const ligne = (pr) =>
    `#${pr.number} ${pr.level}${pr.sansLabel ? ' (sans label)' : ''} : ${pr.title}`

  if (process.env.GITHUB_ACTIONS === 'true') {
    appendFileSync(process.env.GITHUB_OUTPUT, `niveau=${level}\n`)
    const sansLabel = details.filter((pr) => pr.sansLabel)
    const resume = [
      `Niveau retenu : **${level}** (le plus haut des PR fusionnées depuis ${from}) :`,
      '',
      ...(details.length
        ? details.map((pr) => `- ${ligne(pr)}`)
        : ['- Aucune pull request : patch.']),
      ...(sansLabel.length
        ? ['', ...sansLabel.map((pr) => `> PR #${pr.number} sans label de version : patch`)]
        : []),
      ''
    ]
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${resume.join('\n')}\n`)
    for (const pr of sansLabel)
      console.log(`::warning::PR #${pr.number} sans label de version : patch`)
    console.log(`Niveau retenu : ${level}`)
    return
  }

  console.log(`Pull requests fusionnées entre ${from} et ${to} :`)
  console.log(details.length ? details.map((pr) => `  ${ligne(pr)}`).join('\n') : '  (aucune)')
  const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
  const tags = execFileSync('git', ['tag', '--list', 'v*'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .map((tag) => tag.trim())
    .filter(Boolean)
  console.log(`Niveau retenu : ${level} (prochaine version : ${nextVersion(version, tags, level)})`)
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
