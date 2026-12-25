// Notes (PLU-131) : ce qui bouge dans la page sans tenir dans une feuille de
// style. Durées et courbes sont celles de tokens.css.

import { STAR_PATH } from './sky'

const SVG_NS = 'http://www.w3.org/2000/svg'

export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

export const duration = (name: string): number => parseFloat(token(name))

export const pose = (): string => token('--ease-pose')

// Quelques étoiles s'échappent d'un élément. air : le calque au-dessus de la page.
export function puff(air: HTMLElement, from: Element, color: string, count: number): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const box = from.getBoundingClientRect()
  const x = box.left + box.width / 2 - 6
  const y = box.top + box.height / 2 - 6
  for (let i = 0; i < count; i += 1) {
    const star = document.createElementNS(SVG_NS, 'svg')
    star.setAttribute('viewBox', '-10 -10 20 20')
    star.setAttribute('class', 'notes-mote')
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', STAR_PATH)
    path.style.fill = i % 3 === 2 ? 'var(--color-joy)' : color
    star.append(path)
    air.append(star)
    const angle = -Math.PI / 2 + (i - (count - 1) / 2) * (4.6 / count) + (Math.random() - 0.5) * 0.4
    const far = 17 + Math.random() * 17
    const size = 0.45 + Math.random() * 0.6
    const turn = i % 2 === 0 ? -1 : 1
    const at = (part: number, drop: number, scale: number, degrees: number): string => {
      const left = x + Math.cos(angle) * far * part
      const top = y + Math.sin(angle) * far + drop
      return `translate(${String(left)}px, ${String(top)}px) scale(${String(scale)}) rotate(${String(degrees * turn)}deg)`
    }
    const flight = star.animate(
      [
        { transform: `translate(${String(x)}px, ${String(y)}px) scale(0)`, opacity: 1 },
        { transform: at(1, 0, size, 60), opacity: 1, offset: 0.45, easing: 'ease-in' },
        { transform: at(1.25, 13, 0, 120), opacity: 0.6 }
      ],
      {
        duration: duration('--duree-gerbe') * (0.9 + Math.random() * 0.35),
        easing: pose(),
        fill: 'both'
      }
    )
    flight.onfinish = () => {
      star.remove()
    }
  }
}
