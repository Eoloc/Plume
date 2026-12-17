// Veille des versions d'Electron, lancée chaque lundi par le workflow
// .github/workflows/electron-watch.yml (ou à la main depuis l'onglet Actions).
//
// Compare la version d'Electron installée par Plume (package-lock.json) aux
// versions publiées, et tient à jour une issue GitHub, sans doublon, pour
// chacun des deux cas suivants :
//   - patch : castlabs a publié une version corrective de la même version
//     majeure (souvent des correctifs de sécurité de Chromium). Plume utilise
//     l'Electron de castlabs, avec Widevine (ECS, PLU-94) : une version
//     d'Electron sortie mais pas encore reprise par castlabs n'est pas encore
//     installable, elle est seulement signalée dans le journal ;
//   - support : la version majeure utilisée n'est plus maintenue (Electron ne
//     maintient que ses trois dernières versions majeures).
// Une issue déjà ouverte est mise à jour plutôt que recréée, et fermée quand
// le cas ne se présente plus.
//
// Variables d'environnement : GH_TOKEN (fourni par le workflow) pour la
// commande gh et l'API GitHub (releases de castlabs) ; ELECTRON_VERSION pour
// vérifier une autre version que celle du dépôt (test à la main, par exemple
// « 42.0.0 ») ; DRY_RUN=1 pour seulement afficher ce qui serait fait.
//
// La logique de comparaison est celle de Plume (src/shared/electron-releases.ts),
// lue directement par Node 24, qui sait retirer les types d'un fichier TypeScript.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import {
  checkElectron,
  ECS_RELEASES_URL,
  ECS_SUFFIX,
  ecsInstallCommand,
  ELECTRON_RELEASES_URL,
  parseEcsReleases,
  parseReleases,
  SUPPORTED_MAJORS,
  withoutEcsSuffix
} from '../src/shared/electron-releases.ts'

const LABEL = 'electron'
const isDryRun = process.env.DRY_RUN === '1'

// Version d'Electron réellement installée (« 45.5.0+wvcus » pour ECS), sans
// le suffixe d'ECS.
function installedVersion() {
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))
  return withoutEcsSuffix(lock.packages['node_modules/electron'].version)
}

// Réponse JSON d'une adresse ; l'API GitHub reçoit le jeton du workflow, s'il
// y en a un (sans lui, les requêtes depuis GitHub Actions sont vite limitées).
async function fetchJson(url, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error(`${url} : ${String(response.status)}`)
  return response.json()
}

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8' })
}

// Repère caché dans le corps de chaque issue ouverte par ce script.
function marker(kind) {
  return `<!-- plume-electron-check:${kind} -->`
}

function findings(version, check, releases) {
  const major = Number(version.split('.')[0])
  const result = []
  if (check.patch) {
    const { patch } = check
    const current = releases.find((release) => release.version === version)
    const tag = `v${patch.version}${ECS_SUFFIX}`
    result.push({
      kind: 'patch',
      title: `Electron ${patch.version} (castlabs) est disponible (Plume utilise ${version})`,
      body: [
        `castlabs a publié le ${patch.date} une version corrective d'Electron ${String(major)} ` +
          `avec Widevine : **${tag}**` +
          (patch.chrome ? `, avec Chromium ${patch.chrome}` : '') +
          (current ? ` (Plume : Chromium ${current.chrome}).` : '.'),
        '',
        'Ces versions apportent souvent des correctifs de sécurité de Chromium : chaque faille ' +
          "corrigée dans Chrome reste ouverte dans Plume tant qu'on ne monte pas de version.",
        '',
        `- Version de castlabs : https://github.com/castlabs/electron-releases/releases/tag/${encodeURIComponent(tag)}`,
        `- Notes de version d'Electron : https://releases.electronjs.org/release/v${patch.version}`,
        '- Marche à suivre : section « Mettre à jour Electron » de `CLAUDE.md` (la signature ' +
          'VMP est refaite par la publication, rien à signer à la main).',
        '',
        '```powershell',
        ecsInstallCommand(patch.version),
        '```'
      ].join('\n')
    })
  }
  if (!check.isSupported) {
    const oldest = check.latestMajor - SUPPORTED_MAJORS + 1
    result.push({
      kind: 'support',
      title: `Electron ${String(major)} n'est plus maintenu (dernière version : ${String(check.latestMajor)})`,
      body: [
        `Plume utilise Electron ${version}. Electron ne maintient que ses ${String(SUPPORTED_MAJORS)} ` +
          `dernières versions majeures (aujourd'hui ${String(oldest)} à ${String(check.latestMajor)}) : ` +
          "la version utilisée ne reçoit plus aucun correctif, ni d'Electron, ni de Chromium.",
        '',
        `Dernière version : **${check.latest?.version ?? String(check.latestMajor)}**` +
          (check.latest ? ` (Chromium ${check.latest.chrome}, ${check.latest.date}).` : '.'),
        '',
        'Une montée de version majeure se fait dans un ticket à part : lire les changements ' +
          'cassants (https://www.electronjs.org/docs/latest/breaking-changes), puis suivre la ' +
          'section « Mettre à jour Electron » de `CLAUDE.md`.'
      ].join('\n')
    })
  }
  return result
}

async function main() {
  const version = withoutEcsSuffix(process.env.ELECTRON_VERSION?.trim() || installedVersion())
  const [official, ecs] = await Promise.all([
    fetchJson(ELECTRON_RELEASES_URL),
    fetchJson(ECS_RELEASES_URL, process.env.GH_TOKEN)
  ])
  const releases = parseReleases(official)
  const check = checkElectron(version, releases, parseEcsReleases(ecs, releases))
  if (!check) throw new Error(`Version d'Electron invalide : ${version}`)
  console.log(
    `Electron ${version} ; dernière version de la même majeure chez castlabs : ` +
      `${check.patch?.version ?? version} ; dernière majeure : ${String(check.latestMajor)} ; ` +
      `maintenue : ${check.isSupported ? 'oui' : 'non'}.`
  )
  if (check.pending) {
    console.log(
      `Electron ${check.pending.version} est sorti le ${check.pending.date}, ` +
        'pas encore repris par castlabs : rien à installer pour l’instant.'
    )
  }

  const wanted = findings(version, check, releases)
  if (isDryRun) {
    for (const { title } of wanted) console.log(`[essai] issue : ${title}`)
    return
  }

  gh(
    'label',
    'create',
    LABEL,
    '--color',
    '47848F',
    '--description',
    'Versions d’Electron et de Chromium',
    '--force'
  )
  const open = JSON.parse(
    gh(
      'issue',
      'list',
      '--label',
      LABEL,
      '--state',
      'open',
      '--limit',
      '100',
      '--json',
      'number,title,body'
    )
  )

  for (const kind of ['patch', 'support']) {
    const finding = wanted.find((item) => item.kind === kind)
    const existing = open.find((issue) => issue.body.includes(marker(kind)))
    if (finding) {
      const body = `${finding.body}\n\n${marker(kind)}`
      if (!existing) {
        gh('issue', 'create', '--title', finding.title, '--body', body, '--label', LABEL)
        console.log(`Issue ouverte : ${finding.title}`)
      } else if (existing.title !== finding.title || existing.body !== body) {
        gh('issue', 'edit', String(existing.number), '--title', finding.title, '--body', body)
        console.log(`Issue #${String(existing.number)} mise à jour : ${finding.title}`)
      } else {
        console.log(`Issue #${String(existing.number)} déjà ouverte : ${finding.title}`)
      }
    } else if (existing) {
      gh(
        'issue',
        'close',
        String(existing.number),
        '--comment',
        `Résolu : Plume utilise maintenant Electron ${version}.`
      )
      console.log(`Issue #${String(existing.number)} fermée : le cas ne se présente plus.`)
    }
  }
}

await main()
