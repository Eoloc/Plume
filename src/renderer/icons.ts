// Icônes de Plume posées en TypeScript (PLU-99). Les SVG sont dans
// src/renderer/icons et dessinés par styles/icons.css, que la page doit
// charger : voir le commentaire en tête de cette feuille.

// Une icône par fichier de src/renderer/icons, dans l'ordre alphabétique
// (npm test vérifie que la liste, les fichiers et icons.css concordent).
export const ICON_NAMES = [
  'add',
  'alert',
  'archive',
  'arrow-clockwise',
  'arrow-counterclockwise',
  'arrow-download',
  'arrow-import',
  'arrow-left',
  'arrow-repeat-1',
  'arrow-repeat-all',
  'arrow-right',
  'arrow-shuffle',
  'arrow-sort',
  'arrow-swap',
  'arrow-sync',
  'arrow-undo',
  'arrow-upload',
  'braces',
  'call-end',
  'chat',
  'checkmark',
  'chevron-down',
  'chevron-left',
  'chevron-right',
  'chevron-up',
  'circle',
  'circle-filled',
  'clipboard-paste',
  'clock',
  'color',
  'copy',
  'cursor-click',
  'delete',
  'dismiss',
  'document',
  'document-arrow-right',
  'document-pdf',
  'edit',
  'eraser',
  'eye',
  'eye-off',
  'folder',
  'folder-add',
  'folder-open',
  'globe',
  'grid',
  'history',
  'image',
  'info',
  'key',
  'keyboard',
  'laptop',
  'link',
  'location',
  'lock-closed',
  'lock-open',
  'mail',
  'mail-arrow-double-back',
  'mail-arrow-forward',
  'mail-arrow-up',
  'mail-read',
  'mic',
  'more-horizontal',
  'music-note-2',
  'next',
  'note',
  'note-detach',
  'open',
  'paint-brush',
  'panel-left',
  'pause',
  'people',
  'person',
  'person-add',
  'person-prohibited',
  'pin',
  'pin-filled',
  'play',
  'previous',
  'print',
  'puzzle-piece',
  'rename',
  'save-edit',
  'search',
  'settings',
  'shield',
  'shopping-bag',
  'skip-back-10',
  'skip-forward-30',
  'sparkle',
  'speaker-1',
  'speaker-2',
  'speaker-mute',
  'split-vertical',
  'square',
  'square-multiple',
  'star',
  'star-line-horizontal-3',
  'subtract',
  'text-bullet-list-ltr',
  'timer',
  'video',
  'warning',
  'weather-moon',
  'weather-sunny',
  'wifi-1',
  'window-console',
  'wrench-screwdriver',
  'zoom-fit',
  'zoom-in',
  'zoom-out'
] as const

export type IconName = (typeof ICON_NAMES)[number]

// <span class="icon" data-icon="…">, à poser dans un élément dont la
// font-size donne la taille de l'icône.
export function createIcon(name: IconName): HTMLSpanElement {
  const icon = document.createElement('span')
  icon.className = 'icon'
  icon.dataset.icon = name
  icon.setAttribute('aria-hidden', 'true')
  return icon
}

// Remplace le contenu de l'élément par l'icône, sauf si c'est déjà elle :
// les listes redessinées à chaque mise à jour ne recréent rien pour rien.
export function setIcon(element: HTMLElement, name: IconName): void {
  const current = element.firstElementChild
  if (
    element.childNodes.length === 1 &&
    current instanceof HTMLElement &&
    current.dataset.icon === name
  ) {
    return
  }
  element.replaceChildren(createIcon(name))
}
