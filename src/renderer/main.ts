// Point d'entrée de l'interface (renderer).
// La barre d'onglets et la palette de commandes viendront se monter dans #app.

import { setupTitlebar } from './titlebar'

const titlebar = document.querySelector<HTMLElement>('#titlebar')
if (!titlebar) throw new Error('Élément #titlebar introuvable')
setupTitlebar(titlebar)

const root = document.querySelector<HTMLDivElement>('#app')
if (!root) throw new Error('Élément #app introuvable')
