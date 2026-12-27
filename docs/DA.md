# Direction artistique de Plume : « Légère comme une plume »

Ce guide s'applique à **toute nouvelle interface** de Plume et à toute animation, qu'elle soit
dessinée en CSS (renderer) ou image par image (main). Il complète les principes de `CLAUDE.md` :
la fluidité passe avant les fonctionnalités, et rien n'est écrit en dur.

Validée par Alexandre le 11/12/2026 (PLU-81). Les jetons vivent dans
`src/renderer/styles/tokens.css` ; leurs équivalents côté main dans `src/shared/motion.ts`.
`src/shared/motion.test.ts` vérifie que les deux restent égaux et qu'aucune feuille de style
n'écrit une durée ou une courbe en dur.

## Le mouvement : ça flotte, puis ça se pose

### Les 5 règles

1. **Tout naît de ce qui l'a déclenché et y retourne.** Une icône, un bouton, un onglet, un lien :
   l'élément qui apparaît part de là (`transform-origin`, ou position de départ calculée depuis
   l'élément déclencheur) et y revient en partant. Un panneau accroché à un coin de la page part de
   ce coin ; un panneau ouvert au clavier, du centre ou du bord de la barre.
2. **Ce qui arrive se pose, ce qui part s'envole.** Chaque apparition a sa disparition. Une sortie
   dure environ les **deux tiers** de l'entrée (`--duree-*-sortie`).
3. **Seulement `transform` et `opacity`** (plus `clip-path` si besoin ; quelques scènes dans un
   canvas font exception : le cercle de couleurs, l'accueil du matin, les petits bonheurs, l'écran
   d'accueil et les pages d'erreur). Jamais `width`, `height`, `top`… animés sur des listes
   longues : 60 images/s même avec 40 onglets. Exception tolérée : la hauteur d'une ligne qui se
   replie, si c'est fluide.
4. **Jamais d'attente.** Une animation ne bloque aucun clic ni raccourci ; une action pendant une
   animation la remplace proprement (un panneau rouvert pendant sa sortie reprend sa place
   aussitôt). L'état du main reste la référence.
5. **« Réduire les animations »** (`prefers-reduced-motion: reduce`, réglage Windows « Effets
   d'animation ») : plus aucun déplacement ni changement d'échelle, seulement des fondus de
   100 ms.

### Les jetons

| Jeton                                 | Valeur                           | Pour                                                                                                                                           |
| ------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--ease-pose`                         | `cubic-bezier(0.22, 1, 0.36, 1)` | Arrivées : départ vif, arrivée tout en douceur. Courbe par défaut des changements d'état.                                                      |
| `--ease-envol`                        | `cubic-bezier(0.4, 0, 1, 1)`     | Sorties : départ lent, puis ça file.                                                                                                           |
| `--ease-ressort`                      | `linear(0, 0.2 7%, …, 1)`        | Petits éléments (pastilles, icônes, interrupteurs, trait de l'onglet actif) : dépasse d'environ 4 % puis revient. Jamais sur un grand panneau. |
| `--ease-continu`                      | `linear`                         | Mouvements continus : barre « en cours ».                                                                                                      |
| `--duree-instant`                     | 90 ms                            | Survol, appui, changement de couleur.                                                                                                          |
| `--duree-court`                       | 160 ms                           | Menus, pastilles, chevrons, interrupteurs, éléments qui s'écartent pendant un glisser-déposer.                                                 |
| `--duree-moyen`                       | 260 ms                           | Palette, panneaux, onglets, barre masquée qui ressort (main).                                                                                  |
| `--duree-long`                        | 420 ms                           | Panneau d'une application (Plume Mail, Notes, Tâches), changement d'espace ou de profil, vue partagée.                                         |
| `--duree-court-sortie`                | 110 ms                           | Sortie d'un élément entré en `--duree-court`.                                                                                                  |
| `--duree-moyen-sortie`                | 170 ms                           | Sortie d'un élément entré en `--duree-moyen`.                                                                                                  |
| `--duree-long-sortie`                 | 280 ms                           | Sortie d'un élément entré en `--duree-long`.                                                                                                   |
| `--cascade`                           | 18 ms                            | Décalage entre deux éléments d'une liste qui arrivent l'un après l'autre : 8 éléments au plus, les suivants arrivent avec le 8e.               |
| `--glisse-court` / `-moyen` / `-long` | 4 / 8 / 16 px                    | Distance parcourue par un élément qui arrive ou repart en glissant.                                                                            |

Durées propres à un élément : `--duree-balancement` (un balancement de la plume de chargement,
sur la courbe `--ease-balancement`),
`--duree-defilement` (barre « en cours sans taille connue »), `--duree-surbrillance` (message
d'origine d'un transfert dans Plume Mail), `--duree-joie` (pastille du bouton Apps en rose aube à
l'arrivée d'un mail, yeux rieurs du cercle de couleurs), `--duree-etoile` (étoile du cercle de couleurs), `--duree-chute-plume` (plume d'une boîte de réception vide) et
`--duree-facteur` (un tour de la plume factrice de Plume Mail), `--duree-notes-trait` et
`--duree-notes-chute` (Notes : trait d'une citation, note avalée par un dossier), `--duree-bulle`,
`--ease-bulle` et `--cascade-apps` (bulle du bouton Apps), `--duree-ecriture` et
`--duree-plume-symbole` (symbole de Notes). Celles du ciel (`--duree-nuage`,
`--duree-comete`, `--duree-souffle`, `--duree-remplissage`…) et de l'accueil du matin
(`--duree-accueil*`) sont rangées ensemble dans `tokens.css`.

Côté main : `DUREE_*`, `CASCADE`, `easePose()` et `easeEnvol()` dans `src/shared/motion.ts`
(exemple : `src/main/bar.ts`). Côté script du renderer, lire le jeton plutôt que recopier sa
valeur : `getComputedStyle(document.documentElement).getPropertyValue('--duree-moyen')`
(exemples : `favorites.ts`, `tab-drag.ts`). Pour un élément qui arrive, part ou change de
place depuis un script, l'API Web Animations (`element.animate`) : modèle à suivre dans
`src/renderer/tab-motion.ts` (FLIP, fond qui glisse, entrée depuis le déclencheur, cascade).

### Quelle courbe, quelle durée ?

- Un élément **apparaît** : `--ease-pose`, durée selon sa taille (pastille `--duree-court`,
  panneau `--duree-moyen`, écran entier `--duree-long`). Petit élément qui « éclot » :
  `--ease-ressort`.
- Un élément **disparaît** : `--ease-envol`, la durée de sortie correspondante, `forwards`.
- Un élément **change d'état** (survol, couleur, sélection) : `--duree-instant` et `--ease-pose`.
- Un élément **change de place** (réordonnancement, FLIP) : `--ease-pose`, `--duree-court`
  pendant un geste, `--duree-moyen` sinon.
- Un élément **en boucle** : `--ease-continu`.

### Écrire une animation

- Les images clés utilisent des jetons d'amplitude, jamais des espacements :
  `translateY(var(--glisse-moyen))`, `scale(var(--palette-enter-scale))`. Une taille de départ ou
  un décalage propre à un composant se range dans `tokens.css` sous le nom `--<composant>-enter-scale`
  ou `--<composant>-enter-offset`, **et** se neutralise (1 ou 0px) dans le bloc
  `prefers-reduced-motion` en bas de `tokens.css`.
- Ainsi, en mouvements réduits, les entrées et sorties deviennent d'elles-mêmes des fondus de
  100 ms : ne pas les couper avec `animation: none`. Seules les **transitions** de `transform` qui
  déplacent un élément d'un état à l'autre (interrupteur, chevron, glisser-déposer, onglets qui
  s'écartent) se coupent dans un bloc `@media (prefers-reduced-motion: reduce)` de la feuille du
  composant ; les boucles (plume de chargement) aussi.
- Un panneau de l'interface (vue `WebContentsView` posée au-dessus des pages) a une entrée sur
  `.is-open` et une sortie sur `.is-closing` ; `src/renderer/panel-exit.ts` (`playExit`,
  `cancelExit`) attend la fin de la sortie avant de prévenir le main, qui masque la vue.
- Un panneau sort de son déclencheur (PLU-84) : le main lui donne un point `origin` (le bouton
  cliqué dans la barre, que la barre signale juste avant la commande, `src/renderer/bar-anchors.ts` ;
  sinon le bord de la barre tourné vers la page, `barEdgeOrigin` dans
  `src/shared/motion-origin.ts`), et `setOrigin` (`panel-exit.ts`) en fait l'origine de ses
  transformations : `scale(var(--panel-enter-scale))` à l'entrée comme à la sortie l'en fait venir
  et l'y renvoie. Une longue liste ouverte avec le panneau : `cascadeRows` (8 lignes au plus).
  Pendant la sortie (170 ms au plus), la vue transparente couvre encore la fenêtre : un clic sur
  la page à ce moment-là est perdu. C'est la seule attente tolérée ; elle reste plus courte qu'un
  double-clic.

### Les vues natives : la technique du voile

Les pages web sont des `WebContentsView` natives : le CSS ne peut ni les déplacer ni les estomper,
et les redimensionner image par image (`setBounds`) est coûteux. Pour animer une page :

1. poser une vue d'interface **transparente** (le voile) par-dessus ;
2. y animer une **carte** (une capture de la page, ou une carte vide aux mêmes coins arrondis) de sa
   position de départ à sa position d'arrivée, en `transform` ;
3. une fois la carte en place, poser la vraie vue exactement dessous, puis effacer le voile.

Modèles à suivre : l'aperçu d'un lien (`src/main/preview.ts`, `src/renderer/preview.ts` : la
carte sort du point du clic, y retourne avec la capture de la page, ou s'étend jusqu'à la zone des
pages pour devenir un onglet) et la vue partagée (`src/main/page-motion.ts`,
`src/shared/page-motion.ts`, `src/renderer/page-motion.ts` : les pages sont capturées, leurs
captures vont de l'ancienne place à la nouvelle pendant que les vraies pages y attendent cachées ;
une autre action pendant l'animation la termine d'un coup). Une page capturée l'est par
`src/main/page-capture.ts`, qui n'attend jamais plus de 250 ms. Seule
exception : la barre masquée qui ressort, déplacée image par image par le main (`src/main/bar.ts`),
parce que seule la page affichée est redimensionnée pendant l'animation.

## La couleur

- **Accent** (`--color-accent`), tiré de l'icône (`build/icon.svg`) : lavande **#B9A8FF** en thème
  sombre, violet **#6B52D1** en thème clair. Texte posé sur l'accent : `--color-on-accent`
  (contraste 8,2:1 en sombre, 5,6:1 en clair). Texte écrit avec l'accent : au moins 4,5:1 sur son
  fond, à vérifier pour chaque nouveau fond. `--color-accent-strong` : survol d'un bouton
  principal.
- **Accent doux** (`--color-accent-soft`, l'accent à 16 %) : fonds teintés.
- **Joie** (`--color-joy`, rose aube **#F0B7D6**) : rare, réservé aux petits moments de joie (une
  boîte de réception vide, une action réussie). Jamais pour un état permanent. Texte posé dessus :
  `--color-on-joy`.
- L'accent est posé sur : l'anneau de focus (`--color-focus-ring`), le fond léger et le trait de
  l'onglet actif (`--color-tab-active`, `.tab__highlight`), les boutons principaux
  (`--color-button-primary-*`), les interrupteurs actifs (`--color-switch-on`) et les barres de
  progression (`--color-progress`). Ailleurs, rester neutre : l'accent signale, il ne décore pas.
  Seule exception : le ciel des écrans de Plume (« Le ciel », plus bas), aux couleurs de l'icône.
- La **couleur d'un espace** reste prioritaire là où elle s'applique déjà (cadre de la fenêtre,
  pastilles, nom du profil).

## La matière et la typographie (PLU-86)

- **Mica** : sous Windows 11 (22H2 et plus), le fond de la fenêtre est Mica
  (`src/main/window-material.ts`) ; le cadre y pose la teinte de l'espace à
  `--opacity-frame-mica`. Ailleurs (Windows 10, macOS, Linux), la teinte pleine.
- **Thème sombre teinté** : les gris du thème sombre sont légèrement teintés de la nuit violette
  de l'icône (#201A33 très dilué), jamais neutres. Une nouvelle couleur sombre suit la même
  règle.
- **Instrument Serif** (`--font-family-display`, `styles/fonts.css`) : seulement les grands
  titres (écran d'accueil, boîte de réception vide, titre des Paramètres et nom de la section en
  cours sous leur plume, « À propos de Plume », pages d'erreur, salutation de l'accueil du matin),
  toujours en graisse normale. Tout le reste en Segoe UI Variable
  (`--font-family`).
- **Icônes** (PLU-99) : Fluent UI System Icons, au trait fin (style « regular », grille de 16),
  de la couleur du texte ; une icône pleine seulement pour un état (punaise d'une extension
  épinglée, pastille de couleur). Tailles : jetons `--icon-size*` (`styles/icons.css`).

## Le cercle de couleurs (PLU-118)

Seul endroit de Plume où des éléments ont des yeux : les pastilles du cercle de couleurs
(`src/renderer/color-wheel-scene.ts`), à la demande d'Alexandre. Deux yeux, ni bouche ni bras. Ils
suivent la pastille qu'on déplace, clignent chacun à leur rythme (3 à 7 s), s'écarquillent quand
elle passe tout près, et rient (^ ^) quand elle s'aimante à une couleur prête. Les ressorts et les
étoiles sont dessinés dans un canvas, à chaque image, sans toucher à la mise en page ; la boucle ne
tourne que cercle ouvert. En mouvements réduits, tout est fixe, sans étoiles. Ne pas reprendre ces
yeux ailleurs.

Ce panneau n'a pas de voile : il fausserait la couleur du cadre, qui change en direct derrière.

## La plume : les petits détails

La plume de l'icône (`build/icon.svg`) est la signature de Plume. Elle est dessinée dans
l'interface par `src/renderer/feather.ts` (styles `styles/feather.css`), et n'apparaît qu'à
quelques endroits, discrets et rares :

- **chargement d'une page** (onglets, aperçu d'un lien) : elle se balance de ±9°
  (`--feather-sway-angle`), immobile en mouvements réduits ;
- **écran d'accueil** (aucune page affichée) : elle s'enfonce dans son nuage, au milieu du ciel
  (PLU-125), au-dessus de la salutation (« Bonjour. », « Bon après-midi. », « Bonsoir. »,
  « Encore debout ? », suivie du prénom réglé dans Paramètres > Général) et du raccourci de la
  palette ; rien d'autre. Une brise la fait frémir de temps en temps ;
- **pages d'erreur** (PLU-125) : petite, au-dessus du titre, elle joue ce qui est arrivé à la page.
  Jamais sur une alerte de sécurité ;
- **boîte de réception vide** de Plume Mail : elle tombe au-dessus de « Plus rien. Respire. » ;
- **attente de Plume Mail** : la plume factrice (PLU-88, `src/renderer/mail-loader.ts`,
  `styles/mail-loader.css`) écrit le mail qui arrive. Au premier chargement de la liste, une
  petite feuille se pose, la plume y écrit trois lignes ondulées (dévoilées sous sa pointe par
  `clip-path`) puis s'envole ; la feuille se plie en enveloppe (cachet en cœur rose aube), qui
  file dans une boîte aux lettres qui rebondit (`--ease-ressort`) : un tour en
  `--duree-facteur`, sous la phrase « Je vais chercher tes mails… », puis « Le facteur
  arrive… », puis « Presque là… » (une à la fois, tous les deux tours). En bas de la liste, à
  l'ouverture d'une conversation, pour ses messages plus anciens et dans « Ajouter un compte » :
  la version d'une ligne, la plume qui écrit une ligne ondulée à côté d'un texte court. Jamais
  pour un chargement de moins de 250 ms ; une fois visible, au moins 600 ms, puis elle s'efface
  en fondu pendant que le contenu arrive (`mail-loader-timer.ts`). En mouvements réduits, rien
  ne bouge (la feuille déjà écrite, la plume posée), seuls la scène et le texte apparaissent en
  fondu. Plus aucun « Chargement… » seul dans Plume Mail, ni cercle qui tourne, ni « … » qui
  clignote ;
- **« À propos de Plume »** : sur son carré nuit violette, à côté du compteur du bloqueur
  (« Plume t'a évité 1 284 pubs ce mois-ci. »).

- **paramètres** (PLU-122) : à gauche du panneau, en traits fins, elle se colore avec le
  défilement, de la pointe rose à la hampe violette, et sert de sommaire (une bande par section).
  Un petit duvet flotte au bord de la couleur ; quelques brins s'envolent à chaque section. Ni
  étoile, ni point, ni compteur ;
- **accueil du matin** (PLU-123) : une fois par jour, elle tombe en se balançant, sème quelques
  étoiles et se pose sur un nuage, puis s'envole. L'écran d'accueil, s'il est dessous, montre
  alors la sienne déjà posée : jamais deux chutes de suite ;
- **petits bonheurs** (PLU-124) : à la taille d'une icône, elle se couche dans l'indicateur quand un
  fichier est arrivé, et mue une fois par version.

Avant d'en ajouter une, se demander si elle reste rare : la plume surprend parce qu'on la voit
peu.

## Le ciel (PLU-122)

Le décor des écrans de Plume : nuages, étoiles fines, lune, soleil, comètes, souffles de vent,
duvets. Tout est dessiné par `src/renderer/sky.ts` (styles `styles/sky.css`), sans image ; chaque
écran règle la place et la taille des dessins dans sa propre feuille (modèle :
`src/renderer/settings-sky.ts`, `styles/settings-sky.css`).

- **Seulement sur les écrans de Plume** : paramètres, première ouverture du jour, petits
  bonheurs, écran d'accueil, pages d'erreur (version douce pour les alertes de sécurité), Notes
  (PLU-131), Tâches (PLU-135) et symboles des applications (PLU-132).
  **Jamais sur une page web au repos**, ni dans la barre en permanence. Toujours autour de ce
  qu'on lit, jamais derrière un texte.
- **Des formes rondes et moelleuses**, aux couleurs de l'icône : nuit violette et lune en thème
  sombre, aube lavande et rose et soleil pêche en thème clair. **Aucun visage**, sur aucun objet.
- **Le vent se voit surtout à ce qu'il bouge** : les nuages gigotent (chaque bosse à son rythme),
  la plume et les nuages penchent dans le sens du défilement. S'y ajoutent quelques traits
  courts, qui disparaissent en moins de 3 s ; le vent ne remplit jamais l'écran.
- **Pas d'aile ni de plumes géantes en arrière-plan** : essayé en maquette, refusé par Alexandre.
- **Dans la carte de la page, jamais sur la barre** (PLU-128) : les paramètres, l'historique, les
  favoris et les téléchargements prennent la place de la page, avec ses coins arrondis. La barre
  reste nette et utilisable à côté ; on quitte la page en cliquant un onglet, comme dans un
  navigateur. Le ciel des paramètres s'arrête au bord de cette carte.
- **La carte change de taille avec la barre** (Ctrl+S) : le décor est dessiné à la taille de la
  fenêtre, centré sur le panneau et rogné par la carte, et il se fige le temps de l'animation
  (`.is-resizing`). Redessiner les nuages à chaque image la ferait saccader sur un grand écran.
- **Rien ne tourne quand l'écran est fermé** : le décor n'est alors plus affiché
  (`display: none`), ce qui arrête ses boucles CSS. En mouvements réduits, tout est fixe, sans
  souffle, comète, duvet qui tombe ni gerbe d'étoiles.

### L'accueil du matin (PLU-123)

À la première ouverture du jour (il commence à 5 h), un ciel couvre toute la fenêtre
(`src/renderer/day-opening.ts` et `day-opening-*.ts` ; la vue : `src/main/day-opening.ts`). Maquette
validée par Alexandre le 23/12/2026 : ses temps, ses ressorts et ses courbes sont voulus, ne pas
les « simplifier ».

| Moment        | Ce qu'on voit                                                                                            |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| 0 à 1,6 s     | Les nuages montent, le soleil ou la lune se lève.                                                        |
| 0,15 à 2,75 s | Un souffle amène la plume, qui plane comme une feuille morte et sème étoiles et duvet.                   |
| 2,75 s        | Elle se pose : le nuage se creuse et gonfle sur les côtés, un peu de brume s'échappe, sa pointe retombe. |
| 2,35 à 3,9 s  | Les lettres de la salutation arrivent portées par le vent, puis la phrase.                               |
| 5,3 à 6,35 s  | Une bourrasque emporte la plume, les nuages s'écartent, les onglets de la barre arrivent en cascade.     |

- **Rien n'est un dessin rigide qu'on fait glisser.** Un même vent traverse la scène et tout y
  répond : la hampe de la plume plie et ses barbes frémissent, chaque bosse d'un nuage est tenue par
  un ressort et pousse ses voisines. La plume est **dans** le nuage : les bosses de devant couvrent
  son tuyau.
- **Un souffle est un ruban** : il s'allonge, s'affine aux deux bouts, s'enroule et se résorbe.
  Jamais une ligne entière qui se déplace.
- **Un canvas, exception à la règle 3** (`transform` et `opacity` seulement), comme les ressorts du
  cercle de couleurs (PLU-118) : une plume qui plie ne se dessine pas autrement. Une seule boucle,
  arrêtée avec la scène ; une simulation à pas fixe (1/120 s), la même sur tous les écrans, et
  jamais plus d'environ 120 à 165 images par seconde. Les tracés viennent de `feather.ts` et
  `sky.ts`, les couleurs de `tokens.css` (`day-opening-palette.ts`). La salutation reste du texte,
  lisible par un lecteur d'écran.
- **L'heure choisit le ciel, pas le thème** : aube rose et lavande (5 h à 12 h), lavande clair
  (12 h à 18 h), nuit étoilée et lune (18 h à 5 h). `data-ciel` remplace les jetons du ciel et du
  texte posé dessus (`tokens.css`).
- **Il ne fait jamais attendre** : la fenêtre s'affiche sans lui s'il n'est pas prêt, Plume se
  charge dessous, et le moindre geste le termine (`--duree-long-sortie`) sans être perdu.
- **C'est la technique du voile, sur toute la fenêtre** : une vue transparente, posée au-dessus de
  tout, puis détruite. Le clavier ne lui appartient jamais : elle le rend à la page ou à la palette.
  Son fond est opaque jusqu'au départ (`SKY_BACKDROPS`), sinon la page se verrait un instant avant
  la première image du ciel.
- **Mouvements réduits** : le ciel, la plume posée et la salutation apparaissent en fondu, restent
  1,2 s, puis s'effacent.
- **Les phrases** (`src/shared/day-opening.ts`) : une seule, courte, jamais celle de la dernière
  fois. Rien d'autre sur cet écran : ni date, ni météo, ni compteur.

### Le ciel d'une note (PLU-131)

Chaque note de l'application Notes garde le ciel de l'heure où elle a été créée
(`src/renderer/notes-sky.ts`, `notes.ts`, `styles/notes.css`). La modifier ne le change pas.

- **Quatre moments** (matin, jour, soir, nuit), fondus l'un dans l'autre selon l'heure : ici, l'heure
  choisit le ciel et le thème sa clarté (`--color-notes-night-*`, `-morning-*`, `-day-*`,
  `-evening-*` dans `tokens.css`, en sombre et en clair).
- **Un bandeau au-dessus du texte, jamais derrière.** Les nuages de devant se fondent dans la
  couleur de la page : la note semble posée dessus.
- **D'une note à l'autre, le ciel voyage** : l'astre et les couleurs glissent en 1,2 s. Le texte,
  lui, est déjà là : on peut écrire avant que le ciel soit arrivé.
- **Écrire lève un peu de vent** dans les nuages ; il retombe quand on s'arrête.
- **Un seul canvas animé**, celui de la note ouverte (même exception à la règle 3 que l'accueil du
  matin, même moteur : `sky-stage.ts`, `day-opening-cloud.ts`). Les vignettes de la liste sont
  dessinées une fois et ne bougent qu'au survol. Panneau rangé, tout s'arrête.
- **La feuille qu'on glisse pend sous la souris** et se balance avec son élan ; le dossier survolé
  s'ouvre, l'avale et se referme (`notes-drag.ts`, `--duree-notes-chute`). Lâchée ailleurs, elle
  revient à sa place.
- **Mouvements réduits** : ciel fixe, seulement des fondus.

### La note rapide (PLU-133)

Une carte en bas à droite de la page, puis plus rien (`src/shared/quick-note-motion.ts`,
`src/renderer/quick-note.ts`, `styles/quick-note.css`). Maquette validée par Alexandre : ses temps et
ses courbes sont voulus.

- **Elle s'ouvre depuis son coin en 300 ms**, ou depuis le bouton Apps en 380 ms, en dépassant à
  peine. Le clavier y est dès la première image : le mouvement ne fait jamais attendre l'écriture.
- **Refermée, elle se plie puis file dans le bouton Apps** (640 ms) : le bas remonte, le haut se
  rabat, la feuille pliée part en arc, penchée, et rétrécit. Le bouton rebondit, six étoiles
  s'échappent, « Gardé dans Notes · Ouvrir » reste 4,2 s dans la barre. Barre masquée : elle file vers
  le bord où la barre se cache.
- **Vide, elle ne vole pas** : elle s'efface sur place, il n'y a rien à ranger.
- **Tenue par son ciel, elle suit la main avec un léger retard** et penche dans le sens du mouvement,
  puis se redresse une fois lâchée. Lâchée trop loin, elle revient entière dans la page.
- **Le ciel est celui de l'heure**, comme dans Notes, avec le même vent quand on écrit.
- **Le coin de papier** : rien n'est posé sur la page. Une feuille ne se lève que si la souris
  s'arrête 220 ms dans le coin, et s'en va avec elle.
- **Par-dessus un autre logiciel**, pas de vol : elle se plie et s'efface sur place.
- **La vue elle-même se déplace image par image** (côté main) : la carte garde une petite surface,
  et la page dessous reste cliquable. Le pli, l'angle et l'échelle sont des `transform` de sa page.
- **Mouvements réduits** : un fondu de 100 ms, sans pli, ni vol, ni étoiles.
- **À côté de la page (PLU-134)** : près d'un bord (96 px), sa place s'allume en lavande et la carte se
  fait plus petite (0,9). Lâchée, elle grandit jusqu'à sa moitié en 420 ms et une brise passe quand
  elle est posée. Sa taille change vraiment, rien n'est étiré : le ciel s'élargit, les marges et le
  titre grandissent avec elle (`--quick-dock`, de 0 à 1). Détachée, elle fait le chemin inverse sous la
  souris ; refermée, elle rétrécit en se pliant, puis vole comme l'autre. Mouvements réduits : elle
  apparaît à sa place en fondu.

### La journée de Tâches (PLU-135)

Ce qu'on a à faire, posé sous un coin de ciel (`src/renderer/tasks.ts`, `styles/tasks.css`). Maquette
validée par Alexandre : ses temps, ses ressorts et ses courbes sont voulus.

- **Le ciel reste en haut à droite** et s'efface avant la date, quelle que soit la largeur
  (`--tasks-sky-width`). C'est le ciel de Notes (`notes-sky.ts`, `setupDaySky`), à une heure fixe : un
  matin en thème clair, un début de nuit en thème sombre.
- **Tout est fait : les nuages s'écartent**, l'astre reste seul. « Plus rien. Respire. » Une tâche de
  plus, et ils reviennent.
- **Cocher** : la coche se dessine, sept étoiles s'échappent, une brise passe, le trait se tire de
  gauche à droite. La ligne reste 900 ms sous les yeux, puis glisse sous les autres. Un objectif du
  jour lâche neuf étoiles et une bourrasque.
- **Une ligne garde sa place dans l'œil** : elle glisse vers la nouvelle en 420 ms, une neuve descend de
  10 px, une qui part s'efface où elle était (`tasks-rows.ts`).
- **Jamais de rouge, jamais de reproche.** « depuis hier », « depuis mardi », « depuis un moment » : en
  petit, dans la couleur des textes discrets, sans nombre de jours. « Supprimer » n'est pas rouge non
  plus : tout s'annule.
- **La couleur vient du projet** : l'anneau d'une tâche, son point dans la semaine, la barre de
  l'objectif. Sans projet, un gris discret.
- **Une tâche glissée allume le jour** (ou le projet, ou l'objectif) qui va la recevoir, en lavande.
- **Panneau rangé, projet affiché ou fenêtre réduite, le ciel s'arrête.**
- **Mouvements réduits** : ciel fixe, seulement des fondus.

### Les symboles des applications (PLU-132)

Chaque application de Plume a son symbole dans la bulle du bouton Apps
(`src/renderer/app-symbols.ts`, `styles/app-symbols.css`). Maquette validée par Alexandre.

- **Le même petit ciel pour toutes** : un carré arrondi de 52 px, un ciel en dégradé, un nuage en
  bas, deux étoiles. Nuit en thème sombre, aube en thème clair (`--color-symbol-*`).
- **Un seul objet par ciel**, au trait lavande sur papier clair, avec une touche de rose aube. Mail :
  l'enveloppe au cœur de la plume factrice (même dessin, `envelope.ts`). Notes : une feuille où la
  plume écrit. Tâches : une lune cochée. **Aucun visage.**
- **Il s'anime une fois au survol** (ou au clavier) : l'enveloppe s'ouvre sur son cœur, la plume
  réécrit ses lignes, la lune se coche. Seules les étoiles scintillent, bulle ouverte.
- **Les dessins viennent des modules communs** (`sky.ts`, `feather.ts`, `envelope.ts`) : une
  nouvelle application ajoute son objet, jamais un nouveau ciel.
- **La bulle sort du bouton et y rentre**, en dépassant à peine (`--ease-bulle`) : elle est assez
  petite pour rebondir. Ses applications tombent l'une après l'autre, un seul fond glisse vers celle
  qui est affichée.
- **Mouvements réduits** : des fondus, un ciel fixe, un symbole immobile.

### Les petits bonheurs (PLU-124)

Quatre instants d'usage fêtés dans la barre, avec la plume, les nuages et les souffles de l'accueil
du matin (`src/renderer/joy-moments.ts` ; qui les joue : `joys.ts`). Maquette validée par Alexandre
le 23/12/2026 : ses temps, ses ressorts et ses courbes sont voulus, et ses durées sont des maximums.

| Moment            | Quand                                      | Ce qu'on voit                                                                                                                                            |
| ----------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Un favori de plus | Un favori ajouté (jamais un import)        | Une étoile dodue éclot dans sa tuile, branche après branche, lance une gerbe et fond dans l'icône du site (1,1 s).                                       |
| Bien arrivé       | Un fichier téléchargé                      | Une petite plume plane jusqu'à l'indicateur et se couche derrière son bord ; il s'enfonce et rebondit (posée à 0,8 s).                                   |
| Un peu d'air      | Des onglets inactifs rangés                | Ils s'incurvent et se fondent dans un nuage qui gonfle bosse par bosse ; une bourrasque l'emporte (1,8 s).                                               |
| La mue            | Premier lancement dans une version récente | L'ancienne plume, ternie, se détache et tombe ; une neuve se remplit de la pointe à la hampe (1,5 s), puis « Plume a mué, c’est à jour. », 10 s au plus. |

- **Une à la fois.** Si un moment joue déjà, le suivant est ignoré, jamais mis en file : trois
  favoris d'affilée ne font qu'une étoile. Pas de son, pas de boucle, jamais sur une page web.
- **Rien n'attend.** L'état a déjà changé quand le moment commence : la tuile se clique, « Annuler »
  répond et interrompt le nuage. Le canvas laisse passer la souris.
- **Barre masquée : rien ne joue**, et elle ne sort pas pour l'occasion. Un moment en cours s'arrête
  si elle se range ou change de bord.
- **Dans les limites de la barre** : la gerbe et le souffle se resserrent près d'un bord au lieu
  d'être coupés. Barre horizontale : le même moment, réduit à la taille de l'icône.
- **À la taille d'une icône, ni barbes ni duvet** : ils ne feraient que du gris.
- **Un canvas par moment**, créé au départ et retiré à la fin : aucune boucle le reste du temps. Ses
  couleurs : celles de l'aube en thème clair, de la nuit en thème sombre, et `--color-joy-*`.
- **Mouvements réduits** : un fondu court, sans étoile ni souffle.

### L'écran d'accueil et les pages d'erreur (PLU-125)

La plume, les nuages et les souffles sont ceux de l'accueil du matin (`day-opening-*.ts`), et les
couleurs, celles du thème : aube en clair, nuit en sombre. Maquette validée par Alexandre : ses
temps, ses ressorts et ses courbes sont voulus, ne pas les « simplifier ».

- **Écran d'accueil** (`src/renderer/welcome.ts`) : la scène du matin, qui reste. Une brise passe
  toutes les 7 à 12 s : la plume frémit, les nuages penchent, puis tout se calme.
- **Pages d'erreur** (`src/renderer/error-sky.ts`) : des nuages en bas et, à la place de l'icône,
  une petite scène.

| Erreur                                            | Ce que fait la plume                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------- |
| Pas de connexion                                  | Un dernier souffle, puis plus rien ne bouge ; les nuages sont plus pâles. |
| Site introuvable, ou qui ne répond pas            | Elle cherche, d'un nuage à l'autre.                                       |
| Site trop lent                                    | Elle flotte au-dessus de son nuage, sans oser s'y poser.                  |
| Redirections sans fin                             | Elle tourne en rond.                                                      |
| Page plantée                                      | Elle tombe tout droit et se plante dans son nuage, qui se dégonfle.       |
| Autre erreur                                      | Pas de scène : l'icône reste, avec les nuages.                            |
| **Alerte de sécurité** (certificat, page bloquée) | Version douce, ci-dessous.                                                |

- **Alerte de sécurité : version douce.** Trois nuages pâles qui respirent très lentement et, la
  nuit, quelques étoiles fixes. Ni vent, ni comète, ni plume, ni lune ou soleil, ni rebond : l'icône
  rouge et le message se voient d'abord.
- **Rien derrière un texte** : ni nuage, ni souffle, ni étoile derrière le titre, le message ou les
  boutons. La scène relève leur place ; un nuage qui les toucherait s'abaisse.
- **Le message n'attend jamais** : il s'affiche d'abord, le ciel est dessiné à l'image suivante. La
  même erreur après « Recharger » ne rejoue pas la scène.
- **Petite carte** : moins de 480 px de large ou de 420 px de haut, seulement les nuages du bas ;
  moins de 320 px, aucun décor.
- **Une seule boucle par écran** (`src/renderer/sky-stage.ts`), environ 30 images par seconde entre
  deux brises. Écran caché, fenêtre réduite ou en arrière-plan : elle s'arrête (une fenêtre en
  arrière-plan laisse la plume finir d'arriver, quelques secondes). Hors ligne : elle s'arrête une
  fois tout immobile.
- **Mouvements réduits** : un décor fixe, la plume déjà posée, un fondu de 100 ms.

## Le ton des textes

Validé par Alexandre le 11/12/2026, appliqué à toute l'interface par PLU-87. Plume est le
navigateur personnel d'Alexandre, pas une administration : elle lui parle comme une amie
attentive, en peu de mots.

### Les règles

1. **Tutoiement partout**, impératifs compris : « Vérifie l’adresse », « Colle-le ci-dessous »,
   « Tu as transféré ce message ». Quand Alexandre est nommé dans une liste, c’est « Toi »
   (« Toi : merci ! »). Jamais de « vous », « votre », « vos ».
2. **Chaleureux, bref, un brin poétique, jamais gnangnan.** Une phrase vaut mieux que deux. Pas
   d’émoji, pas de points d’exclamation en série, pas de jeu de mots forcé.
3. **Une erreur dit ce qui se passe et ce que Plume fait** (ou ce que tu peux faire) : jamais
   « Erreur » ni « Impossible de… » seuls. Pas de jargon technique : le détail (code, réponse du
   serveur) reste dans le journal.
4. **Plume dit « je » seulement quand elle agit d’elle-même** (« Je réessaie tout seul. »,
   « Je cherche les réglages de ta messagerie… ») ; sinon on nomme qui fait quoi (« Plume n’a pas
   pu imprimer cette page. », « Gmail n’a pas répondu. »).
5. **Les libellés restent sobres et précis** : commandes, boutons, titres de sections, verbe à
   l’infinitif (« Ouvrir Plume Mail », « Fermer l’onglet »). Le ton s’exprime surtout dans les
   **états vides**, les **confirmations**, les **erreurs** et les petites phrases.
6. **Un état vide est une invitation, pas un constat** : « Rien de téléchargé pour l’instant. »
   plutôt que « Aucun téléchargement. », suivi, si c’est utile, de ce qui le remplira.

### La typographie française

- Apostrophe typographique **’** dans tous les textes visibles (jamais `'`).
- Guillemets **« »**, avec une espace insécable (U+00A0) à l’intérieur.
- Espace insécable (U+00A0) avant **:**, espace fine insécable (U+202F) avant **; ? !**.
- Espace insécable entre un nombre et son unité : « 30 s », « 25 Mo », « 7 jours ».
- Points de suspension en un seul caractère : **…**

Ces espaces sont écrites telles quelles dans les chaînes (ESLint les accepte dans les chaînes et
les gabarits, `eslint.config.mjs`). `src/shared/tone.test.ts` vérifie les libellés des commandes,
les pages d’erreur et les étapes des fournisseurs de mail : tutoiement, apostrophes et espaces.
Les journaux (`console.error`, plume-mail.log), les erreurs internes (`new Error`), le SQL et le
texte des mails envoyés (« Le …, … a écrit : ») ne sont pas concernés.

### Exemples

| Avant                                                                               | Avec la DA                                                                  |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Aucun téléchargement pour le moment. Les fichiers reçus des sites apparaîtront ici. | Rien de téléchargé pour l’instant. Ce que tu récupères atterrira ici.       |
| Aucun message ici. (boîte de réception vide)                                        | Plus rien. Respire.                                                         |
| Aucune page visitée pour le moment.                                                 | Ton historique est encore une page blanche.                                 |
| Impossible de vérifier les mises à jour : pas de connexion à Internet.              | Pas de réseau pour chercher une nouvelle version. Je réessaie tout seul.    |
| Aucun résultat (recherche dans la page)                                             | Introuvable ici                                                             |
| Aucun favori ne correspond à « … ».                                                 | Rien dans tes favoris pour « … ».                                           |
| Saisissez votre adresse mail.                                                       | Il me faut ton adresse mail.                                                |
| Le serveur de mail a répondu par une erreur.                                        | Le serveur de mail a répondu de travers. Le détail est dans le journal (…). |
| Impossible d’imprimer cette page.                                                   | Plume n’a pas pu imprimer cette page.                                       |
