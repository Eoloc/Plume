// Note rapide refermée (PLU-133) : la même carte en papier, qu'on plie en deux.
// Deux copies de ce qu'on voyait : la moitié du haut ne bouge pas, celle du bas
// se rabat dessus et montre son dos. Le texte, lui, est déjà parti : la vraie
// carte est vide et prête pour la note suivante.

function twin(card: HTMLElement): HTMLElement {
  const copy = card.cloneNode(true) as HTMLElement
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  copy.style.transform = ''
  copy.style.opacity = ''
  const scrolled = card.querySelector('[data-scroll]')?.scrollTop ?? 0
  const canvases = card.querySelectorAll('canvas')
  copy.querySelectorAll('canvas').forEach((canvas, index) => {
    const from = canvases[index]
    if (from && from.width > 0) canvas.getContext('2d')?.drawImage(from, 0, 0)
  })
  const fields = card.querySelectorAll('textarea')
  copy.querySelectorAll('textarea').forEach((field, index) => {
    field.value = fields[index]?.value ?? ''
  })
  // La place du défilement ne se copie qu'une fois la copie affichée.
  if (scrolled > 0) {
    requestAnimationFrame(() => {
      copy.querySelector('[data-scroll]')?.scrollTo(0, scrolled)
    })
  }
  return copy
}

export interface Fold {
  element: HTMLElement
  // De 0 (à plat) à 1 (pliée en deux).
  turn: (part: number) => void
}

export function createFold(card: HTMLElement): Fold {
  const part = (name: string, ...children: HTMLElement[]): HTMLElement => {
    const element = document.createElement('div')
    element.className = `quick-fold__${name}`
    element.append(...children)
    return element
  }
  const element = document.createElement('div')
  element.className = 'quick-fold'
  const bottom = part('bottom', part('face', twin(card)), part('back'))
  element.append(part('top', twin(card)), bottom)
  return {
    element,
    turn: (progress) => {
      bottom.style.transform = `rotateX(${String(180 * progress)}deg)`
    }
  }
}
