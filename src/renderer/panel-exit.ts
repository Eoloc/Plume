// Entrée et sortie d'un panneau de l'interface (paramètres, historique,
// favoris, téléchargements, bloqueur, extensions, dossier, comptes
// enregistrés) : il sort de ce qui l'a ouvert et y retourne (PLU-84), et ce
// qui part s'envole (docs/DA.md). La classe is-closing lance l'animation de
// sortie, décrite dans la feuille de style du panneau ; une fois finie, le
// panneau est effacé (clear), puis le main est prévenu (hide) après deux
// images, pour que la vue masquée ne garde pas d'image du panneau.
//
// Rouvert pendant la sortie (isClosed faux), le panneau reprend sa place
// aussitôt : son ouverture appelle cancelExit et relance l'entrée, et le main
// n'est pas prévenu. Aucune action n'attend donc la fin de la sortie.

import type { Point } from '../shared/motion-origin'

// Éléments d'une liste qui arrivent l'un après l'autre : 8 au plus, les
// suivants arrivent avec le 8e (docs/DA.md, --cascade).
const MAX_CASCADE = 8

// Le panneau grandit depuis `origin` (point de la fenêtre envoyé par le
// main : le bouton qui l'a ouvert, la tuile du dossier, ou le bord de la
// barre) et y retourne à sa sortie : c'est l'origine de ses transformations,
// dont la feuille de style décrit l'entrée et la sortie. À appeler une fois
// le panneau placé et rempli. Sa place est lue sans ses transformations (une
// entrée commence peut-être déjà).
export function setOrigin(panel: HTMLElement, origin: Point): void {
  let x = 0
  let y = 0
  for (let element: Element | null = panel; element instanceof HTMLElement;) {
    x += element.offsetLeft
    y += element.offsetTop
    element = element.offsetParent
  }
  panel.style.transformOrigin = `${String(origin.x - x)}px ${String(origin.y - y)}px`
}

// Les premières lignes d'une longue liste (historique, téléchargements)
// arrivent l'un après l'autre, à l'ouverture du panneau ; les suivantes
// arrivent avec la 8e. En mouvements réduits, un fondu de toutes ensemble.
export function cascadeRows(rows: Iterable<HTMLElement>): void {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string): string => style.getPropertyValue(name).trim()
  const number = (name: string): number => parseFloat(value(name)) || 0
  const cascade = number('--cascade')
  const shift = number('--glisse-court')
  let index = 0
  for (const row of rows) {
    // Au-delà de la hauteur du panneau, rien ne se voit : inutile d'animer.
    if (index >= MAX_CASCADE * 2) break
    row.animate(
      [
        { opacity: 0, transform: `translateY(${String(shift)}px)` },
        { opacity: 1, transform: 'none' }
      ],
      {
        duration: number('--duree-court'),
        easing: value('--ease-pose'),
        delay: Math.min(index, MAX_CASCADE - 1) * cascade,
        fill: 'backwards'
      }
    )
    index += 1
  }
}

export function playExit(
  root: HTMLElement,
  isClosed: () => boolean,
  hide: () => void,
  clear?: () => void
): void {
  root.classList.add('is-closing')
  // Lire les animations applique la classe. Sans animation de sortie, la
  // liste est vide et la suite est immédiate ; une animation annulée (panneau
  // rouvert) compte comme finie.
  const exits = root
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
    .map((animation) => animation.finished)
  void Promise.allSettled(exits).then(() => {
    if (!isClosed()) return
    root.classList.remove('is-closing')
    clear?.()
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (isClosed()) hide()
      })
    })
  })
}

// Ouverture d'un panneau : la sortie en cours, s'il y en a une, s'arrête net.
export function cancelExit(root: HTMLElement): void {
  root.classList.remove('is-closing')
}
