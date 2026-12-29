// Relance automatique de la construction macOS quand GitHub n'a pas trouvé de
// machine Mac. Utilisé par le workflow .github/workflows/mac-rerun.yml (« Relance
// Mac ») à la fin de chaque exécution de « Version automatique », « Publication »
// ou « macOS ».
//
// Faute de machine libre, GitHub annule le job au bout de 15 minutes (« The job
// was not acquired by Runner of type hosted ») : aucune étape n'a commencé, et une
// nouvelle tentative suffit souvent.
//
// On relance seulement si :
//   - l'exécution a échoué (une annulation à la main, ou par un push plus récent,
//     se termine en « cancelled », pas en « failure ») ;
//   - un job « Image disque macOS » a été annulé sans avoir reçu de machine ;
//   - aucun autre job n'a vraiment échoué : une erreur à corriger ne se relance pas ;
//   - il reste des essais (MAX_RERUNS relances, celles faites à la main comprises) ;
//   - aucune exécution plus récente du même workflow sur la même branche : elle
//     reprend déjà ces changements, et relancer l'ancienne pourrait l'annuler ou
//     publier les versions dans le désordre.
//
// Ligne de commande (depuis la racine du dépôt, avec gh connecté) :
//   node scripts/rerun-mac.mjs <id de l'exécution> [tentative]
// affiche la décision sans rien relancer. Dans le workflow (GITHUB_ACTIONS), la
// relance est faite et la décision écrite dans le résumé de l'exécution.
// Tests : scripts/rerun-mac.test.mjs (npm test).

import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const MAX_RERUNS = 3

// Nom du job dans mac.yml ; précédé de « Publication / … » quand il est appelé.
const MAC_JOB = 'Image disque macOS'

function withoutRunner(job) {
  return job.name.endsWith(MAC_JOB) && job.conclusion === 'cancelled' && !job.runner_name
}

// run : l'exécution terminée ; jobs : ceux de sa dernière tentative ; laterRuns :
// les exécutions du même workflow sur la même branche. Objets de l'API de GitHub.
export function decide(run, jobs, laterRuns) {
  const no = (reason) => ({ rerun: false, reason })
  if (run.conclusion !== 'failure') return no(`exécution terminée en « ${run.conclusion} »`)
  if (!jobs.some(withoutRunner)) return no('le Mac n’a pas manqué de machine')
  const failed = jobs.find((job) => job.conclusion === 'failure' || job.conclusion === 'timed_out')
  if (failed) return no(`« ${failed.name} » a vraiment échoué`)
  if (run.run_attempt > MAX_RERUNS) return no(`déjà relancée ${MAX_RERUNS} fois`)
  // « skipped » : la CI de ce commit a échoué, cette exécution n'a rien publié.
  const later = laterRuns.find(
    (other) => other.run_number > run.run_number && other.conclusion !== 'skipped'
  )
  if (later) return no(`une exécution plus récente la remplace (${later.html_url})`)
  return {
    rerun: true,
    reason: `aucune machine Mac libre chez GitHub, relance ${run.run_attempt} sur ${MAX_RERUNS}`
  }
}

function gh(...args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8' })
}

function main() {
  const [id, attempt] = process.argv.slice(2)
  if (!/^\d+$/.test(id ?? '') || !/^\d*$/.test(attempt ?? ''))
    throw new Error('Usage : node scripts/rerun-mac.mjs <id de l’exécution> [tentative]')
  // {owner}/{repo} : gh le remplace par le dépôt du remote git (depuis le PC).
  const actions = `repos/${process.env.GITHUB_REPOSITORY || '{owner}/{repo}'}/actions`
  const url = attempt ? `${actions}/runs/${id}/attempts/${attempt}` : `${actions}/runs/${id}`
  const run = JSON.parse(gh(url))
  const { jobs } = JSON.parse(gh(`${url}/jobs?per_page=100`))
  const branch = encodeURIComponent(run.head_branch)
  const { workflow_runs: runs } = JSON.parse(
    gh(`${actions}/workflows/${run.workflow_id}/runs?branch=${branch}&per_page=50`)
  )

  const { rerun, reason } = decide(run, jobs, runs)
  const message = `${rerun ? 'Relancée' : 'Pas de relance'} : ${reason}.`
  if (process.env.GITHUB_ACTIONS !== 'true') {
    console.log(`${message} (simulation)`)
    return
  }
  if (rerun) gh('-X', 'POST', `${actions}/runs/${id}/rerun-failed-jobs`)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `[${run.name}](${run.html_url}) — ${message}\n`)
  console.log(message)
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
