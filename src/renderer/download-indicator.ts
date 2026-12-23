// Indicateur des téléchargements de la barre : en bas de la barre latérale
// (comme Arc), au bout de la barre horizontale. Il n'apparaît que lorsqu'il
// est utile : pendant un téléchargement (nom du fichier, pourcentage et barre
// de progression), puis quelques secondes une fois le fichier arrivé
// (« Terminé », ou « PDF enregistré » pour une page enregistrée en PDF). Un
// clic ouvre la page des téléchargements (Ctrl+J).
//
// Un fichier arrivé se pose comme une plume (PLU-124, joys.ts) : elle plane
// jusqu'à l'icône, qui s'enfonce et rebondit. Plusieurs fichiers finis
// ensemble n'en font tomber qu'une, un échec aucune.

import { downloadProgress, formatBytes, isActiveDownload, type Download } from '../shared/downloads'
import { commandTitle } from './commands'
import { downloadMoment } from './joy-moments'
import { middleOf, type Joys } from './joys'

// Durée pendant laquelle un téléchargement terminé reste annoncé.
const DONE_VISIBLE_MS = 6000

type IndicatorMode = 'active' | 'done' | 'failed'

const PERCENT_FORMAT = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  maximumFractionDigits: 0
})

// Échelle du panier : un peu plus large que l'icône dans la barre latérale, où
// il se décale vers le bord pour ne pas toucher le nom du fichier ; à la
// taille du bouton dans la barre horizontale.
const BASKET_SCALE = 0.26
const BASKET_SCALE_SMALL = 0.22
const BASKET_SHIFT = 2

export function setupDownloadIndicator(bar: HTMLElement, joys: Joys): void {
  const { commands, downloads } = window.plume

  const button = bar.querySelector<HTMLButtonElement>('.download-indicator')
  const icon = bar.querySelector<HTMLElement>('.download-indicator .bar-indicator__icon')
  const label = bar.querySelector<HTMLElement>('.download-indicator .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.download-indicator .bar-indicator__detail')
  if (!button || !icon || !label || !detail) {
    throw new Error('Indicateur des téléchargements introuvable')
  }

  let state: Download[] = []
  let hideTimer: number | null = null
  // Fin du dernier fichier annoncé ; null avant le premier état, qui ne joue rien.
  let announcedEnd: number | null = null

  const show = (mode: IndicatorMode, text: string, info: string): void => {
    button.hidden = false
    button.classList.remove('is-leaving')
    button.dataset['mode'] = mode
    if (label.textContent !== text) label.textContent = text
    if (detail.textContent !== info) detail.textContent = info
    const action = commandTitle('download.list')
    button.title = `${text} · ${info}\n${action}`
    button.setAttribute('aria-label', `${text}, ${info}. ${action}`)
  }

  // L'indicateur s'efface en fondu, puis disparaît de la barre.
  const hide = (): void => {
    if (button.hidden || button.classList.contains('is-leaving')) return
    button.classList.add('is-leaving')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') button.hidden = true
  })

  const land = (): void => {
    const center = middleOf(icon)
    if (!center) return
    const isRow = document.documentElement.dataset['orientation'] === 'horizontal'
    const k = isRow ? BASKET_SCALE_SMALL : BASKET_SCALE
    // Le panier est dessiné sous son centre : il est remonté sur l'icône.
    const x = center.x - (isRow ? 0 : BASKET_SHIFT)
    const y = center.y - 12 * k
    const isPlaying = joys.play('download', {
      anchor: icon,
      box: { left: x - 130 * k, top: y - 200 * k, right: x + 130 * k, bottom: y + 70 * k },
      create: ({ area, palette }) => downloadMoment({ x, y, k, area }, palette),
      onEnd: () => {
        icon.classList.remove('is-landing')
      },
      fades: true
    })
    if (isPlaying) icon.classList.add('is-landing')
  }

  const render = (): void => {
    if (hideTimer !== null) window.clearTimeout(hideTimer)
    hideTimer = null

    const active = state.filter(isActiveDownload)
    if (active.length > 0) {
      const received = active.reduce((sum, download) => sum + download.receivedBytes, 0)
      const total = active.reduce((sum, download) => sum + download.totalBytes, 0)
      // Avancement global, inconnu si un des fichiers n'annonce pas sa taille.
      const progress = active.every((download) => downloadProgress(download) !== null)
        ? received / total
        : null
      const isPaused = active.every((download) => download.state === 'paused')
      const [first] = active
      const text =
        active.length === 1 && first ? first.filename : `${String(active.length)} téléchargements`
      const info = isPaused
        ? 'En pause'
        : progress === null
          ? formatBytes(received)
          : PERCENT_FORMAT.format(Math.floor(progress * 100) / 100)
      button.classList.toggle('is-paused', isPaused)
      button.classList.toggle('is-indeterminate', progress === null)
      button.style.setProperty('--indicator-progress', String(progress ?? 0))
      show('active', text, info)
      return
    }

    // Plus rien en cours : le dernier fichier arrivé (ou en échec) reste
    // annoncé quelques secondes. Un téléchargement annulé ne l'est pas.
    const last = state.find(
      (download) =>
        download.state !== 'cancelled' &&
        download.endTime !== null &&
        Date.now() - download.endTime < DONE_VISIBLE_MS
    )
    if (!last?.endTime) {
      hide()
      return
    }
    if (last.state !== 'completed') show('failed', last.filename, 'Interrompu')
    else show('done', last.filename, last.isSavedPdf ? 'PDF enregistré' : 'Terminé')
    if (last.state === 'completed' && announcedEnd !== null && last.endTime > announcedEnd) land()
    announcedEnd = Math.max(announcedEnd ?? 0, last.endTime)
    hideTimer = window.setTimeout(render, last.endTime + DONE_VISIBLE_MS - Date.now())
  }

  button.addEventListener('click', () => {
    commands.run('download.list')
  })

  const onChange = (next: Download[]): void => {
    state = next
    render()
    announcedEnd ??= 0
  }
  downloads.onStateChange(onChange)
  void downloads.getState().then(onChange)
}
