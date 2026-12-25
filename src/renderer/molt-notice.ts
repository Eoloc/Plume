// La mue (PLU-124) : au premier lancement après une mise à jour, l'ancienne
// plume se détache et tombe, une neuve se remplit à sa place (joys.ts), puis
// la notice parle : « Plume a mué, c’est à jour. », « Voir ce qui change ». Un
// clic ouvre les notes de la version dans un onglet et retire la notice. Mêmes styles que les autres notices
// (bar-indicator.css, joys.css) ; barre horizontale : la plume seule, le texte
// dans l'infobulle. Le main ne la demande qu'une fois par version
// (src/main/updates.ts) ; elle se retire toute seule au bout de dix secondes, ou
// dès qu'une autre mise à jour est annoncée (update-indicator.ts, PLU-127).

import { commandTitle } from './commands'
import { MOLT_FEATHER, MOLT_FILLED, moltMoment } from './joy-moments'
import { middleOf, type Joys } from './joys'
import { createLogoFeather } from './sky'

const NOTICE_MS = 10_000
// Longueur de la hampe, pour une plume de 1 de haut (feather.ts).
const SHAFT_PER_HEIGHT = Math.hypot(378 - 150, 396 - 112) / 308

export function setupMoltNotice(bar: HTMLElement, joys: Joys): void {
  const { commands, updates } = window.plume

  const button = bar.querySelector<HTMLButtonElement>('.molt-notice')
  const icon = bar.querySelector<HTMLElement>('.molt-notice .bar-indicator__icon')
  const label = bar.querySelector<HTMLElement>('.molt-notice .bar-indicator__label')
  const detail = bar.querySelector<HTMLElement>('.molt-notice .bar-indicator__detail')
  if (!button || !icon || !label || !detail) throw new Error('Notice de la mue introuvable')

  const feather = createLogoFeather('molt-notice__feather').svg
  icon.append(feather)
  label.textContent = 'Plume a mué, c’est à jour.'
  detail.textContent = 'Voir ce qui change'

  // Une autre mise à jour attend dans la barre : elle passe avant l'annonce.
  let hasUpdate = false

  const hide = (): void => {
    if (button.hidden) return
    button.classList.add('is-leaving')
    joys.stop('molt')
  }
  button.addEventListener('animationend', (event) => {
    if (event.animationName === 'bar-indicator-leave') button.hidden = true
  })

  const speak = (): void => {
    if (!button.classList.contains('is-quiet')) return
    button.classList.remove('is-quiet')
    window.setTimeout(hide, NOTICE_MS)
  }

  const molt = (): boolean => {
    const place = middleOf(icon)
    if (!place) return false
    const k = (feather.getBoundingClientRect().height * SHAFT_PER_HEIGHT) / MOLT_FEATHER
    const { x, y } = place
    return joys.play('molt', {
      anchor: icon,
      box: { left: x - 110 * k, top: y - 110 * k, right: x + 110 * k, bottom: y + 200 * k },
      create: ({ area, palette, createLayer }) =>
        moltMoment({ x, y, k, area }, palette, createLayer()),
      onFrame: ({ time }) => {
        if (time >= MOLT_FILLED) speak()
      },
      onEnd: () => {
        button.classList.remove('is-molting')
        speak()
      },
      fades: true
    })
  }

  updates.onStateChange(({ status }) => {
    hasUpdate = status.type === 'available' || status.type === 'ready'
    if (hasUpdate) hide()
  })

  updates.onMolt((version) => {
    if (hasUpdate) return
    const text = `Plume a mué, c’est à jour : version ${version}.`
    const action = commandTitle('update.notes')
    button.title = `${text}\n${action}`
    button.setAttribute('aria-label', `${text} ${action}`)
    button.classList.remove('is-leaving')
    button.classList.add('is-quiet')
    button.hidden = false
    if (molt()) button.classList.add('is-molting')
    else speak()
  })

  button.addEventListener('click', () => {
    commands.run('update.notes')
    hide()
  })
}
