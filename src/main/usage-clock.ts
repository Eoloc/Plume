// Horloge d'usage de Plume (PLU-93, src/shared/tab-sleep.ts) : le temps
// passé Plume ouvert et PC réveillé, en millisecondes. Les délais de mise en
// veille et de rangement des onglets (src/main/tabs.ts) se comptent avec
// elle : une nuit PC éteint, ou Plume fermé, ne compte pas.
//
// Elle avance d'un pas chaque minute, chacun plafonné (un grand écart, c'est
// que le PC dormait), et s'arrête entre la mise en veille du PC et son réveil
// (powerMonitor). Les instants viennent de performance.now(), qui ne bouge
// pas quand on change l'heure du PC. Sa valeur est enregistrée avec la
// session (src/main/session-store.ts) et reprise au démarrage suivant.
//
// En développement, PLUME_DELAIS_COURTS=1 divise les délais par 60 (une
// heure devient une minute) : de quoi voir un onglet se mettre en veille
// sans attendre (src/main/tabs.ts).

import { performance } from 'node:perf_hooks'
import { app, powerMonitor } from 'electron'
import { UsageClock } from '../shared/tab-sleep'

const TICK_INTERVAL_MS = 60 * 1000

let clock: UsageClock | null = null

// Vrai si les délais sont raccourcis pour les essayer (npm run dev).
export function hasShortDelays(): boolean {
  return !app.isPackaged && process.env['PLUME_DELAIS_COURTS'] === '1'
}

// Démarre l'horloge à la valeur enregistrée avec la session ; sans effet si
// elle tourne déjà (une autre fenêtre l'a démarrée).
export function startUsageClock(saved: number): void {
  if (clock) return
  const started = new UsageClock(saved, performance.now())
  clock = started
  const tick = setInterval(() => {
    started.tick(performance.now())
  }, TICK_INTERVAL_MS)
  tick.unref()
  powerMonitor.on('suspend', () => {
    started.suspend(performance.now())
  })
  powerMonitor.on('resume', () => {
    started.resume(performance.now())
  })
}

// Temps d'usage maintenant, en millisecondes entières (à 0 si rien n'a été
// enregistré).
export function usageNow(): number {
  if (!clock) startUsageClock(0)
  return Math.round(clock?.now(performance.now()) ?? 0)
}
