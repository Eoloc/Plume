// Une page de Plume (paramètres, historique, favoris, téléchargements) est
// ouverte à la place de la page web, la barre à côté (PLU-128) : un clic dans
// la barre mène ailleurs et la ferme, en plus de ce que fait le bouton. Le
// main la ferme aussi de lui-même au changement d'onglet ou d'espace
// (clavier, glissement à deux doigts) et au choix d'une entrée d'un menu.
//
// La fermeture part avant la commande du bouton : un clic sur l'indicateur de
// téléchargements ferme ainsi leur page au lieu de la rouvrir, et un bouton
// qui ouvre une page de Plume (autorisations du site) garde le dernier mot.

import type { FrameState } from '../shared/ipc'

// Ce qui ne mène nulle part : contrôles de la fenêtre, bord de la barre qu'on
// tire, mini-lecteur et sa pilule (aléatoire, répétition)… sauf le titre d'une
// piste, qui mène à son onglet.
const STAYS_SELECTOR = '.window-controls, .bar__resize, .media-player, .media-modes'
const LEADS_AWAY_SELECTOR = '.media-player__info'

// Au-delà de cette distance (px) entre l'appui et le relâchement, ce n'est
// plus un clic : un onglet ou un favori a été glissé.
const CLICK_SLACK = 4

export function setupPageCover(): void {
  const { frame } = window.plume
  const root = document.documentElement
  let isCovered = false
  let pressed = { x: 0, y: 0 }

  const apply = (state: FrameState): void => {
    isCovered = state.isPageCovered
    // Les zones libres de la barre déplacent la fenêtre, et Windows garde ces
    // clics pour lui : pendant ce temps, elles les laissent à la barre (bar.css).
    root.toggleAttribute('data-page-covered', isCovered)
  }

  document.addEventListener(
    'pointerdown',
    ({ clientX, clientY }) => {
      pressed = { x: clientX, y: clientY }
    },
    true
  )

  // En phase de capture : avant le gestionnaire du bouton.
  const onClick = (event: MouseEvent): void => {
    if (!isCovered || !(event.target instanceof Element)) return
    if (event.target.closest(STAYS_SELECTOR) && !event.target.closest(LEADS_AWAY_SELECTOR)) return
    // Un clic au clavier (Entrée sur un bouton) n'a pas de position.
    const isPointer = event.detail > 0
    const distance = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y)
    if (isPointer && distance >= CLICK_SLACK) return
    frame.uncover()
  }
  document.addEventListener('click', onClick, true)
  // Clic du milieu (fermer un onglet, ouvrir un favori) ; pas le clic droit,
  // qui n'ouvre qu'un menu.
  document.addEventListener(
    'auxclick',
    (event) => {
      if (event.button === 1) onClick(event)
    },
    true
  )

  // Échap ferme la page même quand la barre a le clavier (volume réglé,
  // fenêtre agrandie), sauf s'il a déjà servi : glissement abandonné.
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isCovered && !event.defaultPrevented) frame.uncover()
  })

  frame.onStateChange(apply)
  void frame.getState().then(apply)
}
