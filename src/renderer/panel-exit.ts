// Sortie d'un panneau de l'interface (paramètres, historique, favoris,
// téléchargements, bloqueur, extensions, dossier, comptes enregistrés) : ce
// qui part s'envole (docs/DA.md). La classe is-closing lance l'animation de
// sortie, décrite dans la feuille de style du panneau ; une fois finie, le
// panneau est effacé (clear), puis le main est prévenu (hide) après deux
// images, pour que la vue masquée ne garde pas d'image du panneau.
//
// Rouvert pendant la sortie (isClosed faux), le panneau reprend sa place
// aussitôt : son ouverture appelle cancelExit et relance l'entrée, et le main
// n'est pas prévenu. Aucune action n'attend donc la fin de la sortie.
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
