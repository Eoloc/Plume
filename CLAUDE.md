# Plume — instructions pour les agents

## Le projet
Plume est un navigateur web personnel, minimaliste et orienté design, inspiré d'Arc et de Dia.
On ne développe pas de moteur de rendu : on construit une interface au-dessus de Chromium avec Electron.

- Plateforme de développement et cible : **Windows 11**. Plume tourne aussi sur **macOS**
  (PLU-35) : feux tricolores natifs, raccourcis avec Cmd, menu de l'application ; à garder en tête
  pour tout ce qui touche au système (raccourcis, chemins, fenêtre).
- Propriétaire : Alexandre, développeur data/automatisation (Python, SQL). Il débute en Electron.

## Stack
- Electron (version stable récente) + TypeScript (mode strict). Cet Electron est celui de castlabs ([ECS](https://github.com/castlabs/electron-releases), PLU-94) : le même, avec Widevine pour les vidéos protégées (Netflix…), installé depuis GitHub (`electron` dans `package.json`, version `<x.y.z>+wvcus`) ; voir « Vidéos protégées » dans le README
- Vite pour le build du renderer
- `WebContentsView` pour afficher les pages web (jamais la balise `<webview>`, dépréciée)
- UI en HTML/CSS/TypeScript, sans framework lourd (Lit ou Preact seulement si c'est justifié dans la PR)
- electron-builder pour le packaging
- ESLint + Prettier

### TypeScript 6 et 7
Deux versions de TypeScript sont installées côte à côte :
- **TypeScript 7** (`typescript7`, alias de `typescript@7`, le compilateur natif écrit en Go) fait la vérification des types : `npm run typecheck` l'appelle par son chemin (`node node_modules/typescript7/bin/tsc`).
- **TypeScript 6** (`typescript`) ne sert qu'à ESLint : typescript-eslint a besoin de l'API de programmation de TypeScript, que la version 7.0 ne fournit plus.

Quand typescript-eslint acceptera TypeScript 7 (attendu avec l'API de TypeScript 7.1), passer `typescript` en 7, supprimer `typescript7`, remettre `tsc` dans `typecheck` et retirer `typescript` de la liste `ignore` de `.github/dependabot.yml`. Le code n'est jamais compilé par `tsc` : Vite (electron-vite) le transforme lui-même.

## Arborescence cible
```
src/
  main/       # process principal : fenêtre, onglets, WebContentsView, session, IPC
  preload/    # pont sécurisé via contextBridge, API minimale
  renderer/   # interface : barre d'onglets, palette de commandes, styles
  shared/     # types et contrats IPC partagés main/renderer
```

## Commandes
Scripts npm, à lancer depuis la racine du dépôt (PowerShell) :
- `npm install` : installe les dépendances et télécharge Electron (script `postinstall`)
- `npm run dev` : lance Plume en développement (rechargement à chaud de l'interface)
- `npm run compile` : compile main, preload et renderer dans `out/`
- `npm run build` : compile, puis produit l'installeur Windows `dist/Plume-Setup-<version>.exe` (electron-builder, config `electron-builder.yml` : NSIS par utilisateur, fuses d'Electron, ECS téléchargé depuis castlabs, signature VMP par EVS via `scripts/vmp-sign.mjs`, sautée avec un avertissement sans compte EVS)
- `npm run build:mac` : sur un Mac seulement, produit l'image disque `dist/Plume-<version>-universal.dmg` ; sinon, workflow GitHub `.github/workflows/mac.yml` (onglet Actions > macOS > Run workflow, artefact Plume-macOS)
- Publier une version : automatique à chaque fusion sur `main` qui change l'application, une fois la CI passée (`.github/workflows/auto-release.yml` : niveau donné par les labels `version: …` des PR fusionnées depuis la dernière release, `scripts/release-level.mjs`, voir « Numéros de version » ; numéro calculé par `scripts/next-version.mjs`, tag `v<version>`, puis `.github/workflows/release.yml` : installeur Windows + `latest.yml`, `.dmg`, notes de version). À la main : Actions > Version automatique > Run workflow (le niveau choisi l'emporte). Simulation sans rien publier : `node scripts/release-level.mjs <dernière release> origin/main`. `package.json` ne garde que la base (`npm version minor --no-git-tag-version` pour passer à 0.2.x) ; aucun commit automatique sur `main`. Les Plume installés se mettent à jour (`src/main/updates.ts`, electron-updater ; voir « Mises à jour de Plume » dans le README)
- `npm run preview` : compile et lance la version compilée (données dans `%APPDATA%\Plume-dev`, comme `npm run dev` ; la version installée utilise `%APPDATA%\Plume`)
- `npm run lint` : ESLint sur tout le projet
- `npm run typecheck` : vérification des types (`tsconfig.node.json`, `tsconfig.web.json`, puis `tsconfig.web-page.json` pour le script des pages web et `tsconfig.web-test.json` pour les tests de l'interface)
- `npm test` : tests unitaires (`src/**/*.test.ts`, et `scripts/**/*.test.mjs` pour les scripts), lancés directement par Node (`node --test`, qui retire lui-même les types) ; leurs imports gardent l'extension `.ts`. Les tests de l'interface (`src/renderer/**/*.test.ts`) analysent le HTML avec linkedom (dépendance de développement), Node n'ayant pas de DOM
- `npm run format` : formate le code avec Prettier

## Principes (à respecter dans chaque ticket)
1. **La palette de commandes est le cœur de Plume.** Toute action passe par un registre de commandes central (id, libellé, mots-clés, raccourci, action). La barre d'adresse EST la palette (Ctrl+K / Ctrl+L). Une nouvelle fonctionnalité = une nouvelle commande enregistrée. Les raccourcis s'écrivent `CmdOrCtrl+…` (Cmd sous macOS) ; `macShortcuts` les remplace sous macOS quand le système y prend déjà la touche.
2. **La fluidité passe avant les fonctionnalités.** Animations à 60 fps, aucune latence perceptible au changement d'onglet, pas de flash blanc, démarrage rapide.
3. **Design épuré.** Fenêtre frameless avec contrôles maison, typographie soignée, beaucoup d'espace, transitions douces, thèmes clair et sombre. Couleurs, espacements et durées passent par des variables CSS (design tokens), jamais en dur.
4. **Sécurité par défaut.** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` pour les pages web, preload minimal via `contextBridge`, messages IPC typés (types dans `src/shared`) et validés côté main.
5. **Simplicité.** Séparation claire main / preload / renderer. Pas d'abstraction prématurée, pas de dépendance ajoutée sans raison.

## Inspiration UX (Arc, Dia)
Plume doit rester aussi simple qu'Arc et Dia. Pour chaque nouvel élément d'interface :
- **Tout part de la barre et de la palette.** Pas de barre d'outils supplémentaire ; chaque bouton correspond à une commande du registre, dont il affiche le libellé et le raccourci en infobulle.
- **La page d'abord.** Elle est posée en carte aux coins arrondis sur le cadre teinté de la fenêtre (couleur de l'espace) ; rien ne la recouvre en permanence.
- **La barre a quatre positions.** À gauche par défaut (barre latérale, comme Arc), à droite, en haut ou en bas (barre fine, façon Dia). Masquée (Ctrl+S), elle ressort au survol du bord, par-dessus la page. Un nouvel élément de la barre doit fonctionner dans les quatre positions.
- **Discret, et seulement quand c'est utile.** Bouton fermer visible au survol, icône dans l'adresse seulement pour une page non chiffrée, emplacements vides invisibles.
- **Pas de page blanche.** Ctrl+T ouvre la palette ; l'onglet n'est créé qu'une fois l'adresse ou la recherche choisie.
- **Beaucoup d'air, typographie soignée, animations courtes.** Côté interface, on n'anime que `transform` et `opacity` ; côté main, les vues sont déplacées image par image.
- **Direction artistique « Légère comme une plume ».** Toute nouvelle interface suit `docs/DA.md` : mouvement (« ça flotte, puis ça se pose » : entrée et sortie depuis le déclencheur, jetons `--ease-*` et `--duree-*` de `tokens.css`, `src/shared/motion.ts` côté main, fondus seuls en mouvements réduits), couleur d'accent et ton des textes.
- **Les réglages d'apparence sont des commandes** (position des onglets, couleur, thème) : mémorisés et appliqués dès le démarrage, sans flash.
- **Profils et espaces, comme dans Arc (PLU-45).** Chaque mot garde son sens, dans l'interface comme dans le code (`src/shared/spaces.ts`) : un **profil** (`ProfileState`) est une personne et ses connexions aux sites (sa session `persist:<clé>`, ses mots de passe, ses extensions), fixées à sa création ; un **espace** (`SpaceState`, avec son `profileId`) est un dossier d'onglets (épinglés compris) de ce profil, avec sa couleur de cadre. Le nom du profil est en haut de la barre (un clic ouvre le menu des profils ; ‹ ›, glissement à deux doigts sur le nom et Ctrl+Maj+Alt+↑ / ↓ changent de profil). Le glissement à deux doigts sur les onglets (barre latérale), les pastilles, Ctrl+Maj+Alt+← / → et Ctrl+1 à Ctrl+9 changent d'espace dans le profil affiché, jamais de profil. Un nouvel élément lié aux onglets doit tenir compte de l'espace et du profil affichés.

## Règles de travail
- Une pull request par ticket, ciblant `main`.
- Chaque PR doit se lancer avec `npm run dev` et montrer un résultat visible.
- La description de la PR contient :
  - ce qui a été fait ;
  - comment tester (commandes **PowerShell**) ;
  - si un concept Electron nouveau apparaît (IPC, preload, WebContentsView…), une explication en deux ou trois phrases.
- `npm run lint` et `npm run typecheck` doivent passer avant d'ouvrir la PR.
- Poser sur la PR le label `version: patch`, `version: minor` ou `version: major` : celui du ticket (label `patch`, `minor` ou `major` dans Multica) ; ticket sans label, le choisir d'après « Numéros de version » (jamais `version: major`) et l'écrire dans la description de la PR.
- Si une demande d'un ticket va à l'encontre des principes ci-dessus, le signaler en commentaire du ticket et proposer une alternative plutôt que de l'appliquer telle quelle.

## Numéros de version
Chaque ticket est un `patch`, un `minor` ou un `major` (PLU-98) : label posé dans Multica à sa création (Alexandre peut le changer), repris sur la PR (`version: patch|minor|major`). À chaque publication, « Version automatique » retient le plus haut des labels des PR fusionnées depuis la dernière release (une PR sans label compte comme `patch`, avec un avertissement dans le résumé de l'exécution).

Plume est en **0.x** (pas encore de 1.0). Une seule question : **l'utilisateur a-t-il quelque chose de nouveau à découvrir ?**

| Niveau | Exemple | Quand |
|---|---|---|
| `patch` | 0.2.3 → 0.2.4 | Rien de nouveau à découvrir : correction d'un bug, réglage d'une fonction existante (texte, couleur, animation, raccourci), performance, sécurité, mise à jour d'une dépendance ou correctif d'Electron. |
| `minor` | 0.2.4 → 0.3.0 | Quelque chose de nouveau à voir ou à apprendre : nouvelle fonction, nouvelle commande de la palette, nouveau panneau ou réglage, comportement visible qui change (ex. onglets inactifs rangés), nouvelle majeure d'Electron, format des données enregistrées (session, favoris, profils, mails) qui change avec migration. |
| `major` | 0.x → 1.0.0, puis 2.0.0 | **Décidé par Alexandre seul, jamais par un agent.** 1.0.0 : le jour où Alexandre juge Plume prêt pour un usage quotidien partagé (par exemple avant la publication sur les stores). Après 1.0 : un changement qui casse quelque chose pour l'utilisateur (données plus relues, fonction retirée, version minimale de Windows ou de macOS relevée). |

**Ordre de priorité : major > minor > patch.** Plusieurs tickets publiés dans la même version : le niveau le plus haut l'emporte (un patch et un minor donnent un minor).

Exemples : PLU-96 (volume de chaque onglet) = minor ; PLU-95 (boutons du haut de la barre inertes) = patch ; PLU-94 (Netflix, Widevine) = minor ; PLU-80 (favicon qui manque) = patch ; PLU-46 (Plume Mail) = minor ; PLU-93 (onglets inactifs) = minor.

Les notes de version rangent les PR par label (`.github/release.yml`) : « Nouveautés » (minor, major), « Corrections et améliorations » (patch), « Maintenance » (Dependabot, qui pose lui-même `version: patch`), « Autres » (sans label).

## Mettre à jour Electron
Plume embarque le Chromium figé dans sa version d'Electron : une faille corrigée dans Chrome reste ouverte dans Plume tant qu'on ne monte pas de version. Plume utilise l'Electron de castlabs (ECS, PLU-94), qui reprend chaque version d'Electron avec Widevine, quelques jours à quelques semaines après sa sortie : une version n'est installable qu'une fois publiée par castlabs (https://github.com/castlabs/electron-releases/releases, tag `v<version>+wvcus`). Le suivi est automatique :
- **CI** (`.github/workflows/ci.yml`, Windows) : lint, types, build et `npm audit --audit-level=high` sur chaque PR et chaque push sur `main`.
- **Dependabot** (`.github/dependabot.yml`) : ignore `electron`. ECS n'est pas sur npm, Dependabot proposerait l'Electron officiel, sans Widevine.
- **Veille Electron** (`.github/workflows/electron-watch.yml`, chaque lundi) : ouvre ou met à jour une issue GitHub (label `electron`) quand castlabs a publié une version corrective de la même majeure (la commande d'installation est dans l'issue), ou quand la majeure utilisée n'est plus maintenue (Electron ne maintient que ses trois dernières majeures). Une version d'Electron pas encore reprise par castlabs est seulement signalée dans le journal du workflow. Logique partagée avec l'application : `src/shared/electron-releases.ts`.
- **Dans Plume** : la commande « À propos de Plume » (paramètres, section « À propos ») affiche les versions de Plume, d'Electron, de Chromium et de Widevine, la date de sortie de ce Chromium et si Electron est à jour (ou si une version d'Electron attend encore castlabs).

Montée de version :
- **Version corrective** (45.5 → 45.6) : `npm install --save-dev "https://github.com/castlabs/electron-releases#v<version>+wvcus"` (npm 10, celui de Node 22 utilisé par la CI : npm 11 réécrit tout `package-lock.json`), dans un ticket de maintenance ou depuis l'issue de la veille. Puis vérifier Widevine (ci-dessous) ; la signature VMP est refaite par la publication.
- **Version majeure** : toujours dans un ticket à part, et seulement sur une version stable de castlabs (pas une alpha ni une bêta). Lire avant tout les changements cassants (https://www.electronjs.org/docs/latest/breaking-changes), les notes de chaque version (https://releases.electronjs.org) et celles de castlabs (API `components`, `src/main/widevine.ts` ; dès la 46, Widevine ne s'installe qu'après `components.whenReady()`), puis vérifier la compatibilité de `electron-chrome-extensions` et `electron-chrome-web-store` (versions figées, partie interne utilisée : voir le README) et que les fuses d'`electron-builder.yml` restent ceux qu'EVS accepte (FAQ de castlabs).

À tester à la main après chaque montée de version (`npm run dev`, puis `npm run build` et `npm run preview`) :
- **Onglets** : ouvrir, fermer, rouvrir (Ctrl+Maj+T), épingler, glisser (d'une traite jusqu'en première position, sans vue partagée ni épinglage ; s'attarder au milieu d'un onglet propose la vue partagée ; une zone des épinglés vide ouvre sa case « Épingler ici », PLU-91), vue partagée (les pages glissent vers leur moitié, se croisent à « Inverser les pages », la page qui reste s'élargit en la quittant, la poignée reste directe, PLU-84) ; pas de flash blanc au changement d'onglet ; Maj+clic (aperçu : la carte sort du lien et y retourne, « Ouvrir dans un onglet » l'étend à toute la zone).
- **Onglets inactifs** (PLU-93) : `$env:PLUME_DELAIS_COURTS=1; npm run dev` (une heure devient une minute) ; un onglet pas affiché depuis le délai « Mettre en veille » se grise (page déchargée, infobulle « En veille, pas regardé depuis … »), un clic le recharge ; après le délai « Ranger », compté depuis la veille, il est rangé et « N onglets inactifs rangés · Annuler » le remet à sa place ; Plume fermé puis l'horloge du PC avancée de deux jours, rien n'est grisé ni rangé ; espace « Ne jamais ranger » (clic droit sur son nom ou sa pastille) : grisés mais jamais fermés, « Ne jamais mettre en veille » : rien n'est déchargé ; un onglet archivé rouvert depuis un autre espace revient dans le sien.
- **Pages d'erreur** (PLU-74) : une adresse inexistante affiche « Ce site est introuvable » (Rechercher, Recharger) ; https://expired.badssl.com « Connexion non sécurisée », et « Continuer vers ce site (dangereux) » sous Détails l'ouvre ; Wi-Fi coupé, « Pas de connexion Internet », la page revient seule avec le réseau ; `setTimeout(() => { for (;;) {} })` dans la console (F12) puis un clic dans la page : bandeau « Cette page ne répond pas », Recharger la rouvre ; rien de tout cela dans l'historique.
- **Palette** : Ctrl+K, Ctrl+L, Ctrl+T, recherche, commandes, suggestions de l'historique ; elle descend de l'adresse, ses résultats arrivent en cascade, le fond du résultat choisi glisse, et Ctrl+K suivi d'une frappe immédiate ne perd aucune lettre (PLU-84) ; Ctrl+L, une recherche et Entrée ouvrent un nouvel onglet juste après l'onglet actuel, qui reste, Ctrl+Entrée remplace l'onglet actuel, un onglet vide sert lui-même et le pied de la palette le dit (PLU-92).
- **Son des onglets** (PLU-77) : une vidéo qui joue affiche un haut-parleur sur son onglet ; un clic dessus coupe le son sans afficher l'onglet (haut-parleur barré), Ctrl+M sur l'onglet actif aussi ; le son reste coupé après une navigation ; « Couper le son des autres onglets » (clic droit) ; rien sur Plume Mail. Volume (PLU-96) : sur YouTube, le curseur du mini-lecteur baisse le son sans bouger celui du site, la molette sur le haut-parleur d'un onglet affiche la bulle « 60 % » sans faire défiler la liste, le volume reste après une navigation et un redémarrage de Plume.
- **Mini-lecteur** (PLU-90) : une musique YouTube lancée dans un espace apparaît au-dessus de « Nouvel onglet » (pochette, titre, artiste) ; depuis un autre espace, pause, reprise et « Piste suivante » la pilotent, un clic sur le titre ramène à l'onglet dans son espace ; un clic ou un glissement sur la barre de temps va à ce moment de la vidéo, « Revenir au début de la piste » et « Avancer de 10 secondes » (palette) aussi, pas de barre pour un direct ; deux onglets en son affichent « +1 » ; le lecteur s'envole quand l'onglet est fermé ; touches multimédia du clavier ; barre horizontale ; rien sans onglet qui a du son. Tous les sons (PLU-97) : musique en pause dans un espace, vidéo YouTube lancée puis mise en pause dans un autre, le lecteur reste (même après plusieurs minutes), vidéo en grand, musique dessous, un clic sur sa ligne la relance et la fait passer en grand ; une vidéo YouTube ouverte sans être lancée entre en dernier, bouton lecture d'accent, un clic la lance ; une page avec une vidéo de fond muette en boucle n'entre pas ; × (au survol) ou Suppr retire une piste en pause, qui revient quand elle rejoue ; naviguer vers une page sans son la retire. Boutons (PLU-102) : centrés sous le titre, curseur de volume de largeur fixe ; sur une vidéo YouTube seule, pas de flèche suivant et précédent revient au début ; dans une playlist, les flèches apparaissent en fondu et restent pendant la pub entre deux vidéos ; YouTube Music, Spotify : précédent et suivant du site. Aléatoire et répétition (PLU-103) : sur Spotify ou YouTube Music, le survol de la piste en grand fait sortir de la pochette une petite pilule (rien ne bouge dans le lecteur), qui se replie en partant ; trois clics suivent le cycle du site (aléatoire : activée, intelligente, désactivée ; répétition : tout, un titre, désactivée), un clic dans la page met Plume à jour, un badge lavande reste sur la pochette quand un mode est actif ; clic droit sur le lecteur, les mêmes réglages ; rien sur une vidéo YouTube seule ni un simple `<audio>`.
- **Navigateur par défaut** (PLU-75) : Plume ouvert, `& .\node_modules\electron\dist\electron.exe . -- https://example.com` ouvre un nouvel onglet au premier plan ; version installée, Paramètres > Général > « Définir par défaut » ouvre la page de Plume dans les Paramètres de Windows, et un lien cliqué dans un mail arrive dans Plume, ouvert ou fermé.
- **Barre** : les quatre positions, masquée (Ctrl+S), contrôles de la fenêtre, thèmes clair et sombre.
- **Téléchargements** : un fichier, pause et reprise, annulation, « Afficher dans le dossier ».
- **Imprimer et PDF** (PLU-76) : Ctrl+P sur une page ouvre la boîte d'impression de Windows (Annuler n'affiche rien) ; « Enregistrer la page en PDF… » (palette, clic droit) propose le titre de la page dans Téléchargements, puis la barre annonce « PDF enregistré » ; rien sur Plume Mail ni sur un onglet vide.
- **Autorisations** : caméra, micro, position, notifications (demande, choix mémorisé, paramètres).
- **Navigation privée** : Ctrl+Maj+N, rien d'enregistré après fermeture.
- **Profils et espaces** : changer d'espace (glissement à deux doigts sur les onglets, pastilles, Ctrl+1…9) et de profil (nom en haut de la barre, ‹ ›, glissement sur le nom), connexions séparées entre profils (deux comptes distincts sur un même site), communes aux espaces d'un profil.
- **Connexion Google** : accounts.google.com accepte l'adresse e-mail (pas de « navigateur non sécurisé »), « Se connecter avec Google » d'un autre site (fenêtre surgissante qui se ferme seule) ; voir « Connexion Google » dans le README.
- **Mots de passe, bloqueur de publicités, extensions** : enregistrement et remplissage, compteur du bloqueur, une extension installée depuis le Chrome Web Store.
- **Plume Mail** : `plume://mail` s'ouvre (Ctrl+Maj+M), la liste des fils se charge, connexion d'un compte Gmail dans un onglet (voir « Plume Mail » dans le README), un fil s'ouvre en conversation et un clic sur une bulle affiche le vrai mail à droite (images, liens ouverts dans un onglet) ; une réponse part dans le même fil (Annuler dans les 5 s la retient), archiver puis « Annuler » (ligne fine à la place de la conversation, rien en bas à gauche, PLU-72), un lien `mailto:` ouvre un nouveau message ; « Sujet · Personne » regroupe la liste par personne (une conversation charge ses messages plus anciens en remontant) ; un expéditeur inconnu affiche « Images masquées », une pièce jointe `.html` demande une confirmation (PLU-66) ; un transfert à une autre personne est une conversation à part, reliée à l'original (« Tu as transféré ce message à … → », carte « Mail d'origine », Alt+← pour revenir, PLU-67) ; un mail reçu, Plume Mail rangé, arrive en moins de 60 s avec « Mail (1) » et un petit son (PLU-68) ; l'icône Mail de la barre affiche le même nombre dans sa pastille (PLU-69) ; un clic sur l'icône fait sortir Plume Mail de celle-ci sans ajouter d'onglet (icône sélectionnée, aucun onglet actif), un second clic, Ctrl+W ou un clic sur un onglet l'y fait rentrer, le brouillon en cours est retrouvé, et un clic pendant l'animation l'inverse (PLU-82) ; Plume redémarré, la boîte de réception s'affiche tout de suite (cache), et « Ouvrir le journal de Plume Mail » ouvre plume-mail.log (PLU-70) ; un compte Outlook.com (« Plume Mail : se connecter avec Microsoft ») rejoint la boîte réunie : conversation, vrai mail, réponse dans la même conversation, archivage (dossier Archive) et suppression (Éléments supprimés) (PLU-49) ; « Ajouter un compte » : une adresse OVH ou Orange se connecte avec l'adresse et le mot de passe seulement, une adresse iCloud affiche l'étape « mot de passe pour app », une adresse Gmail cache le mot de passe et met « Se connecter avec Google » en avant ; le compte IMAP rejoint la boîte réunie (PLU-73) ; une newsletter affiche « Se désabonner » sous son objet, la confirmation puis « Désabonnement envoyé » (PLU-79) ; en mouvement (PLU-85) : une réponse envoyée monte de la zone de saisie (« Annuler » dessous), un message reçu dans la conversation ouverte se pose depuis le bas, une conversation archivée glisse vers la gauche et sa ligne « Annuler » apparaît à sa place, d'une conversation à l'autre un fondu court, un nouveau mail fait rebondir la pastille en rose et frémir l'icône (une fois par 10 s au plus), une boîte de réception vide fait tomber une plume au-dessus de « Plus rien. Respire. », le vrai mail sort de la bulle cliquée et y retourne ; « Réduire les animations » de Windows n'en garde que des fondus ; un chargement qui dure (autre boîte, recherche, Wi-Fi lent) montre la plume factrice au lieu de « Chargement… » : grande scène dans la liste vide (la plume écrit, la feuille se plie en enveloppe postée dans la boîte aux lettres), version d'une ligne (la plume écrit une ligne) en bas de la liste et à l'ouverture d'une conversation, rien pour un chargement rapide (PLU-88) ; colonne dépliée, la section « Dossiers » montre les libellés Gmail (avec leur hiérarchie et leur couleur), les dossiers IMAP et Outlook, qui s'ouvrent comme une boîte ; V (ou glisser une ligne sur un dossier) classe la conversation, « Annuler » la remet ; clic droit sur un dossier pour en créer un sous-dossier, le renommer ou le supprimer (PLU-89).
- **Vidéos protégées** (PLU-94) : « Plume : Widevine prêt en … ms » dans le journal, ligne « Widevine » avec sa version dans « À propos » ; https://shaka-player-demo.appspot.com lit un contenu Widevine ; sur la version installée et signée, https://castlabs.github.io/wv-vmp-lab/ (Load Content) affiche `PLATFORM_SOFTWARE_VERIFIED`, Netflix lit une vidéo, dans un espace, un autre profil et une fenêtre privée.
- **À propos de Plume** : les nouvelles versions s'affichent, « Electron est à jour », et, après quelques pages avec publicités, « Plume t'a évité … pubs ce mois-ci. » (rien de compté en navigation privée, PLU-86).
- **Identité visuelle** (PLU-86) : sous Windows 11, le fond d'écran se devine à peine derrière le cadre (Mica), la teinte de l'espace et les contrôles de la fenêtre restent intacts ; une page qui charge montre une petite plume qui se balance dans son onglet ; sans onglet, l'écran d'accueil (plume qui se pose, « Bonjour. » / « Bonsoir Alexandre. » en Instrument Serif, Ctrl K) ; les grands titres (Paramètres, pages d'erreur, boîte vide de Mail) en Instrument Serif ; aucune requête réseau vers une police.

## Hors périmètre V1
Onglets flottants, intégration IA, extensions Chrome, synchronisation, gestionnaire de mots de passe.

Les espaces de travail, d'abord hors périmètre, ont été livrés après la V1 (PLU-27, label v2).
Le gestionnaire de mots de passe, d'abord hors périmètre, a été livré après la V1 (PLU-30, label v2).
Les extensions Chrome, d'abord hors périmètre, ont été livrées après la V1 (PLU-32, label v2) : voir la section « Extensions » du README pour leurs limites.
