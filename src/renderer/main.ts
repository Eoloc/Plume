// Point d'entrée de l'interface (renderer).
// La palette de commandes viendra se monter dans #app.

import { setupNavigation } from './navigation'
import { setupTabBar } from './tab-bar'
import { setupTitlebar } from './titlebar'

const titlebar = document.querySelector<HTMLElement>('#titlebar')
if (!titlebar) throw new Error('Élément #titlebar introuvable')
setupTitlebar(titlebar)

const navigation = document.querySelector<HTMLElement>('#navigation')
if (!navigation) throw new Error('Élément #navigation introuvable')
setupNavigation(navigation)

const sidebar = document.querySelector<HTMLElement>('#sidebar')
if (!sidebar) throw new Error('Élément #sidebar introuvable')
setupTabBar(sidebar)

const root = document.querySelector<HTMLDivElement>('#app')
if (!root) throw new Error('Élément #app introuvable')
