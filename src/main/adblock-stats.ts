// Compteur mensuel du bloqueur de publicités (PLU-86) : chaque élément compté
// sur une page par le bloqueur (src/main/adblock.ts) s'ajoute au total du
// mois, enregistré dans adblock-stats.json. « À propos de Plume »
// (src/main/about.ts) l'affiche. Le total repart de zéro le 1er du mois ;
// rien n'est compté en navigation privée.

import { app } from 'electron'
import { monthKey } from '../shared/adblock-stats'
import { isPrivateSession } from './private-window'
import { readSettings, writeSettings } from './settings-file'

const STATS_FILE = 'adblock-stats.json'
// Le total est enregistré au plus toutes les 10 s, et en quittant Plume.
const SAVE_DELAY_MS = 10_000

let stats: { month: string; blocked: number } | null = null
let saveTimer: NodeJS.Timeout | null = null

function save(): void {
  if (saveTimer !== null) clearTimeout(saveTimer)
  saveTimer = null
  if (stats) writeSettings(STATS_FILE, stats)
}

// Total du mois en cours, lu sur le disque au premier usage ; un autre mois
// (ou un fichier illisible) repart de zéro.
function currentStats(): { month: string; blocked: number } {
  const month = monthKey(new Date())
  if (!stats) {
    const data = readSettings(STATS_FILE)
    const blocked = data?.['blocked']
    stats = {
      month: typeof data?.['month'] === 'string' ? data['month'] : month,
      blocked:
        typeof blocked === 'number' && Number.isSafeInteger(blocked) && blocked > 0 ? blocked : 0
    }
  }
  if (stats.month !== month) stats = { month, blocked: 0 }
  return stats
}

// À appeler une seule fois au démarrage : le total est enregistré en quittant.
export function setupAdblockStats(): void {
  app.on('will-quit', () => {
    if (saveTimer !== null) save()
  })
}

// Un élément de plus bloqué sur cette page.
export function countMonthlyBlocked(page: Electron.WebContents): void {
  if (isPrivateSession(page.session)) return
  currentStats().blocked += 1
  saveTimer ??= setTimeout(save, SAVE_DELAY_MS)
}

export function blockedThisMonth(): number {
  return currentStats().blocked
}
