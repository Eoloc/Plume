// Retour haptique du pavé tactile sous macOS (PLU-100, src/shared/haptics.ts).
// La barre le demande pendant un glisser (window.plume.haptics.perform) ; le
// main vérifie l'émetteur et le motif, respecte le réglage trackpadHaptics,
// limite la cadence, puis le joue par le module natif
// (native/haptics/haptics.m).
//
// Le même module signale aussi quand les doigts se posent sur le pavé tactile
// pour défiler (PLU-101) : la barre y reconnaît le début d'un nouveau
// glissement à deux doigts, même pendant l'inertie du précédent
// (src/renderer/swipe-gesture.ts).
//
// Le module natif n'existe que sous macOS : il n'est chargé qu'à l'ouverture
// de la première fenêtre (rien avant), et jamais ailleurs. S'il manque
// (outils de Xcode absents au « npm install »), Plume marche sans retour
// haptique, et la barre reconnaît les nouveaux gestes à leur seul mouvement.

import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { createHapticThrottle, isHapticPattern, type HapticPattern } from '../shared/haptics'
import { IPC_CHANNELS } from '../shared/ipc'
import { getBar } from './bar'
import { windowFromEvent } from './ipc-guard'
import { getSettings } from './settings'

// Nom du module compilé par scripts/build-haptics.mjs, copié par
// electron-builder dans Plume.app/Contents/Resources (hors de app.asar : un
// module natif doit être un vrai fichier pour être chargé).
const NATIVE_FILE = 'plume_haptics.node'

interface NativeHaptics {
  perform: (pattern: HapticPattern) => void
  // Absent d'un module compilé avant PLU-101 (relancer « npm install »).
  onScrollBegan?: (listener: () => void) => void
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
    // Ce que le module exporte n'est pas typé : on vérifie ses fonctions.
    const exports = module.exports as Partial<NativeHaptics>
    if (typeof exports.perform === 'function') {
      native = {
        perform: exports.perform,
        onScrollBegan:
          typeof exports.onScrollBegan === 'function' ? exports.onScrollBegan : undefined
      }
    }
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
  // Doigts posés pour défiler, dans n'importe quelle fenêtre de Plume : la
  // barre de chaque fenêtre en est prévenue (seule celle sous les doigts
  // est en train de glisser).
  app.once('browser-window-created', () => {
    nativeHaptics()?.onScrollBegan?.(() => {
      for (const window of BrowserWindow.getAllWindows()) {
        const bar = getBar(window)
        if (bar && !bar.webContents.isDestroyed()) {
          bar.webContents.send(IPC_CHANNELS.trackpadScrollBegan, null)
        }
      }
    })
  })
}
