// Section « À propos » de la page des paramètres (settings.ts) : versions de
// Plume, d'Electron, de Chromium et de Widevine (vidéos protégées, PLU-94), la
// date de sortie de ce Chromium et si Electron est à jour. La comparaison aux
// versions publiées (Electron et castlabs) est faite par le main
// (src/main/about.ts) à chaque ouverture de la page, au plus une fois par heure.
// La section donne aussi l'état de la mise à jour de Plume (src/main/updates.ts).
// En tête (PLU-86) : la plume, le nom de Plume en Instrument Serif et le
// compteur du bloqueur de publicités pour le mois (src/main/adblock-stats.ts).

import type { AboutCheck, AboutState, WidevineState } from '../shared/about'
import { blockedThisMonthLabel } from '../shared/adblock-stats'
import { ecsInstallCommand } from '../shared/electron-releases'
import type { UpdateFailure, UpdateState } from '../shared/updates'
import { createFeather } from './feather'

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' })
const CHECKED_AT_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short'
})
const PERCENT_FORMAT = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  maximumFractionDigits: 0
})

// « 24 novembre 2026 », pour une date AAAA-MM-JJ.
function formatDate(date: string): string {
  const time = Date.parse(`${date}T00:00:00Z`)
  return Number.isNaN(time) ? date : DATE_FORMAT.format(time)
}

function chromiumDateLabel(check: AboutCheck): string {
  if (check.status !== 'done' || check.chromiumDate === null) return 'Moteur de rendu'
  return `Sorti le ${formatDate(check.chromiumDate)}`
}

// Widevine : sa version, et une phrase sous son nom.
function widevineLabels(widevine: WidevineState): { version: string; hint: string } {
  switch (widevine.status) {
    case 'installing':
      return { version: 'Installation…', hint: 'Téléchargé depuis les serveurs de Google.' }
    case 'ready':
      return {
        version: widevine.version ?? 'Installé',
        hint: 'Lit les vidéos protégées : Netflix, Disney+, Spotify…'
      }
    case 'failed':
      return {
        version: 'Pas installé',
        hint: 'Pas de réseau pour le télécharger : je réessaie dans quelques minutes.'
      }
  }
}

// Une mise à jour de Plume est-elle annoncée, en téléchargement ou prête ?
// Elle embarque alors l'Electron le plus récent.
function hasPlumeUpdate(update: UpdateState | null): boolean {
  if (update === null || update.method === 'none') return false
  const { type } = update.status
  return type === 'available' || type === 'downloading' || type === 'ready'
}

// État d'Electron : une ou deux phrases, et la commande qui embarque la
// version corrective (seulement hors version installée, pour le développeur).
// Electron ne s'installe jamais seul : il arrive avec une version de Plume.
// outdated : une version plus récente d'Electron corrige des failles.
function statusLabel(
  state: AboutState,
  update: UpdateState | null
): { text: string; command: string | null; outdated: boolean } {
  const { check } = state
  if (check.status === 'checking') {
    return { text: 'Vérification des mises à jour…', command: null, outdated: false }
  }
  if (check.status === 'failed' || check.electron === null) {
    return {
      text: 'Pas de réponse pour les versions d’Electron : je réessaie à ta prochaine visite ici.',
      command: null,
      outdated: false
    }
  }
  const { patch, pending, isSupported, latestMajor } = check.electron
  const major = state.electron.split('.')[0] ?? state.electron
  if (!isSupported) {
    const latest = String(latestMajor)
    return {
      text: `Electron ${major} n’est plus maintenu (dernière version : ${latest}) : ses failles ne sont plus corrigées. La prochaine version de Plume devra passer à Electron ${latest}.`,
      command: null,
      outdated: true
    }
  }
  if (patch) {
    const chromium = patch.chrome === '' ? '' : ` (Chromium ${patch.chrome})`
    const released = `Electron ${patch.version} avec Widevine est sorti le ${formatDate(patch.date)}${chromium} avec des correctifs de sécurité.`
    if (hasPlumeUpdate(update)) {
      return {
        text: `${released} Installe la mise à jour de Plume ci-dessus : chaque nouvelle version embarque l’Electron le plus récent.`,
        command: null,
        outdated: true
      }
    }
    return {
      text: `${released} Il arrivera avec la prochaine version de Plume.`,
      command: update?.method === 'none' ? ecsInstallCommand(patch.version) : null,
      outdated: true
    }
  }
  // Electron a publié une version corrective, castlabs pas encore : rien à
  // installer pour l'instant.
  if (pending) {
    return {
      text: `Electron ${pending.version} est sorti le ${formatDate(pending.date)} avec des correctifs de sécurité, mais castlabs ne l’a pas encore repris avec Widevine : il arrivera avec une prochaine version de Plume.`,
      command: null,
      outdated: true
    }
  }
  return { text: 'Electron est à jour.', command: null, outdated: false }
}

// Raison d'un échec de vérification, en une phrase.
function failureLabel(reason: UpdateFailure): string {
  switch (reason) {
    case 'offline':
      return 'Pas de réseau pour chercher une nouvelle version. Je réessaie tout seul.'
    case 'unreachable':
      return 'GitHub ne répond pas pour l’instant. Je réessaie tout seul dans quatre heures.'
    case 'incomplete':
      return 'La dernière version publiée de Plume est incomplète : je ne peux pas l’installer tout seul.'
    case 'unknown':
      return 'La recherche d’une nouvelle version n’a pas abouti. Je réessaie dans quatre heures.'
  }
}

// État de la mise à jour de Plume en une phrase, sous son numéro de version.
function updateStatusLabel({ method, status }: UpdateState): string {
  if (method === 'none') return 'Mises à jour désactivées hors version installée.'
  switch (status.type) {
    case 'idle':
      return 'Mises à jour pas encore vérifiées.'
    case 'checking':
      return 'Recherche de mises à jour…'
    case 'upToDate':
      return 'Plume est à jour.'
    case 'noRelease':
      return 'Plume est à jour : rien de neuf pour l’instant.'
    case 'failed':
      return failureLabel(status.reason)
    case 'available':
      return method === 'link'
        ? `Plume ${status.version} est disponible : à télécharger depuis sa page.`
        : `Plume ${status.version} est disponible.`
    case 'downloading':
      return status.progress === null
        ? `Téléchargement de Plume ${status.version}…`
        : `Téléchargement de Plume ${status.version} : ${PERCENT_FORMAT.format(Math.floor(status.progress * 100) / 100)}`
    case 'ready':
      return `Plume ${status.version} s’installera au redémarrage.`
  }
}

function updateHintLabel({ method, checkedAt }: UpdateState): string {
  if (method === 'none') return 'Seule la version installée se met à jour.'
  const checked =
    checkedAt === null ? '' : ` Dernière vérification : ${CHECKED_AT_FORMAT.format(checkedAt)}.`
  const how =
    method === 'link'
      ? 'Plume te prévient quand une version sort ; tu l’installes toi-même.'
      : 'Vérifiées au démarrage, puis toutes les quatre heures.'
  return how + checked
}

// Bouton principal : Redémarrer (prête), Installer (annoncée), Télécharger
// (annoncée, à installer soi-même, ou release incomplète : page des
// releases) ; null : pas de bouton.
function installButtonLabel({ method, status }: UpdateState): string | null {
  if (status.type === 'ready') return 'Redémarrer'
  if (status.type === 'failed' && status.reason === 'incomplete') return 'Télécharger'
  if (status.type !== 'available') return null
  return method === 'link' ? 'Télécharger' : 'Installer'
}

export interface AboutSettings {
  // La page s'ouvre ; showSection : sur la section « À propos ».
  open: (showSection: boolean) => void
}

export function setupAboutSettings(panel: HTMLElement): AboutSettings {
  const { about, updates } = window.plume

  const section = panel.querySelector<HTMLElement>('[data-about-section]')
  const field = (name: string): HTMLElement => {
    const element = panel.querySelector<HTMLElement>(`[data-about="${name}"]`)
    if (!element) throw new Error('Éléments de « À propos » introuvables')
    return element
  }
  const plume = field('plume')
  const electron = field('electron')
  const chromium = field('chromium')
  const chromiumDate = field('chromium-date')
  const widevine = field('widevine')
  const widevineHint = field('widevine-hint')
  const status = field('status')
  const blocked = field('blocked')
  field('feather').append(createFeather('about-hero__feather'))
  const updateField = (name: string): HTMLElement => {
    const element = panel.querySelector<HTMLElement>(`[data-update="${name}"]`)
    if (!element) throw new Error('Éléments de la mise à jour introuvables')
    return element
  }
  const updateStatus = updateField('status')
  const updateHint = updateField('hint')
  const autoInstall = updateField('auto-install')
  const installButton = panel.querySelector<HTMLButtonElement>('[data-command="update.install"]')
  const checkButton = panel.querySelector<HTMLButtonElement>('[data-command="update.check"]')
  if (!section || !installButton || !checkButton) {
    throw new Error('Éléments de « À propos » introuvables')
  }

  // Derniers états reçus : la ligne d'Electron dépend aussi de la mise à jour
  // de Plume.
  let aboutState: AboutState | null = null
  let updateState: UpdateState | null = null

  const renderStatus = (): void => {
    if (aboutState === null) return
    const { text, command, outdated } = statusLabel(aboutState, updateState)
    if (command === null) {
      status.textContent = text
    } else {
      const code = document.createElement('code')
      code.className = 'about__command'
      code.textContent = command
      status.replaceChildren(`${text} Pour l’embarquer : `, code)
    }
    status.classList.toggle('is-outdated', outdated)
  }

  const render = (state: AboutState): void => {
    aboutState = state
    plume.textContent = state.plume
    electron.textContent = state.electron
    chromium.textContent = state.chromium
    chromiumDate.textContent = chromiumDateLabel(state.check)
    const widevineLabel = widevineLabels(state.widevine)
    widevine.textContent = widevineLabel.version
    widevineHint.textContent = widevineLabel.hint
    const blockedLabel = blockedThisMonthLabel(state.blockedThisMonth)
    blocked.hidden = blockedLabel === null
    blocked.textContent = blockedLabel ?? ''
    renderStatus()
  }

  const renderUpdate = (state: UpdateState): void => {
    const previous = updateState?.status
    updateState = state
    renderStatus()
    updateStatus.textContent = updateStatusLabel(state)
    // Échec : le message brut de l'erreur au survol, et dans la console (une
    // fois par échec).
    if (state.status.type === 'failed') {
      updateStatus.title = state.status.detail
      if (previous?.type !== 'failed' || previous.detail !== state.status.detail) {
        console.error('Plume : vérification des mises à jour', state.status.detail)
      }
    } else {
      updateStatus.removeAttribute('title')
    }
    updateHint.textContent = updateHintLabel(state)
    autoInstall.hidden = state.method !== 'install'
    const label = installButtonLabel(state)
    installButton.hidden = label === null
    if (label !== null) installButton.textContent = label
    checkButton.disabled =
      state.method === 'none' ||
      state.status.type === 'checking' ||
      state.status.type === 'downloading' ||
      state.status.type === 'ready'
  }

  about.onStateChange(render)
  updates.onStateChange(renderUpdate)

  return {
    open: (showSection) => {
      // Chaque ouverture redemande l'état : le main compare alors la version
      // d'Electron aux versions publiées, s'il ne l'a pas fait depuis une heure.
      void about.getState().then(render)
      void updates.getState().then(renderUpdate)
      if (!showSection) return
      section.scrollIntoView({ block: 'start' })
      section.focus({ preventScroll: true })
    }
  }
}
