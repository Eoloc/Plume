// Coins des pages web (--content-radius) : arrondis, sauf en plein écran avec
// la barre masquée, où les pages touchent les bords de l'écran (PLU-126). Le
// main arrondit les pages elles-mêmes ; le cadre et les voiles qui dessinent
// une carte à leur place suivent ici (attribut lu par tokens.css).

import type { FrameState } from '../shared/ipc'

export function followPageCorners(): void {
  const { frame } = window.plume
  const apply = ({ isEdgeToEdge }: FrameState): void => {
    document.documentElement.toggleAttribute('data-edge-to-edge', isEdgeToEdge)
  }
  frame.onStateChange(apply)
  void frame.getState().then(apply)
}
