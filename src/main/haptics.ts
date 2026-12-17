// Retour haptique du pavé tactile sous macOS (PLU-100, src/shared/haptics.ts).
// La barre le demande pendant un glisser (window.plume.haptics.perform) ; le
// main vérifie l'émetteur et le motif, respecte le réglage trackpadHaptics,
// limite la cadence, puis le joue par le module natif
// (native/haptics/haptics.m).
//
// Le module natif n'existe que sous macOS : il n'est chargé qu'à la première
// demande (rien au démarrage), et jamais ailleurs. S'il manque (outils de
// Xcode absents au « npm install »), Plume marche sans retour haptique.

import { app, ipcMain } from 'electron'
import { join } from 'node:path'
import { createHapticThrottle, isHapticPattern, type HapticPattern } from '../shared/haptics'
import { IPC_CHANNELS } from '../shared/ipc'
import { windowFromEvent } from './ipc-guard'
import { getSettings } from './settings'

// Nom du module compilé par scripts/build-haptics.mjs, copié par
// electron-builder dans Plume.app/Contents/Resources (hors de app.asar : un
// module natif doit être un vrai fichier pour être chargé).
const NATIVE_FILE = 'plume_haptics.node'

interface NativeHaptics {
  perform: (pattern: HapticPattern) => void
}

// undefined : pas encore chargé ; null : absent ou illisible.
let native: NativeHaptics | null | undefined

function nativeHaptics(): NativeHaptics | null {
  if (native !== undefined) return native
  native = null
  if (process.platform !== 'darwin') return native
  const file = app.isPackaged
    ? join(process.resourcesPath, NATIVE_FILE)
    : join(app.getAppPath(), 'native', 'haptics', 'build', NATIVE_FILE)
  try {
    const module = { exports: {} }
    process.dlopen(module, file)
    // Ce que le module exporte n'est pas typé : on vérifie qu'il a perform.
    const exports = module.exports as Partial<NativeHaptics>
    if (typeof exports.perform === 'function') native = { perform: exports.perform }
  } catch (error) {
    console.warn(`Plume : retour haptique indisponible (${file})`, error)
  }
  return native
}

// À appeler une seule fois au démarrage, après setupSettings.
export function registerHaptics(): void {
  if (process.platform !== 'darwin') return
  const canPerform = createHapticThrottle()
  ipcMain.on(IPC_CHANNELS.hapticsPerform, (event, pattern: unknown) => {
    if (!windowFromEvent(event) || !isHapticPattern(pattern)) return
    if (!getSettings().trackpadHaptics || !canPerform(performance.now())) return
    nativeHaptics()?.perform(pattern)
  })
}
