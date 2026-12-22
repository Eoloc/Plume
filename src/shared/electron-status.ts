// Message sur la version d'Electron, dans la section « À propos » des
// paramètres (src/renderer/settings-about.ts). Une seule règle (PLU-119) : le
// rouge est réservé à ce que l'utilisateur peut régler lui-même, installer une
// mise à jour de Plume. Un Electron en retard qu'il ne peut pas mettre à jour
// (castlabs ou Plume pas encore prêts) donne une note grise et rassurante, le
// détail technique restant replié sous « Détails ».

import type { AboutState } from './about.ts'
import { ecsInstallCommand } from './electron-releases.ts'
import type { UpdateState } from './updates.ts'

// - « ok » : rien à signaler (à jour, vérification en cours ou impossible) ;
// - « info » : un correctif est attendu, l'utilisateur n'a rien à faire ;
// - « action » : une mise à jour de Plume l'attend. Seul niveau en rouge.
export type ElectronStatusTone = 'ok' | 'info' | 'action'

export interface ElectronStatus {
  tone: ElectronStatusTone
  text: string
  // Détail technique (versions, dates, castlabs), replié ; null : aucun.
  detail: string | null
  // Commande qui embarque la version corrective, seulement hors version
  // installée, pour le développeur.
  command: string | null
}

const SECURITY_UPDATE_COMING =
  'Une mise à jour de sécurité arrive bientôt avec une prochaine version de Plume. Rien à faire de ton côté.'
const ENGINE_UPDATE_COMING =
  'Plume passera bientôt à une version plus récente de son moteur. Rien à faire de ton côté.'

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' })

// « 24 novembre 2026 », pour une date AAAA-MM-JJ.
export function formatReleaseDate(date: string): string {
  const time = Date.parse(`${date}T00:00:00Z`)
  return Number.isNaN(time) ? date : DATE_FORMAT.format(time)
}

// Une mise à jour de Plume est-elle annoncée, en téléchargement ou prête ?
// Elle embarque alors l'Electron le plus récent.
function hasPlumeUpdate(update: UpdateState | null): boolean {
  if (update === null || update.method === 'none') return false
  const { type } = update.status
  return type === 'available' || type === 'downloading' || type === 'ready'
}

function ok(text: string): ElectronStatus {
  return { tone: 'ok', text, detail: null, command: null }
}

// Electron ne s'installe jamais seul : il arrive avec une version de Plume.
export function electronStatus(
  { electron, check }: Pick<AboutState, 'electron' | 'check'>,
  update: UpdateState | null
): ElectronStatus {
  if (check.status === 'checking') return ok('Vérification des mises à jour…')
  if (check.status === 'failed' || check.electron === null) {
    return ok(
      'Pas de réponse pour les versions d’Electron : je réessaie à ta prochaine visite ici.'
    )
  }
  const { patch, pending, isSupported, latestMajor } = check.electron
  if (!isSupported) {
    const major = electron.split('.')[0] ?? electron
    const latest = String(latestMajor)
    return {
      tone: 'info',
      text: ENGINE_UPDATE_COMING,
      detail: `Electron ${major} n’est plus maintenu (dernière version : ${latest}) : ses failles ne sont plus corrigées. La prochaine version de Plume devra passer à Electron ${latest}.`,
      command: null
    }
  }
  if (patch) {
    const chromium = patch.chrome === '' ? '' : ` (Chromium ${patch.chrome})`
    const released = `Electron ${patch.version} avec Widevine est sorti le ${formatReleaseDate(patch.date)}${chromium} avec des correctifs de sécurité.`
    if (hasPlumeUpdate(update)) {
      return {
        tone: 'action',
        text: `${released} Installe la mise à jour de Plume ci-dessus : chaque nouvelle version embarque l’Electron le plus récent.`,
        detail: null,
        command: null
      }
    }
    return {
      tone: 'info',
      text: SECURITY_UPDATE_COMING,
      detail: `${released} Il arrivera avec la prochaine version de Plume.`,
      command: update?.method === 'none' ? ecsInstallCommand(patch.version) : null
    }
  }
  // Electron a publié une version corrective, castlabs pas encore : rien à
  // installer pour l'instant.
  if (pending) {
    return {
      tone: 'info',
      text: SECURITY_UPDATE_COMING,
      detail: `Electron ${pending.version} est sorti le ${formatReleaseDate(pending.date)} avec des correctifs de sécurité, mais castlabs ne l’a pas encore repris avec Widevine : il arrivera avec une prochaine version de Plume.`,
      command: null
    }
  }
  return ok('Electron est à jour.')
}
