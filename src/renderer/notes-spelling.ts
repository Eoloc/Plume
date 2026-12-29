// Le correcteur du système dans une note (PLU-144). C'est Chromium qui le fait
// passer et qui souligne ; ici, de quoi le relancer quand l'éditeur a refait
// lui-même une ligne, ce que Chromium ne voit pas.
//
// Chromium vérifie la ligne où l'on tape, puis, après une seconde de calme, le
// reste du texte. Mais ce reste seulement si le texte a pris le clavier par un
// geste (clic, Tab), pas par un script : une page web ne doit pas pouvoir lire
// ainsi le dictionnaire de l'utilisateur. Or une note neuve a déjà le clavier
// dans son titre, et Entrée le donne au texte, par un script. Le main envoie
// alors une vraie touche Tab (src/main/spelling.ts) : partie d'un repère juste
// avant le champ, elle y revient aussitôt. Curseur et sélection n'ont pas bougé, et tout tient dans un
// seul événement : aucune lettre ne peut se glisser au milieu.

import type { SpellingApi } from '../shared/spelling'

// Windows met jusqu'à deux secondes à tenir compte d'un mot ajouté à son
// dictionnaire.
export const DICTIONARY_DELAY_MS = 2500
// Réponse du correcteur de Windows pour un titre : 10 à 20 ms.
const LEAVE_TITLE_MS = 50

// Oublie ce qui a été vérifié : tout le sera de nouveau au prochain mouvement
// du curseur. À appeler avant de replacer celui-ci. (Rendre le correcteur à un
// élément, même absent de la page, vide la mémoire de Chromium.)
export function forgetChecked(): void {
  const element = document.createElement('i')
  element.spellcheck = false
  element.spellcheck = true
}

// Vérifie de nouveau le texte où l'on écrit, sans rien y changer : le curseur
// part et revient avant que rien ne s'affiche. À un texte identique, Chromium
// redonnerait sa dernière réponse, d'avant le changement de langue ou de
// dictionnaire : un signe invisible va ou vient au début de la première ligne.
export function recheck(root: HTMLElement): void {
  const selection = document.getSelection()
  if (!selection?.anchorNode || !selection.focusNode || document.activeElement !== root) return
  const sign = root.querySelector('.note-recheck-sign')
  if (sign) sign.remove()
  else {
    const added = document.createElement('span')
    added.className = 'note-recheck-sign'
    added.contentEditable = 'false'
    added.setAttribute('aria-hidden', 'true')
    added.textContent = '\u200B'
    root.firstElementChild?.prepend(added)
  }
  forgetChecked()
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  selection.removeAllRanges()
  selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
}

// Un mot du titre vient de rejoindre le dictionnaire. Le titre n'est plus
// vérifié jusqu'à ce qu'on y écrive ou qu'on le quitte : au même texte, Chromium
// redonnerait sa réponse d'avant.
export function acceptTitleWord(title: HTMLTextAreaElement, word: string): void {
  if (!title.value.includes(word)) return
  title.spellcheck = false
  setTimeout(() => {
    const resume = (): void => {
      title.spellcheck = true
      title.removeEventListener('input', resume)
      title.removeEventListener('blur', resume)
    }
    if (document.activeElement !== title) {
      resume()
      return
    }
    title.addEventListener('input', resume)
    title.addEventListener('blur', resume)
  }, DICTIONARY_DELAY_MS)
}

// Le repère de chaque champ, juste avant lui.
const marks = new Map<Element, HTMLElement>()
let isLeaving = false

function onConfirmKey(event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.location !== KeyboardEvent.DOM_KEY_LOCATION_NUMPAD) return
  event.stopImmediatePropagation()
  const field = document.activeElement
  const mark = field && marks.get(field)
  // Le clavier est parti ailleurs entre-temps : il y reste.
  if (!mark) {
    event.preventDefault()
    return
  }
  isLeaving = true
  mark.focus({ preventScroll: true })
  isLeaving = false
}

// Renvoie de quoi donner le clavier à ce champ, comme par un geste.
export function setupFocus(
  field: HTMLElement,
  { confirmFocus }: Pick<SpellingApi, 'confirmFocus'>
): () => void {
  if (marks.size === 0) window.addEventListener('keydown', onConfirmKey, true)
  const mark = document.createElement('span')
  mark.className = 'note-focus-mark'
  mark.tabIndex = -1
  field.before(mark)
  marks.set(field, mark)
  // Il revient aussitôt : pour la page, il n'est pas parti.
  field.addEventListener('blur', (event) => {
    if (isLeaving) event.stopImmediatePropagation()
  })
  return () => {
    field.focus()
    confirmFocus()
  }
}

// Du titre au texte, avec Entrée. Chromium ne vérifie pas le mot qui touche le
// curseur, puis plus rien dans un champ quitté : la dernière faute du titre
// n'aurait jamais été soulignée. Le curseur s'écarte donc du mot le temps d'une
// vérification avant de partir ; une touche tapée entre-temps n'attend pas, et
// va dans le texte.
export function leaveTitle(title: HTMLTextAreaElement, focusText: () => void): void {
  const { selectionStart, selectionEnd } = title
  forgetChecked()
  title.setSelectionRange(0, 0)
  const leave = (): void => {
    clearTimeout(waiting)
    window.removeEventListener('keydown', leave, true)
    title.removeEventListener('blur', leave)
    title.removeEventListener('beforeinput', follow)
    title.setSelectionRange(selectionStart, selectionEnd)
    if (document.activeElement === title) focusText()
  }
  // Du texte arrivé sans touche (panneau des emojis, dictée).
  const follow = (event: InputEvent): void => {
    if (event.isComposing) return
    event.preventDefault()
    leave()
    // execCommand reste la seule façon de taper dans l'éditeur à sa place.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    if (event.data !== null) document.execCommand('insertText', false, event.data)
  }
  const waiting = setTimeout(leave, LEAVE_TITLE_MS)
  window.addEventListener('keydown', leave, true)
  title.addEventListener('blur', leave)
  title.addEventListener('beforeinput', follow)
}
