// Certificats invalides (PLU-74). Par défaut, Electron refuse un certificat
// invalide (expiré, autosigné, émis pour un autre site…) : le chargement
// échoue, et la page d'erreur de Plume affiche « Connexion non sécurisée »
// (src/main/page-errors.ts). Sous « Détails », « Continuer vers ce site
// (dangereux) » accepte ce certificat-là pour cet hôte seulement, et
// seulement jusqu'à la fermeture de Plume : rien n'est enregistré sur le
// disque. Jamais pour Plume Mail ni pour les interfaces de Plume.

import { app } from 'electron'
import { appOfUrl } from '../shared/apps'
import { isInterface } from './ipc-guard'

// Dernier certificat refusé pour le document principal d'une page : son hôte
// et son empreinte (« sha256/… »).
interface RefusedCertificate {
  host: string
  fingerprint: string
}

// Certificats acceptés à la demande, « hôte empreinte », en mémoire seulement.
const accepted = new Set<string>()
const refused = new WeakMap<Electron.WebContents, RefusedCertificate>()

function hostOf(url: string): string | null {
  try {
    return new URL(url).host || null
  } catch {
    return null
  }
}

function key(host: string, fingerprint: string): string {
  return `${host} ${fingerprint}`
}

// Vrai pour une page web : ni une interface de Plume, ni Plume Mail.
function isWebPage(webContents: Electron.WebContents): boolean {
  return !isInterface(webContents) && appOfUrl(webContents.getURL()) === null
}

// À appeler une seule fois au démarrage.
export function setupCertificates(): void {
  app.on(
    'certificate-error',
    (event, webContents, url, _error, certificate, callback, isMainFrame) => {
      const host = hostOf(url)
      if (host === null) return
      if (isWebPage(webContents) && accepted.has(key(host, certificate.fingerprint))) {
        event.preventDefault()
        callback(true)
        return
      }
      // Sans preventDefault, Electron refuse le certificat.
      if (isMainFrame) refused.set(webContents, { host, fingerprint: certificate.fingerprint })
    }
  )
}

// Vrai si la page vient d'échouer sur le certificat de cette adresse et peut
// continuer malgré lui.
export function canAcceptCertificate(page: Electron.WebContents, url: string): boolean {
  const last = refused.get(page)
  return last !== undefined && last.host === hostOf(url) && isWebPage(page)
}

// « Continuer vers ce site (dangereux) » : accepte le certificat refusé de
// cette adresse, jusqu'à la fermeture de Plume. Renvoie faux si rien n'a été
// accepté (pas de certificat refusé pour elle, ou page de Plume Mail).
export function acceptCertificate(page: Electron.WebContents, url: string): boolean {
  const last = refused.get(page)
  if (!last || !canAcceptCertificate(page, url)) return false
  accepted.add(key(last.host, last.fingerprint))
  return true
}
