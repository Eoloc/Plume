// Point d'entrée de l'interface (renderer).
// La barre d'onglets et la palette de commandes viendront se monter dans #app.

const root = document.querySelector<HTMLDivElement>('#app')
if (!root) throw new Error('Élément #app introuvable')
