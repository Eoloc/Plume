// Enchaînement d'une mise à jour de Plume (PLU-138) : vérifier, télécharger,
// redémarrer. updates.ts le branche sur electron-updater et sur GitHub ; ici,
// rien d'Electron, pour le tester avec un faux electron-updater
// (update-flow.test.ts).
//
// - En arrière-plan, la vérification continue quand une mise à jour est prête :
//   une version plus récente se télécharge et prend sa place, sans que la
//   ligne de la barre ne change.
// - Un clic vérifie d'abord, cinq secondes au plus. Rien de plus récent, ou
//   pas de réponse : la version déjà connue s'installe. Sinon la plus récente
//   se télécharge, et Plume redémarre dessus si une mise à jour était prête.
//
// Une seule chose à la fois (activity). Seul un clic passe devant une
// vérification en arrière-plan, dont la réponse est alors ignorée.

import {
  nextUpdateStep,
  releaseUrl,
  upcomingVersion,
  type UpdateMethod,
  type UpdateState,
  type UpdateStatus
} from '../shared/updates.ts'
import { classifyUpdateError, updateErrorDetail } from './update-errors.ts'

// Attente maximale de la vérification après un clic.
export const CLICK_TIMEOUT_MS = 5000
// En deçà, la ligne ne dit rien de la vérification : elle clignoterait.
export const VERIFYING_DELAY_MS = 300

export interface UpdateFlowDeps {
  // Réglage « Installer automatiquement ». Faux : « seulement prévenir ».
  autoInstall: () => boolean
  // Dernière version publiée ; null : pas plus récente que celle installée.
  findLatest: () => Promise<string | null>
  // Télécharge la dernière version trouvée et rend son numéro. Dès l'appel,
  // l'installeur d'une version déjà prête est perdu.
  download: () => Promise<string>
  // Installe la version téléchargée et redémarre. Faux : impossible.
  restart: () => boolean
  isOnline: () => boolean
  onChange: (state: UpdateState) => void
}

export interface UpdateFlow {
  state: () => UpdateState
  // Vérification sans clic sur la mise à jour.
  check: () => void
  // Clic sur la mise à jour (méthode « install »).
  install: () => void
  // Clic sur la mise à jour (méthodes « download » et « link ») : dernière
  // version, ou celle annoncée si la vérification n'aboutit pas. Null : rien
  // d'annoncé, ou un premier clic est déjà en cours.
  latestVersion: () => Promise<string | null>
  // Avancement du téléchargement, entre 0 et 1.
  setProgress: (progress: number) => void
}

export function createUpdateFlow(method: UpdateMethod, deps: UpdateFlowDeps): UpdateFlow {
  let status: UpdateStatus = { type: 'idle' }
  let checkedAt: number | null = null
  let isVerifying = false
  // « verify » : vérification lancée d'un clic.
  let activity: 'check' | 'verify' | 'download' | 'install' | null = null
  // Version dont l'installeur est sur le disque. Pendant qu'une plus récente la
  // remplace, la ligne reste « prête » mais il n'y en a plus.
  let ready: string | null = null
  // Téléchargement en cours. isRestarting : redémarrer dès qu'il est fini.
  let download = { version: '', progress: null as number | null, isRestarting: false }

  const state = (): UpdateState => ({ method, status, checkedAt, isVerifying })

  const setStatus = (next: UpdateStatus): void => {
    status = next
    deps.onChange(state())
  }

  const announce = (version: string): void => {
    setStatus({ type: 'available', version, url: releaseUrl(version) })
  }

  // Échec classé pour l'afficher en une phrase (update-errors.ts). Une version
  // annoncée ou prête reste affichée. Aucune version publiée n'est pas un
  // échec : la vérification a abouti.
  const fail = (error: unknown): void => {
    const kind = classifyUpdateError(error, deps.isOnline())
    if (kind === 'noRelease') checkedAt = Date.now()
    else console.error('Plume : impossible de vérifier ou de télécharger la mise à jour', error)
    if (upcomingVersion(status) !== null && status.type !== 'downloading') setStatus(status)
    else if (kind === 'noRelease') setStatus({ type: 'noRelease' })
    else setStatus({ type: 'failed', reason: kind, detail: updateErrorDetail(error) })
  }

  const restart = (version: string): void => {
    activity = 'install'
    setStatus({ type: 'ready', version })
    if (deps.restart()) return
    // Installeur introuvable ou refusé : un clic le téléchargera de nouveau.
    activity = null
    ready = null
    announce(version)
  }

  const startDownload = async (version: string, isClicked: boolean): Promise<void> => {
    activity = 'download'
    download = { version, progress: null, isRestarting: isClicked && ready !== null }
    // Sans clic, une version déjà proposée reste affichée telle quelle.
    const wasOffered = upcomingVersion(status) !== null
    ready = null
    if (isClicked || !wasOffered) {
      setStatus({ type: 'downloading', version, progress: null, background: !isClicked })
    } else {
      setStatus(status)
    }
    try {
      ready = await deps.download()
    } catch (error) {
      activity = null
      // L'installeur précédent est perdu lui aussi : plus rien n'est prêt. La
      // ligne propose d'installer, et la prochaine vérification réessaie.
      if (wasOffered) announce(version)
      fail(error)
      return
    }
    activity = null
    if (download.isRestarting) restart(ready)
    else setStatus({ type: 'ready', version: ready })
  }

  const follow = (found: string | null, isClicked: boolean): void => {
    const step = nextUpdateStep({ ready, found, isClicked, autoInstall: deps.autoInstall() })
    switch (step.type) {
      case 'restart':
        if (ready !== null) restart(ready)
        return
      case 'download':
        // Méthodes « download » et « link » : rien ne se télécharge sans clic.
        if (method === 'install') void startDownload(step.version, isClicked)
        else announce(step.version)
        return
      case 'announce':
        announce(step.version)
        return
      case 'keep':
        setStatus(ready === null ? { type: 'upToDate' } : { type: 'ready', version: ready })
    }
  }

  // Vérification d'un clic : la dernière version, ou celle déjà connue si la
  // réponse manque ou tarde. Une réponse arrivée après coup est ignorée.
  const verify = async (): Promise<string | null> => {
    activity = 'verify'
    const known = upcomingVersion(status)
    const notice = setTimeout(() => {
      isVerifying = true
      deps.onChange(state())
    }, VERIFYING_DELAY_MS)
    let limit: ReturnType<typeof setTimeout> | undefined
    try {
      const found = await Promise.race([
        deps.findLatest(),
        new Promise<never>((_resolve, reject) => {
          limit = setTimeout(() => {
            reject(new Error('Vérification trop longue (timeout)'))
          }, CLICK_TIMEOUT_MS)
        })
      ])
      checkedAt = Date.now()
      return found
    } catch (error) {
      console.error('Plume : dernière version inconnue, je garde celle déjà trouvée', error)
      return known
    } finally {
      clearTimeout(notice)
      clearTimeout(limit)
      isVerifying = false
      activity = null
    }
  }

  // Numéro de la dernière vérification en arrière-plan : un clic l'avance, pour
  // ignorer la réponse de celle qu'il remplace.
  let checkId = 0

  const check = (): void => {
    if (activity !== null) return
    activity = 'check'
    const id = ++checkId
    // Une version annoncée ou prête reste affichée pendant la vérification.
    if (upcomingVersion(status) === null) setStatus({ type: 'checking' })
    deps.findLatest().then(
      (found) => {
        if (id !== checkId) return
        activity = null
        checkedAt = Date.now()
        follow(found, false)
      },
      (error: unknown) => {
        if (id !== checkId) return
        activity = null
        fail(error)
      }
    )
  }

  const canClick = (): boolean =>
    (status.type === 'ready' || status.type === 'available') &&
    (activity === null || activity === 'check')

  const install = (): void => {
    // Une version plus récente arrive déjà en arrière-plan : le clic montre son
    // téléchargement, et Plume redémarre dessus si la ligne le proposait.
    if (activity === 'download' && (status.type === 'ready' || status.type === 'available')) {
      const { version, progress } = download
      download.isRestarting = status.type === 'ready'
      setStatus({ type: 'downloading', version, progress, background: false })
      return
    }
    if (!canClick()) return
    checkId++
    void verify().then((found) => {
      follow(found, true)
    })
  }

  const latestVersion = async (): Promise<string | null> => {
    if (status.type !== 'available' || !canClick()) return null
    const known = status.version
    checkId++
    const version = (await verify()) ?? known
    announce(version)
    return version
  }

  const setProgress = (progress: number): void => {
    if (activity !== 'download') return
    download.progress = Math.min(Math.max(progress, 0), 1)
    if (status.type === 'downloading') setStatus({ ...status, progress: download.progress })
  }

  return { state, check, install, latestVersion, setProgress }
}
