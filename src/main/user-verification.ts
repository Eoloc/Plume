// Vérification de l'identité avant d'afficher, copier ou exporter un mot de
// passe enregistré (PLU-120, src/shared/user-verification.ts) : Windows
// Hello, Touch ID ou le mot de passe du Mac. Tout se passe ici, dans le main :
// une interface peut demander un mot de passe, jamais dire qu'elle a vérifié.
//
// - Windows : Electron n'a rien pour Windows Hello, un module natif s'en
//   charge (native/user-verification/windows.cpp).
// - macOS : systemPreferences.promptTouchID d'Electron, qui accepte Touch ID
//   ou, à défaut, le mot de passe de la session. Un petit module natif
//   (macos.m) dit seulement si la session a un mot de passe.
//
// Le module n'est chargé qu'à la première utilisation (paramètres ouverts, ou
// mot de passe demandé), rien au démarrage. S'il manque :
// - en développement (outils C++ absents), tout marche sans rien demander ;
// - dans Plume installé sous Windows, tout est refusé : sinon, supprimer ce
//   fichier suffirait à contourner la protection.
//
// Le remplissage des formulaires ne passe pas par ici : il ne demande rien.

import { app, BrowserWindow, dialog, ipcMain, powerMonitor, systemPreferences } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  allowsAccess,
  canBeAsked,
  createVerificationGate,
  verificationResult,
  type VerificationMethod,
  type VerificationResult,
  type VerificationState
} from '../shared/user-verification'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { getSettings, updateSettings } from './settings'

// Nom du module compilé par scripts/build-user-verification.mjs, copié par
// electron-builder dans les ressources de Plume (hors de app.asar : un module
// natif doit être un vrai fichier pour être chargé).
const NATIVE_FILE = 'plume_user_verification.node'

interface NativeVerification {
  checkAvailability: () => Promise<unknown>
  // Windows seulement.
  requestVerification?: (windowHandle: Buffer, message: string) => Promise<unknown>
}

const gate = createVerificationGate(() => performance.now())

// undefined : pas encore chargé ; null : absent ou illisible.
let native: NativeVerification | null | undefined

function nativeVerification(): NativeVerification | null {
  if (native !== undefined) return native
  native = null
  const file = app.isPackaged
    ? join(process.resourcesPath, NATIVE_FILE)
    : join(app.getAppPath(), 'native', 'user-verification', 'build', NATIVE_FILE)
  try {
    const module = { exports: {} }
    process.dlopen(module, file)
    // Ce que le module exporte n'est pas typé : on vérifie ses fonctions.
    const { checkAvailability, requestVerification } = module.exports as Partial<NativeVerification>
    if (typeof checkAvailability !== 'function') throw new Error('Module incomplet')
    if (process.platform === 'win32' && typeof requestVerification !== 'function') {
      throw new Error('Module incomplet')
    }
    native = { checkAvailability, requestVerification }
  } catch (error) {
    console.warn(`Plume : vérification de l'identité indisponible (${file})`, error)
  }
  return native
}

function verificationMethod(): VerificationMethod | null {
  if (process.platform === 'win32') return 'windowsHello'
  if (process.platform !== 'darwin') return null
  return systemPreferences.canPromptTouchID() ? 'touchId' : 'macPassword'
}

async function verificationStatus(): Promise<VerificationState['status']> {
  if (verificationMethod() === null) return 'unavailable'
  const module = nativeVerification()
  if (!module) {
    if (!app.isPackaged) return 'unavailable'
    // macOS : la demande d'Electron marche sans le module.
    return process.platform === 'darwin' ? 'ready' : 'missing'
  }
  // Une erreur ne dit pas que rien n'est configuré : la demande tranchera.
  const answer = await module.checkAvailability().catch((error: unknown) => String(error))
  return canBeAsked(answer) ? 'ready' : 'unavailable'
}

async function askWindowsHello(
  window: Electron.BrowserWindow,
  reason: string
): Promise<VerificationResult> {
  const answer = await nativeVerification()?.requestVerification?.(
    window.getNativeWindowHandle(),
    reason
  )
  if (typeof answer === 'string' && answer.startsWith('error')) {
    console.warn(`Plume : Windows Hello n'a pas pu s'ouvrir (${answer})`)
  }
  return verificationResult(answer)
}

// macOS complète lui-même la phrase (« Plume essaie de … ») : la raison y
// commence par une minuscule. La promesse rejetée ne donne qu'un message
// traduit, sans code : annulation ou erreur, c'est un refus.
async function askMac(reason: string): Promise<VerificationResult> {
  try {
    await systemPreferences.promptTouchID(reason.charAt(0).toLowerCase() + reason.slice(1))
    return 'verified'
  } catch {
    return 'refused'
  }
}

async function askSystem(
  window: Electron.BrowserWindow,
  reason: string
): Promise<VerificationResult> {
  const status = await verificationStatus()
  if (status === 'unavailable') return 'unavailable'
  if (window.isDestroyed()) return 'refused'
  if (status === 'missing') {
    await dialog.showMessageBox(window, {
      type: 'warning',
      message: 'Windows Hello ne peut pas s’ouvrir',
      detail:
        'Il manque un fichier à Plume pour vérifier que c’est bien toi : tes mots de passe restent masqués. Réinstalle Plume pour le retrouver, rien ne sera perdu.',
      noLink: true
    })
    return 'refused'
  }
  return process.platform === 'darwin' ? askMac(reason) : askWindowsHello(window, reason)
}

// Demande à l'utilisateur de s'identifier, au-dessus de sa fenêtre. raison :
// texte de la fenêtre du système (« Afficher le mot de passe de github.com »).
export function verifyUser(
  window: Electron.BrowserWindow,
  reason: string,
  { isAlwaysAsked = false } = {}
): Promise<VerificationResult> {
  return gate.request(() => askSystem(window, reason), isAlwaysAsked)
}

// Vrai si l'on peut montrer un mot de passe : réglage désactivé, utilisateur
// vérifié, ou rien de configuré sur l'ordinateur.
export async function mayShowPasswords(
  window: Electron.BrowserWindow,
  reason: string,
  options?: { isAlwaysAsked?: boolean }
): Promise<boolean> {
  if (!getSettings().verifyBeforePasswords) return true
  return allowsAccess(await verifyUser(window, reason, options))
}

// Réglage « Demander Windows Hello » : l'activer ne demande rien, le
// désactiver demande toujours une vérification.
export async function toggleUserVerification(window: Electron.BrowserWindow): Promise<void> {
  if (!getSettings().verifyBeforePasswords) {
    // Tout juste activée, la protection demande dès le premier mot de passe.
    gate.reset()
    updateSettings({ verifyBeforePasswords: true })
    return
  }
  const result = await verifyUser(window, 'Ne plus protéger l’affichage des mots de passe', {
    isAlwaysAsked: true
  })
  if (allowsAccess(result)) updateSettings({ verifyBeforePasswords: false })
}

// À appeler une seule fois au démarrage, après setupSettings.
export function setupUserVerification(): void {
  ipcMain.handle(
    IPC_CHANNELS.userVerificationGetState,
    async (event): Promise<VerificationState> => {
      if (!windowFromEvent(event)) throw new Error('Émetteur IPC non autorisé')
      return { method: verificationMethod(), status: await verificationStatus() }
    }
  )
  // Session verrouillée ou ordinateur en veille : le délai s'arrête, et les
  // mots de passe affichés dans les paramètres sont masqués.
  const onAway = (): void => {
    gate.reset()
    for (const window of BrowserWindow.getAllWindows()) {
      sendToInterfaces(window, IPC_CHANNELS.passwordsHide, null)
    }
  }
  powerMonitor.on('lock-screen', onAway)
  powerMonitor.on('suspend', onAway)
}
