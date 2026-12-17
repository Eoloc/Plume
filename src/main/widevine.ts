// Widevine (PLU-94) : le module de déchiffrement (CDM) de Google qu'il faut
// à Netflix, Prime Video, Disney+, Spotify… pour lire leurs vidéos et leur
// musique protégées (DRM). L'Electron officiel ne le fournit pas : Plume
// utilise l'Electron de castlabs (ECS, « Electron for Content Security »),
// qui le télécharge depuis les serveurs de Google et le tient à jour, comme
// Chrome (voir « Vidéos protégées » dans le README).
//
// Le démarrage n'attend pas Widevine : la fenêtre s'ouvre tout de suite.
// Mesuré avec ECS 45.5 : déjà installé, il est prêt 40 ms environ après le
// démarrage ; au premier lancement, son téléchargement prend une à deux
// secondes, et une page déjà ouverte le trouve dès qu'il est là, sans
// rechargement. Sans réseau, l'installation échoue tout de suite : Plume
// réessaie de temps en temps, et au plus tard au lancement suivant.
//
// État affiché dans « À propos de Plume » (src/main/about.ts) et journalisé
// au démarrage (console du main).

import { components } from 'electron'
import type { WidevineState } from '../shared/about'

// Nouvel essai après un échec (pas de réseau au premier lancement) : de plus
// en plus espacés, jusqu'à toutes les dix minutes.
const FIRST_RETRY_MS = 30_000
const MAX_RETRY_MS = 10 * 60_000

let state: WidevineState = { status: 'installing' }
const listeners: (() => void)[] = []

export function widevineState(): WidevineState {
  return state
}

// Appelée à chaque changement d'état.
export function onWidevineChange(listener: () => void): void {
  listeners.push(listener)
}

function setState(next: WidevineState): void {
  state = next
  for (const listener of listeners) listener()
}

// L'état de tous les composants, tel que le donne ECS, pour le journal :
// { "oimompecagnajdejgnnjijobebaeigek": { "status": "new", "version": "4.10…" } }.
function statusForLog(): string {
  try {
    return JSON.stringify(components.status())
  } catch {
    return 'indisponible'
  }
}

async function install(retryMs: number): Promise<void> {
  const startedAt = performance.now()
  try {
    const results = await components.whenReady([components.WIDEVINE_CDM_ID])
    const widevine = results.find((result) => result.id === components.WIDEVINE_CDM_ID)
    setState({ status: 'ready', version: widevine?.version ?? null })
    console.log(
      `Plume : Widevine prêt en ${String(Math.round(performance.now() - startedAt))} ms`,
      statusForLog()
    )
  } catch (error) {
    // Pas de réseau, serveurs de Google injoignables… Plume fonctionne
    // normalement, seules les vidéos protégées ne se lisent pas encore.
    setState({ status: 'failed' })
    console.warn(
      `Plume : Widevine pas installé (nouvel essai dans ${String(retryMs / 1000)} s)`,
      error instanceof Error ? error.message : error,
      statusForLog()
    )
    setTimeout(() => {
      setState({ status: 'installing' })
      void install(Math.min(retryMs * 2, MAX_RETRY_MS))
    }, retryMs).unref()
  }
}

// À appeler une seule fois, une fois Electron prêt : lance l'installation (ou
// la vérification) de Widevine sans l'attendre.
export function setupWidevine(): void {
  void install(FIRST_RETRY_MS)
}
