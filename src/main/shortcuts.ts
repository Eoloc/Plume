// Raccourcis clavier des onglets. Le main les intercepte avant qu'ils
// n'atteignent la page ou l'interface : ils fonctionnent donc quel que soit
// l'endroit qui a le focus (page web, barre d'adresse…).

import type { Input } from 'electron'

export type TabShortcut = 'new-tab' | 'close-tab' | 'next-tab' | 'previous-tab'

// Renvoie le raccourci correspondant à la touche pressée, ou null.
// On compare le caractère produit et non la touche physique : Ctrl+W reste
// Ctrl+W sur un clavier AZERTY. AltGr (Ctrl+Alt sous Windows) est ignoré.
export function matchTabShortcut(input: Input): TabShortcut | null {
  if (input.type !== 'keyDown' || !input.control || input.alt || input.meta) return null
  const key = input.key.toLowerCase()

  if (key === 'tab') return input.shift ? 'previous-tab' : 'next-tab'
  if (input.shift) return null
  if (key === 't') return 'new-tab'
  if (key === 'w') return 'close-tab'
  return null
}

// Raccourcis qui se répètent quand on maintient la touche : Ctrl+Tab fait
// défiler les onglets, mais Ctrl+T ou Ctrl+W maintenu n'agit qu'une fois.
export function isRepeatable(shortcut: TabShortcut): boolean {
  return shortcut === 'next-tab' || shortcut === 'previous-tab'
}
