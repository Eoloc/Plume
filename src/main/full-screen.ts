// Plein écran d'une fenêtre (PLU-126) : celui de la fenêtre (F11, bouton vert
// de macOS) et celui qu'une page demande (bouton plein écran d'une vidéo).
//
// Quand une page passe en plein écran, Electron agrandit la fenêtre à tout
// l'écran, mais ne touche pas à la place de la page dans la fenêtre : c'est
// la barre (src/main/bar.ts) qui retire alors la marge, si elle est masquée.
// Ce module retient quelles pages sont en plein écran et prévient à chaque
// changement.
//
// Ordre des événements, à l'entrée comme à la sortie : « resize » de la
// fenêtre, puis son enter- ou leave-full-screen, puis celui de la page. Avec
// F11 déjà actif, seule la page prévient ; F11 pendant une vidéo, seule la
// fenêtre (la page se croit encore en plein écran).

import type { BrowserWindow } from 'electron'

export class FullScreen {
  private readonly window: BrowserWindow
  private readonly onChange: () => void
  private readonly pages = new Set<Electron.WebContents>()
  // Page dont le plein écran a entraîné celui de la fenêtre, null si la
  // fenêtre y était déjà (F11) ou n'y est pas.
  private opener: Electron.WebContents | null = null
  // La fenêtre vient d'entrer en plein écran, dans ce même tour de boucle.
  private hasJustEntered = false

  constructor(window: BrowserWindow, onChange: () => void) {
    this.window = window
    this.onChange = onChange
    window.on('enter-full-screen', () => {
      this.hasJustEntered = true
      setImmediate(() => {
        this.hasJustEntered = false
      })
      onChange()
    })
    window.on('leave-full-screen', () => {
      this.opener = null
      onChange()
    })
  }

  // Vrai si un élément de la page (une vidéo) est en plein écran.
  has(page: Electron.WebContents): boolean {
    return this.pages.has(page)
  }

  // La page quitte la fenêtre (PLU-137), sortie d'abord de son plein écran.
  forget(page: Electron.WebContents): void {
    if (this.opener === page) this.opener = null
    if (this.pages.delete(page)) this.onChange()
  }

  private enter(page: Electron.WebContents): void {
    this.pages.add(page)
    if (this.hasJustEntered || !this.window.isFullScreen()) this.opener = page
    this.onChange()
  }

  // À appeler une fois pour chaque page web, à sa création. current : le plein
  // écran de la fenêtre où elle est en ce moment.
  static watch(page: Electron.WebContents, current: () => FullScreen): void {
    const leave = (): void => {
      current().forget(page)
    }
    page.on('enter-html-full-screen', () => {
      current().enter(page)
    })
    page.on('leave-html-full-screen', leave)
    // Nouvelle page ou plantage : plus rien n'y est en plein écran.
    page.on('did-navigate', leave)
    page.on('render-process-gone', leave)
    page.once('destroyed', () => {
      // Onglet fermé pendant sa vidéo : Electron laisserait la fenêtre en
      // plein écran. Elle en sort, sauf si elle y était avant la vidéo (F11).
      const { opener, window } = current()
      leave()
      if (opener !== page) return
      setImmediate(() => {
        if (!window.isDestroyed() && window.isFullScreen()) window.setFullScreen(false)
      })
    })
  }
}
