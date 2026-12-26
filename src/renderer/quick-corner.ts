// Coin de papier de la note rapide (PLU-133) : point d'entrée de
// quick-corner.html. Il se lève et se repose quand le main le demande, et
// prévient une fois reposé : sa vue quitte alors la page.

const corner = document.querySelector<HTMLElement>('.corner')
if (!corner) throw new Error('Coin de papier introuvable')
const { quickCorner } = window.plume

let isRaised = false

quickCorner.onRequest((next) => {
  isRaised = next
  // L'état baissé est d'abord dessiné : la première fois aussi, il se lève.
  corner.getBoundingClientRect()
  corner.classList.toggle('is-raised', isRaised)
  if (isRaised) return
  void Promise.allSettled(corner.getAnimations().map(({ finished }) => finished)).then(() => {
    if (!isRaised) quickCorner.hidden()
  })
})
