// Section « À propos » de la page des paramètres (settings.ts) : versions de
// Plume, d'Electron et de Chromium, la date de sortie de ce Chromium et si
// Electron est à jour. La comparaison aux versions publiées est faite par le
// main (src/main/about.ts) à chaque ouverture de la page, au plus une fois par heure.
// La section donne aussi l'état de la mise à jour de Plume (src/main/updates.ts).

import type { AboutCheck, AboutState } from '../shared/about'
import type { UpdateState } from '../shared/updates'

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

// État d'Electron en une phrase ; outdated : une mise à jour est nécessaire.
function statusLabel(state: AboutState): { text: string; outdated: boolean } {
  const { check } = state
  if (check.status === 'checking') {
    return { text: 'Vérification des mises à jour…', outdated: false }
  }
  if (check.status === 'failed' || check.electron === null) {
    return { text: 'Impossible de vérifier les versions publiées d’Electron.', outdated: false }
  }
  const { patch, isSupported, latestMajor } = check.electron
  const major = state.electron.split('.')[0] ?? state.electron
  if (!isSupported) {
    return {
      text: `Electron ${major} n’est plus maintenu (dernière version : ${String(latestMajor)}) : ses failles ne sont plus corrigées.`,
      outdated: true
    }
  }
  if (patch) {
    return {
      text: `Electron ${patch.version} est disponible (Chromium ${patch.chrome}, ${formatDate(patch.date)}) : à installer pour les correctifs de sécurité.`,
      outdated: true
    }
  }
  return { text: 'Electron est à jour.', outdated: false }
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
    case 'failed':
      return 'Impossible de vérifier les mises à jour.'
    case 'available':
      return method === 'link'
        ? `Plume ${status.version} est disponible : à télécharger depuis sa page.`
        : `Plume ${status.version} est disponible.`
    case 'downloading':
      return status.progress === null
        ? `Téléchargement de Plume ${status.version}…`
        : `Téléchargement de Plume ${status.version} : ${PERCENT_FORMAT.format(Math.floor(status.progress * 100) / 100)}`
    case 'ready':
      return `Plume ${status.version} s’installera au redémarrage.`
  }
}

function updateHintLabel({ method, checkedAt }: UpdateState): string {
  if (method === 'none') return 'Seule la version installée se met à jour.'
  const checked =
    checkedAt === null ? '' : ` Dernière vérification : ${CHECKED_AT_FORMAT.format(checkedAt)}.`
  const how =
    method === 'link'
      ? 'Plume prévient quand une version sort ; on l’installe soi-même.'
      : 'Vérifiées au démarrage, puis toutes les quatre heures.'
  return how + checked
}

// Bouton principal : Redémarrer (prête), Installer (annoncée), Télécharger
// (annoncée, à installer soi-même) ; null : pas de bouton.
function installButtonLabel({ method, status }: UpdateState): string | null {
  if (status.type === 'ready') return 'Redémarrer'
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
  const status = field('status')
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

  const render = (state: AboutState): void => {
    plume.textContent = state.plume
    electron.textContent = state.electron
    chromium.textContent = state.chromium
    chromiumDate.textContent = chromiumDateLabel(state.check)
    const { text, outdated } = statusLabel(state)
    status.textContent = text
    status.classList.toggle('is-outdated', outdated)
  }

  const renderUpdate = (state: UpdateState): void => {
    updateStatus.textContent = updateStatusLabel(state)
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
