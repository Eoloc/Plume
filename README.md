# Plume

Plume est un navigateur web personnel, minimaliste et orienté design, inspiré d'Arc et de Dia.
Il ne réinvente pas le moteur de rendu : c'est une interface soignée construite au-dessus de
Chromium avec [Electron](https://www.electronjs.org/) et TypeScript.

## Prérequis

- Windows 11 (Plume tourne aussi sur Mac : voir « Installer Plume sur Mac »)
- [Node.js](https://nodejs.org/) 22.12 ou plus récent (npm est fourni avec)
- Git
- Pour Windows Hello (PLU-120) et la langue du correcteur (PLU-144) : les outils C++ de Visual
  Studio, charge de travail « Développement Desktop en C++ » (Build Tools ou Community). Sans eux,
  `npm install` et `npm run dev` marchent, avec un avertissement, sans rien demander avant
  d'afficher un mot de passe et sans que le correcteur suive le clavier ; `npm run build` s'arrête.

## Installation

Dans PowerShell :

```powershell
git clone https://github.com/Eoloc/Plume.git
cd Plume
npm install
```

## Lancer Plume en développement

```powershell
npm run dev
```

Une fenêtre Plume s'ouvre ; les modifications de l'interface sont rechargées automatiquement.

Outils de développement : **F12** (ou Ctrl+Maj+I) ouvre ceux de la page, ancrés à droite ; leur
place se règle dans Paramètres > Avancé ou depuis la palette (« Outils de développement à droite /
en bas / dans une fenêtre »). En développement, **Maj+F12** ouvre ceux de l'interface de Plume qui
a le clavier (barre, palette, paramètres…), dans une fenêtre à part.

## Installer Plume

```powershell
npm run build
.\dist\Plume-Setup-0.1.0.exe
```

`npm run build` compile Plume puis produit l'installeur `dist\Plume-Setup-<version>.exe`
(avec [electron-builder](https://www.electron.build), configuré dans `electron-builder.yml`).
L'installation se fait en un clic, sans droits d'administrateur, dans
`%LOCALAPPDATA%\Programs\Plume`, avec un raccourci dans le menu Démarrer et sur le Bureau. Pour
désinstaller : Paramètres Windows > Applications > Plume (les données sont gardées).

- **Installeur non signé** : au premier lancement, Windows SmartScreen affiche « Windows a protégé
  votre ordinateur ». Cliquer sur « Informations complémentaires », puis « Exécuter quand même ».
  La signature du code demanderait un certificat payant ; les mises à jour, elles, s'installent
  sans ce message (voir « Mises à jour de Plume »).
- **Essai sans installer** : `.\dist\win-unpacked\Plume.exe` est la version installée, telle quelle.
- **Données** : la version installée range les siennes dans `%APPDATA%\Plume` ; en développement
  (`npm run dev`, `npm run preview`), Plume utilise `%APPDATA%\Plume-dev`, pour que les deux ne
  se mélangent pas (les cookies de la version installée sont chiffrés, illisibles en
  développement).
- **Un seul Plume à la fois** : relancer Plume ramène sa fenêtre au premier plan (avec un lien,
  il s'ouvre dans un nouvel onglet : voir « Navigateur par défaut »).
- **Verrouillage** : la version installée ne peut pas servir à lancer du code Node, refuse le
  débogueur (`--inspect`, `NODE_OPTIONS`) et ne charge que son archive `app.asar`, vérifiée au
  démarrage ([fuses d'Electron](https://www.electronjs.org/docs/latest/tutorial/fuses)).
- **Icône** (PLU-86) : `build/icon.svg`, une plume lavande à pointe rose aube sur un carré nuit
  violette ; après une retouche, `npx electron scripts/render-icon.mjs` redessine
  `build/icon.png` (Windows) et `build/icon.icns` (macOS).
- **Police des grands titres** : Instrument Serif (licence SIL Open Font License 1.1,
  `src/renderer/fonts/OFL.txt`), embarquée dans Plume, jamais chargée depuis Internet.
- **Icônes de l'interface** (PLU-99) : SVG de
  [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) (Microsoft,
  licence MIT, `src/renderer/icons/LICENSE.txt`), embarqués dans Plume, les mêmes sous Windows,
  macOS et Linux (la police d'icônes de Windows s'affichait en carrés ailleurs). Mode d'emploi en
  tête de `src/renderer/styles/icons.css` ; pour en ajouter une : `src/renderer/icons/SOURCE.md`.
  `npm test` refuse tout retour à la police d'icônes.

## Installer Plume sur Mac

Une seule image disque, `Plume-<version>-universal.dmg`, pour tous les Mac (puce Apple ou Intel),
sous macOS 12 Monterey ou plus récent. Elle ne se fabrique que sur un Mac : c'est GitHub qui
s'en charge (workflow `.github/workflows/mac.yml`).

1. **Récupérer le `.dmg`** : sur GitHub, onglet **Actions** > **macOS**. Pour une branche
   donnée, bouton **Run workflow** ; la construction part aussi d'elle-même quand l'empaquetage
   change. Une fois l'exécution terminée (une dizaine de minutes), télécharger l'artefact
   **Plume-macOS** en bas de sa page : un `.zip` qui contient le `.dmg`. Une version publiée
   (release GitHub) le reçoit aussi. Une fois Plume installé, il télécharge lui-même celui de
   chaque nouvelle version (voir « Mises à jour de Plume »). Sur un Mac, `npm install` puis
   `npm run build:mac` le produisent dans `dist/`.
2. **Installer** : ouvrir le `.dmg` et glisser Plume dans le dossier Applications.
3. **Premier lancement** : Plume n'est pas signé par Apple (il faudrait un compte développeur
   payant), macOS refuse donc de l'ouvrir (« Apple n'a pas pu confirmer que Plume ne contenait
   pas de logiciel malveillant »). Fermer ce message, puis au choix :
   - **Réglages Système** > **Confidentialité et sécurité** : tout en bas, à côté de « Plume a
     été bloqué », cliquer sur **Ouvrir quand même**, puis confirmer avec le mot de passe du Mac ;
   - ou, dans le Terminal : `xattr -dr com.apple.quarantine /Applications/Plume.app`.

   Il faut le refaire après chaque nouvelle version.

Sur Mac :

- **Fenêtre** : les feux tricolores de macOS remplacent les boutons de Plume quand la barre est à
  gauche ou en haut. Barre à droite, en bas ou masquée, Plume affiche ses propres pastilles. Le
  plein écran (bouton vert, Ctrl+Cmd+F) et le double-clic sur la barre sont ceux de macOS.
- **Raccourcis** : **Cmd** (⌘) remplace Ctrl : Cmd+T, Cmd+L, Cmd+W… Exceptions, comme dans
  Safari et Chrome : l'historique s'ouvre avec Cmd+Y (Cmd+H masque l'application), page
  précédente et suivante avec Cmd+[ et Cmd+]. Ctrl+Tab change toujours d'onglet.
- **Fermer la dernière fenêtre** ne quitte pas Plume, qui reste dans le Dock : un clic sur son
  icône rouvre une fenêtre avec les onglets. Cmd+Q quitte Plume.
- **Données** : `~/Library/Application Support/Plume` (`Plume-dev` en développement).
- **Trousseau** : les mots de passe enregistrés et les cookies sont chiffrés avec une clé rangée
  dans le trousseau de macOS (« Plume Safe Storage »). Si macOS demande l'accès au trousseau,
  répondre **Toujours autoriser** ; Plume n'étant pas signé, la question peut revenir après une
  mise à jour.
- **Touch ID** (PLU-120) : demandé avant d'afficher, copier ou exporter un mot de passe enregistré, ou
  le mot de passe de la session sur un Mac sans Touch ID ; voir « Mots de passe ».
- **Remplir depuis le trousseau iCloud** (PLU-114) : dans un champ de connexion, clic droit >
  « Remplir » > « Mots de passe… » (« AutoFill » > « Passwords… » en anglais), puis le compte.
  C'est macOS (Sonoma ou plus récent) qui ajoute cette entrée, ouvre l'app Mots de passe et
  remplit le champ : Plume ne lit pas le trousseau, et rien n'est proposé sans clic droit. Après la
  connexion, Plume peut proposer d'enregistrer le mot de passe dans son propre coffre : « Jamais
  pour ce site » l'évite. Rappel dans Paramètres > Mots de passe, ou « Utiliser le trousseau iCloud » dans la palette.
  L'extension « Mots de passe iCloud » ne peut pas marcher dans Plume : depuis macOS 15.5, Apple
  réserve son programme aux navigateurs d'une [liste signée dans
  macOS](https://github.com/apple/password-manager-resources#how-apple-uses-web-browser-extension-distribution-information),
  ce qui demande un compte développeur Apple.
- **Import depuis un autre navigateur** : Chrome, Edge, Brave et Arc sont cherchés dans
  `~/Library/Application Support`. Safari n'est pas pris en charge.

## Navigateur par défaut

Plume peut ouvrir les liens cliqués dans les autres applications (un mail dans Outlook, Teams,
un PDF, un raccourci) : chacun arrive dans un **nouvel onglet** de la dernière fenêtre normale
utilisée, dans l'espace affiché, fenêtre ramenée au premier plan, que Plume soit déjà ouvert ou non
(lancé par le lien, Plume restaure d'abord sa session puis ajoute l'onglet). Sans fenêtre normale
(seulement des fenêtres privées), une nouvelle s'ouvre.

- **Le choisir** : Paramètres (Ctrl+,) > Général > « Navigateur par défaut » > **Définir par
  défaut**, ou la commande « Définir Plume comme navigateur par défaut » de la palette. Rien
  n'est demandé au démarrage.
  - **Windows** : Windows 10 et 11 ne laissent aucune application se déclarer navigateur par
    défaut toute seule. Le bouton ouvre la page de Plume dans Paramètres Windows > Applications >
    Applications par défaut : y choisir Plume pour **HTTP** et **HTTPS**. L'installeur inscrit
    Plume parmi les navigateurs (`build/installer.nsh`, registre de l'utilisateur, `HKCU`) et l'en
    retire à la désinstallation.
  - **macOS** : le système demande « Utiliser Plume comme navigateur par défaut ? ».
- **État** : la coche « Par défaut » remplace le bouton une fois Plume choisi ; il est relu au
  retour dans Plume. En développement (`npm run dev`, `npm run preview`), rien n'est inscrit et
  le réglage l'indique.
- **Sécurité** : le lien est passé à Plume après `--` (`Plume.exe -- "<lien>"`), il n'est donc
  jamais lu comme une option de Chromium ou d'Electron ; seules les adresses `http:` et `https:`
  sont ouvertes (`src/shared/launch-urls.ts`), tout le reste est ignoré (`file:`,
  `javascript:`, chemins…).
- **Essayer en développement** : Plume lancé (`npm run dev` ou `npm run preview`), dans un autre
  PowerShell, à la racine du dépôt :

  ```powershell
  & .\node_modules\electron\dist\electron.exe . -- https://example.com
  ```

  Cette seconde instance se ferme aussitôt et l'adresse s'ouvre dans un nouvel onglet de Plume.

## Mises à jour de Plume

Plume se met à jour tout seul, comme Chrome ou Brave : il vérifie au démarrage, puis toutes les
quatre heures, si une nouvelle version est publiée dans les
[releases GitHub](https://github.com/Eoloc/Plume/releases) du dépôt.

- **Windows** : la mise à jour se télécharge en arrière-plan. Une fois prête, la barre affiche
  « Mise à jour prête · Redémarrer » sous les téléchargements ; un clic redémarre Plume sur la
  nouvelle version, avec ses onglets (même si « Restaurer la session » est désactivé). Sans clic,
  elle s'installe au **démarrage suivant de Plume** (PLU-139), avant d'ouvrir la fenêtre : une
  petite fenêtre « Installation » s'affiche une dizaine de secondes, puis Plume s'ouvre dans la
  nouvelle version, avec le lien qui l'avait lancé s'il y en a un. Fermer Plume n'installe jamais
  rien. Un seul essai par version : s'il échoue, Plume s'ouvre dans la version actuelle et la barre
  propose toujours « Redémarrer ». **Toujours la dernière version** (PLU-138) : le clic
  vérifie d'abord s'il y a plus récent (5 s au plus, sinon il installe la version prête) ; si oui,
  la ligne montre son téléchargement, puis Plume redémarre tout seul dessus. Sans clic, une
  version plus récente trouvée entre-temps remplace en arrière-plan celle qui est prête ; si ce
  téléchargement échoue, il n'y a plus rien de prêt (electron-updater efface l'ancien installeur
  en commençant) : la ligne revient à « Plume 0.2.0 · Installer ». Paramètres > À propos > **Installer automatiquement**,
  désactivé : Plume prévient seulement (« Plume 0.2.0 · Installer ») et ne télécharge rien avant
  un clic. **PC éteint pendant l'installation** (PLU-139) : juste avant de supprimer l'ancienne
  version, l'installeur s'inscrit dans `RunOnce` (`build/installer.nsh`) ; à l'ouverture de session
  suivante, Windows le relance et il finit seul, sans rien afficher ni ouvrir Plume (une dizaine de
  secondes, pendant lesquelles Plume ne se lance pas encore). **Voir ce qui change** avant d'installer (PLU-127) : le petit bouton étoilé, au survol
  de cette ligne ou au clavier dans la barre latérale, ou le clic droit dans les quatre positions,
  ouvre les notes de la version à venir sans rien installer. L'installeur n'étant pas signé, SmartScreen ne se manifeste qu'à la première
  installation, pas aux mises à jour.
- **macOS** : sans signature Apple, la mise à jour automatique est impossible (Squirrel.Mac
  l'exige). Plume prévient : « Plume 0.2.0 · Télécharger » télécharge le `.dmg` universel de la
  dernière version, vérifiée au moment du clic, comme n'importe quel fichier (dossier choisi,
  « Toujours demander », progression, pause ; PLU-143). Un autre clic pendant ce temps n'en lance
  pas un second. Il reste à l'ouvrir, glisser Plume dans Applications et refaire l'étape du premier
  lancement (« Installer Plume sur Mac »). Si la version n'a pas de `.dmg`, sa page GitHub
  s'ouvre. **Voir ce qui change** ouvre les notes, comme sous Windows.
- **Linux** (quand PLU-36 sera fait) : l'AppImage se mettra à jour comme sous Windows ; pour le
  `.deb`, Plume préviendra seulement, avec un lien vers la release.
- **Rechercher les mises à jour** (palette, ou bouton dans Paramètres > À propos) vérifie tout de
  suite. La section « À propos » donne l'état de la mise à jour et l'heure de la dernière
  vérification. En développement (`npm run dev`, `npm run preview`), rien n'est vérifié.
  Tant qu'aucune release n'est publiée sur GitHub, elle indique « Plume est à jour : aucune
  nouvelle version publiée. » ; en cas d'échec, elle en donne la raison (pas de connexion,
  GitHub injoignable, release incomplète), avec le message d'erreur au survol.

### Publier une nouvelle version

C'est automatique : chaque fusion sur `main` qui change l'application publie une nouvelle version,
une fois la CI passée. Rien à lancer, aucun commit sur `main`.

1. La CI (`.github/workflows/ci.yml`) du commit fusionné réussit.
2. Le workflow **Version automatique** (`.github/workflows/auto-release.yml`) regarde si
   l'application a changé depuis la dernière release : `src/`, `build/`, `resources/`,
   `package.json`, `package-lock.json`, `electron-builder.yml`, `electron.vite.config.*`.
3. Il choisit le niveau (`scripts/release-level.mjs`) : le plus haut des labels de version des
   pull requests fusionnées depuis la dernière release (voir « Numéros de version » ci-dessous).
4. Il calcule le numéro (`scripts/next-version.mjs`) : le plus grand tag `v*` monté à ce niveau
   (`v0.1.4` → `v0.1.5` en patch, `v0.2.0` en minor), crée le tag sur ce commit et lance le
   workflow **Publication** (`.github/workflows/release.yml`).
5. **Publication** crée d'abord la release du tag, en brouillon (une seule par version), puis
   construit l'installeur Windows (avec son `latest.yml`, lu par les Plume installés) et l'image
   disque macOS au numéro du tag et les envoie dans ce brouillon. Elle ajoute les notes de version
   (titres des pull requests fusionnées depuis la version précédente, rangés par niveau :
   « Nouveautés », « Corrections et améliorations », « Maintenance », « Autres » ;
   `.github/release.yml`), vérifie que la release
   contient exactement `latest.yml`, `Plume-Setup-<version>.exe`, son `.blockmap` et
   `Plume-<version>-universal.dmg`, puis la publie.

Ce qui **ne publie rien** : une fusion qui ne change que la documentation (`*.md`, `docs/`), les
workflows (`.github/`) ou `scripts/` ; une CI rouge ; une pull request pas encore fusionnée.

- **Publier à la main, d'un clic** : onglet **Actions** > **Version automatique** > **Run
  workflow**, sur `main`, avec le niveau : `patch` (0.1.4 → 0.1.5), `minor` (→ 0.2.0) ou `major`
  (→ 1.0.0). Publie toujours, même sans changement ; ce niveau l'emporte sur les labels.
- **Passer durablement à 0.2.x** : `npm version minor --no-git-tag-version` dans une pull request
  (`package.json` passe à 0.2.0) ; à sa fusion, 0.2.0 est publiée, puis 0.2.1, 0.2.2…
  `package.json` ne garde que cette base : le numéro de chaque version vient des tags.
- **Avec un tag, comme avant** : `git tag v0.3.0` puis `git push origin v0.3.0` publie cette
  version (plus récente que la dernière release).
- **Si une publication échoue** (construction Windows ou macOS, ou release incomplète : le job
  « Publier la release » liste les fichiers manquants), la release reste en brouillon et rien
  n'est proposé aux Plume installés : page de l'exécution > **Re-run all jobs** (le brouillon
  existant est repris, pas dupliqué). Sinon, ses changements partent avec la version suivante.
- **Si GitHub n'a pas de Mac libre**, il annule « Image disque macOS » au bout de 15 minutes. Le
  workflow **Relance Mac** (`.github/workflows/mac-rerun.yml`, `scripts/rerun-mac.mjs`) relance
  alors l'exécution tout seul, trois fois au plus. Au-delà : page de l'exécution de **Version
  automatique** > **Re-run failed jobs**. Lancer le workflow **macOS** à la main fabrique
  seulement un `.dmg`, sans rien publier.

#### Numéros de version

Chaque ticket est un `patch`, un `minor` ou un `major` (label dans Multica), et sa pull request
porte le label GitHub correspondant : `version: patch`, `version: minor` ou `version: major`
(posé par l'agent, à changer si besoin avant de fusionner ; Dependabot pose `version: patch`).
La question à se poser : **l'utilisateur a-t-il quelque chose de nouveau à découvrir ?**

- `patch` (0.2.3 → 0.2.4) : non. Correction, réglage d'une fonction existante, performance,
  sécurité, mise à jour d'une dépendance.
- `minor` (0.2.4 → 0.3.0) : oui. Nouvelle fonction, commande, panneau ou réglage, comportement
  visible qui change, nouvelle majeure d'Electron, format des données enregistrées qui change.
- `major` (→ 1.0.0) : décidé par Alexandre seul. 1.0.0 quand Plume est prêt pour un usage
  quotidien partagé ; ensuite, un changement qui casse quelque chose pour l'utilisateur.

Plusieurs pull requests dans la même version : le niveau le plus haut l'emporte (major > minor >
patch). Une pull request sans label compte comme `patch`, avec un avertissement dans le résumé de
l'exécution de « Version automatique ». Pour voir, sans rien publier, le niveau qu'aurait la
prochaine version (avec `gh` connecté) :

```powershell
git fetch --tags
node scripts/release-level.mjs v0.1.47 origin/main   # remplacer v0.1.47 par la dernière release
```

Les trois labels se recréent (dans un autre dépôt, ou s'ils ont été supprimés) avec :

```powershell
gh label create "version: patch" --repo Eoloc/Plume --force --color 2DA44E --description "Correction ou réglage : rien de nouveau à découvrir (0.2.3 -> 0.2.4)"
gh label create "version: minor" --repo Eoloc/Plume --force --color 6366F1 --description "Quelque chose de nouveau à voir ou à apprendre (0.2.4 -> 0.3.0)"
gh label create "version: major" --repo Eoloc/Plume --force --color D73A4A --description "Décidé par Alexandre seul : 1.0.0, puis changement qui casse"
```

Le dépôt est public : les Plume installés lisent ses releases sans jeton (aucun n'est inscrit
dans l'application).

## Autres commandes

```powershell
npm run lint        # vérifie la qualité du code (ESLint)
npm run typecheck   # vérifie les types TypeScript
npm test            # tests unitaires (*.test.ts, lanceur de tests de Node)
npm run format      # formate le code (Prettier)
npm run compile     # compile seulement l'application dans out/ (sans installeur)
npm run build:mac   # sur un Mac seulement : image disque dist/Plume-<version>-universal.dmg
npm run preview     # compile puis lance la version compilée
```

## La barre

La barre se place à gauche (par défaut, barre latérale), à droite, en haut ou en bas (barre
fine) ; Ctrl+S la masque, elle ressort au survol du bord.

Le plein écran (vidéo ou F11) ne masque jamais la barre : seul Ctrl+S le fait. Barre masquée, il ne
laisse aucune bordure, la page touche les quatre bords de l'écran ; barre affichée, la vidéo remplit
la zone de l'onglet (`src/main/full-screen.ts`, `src/main/bar.ts`, PLU-126).

Les paramètres, l'historique (Ctrl+H), les favoris (Ctrl+Maj+O) et les téléchargements (Ctrl+J)
s'ouvrent à la place de la page, dans sa carte : la barre reste visible et utilisable (PLU-128,
`src/main/panels.ts`).

- **Ils se ferment** avec Échap, un clic à côté du panneau ou le même raccourci, et dès qu'on
  revient aux onglets : un clic sur un onglet (même celui déjà actif) ou ailleurs dans la barre, qui
  fait aussi son action, Ctrl+Tab, Ctrl+1 à Ctrl+9 ou un glissement à deux doigts. Le clavier va à
  la page affichée.
- **Ils restent ouverts** quand on masque ou affiche la barre (Ctrl+S), change sa largeur, déplace
  un onglet dans la liste, règle le mini-lecteur ou utilise les contrôles de la fenêtre, après un
  clic droit tant qu'aucune entrée du menu n'est choisie, et pour ce qui arrive tout seul (onglet
  qui charge, téléchargement terminé).
- Tant qu'une de ces pages est ouverte, les zones vides de la barre la ferment au lieu de déplacer
  la fenêtre.

Son en-tête réunit les contrôles de la fenêtre, Précédent, Suivant, Actualiser et le **bouton
Apps** (PLU-132) :

- un clic (ou « Ouvrir les applications » dans la palette) en fait sortir une petite bulle avec les
  applications de Plume, Mail, Notes et Tâches. Un clic sur l'une l'ouvre sans fermer la bulle, un
  fond glisse jusqu'à elle ; un clic sur l'application déjà affichée la range. Ctrl+Maj+M,
  Ctrl+Maj+E et Ctrl+Maj+K les ouvrent sans passer par la bulle ;
- sur Tâches, la bulle montre ce qu'il reste à faire aujourd'hui. Ce nombre ne s'ajoute pas à la
  pastille du bouton : elle ne parle que des mails ;
- la bulle rentre dans le bouton quand la souris la quitte (12 px de marge, 220 ms de grâce), avec
  Échap, un second clic sur le bouton ou un clic ailleurs, qui n'est pas perdu. Ouverte sans la
  souris, elle attend. Au clavier : flèches, puis Entrée ;
- bulle ouverte ou application affichée, le bouton est à l'état « sélectionné » ;
- sa pastille donne le nombre de conversations non lues de Principale (PLU-136), tous comptes
  réunis (le même que le titre « Mail (3) »), « 99+ » au-delà de 99, rien à zéro. Elle suit la
  surveillance en arrière-plan de Plume Mail, même jamais ouvert, et apparaît avec une courte
  animation quand un mail arrive. Un point orange signale un compte Gmail à reconnecter ;
- « Afficher le bouton Apps » (Paramètres > Apparence et Paramètres > Mail, activé par défaut) ou
  « Afficher / masquer le bouton Apps » dans la palette le masque. Jamais en navigation privée ;
- en bas de la bulle, « Note rapide » (Ctrl+E, voir la section du même nom) ;
- technique : la bulle est une `WebContentsView` transparente (`src/main/apps-bubble.ts`,
  `src/renderer/apps-bubble.ts`). Le main décide de sa place et de sa fermeture (règles et tests :
  `src/shared/apps-bubble.ts`), en lisant la position de la souris seulement tant qu'elle est
  ouverte. Une vue reçoit tous les clics de son rectangle : ceux qui tombent sur l'ombre sont
  rendus à ce qu'il y a dessous.

Dans une barre latérale étroite, les boutons de l'en-tête rétrécissent un peu plutôt que de
déborder.

### Plusieurs fenêtres

Un onglet glissé hors de Plume s'ouvre dans une nouvelle fenêtre (PLU-137), sans que sa page se
recharge : une vidéo continue, un formulaire reste rempli, l'historique, le zoom, le volume et la
note posée à côté suivent.

- **Sortir un onglet** : le glisser hors de la fenêtre (16 px au-delà du bord), même sur un autre
  écran. Une petite copie suit la souris ; lâchée, la fenêtre s'ouvre dessous, de la taille de celle
  d'où il vient. Échap annule. Une vue partagée saisie par son cadre part entière, un épinglé reste
  épinglé. S'il est seul dans sa fenêtre, c'est elle qui se déplace.
- **Le remettre** : le lâcher sur une autre fenêtre de Plume, qui passe devant et dont la page
  s'allume. Il y arrive en premier, dans l'espace affiché ou, si elle montre un autre profil, dans un
  espace du sien. Une fenêtre qui n'a plus d'onglet se ferme.
- **Sans la souris** : « Déplacer l'onglet dans une nouvelle fenêtre » et « Déplacer l'onglet dans
  l'autre fenêtre », dans la palette et au clic droit sur l'onglet.
- **Ce qui est commun** : espaces, profils, favoris et réglages. Chaque fenêtre a ses onglets.
- **Fermer une fenêtre** quand une autre reste ouverte : ses onglets rejoignent les onglets fermés
  de l'autre (Ctrl+Maj+T les rouvre), ses épinglés passent dans l'autre.
- **Quitter Plume**, ou le redémarrer pour une mise à jour, garde toutes les fenêtres et leur place.
  Au lancement, la dernière utilisée s'ouvre d'abord, les autres derrière elle. Sans « Restaurer la
  session », seuls les épinglés reviennent, dans une seule fenêtre. « Fermer toutes les fenêtres »
  dans la barre des tâches de Windows les garde aussi.
- **Fenêtre privée** : ses onglets n'en sortent pas.

Technique : la page est une `WebContentsView`, retirée d'une fenêtre (`removeChildView`) et posée
dans l'autre (`addChildView`) par `src/main/tabs.ts` ; ce qui l'écoute demande sa fenêtre du moment
(`src/main/page-window.ts`). Pendant le glissement, le main lit la place de la souris à chaque image
(`src/main/tab-tear.ts`) et la copie est une fenêtre transparente que la souris traverse
(`src/main/tab-ghost.ts`). `session.json` (version 3) contient une liste de fenêtres ; les versions
1 et 2 sont toujours lues (`src/main/session-format.ts`).

### Recharger une page (Ctrl+R, Ctrl+Maj+R)

Comme dans Chrome (PLU-115), sur la page affichée :

- **Recharger** (Ctrl+R, F5 ; Cmd+R sous macOS) se sert du cache quand le site le permet ;
- **Recharger sans le cache** (Ctrl+Maj+R, Ctrl+F5, Maj+F5 ; Cmd+Maj+R ou Maj+F5 sous macOS)
  redemande tous les fichiers de la page au serveur. Le cache n'est pas effacé, il est ignoré
  cette fois-ci, puis mis à jour. Dans Plume Mail, la boîte s'actualise ; rien quand les
  paramètres, l'historique, les favoris ou les téléchargements couvrent la page. Depuis une page
  d'erreur, Chromium ne redemande que le document : une fois la page revenue, un second
  Ctrl+Maj+R redemande aussi ses fichiers ;
- **Vider le cache du site et recharger** (palette) efface les fichiers gardés pour ce site, dans
  le profil affiché seulement, puis recharge sans le cache. Les cookies, les connexions et le
  cache des autres sites restent. La barre l'annonce quelques secondes (« Cache de exemple.fr
  vidé »). « Ce site » est l'adresse de la page (`https://www.exemple.fr`) : les fichiers venus
  d'un autre domaine (un CDN) restent en cache, mais sont redemandés par ce rechargement.

Un clic droit sur le bouton Actualiser de la barre propose les trois (sauf dans Plume Mail).

### Adresse et recherche (Ctrl+L, Ctrl+K)

La barre d'adresse est la palette (PLU-92). Une adresse, une recherche ou un favori choisi avec
Ctrl+L ou Ctrl+K :

- **Entrée** l'ouvre dans un **nouvel onglet**, juste après l'onglet actuel, qui reste ouvert ;
- **Ctrl+Entrée** (ou Ctrl+clic ; Cmd sous macOS) l'ouvre dans l'**onglet actuel**, dont la page
  est remplacée ;
- **Alt+Entrée** ouvre toujours un nouvel onglet (l'ancien raccourci, gardé) ;
- un onglet vide (ou l'écran d'accueil) sert lui-même, et l'adresse déjà affichée (Ctrl+L puis
  Entrée) se recharge dans son onglet : jamais d'onglet en double ;
- un favori déjà ouvert dans un onglet y est retrouvé au lieu d'être rouvert.

Un clic sur un favori (PLU-111, `src/shared/bookmark-tab.ts`) cherche son onglet dans l'espace
affiché : celui ouvert depuis ce favori, même s'il a navigué dans le même site (le lien est
enregistré avec la session), sinon celui qui affiche sa page, sinon une page sous son adresse.
**Ctrl+clic** (Cmd+clic sous macOS) ou le clic du milieu ouvre toujours un nouvel onglet, dans la
grille comme dans un dossier.

« Entrée dans la barre d'adresse ouvre » (Paramètres > Général, ou la palette) inverse Entrée et
Ctrl+Entrée. Ctrl+T ouvre toujours un nouvel onglet. Le pied de la palette rappelle ce que font
les deux touches.

**Ordre des résultats** (PLU-130, `src/renderer/palette-ranking.ts`) : taper, Entrée, et c'est ce
qu'on voulait. Dès qu'il y a du texte (Ctrl+L, Ctrl+K, Ctrl+T) :

1. l'**adresse** saisie, si c'en est une (`github.com`, `localhost:5173`) ;
2. la **fonction de Plume que le texte nomme** : « maj », « paramètres », « thème sombre »… ;
3. la **recherche web**, avec le moteur choisi : toujours 1re ou 2e ;
4. les favoris, puis les onglets ouverts, commandes, espaces, profils et mots de passe ;
5. le **passé** : onglets fermés, onglets archivés, historique ;
6. ce qui n'est trouvé que lettre par lettre.

Le texte nomme une commande si son libellé ou l'un de ses noms courants (`names` dans
`src/shared/commands.ts`) commence par lui, et qu'il est entier (« maj »), d'au moins deux mots
(« thème s ») ou, pour un nom d'un seul mot, d'au moins cinq lettres (« param »). Contenir un
mot-clé ne suffit pas : « musique », « page » ou « mot de passe oublié » partent sur le web.
Accents, majuscules, ponctuation et type d'apostrophe ne comptent pas.

L'historique arrive un instant après la frappe, sans changer ni les premières places ni le
résultat choisi. Une ancienne recherche web n'y figure qu'une fois, même si son adresse a changé
d'une fois à l'autre (`src/shared/page-key.ts`).

### Raccourcis clavier (Ctrl+/)

« Raccourcis clavier » (Ctrl+/, Cmd+/ sous macOS ; palette ; menu Aide sous macOS) ouvre les
Paramètres sur la liste de tous les raccourcis (PLU-117), rangés par thème, puis les gestes à la
souris et au pavé tactile. Seuls ceux du système où tourne Plume sont affichés. Le champ de
recherche filtre par nom (« onglet ») ou par touche (« ctrl+maj », « ⌘K »).

La liste est tirée du registre des commandes (`src/shared/commands.ts`) : une commande qui a un
raccourci y apparaît d'elle-même, `npm test` le vérifie. Les gestes, eux, sont écrits dans
`src/renderer/shortcut-list.ts` : en ajouter un là quand Plume en gagne un.

### Zoom d'une page

Ctrl + `+`, Ctrl + `-` et Ctrl + `0` (Cmd sous macOS), Ctrl+molette ou la palette (« Zoom avant »,
« Zoom arrière », « Taille réelle ») changent le zoom de la page, mémorisé par site. À chaque
changement (PLU-116) :

- une **bulle** apparaît en haut à droite de la page : le pourcentage, mis à jour en direct,
  `−`, `+` et « Réinitialiser ». Elle s'efface 1,5 s après le dernier changement, et reste tant
  que la souris est dessus. Elle répond à une action : un site qui s'ouvre à son zoom mémorisé ne
  l'affiche pas ;
- un **badge** (loupe et pourcentage) reste au bout de l'adresse tant que la page n'est pas à
  100 % ; un clic l'y ramène. L'infobulle de l'onglet le rappelle (« Zoom : 125 % »).

La bulle a sa propre vue (`src/main/zoom-bubble.ts`, `src/renderer/zoom-bubble.ts`), chargée au
premier changement de zoom seulement.

### Icônes des sites

L'icône d'un onglet est téléchargée par le main **dans la session de la page**, avec ses cookies
(PLU-109, `src/main/favicons.ts`) : un site qui demande une connexion pour la servir (GitLab privé,
intranet, VPN) la donne aussi à Plume. L'interface reçoit l'image elle-même (`data:image/…`),
jamais une adresse à charger ; les favoris, l'historique, la palette, le mini-lecteur et les
onglets rouverts affichent la même.

- **Ordre** : les icônes annoncées par la page (32 à 64 px d'abord, d'après leur adresse), puis
  `/favicon.ico`, jusqu'à la première qui se charge. Le globe ne reste que si aucune ne se charge ;
  une nouvelle tentative part 5 secondes après, puis à chaque page suivante du même site (on vient
  peut-être de s'y connecter).
- **Sécurité** : `http:`, `https:` et `data:image/` seulement, 256 Ko au plus, format reconnu au
  contenu du fichier, SVG nettoyé (ni script ni ressource externe). Les cookies ne partent que vers
  l'hôte de la page, un de ses sous-domaines ou son domaine parent, redirections comprises.
- **Cache** : en mémoire, par profil (une heure) ; dans `history.sqlite`, une seule fois par icône,
  effacée avec la dernière page qui s'en sert.
- **Limite** : pour un site au certificat accepté à la main (« Continuer vers ce site »), l'icône
  passe par la connexion déjà ouverte par la page ; un serveur qui la ferme aussitôt garde le globe.

### Son des onglets

Un onglet qui joue du son (musique, vidéo, appel) affiche un **haut-parleur** après son titre,
même en arrière-plan ; un onglet dont le son est coupé affiche un **haut-parleur barré**, même s'il
ne joue rien (PLU-77). Dans la barre horizontale, un onglet épinglé, réduit à son icône, le porte
en pastille dans le coin de celle-ci.

- Un clic sur l'icône coupe ou rétablit le son, **sans afficher l'onglet**.
- **Ctrl+M** (comme Firefox) coupe ou rétablit le son de l'onglet actif. Pas de raccourci sous
  macOS, où Cmd+M réduit la fenêtre : la commande reste dans la palette.
- Palette : « Couper / Rétablir le son de l'onglet » et « Couper le son des autres onglets »
  (ceux de la fenêtre qui jouent du son, tous espaces compris ; les onglets silencieux restent
  tels quels). Les deux sont aussi dans le menu du clic droit sur un onglet, le second seulement
  quand un autre onglet joue du son.
- Le son coupé suit l'onglet tant qu'il est ouvert, navigation et vue partagée comprises, mais
  n'est pas retenu au redémarrage, comme dans Chrome. Pareil en navigation privée et pour les
  onglets épinglés.
- Plume Mail n'est pas un onglet : le son des nouveaux mails a son propre réglage.

**Volume de l'onglet** (PLU-96), de 0 à 100 %, sans toucher au réglage du site :

- Curseur à côté du haut-parleur du mini-lecteur (barre latérale) : glisser, cliquer sur le trait,
  molette (±5 %), flèches (±5 %), Début / Fin (0 / 100 %). Il garde sa position quand on coupe le
  son ; le bouger rétablit le son, comme sur YouTube.
- **Molette sur le haut-parleur d'un onglet** (ou sur le lecteur de la barre horizontale) : ±5 %
  par cran, sans faire défiler la liste. Une petite bulle à côté de l'onglet montre la jauge et le
  pourcentage, puis s'efface ; elle apparaît aussi pour les commandes de la palette.
- Palette et menu de l'onglet : « Monter le son de l'onglet », « Baisser le son de l'onglet »
  (±10 %). Pas de raccourci : les touches de volume du clavier règlent celui de Windows.
- Le haut-parleur montre le niveau : deux ondes, une onde sous 50 %, barré à 0 % ou son coupé.
- Le volume suit l'onglet (navigation, mise en veille) et il est **enregistré avec lui** :
  redémarrage, onglet fermé puis rouvert, archivé puis rouvert. Le son coupé, lui, ne l'est pas.
- Chromium n'a pas de volume par page : le script des pages (`src/preload/media-page.ts`)
  multiplie le volume que demande la page (éléments audio et vidéo, iframes comprises) et fait
  passer le son Web Audio par un gain. Le curseur du site ne bouge pas.

### Mini-lecteur

Comme dans Arc (PLU-90) : dès qu'un onglet de la fenêtre a du son, un petit lecteur apparaît
juste au-dessus de « Nouvel onglet » (à droite des onglets dans la barre horizontale), **quel que
soit l'espace ou le profil affiché**. Tous les sons des onglets s'y pilotent (PLU-97), même en
pause ou jamais lancés.

- Il montre la pochette, le titre et l'artiste que la page annonce (Media Session : YouTube,
  YouTube Music, Spotify, Deezer, SoundCloud…), sinon l'icône, le titre de la page et le nom du
  site ; un point de la couleur de l'espace quand l'onglet est dans un autre espace.
- Boutons : lecture / pause, précédent et suivant (seulement si la page les propose), couper le
  son. Un clic sur la pochette ou le titre affiche l'onglet, en changeant d'espace s'il le faut.
  Un titre trop long défile au survol.
- **Lecture aléatoire et répétition** (PLU-103), quand le site les propose (Spotify, YouTube
  Music, SoundCloud, Deezer…) : au survol de la piste en grand (ou au clavier, Tab depuis le
  titre), une petite pilule sort de derrière la pochette, sans rien décaler ; un badge lavande
  reste sur la pochette quand un mode est actif. La Media Session n'ayant pas ces actions, Plume
  clique les boutons du site lui-même et suit leur cycle (Spotify : aléatoire activée,
  intelligente, désactivée ; répétition tout, un titre, désactivée). Aussi dans la palette
  (« Lecture aléatoire », « Répétition ») et au clic droit sur le lecteur. Boutons trouvés par
  leur nom accessible, près des flèches du site, et par quelques sélecteurs connus
  (`MEDIA_MODE_HINTS`, `src/shared/media-modes.ts`, à mettre à jour si un site change les siens).
- **Réunions** (PLU-104) : un onglet dont la page a le micro ou la caméra en marche
  (WorkAdventure, Teams, Google Meet, Jitsi…) entre dans le lecteur, même sans son : titre de la
  page, « Réunion en cours » et la durée de l'appel. À la place des flèches et de la lecture,
  dans la même ligne : micro, caméra et raccrocher (seulement si la page le propose). Micro
  actif : une petite onde lavande respire autour de lui ; coupé, il est barré, avec une pastille
  rouge. Un point rouge reste sur la pochette de la réunion (ou sur « +1 » quand une musique est
  en grand) tant qu'elle dure. Une réunion passe devant une musique en pause, pas devant une
  musique qui joue, et ne peut pas être retirée du lecteur. Palette : « Couper / rétablir le
  micro de la réunion » (Ctrl+Maj+Alt+M), « Couper / rétablir la caméra de la réunion »
  (Ctrl+Maj+Alt+O), « Quitter la réunion » (sans raccourci) ; aussi au clic droit sur le
  lecteur. Barre horizontale : micro et caméra, raccrocher dans la palette. Plume essaie, dans
  l'ordre : la Media Session de la page (Google Meet), les boutons du site (nom accessible,
  `MEDIA_CALL_HINTS` dans `src/shared/media-call.ts`), sinon il coupe la piste lui-même
  (silence, image noire) : l'infobulle dit alors « Coupé par Plume : le site ne le montre pas ».
  Plume ne lit ni n'enregistre le son ou l'image.
- **Barre de temps** sous le titre : temps écoulé et durée ; un clic ou un glissement sur la barre
  va à ce moment de la piste (← et → reculent ou avancent de 10 s, Début revient au début). Pas
  de barre pour un direct ; une page qui ne permet pas de se déplacer garde une barre sans
  poignée. En barre horizontale, un trait fin sous le lecteur.
- **Qui est dans le lecteur** : tout onglet dont la page a un son pilotable, dès son chargement,
  même jamais lancé (un élément audio ou vidéo avec une source, ou une Media Session), et tout
  onglet qu'on entend. Les vidéos décoratives n'y entrent pas : muettes, en boucle sans
  contrôles, ou de moins de 10 s (`isSoundElement`, `src/shared/media.ts`), ni les pages de
  Plume. Un onglet en pause y reste tant qu'il est ouvert sur la même page ; il en sort fermé,
  à une navigation vers une page sans son, ou retiré d'un clic sur × (au survol, ou Suppr,
  palette « Retirer la piste du lecteur ») jusqu'à ce qu'il rejoue. Un onglet entendu sans son
  pilotable (Web Audio d'un jeu) part 30 s après s'être tu. Un onglet restauré pas encore
  chargé n'y est pas : sa page n'existe pas encore.
- **Quelle piste en grand** : ce qui joue (le plus récemment lancé d'abord), puis ce qui est en
  pause (le plus récemment entendu d'abord), puis ce qui n'a jamais été lancé (le plus récent
  d'abord). Les autres pochettes s'empilent derrière celle en grand, avec leur nombre
  (« +2 ») ; la pile se déploie en liste au survol du lecteur ou d'un clic sur le nombre (trois
  lignes visibles, puis elle défile), et se replie quand la souris quitte le lecteur (PLU-112 ;
  pas pendant un glissement ni tant que le menu d'une piste est ouvert). Chaque ligne a sa
  lecture / pause et, au survol, son curseur de volume ; une piste relancée de la liste passe en
  grand. Un égaliseur sur la pochette de ce qui joue, une pochette estompée en pause, un bouton
  lecture d'accent pour ce qui n'a jamais été lancé. En barre horizontale, les autres sons sont
  des pastilles (pochette, lecture / pause), à droite du nombre.
- **Choisir la piste en grand** (PLU-105) : en barre horizontale (haut ou bas), un clic sur une
  pastille la met en grand, avec tous ses boutons, sans la relancer ; sa pochette s'envole
  jusqu'à la place de la piste en grand et l'ancienne se pose dans la liste. Le titre de la
  piste en grand affiche toujours son onglet, le clic droit d'une pastille aussi (« Aller à
  l'onglet qui joue »). En barre latérale, le clic sur une ligne affiche toujours l'onglet ;
  « Mettre en grand » est au clic droit. Palette : « Mettre ce son en grand dans le lecteur »
  (la première piste de la liste). La piste choisie reste en grand, devant tout le reste, tant
  qu'aucune autre ne se met à jouer après ce choix (les voix d'une réunion ne comptent pas) ;
  le choix tombe si on la retire (×), si on ferme son onglet ou s'il change de page
  (`promoteMedia`, `chosenMedia`, `src/shared/media.ts`).
- **Lancer un son jamais lancé** : le gestionnaire « lecture » de la page s'il en a un, sinon
  `play()` sur son élément principal (le dernier entendu, sinon le plus grand vrai son de la
  page : la vidéo de YouTube plutôt qu'un aperçu au survol). Electron laisse les pages jouer
  sans geste de l'utilisateur (`autoplayPolicy` par défaut) ; une page qui refuse quand même
  reste en pause, sans erreur.
- Palette : « Lecture / pause », « Piste précédente », « Piste suivante », « Aller à l'onglet qui
  joue », « Retirer la piste du lecteur », « Revenir au début de la piste », « Reculer de 10
  secondes », « Avancer de 10 secondes ». Elles visent la piste en grand.
- **Touches multimédia** du clavier (lecture / pause, suivant, précédent) : Chromium les gère
  lui-même, comme dans Chrome, et les envoie à la page qui a joué en dernier (en général celle
  du lecteur). Windows affiche aussi son propre petit lecteur près du volume.
- Comment ça marche : Electron ne permet pas au main de piloter la lecture d'une page. Un petit
  script (`src/preload/media-page.ts`), ajouté au tout début de chaque page web, retient les
  boutons que la page déclare à sa Media Session et suit ses éléments audio et vidéo dès qu'ils
  chargent une source ; le lecteur passe par lui. La règle des vrais sons, dans
  `src/shared/media.ts`, lui est prêtée par le preload à travers le pont de `contextBridge`. Il ne change rien au fonctionnement du site, ne s'exécute pas dans les
  pages de Plume, et rien n'est enregistré : titres et pochettes restent en mémoire. La pochette
  est chargée par la barre depuis l'adresse donnée par le site, comme les icônes des onglets.

## Accueil du matin

À la première ouverture de la journée (elle commence à 5 h), un ciel couvre la fenêtre quelques
secondes : une plume se pose sur un nuage, Plume te salue, puis tout s'écarte. Aube, après-midi ou
nuit étoilée selon l'heure.

- **Il ne fait pas attendre** : les onglets se chargent dessous. Un clic, une touche ou la molette le
  termine aussitôt, et ce qui est tapé arrive dans la page (ou dans la palette, si elle est ouverte).
- **Jamais** dans une fenêtre privée, quand Plume est ouvert par un lien, ni au redémarrage qui suit
  une mise à jour : il attend alors le prochain lancement.
- **Le désactiver** : Paramètres > Général > « Accueil du matin ».
- **Le revoir** : « Rejouer l'accueil du matin » dans la palette (Ctrl+K).

En développement, une variable le joue à chaque lancement, sans l'enregistrer :

```powershell
$env:PLUME_ACCUEIL = "1"     # ou "aube", "jour", "nuit" pour choisir l'ambiance
npm run dev
Remove-Item Env:PLUME_ACCUEIL  # pour revenir à une fois par jour
```

## Petits bonheurs

Quatre petites animations dans la barre, une seule à la fois, sans son et sans jamais faire
attendre : une étoile éclot dans la tuile d'un nouveau favori, une plume se couche dans l'indicateur
quand un fichier est arrivé, un nuage emporte les onglets inactifs rangés, et au premier lancement
après une mise à jour Plume mue. L'annonce « Plume a mué, c’est à jour. » dit alors que la mise à jour
est faite ; un clic ouvre les notes de la version et la retire, sinon elle part seule après 10 s.

Rien ne joue barre masquée ; avec le réglage Windows « Effets d'animation » coupé, il ne reste que
des fondus. La dernière version lancée est notée dans `version.json`, dans le dossier de données.

## Imprimer et enregistrer en PDF

Comme dans Chrome (PLU-76), sur la page affichée (en vue partagée, celle qui a le clavier) :

- **Imprimer…** (Ctrl+P, Cmd+P sous macOS ; palette ; clic droit sur la page) ouvre la boîte
  d'impression du système : imprimante, pages, copies. Electron n'a pas l'aperçu de Chrome. Sous
  Windows, l'imprimante « Microsoft Print to PDF » enregistre aussi un PDF. En développement, la
  boîte s'intitule « Electron – Imprimer » ; c'est « Plume » dans la version installée.
- **Enregistrer la page en PDF…** (palette ; clic droit) ouvre « Enregistrer sous » dans le
  dossier de téléchargement, avec le titre de la page comme nom (caractères refusés par Windows
  retirés), puis écrit la page en A4, arrière-plans compris, marges par défaut. Le PDF rejoint
  la liste des téléchargements : la barre l'annonce quelques secondes (« PDF enregistré »), et
  la page des téléchargements (Ctrl+J) ou la palette (« Ouvrir le fichier téléchargé »,
  « Afficher le téléchargement dans le dossier ») l'ouvrent. Depuis une fenêtre privée, il n'apparaît que dans
  celle-ci et n'est pas retenu.
- Les deux sont grisés (et absents de la palette) sur un onglet vide, sur le code source d'une
  page et sur Plume Mail, dont Ctrl+P imprimerait toute l'interface (« Imprimer un mail »
  viendra à part). Un échec affiche un message ; annuler la boîte n'en est pas un.

Code : nom du fichier et pages imprimables dans `src/shared/print.ts` (testés par `npm test`),
impression et PDF dans `src/main/print.ts`.

## Pages d'erreur

Electron n'affiche pas les pages d'erreur de Chrome : sans elles, une page qui ne se charge pas
resterait blanche. Plume pose donc sa propre page d'erreur sur la page (PLU-74), en français,
dans ses thèmes clair et sombre. L'adresse reste celle demandée (barre, palette, session), et
**Recharger** (Ctrl+R, F5, palette) la réessaie. Un échec n'entre pas dans l'historique.

| Ce qui arrive                                                  | Ce que Plume affiche                                                                       |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Pas de connexion                                               | « Pas de connexion Internet » ; la page se recharge toute seule quand la connexion revient |
| Faute de frappe, site disparu                                  | « Ce site est introuvable », avec « Rechercher « exemple.fr » » (moteur des paramètres)    |
| Site qui refuse la connexion, trop lent, redirections sans fin | Un message adapté et Recharger                                                             |
| Certificat invalide (expiré, autosigné…)                       | « Connexion non sécurisée », avec Retour (ou Fermer l'onglet)                              |
| Page plantée                                                   | « Cette page a planté » (ou « …, faute de mémoire »), avec Recharger                       |
| Page bloquée (script qui tourne en boucle)                     | Un bandeau « Cette page ne répond pas · Attendre · Recharger »                             |

- **Penser au VPN** (PLU-113) : pour un site introuvable, injoignable ou trop lent, une adresse
  qui ressemble à un site interne (nom sans point comme `frx-a1-git-01`, fin en `.local`, `.lan`,
  `.corp`, `.internal`, `.intra`, `.home.arpa`, adresse IP privée) affiche d'abord « Vérifie que
  ton VPN est connecté » ; les autres sites l'ajoutent en seconde phrase (rien pour `localhost`).
  Tant que la page d'erreur est affichée, Plume relève les réseaux du PC toutes les 3 s, sans
  requête : dès qu'ils changent (VPN qui se connecte), elle réessaie la page, quatre fois au plus
  en une trentaine de secondes. Un onglet en arrière-plan le fait quand on y revient. Un VPN qui
  n'ajoute aucune interface réseau à Windows n'est pas vu : il reste **Recharger**.
- Sous **Détails**, le code de l'erreur (`net::ERR_NAME_NOT_RESOLVED`…). Pour un certificat
  invalide, « Continuer vers ce site (dangereux) » accepte ce certificat-là, pour ce site
  seulement, jusqu'à la fermeture de Plume (rien n'est enregistré). Jamais pour Plume Mail.
- Un onglet planté en arrière-plan affiche une icône d'alerte rouge dans la barre ; il se
  recharge tout seul quand on l'affiche, comme dans Chrome.
- Même comportement dans la vue partagée, les onglets épinglés, l'aperçu d'un lien et les
  fenêtres privées. Pour Plume Mail, seul le plantage est concerné.

Code : classement des erreurs et textes dans `src/shared/page-errors.ts` (testés par
`npm test`), suivi des pages dans `src/main/page-errors.ts`, certificats acceptés dans
`src/main/certificates.ts`, page d'erreur dans `src/renderer/error.html`, sa petite scène et ses
nuages (PLU-125) dans `src/renderer/error-sky.ts`.

## Profils et espaces

Comme dans Arc, il y a deux niveaux :

- un **profil** est une personne : son nom, sa couleur et ses connexions aux sites (cookies,
  cache, stockage des sites, mots de passe enregistrés, extensions). On peut ainsi être connecté
  à deux comptes d'un même site, un par profil ;
- un **espace** est un dossier d'onglets du profil (Perso, Projets, Lecture…) : son nom, sa
  couleur (celle du cadre de la fenêtre) et ses onglets, épinglés compris. Les espaces d'un même
  profil partagent ses connexions.

Il y a toujours au moins un profil, et au moins un espace par profil.

- **Changer d'espace** (dans le profil affiché) : glisser à deux doigts vers la gauche ou la
  droite sur les onglets (barre latérale), cliquer sur une pastille en bas de la barre,
  Ctrl+Maj+Alt+← / →, Ctrl+1 à Ctrl+9, ou « Aller à l'espace… » dans la palette.
  Au premier et au dernier espace, les onglets s'écartent un peu puis reviennent seuls (PLU-110).
- **Changer de profil** : cliquer sur son nom en haut de la barre (menu des profils), sur les
  flèches ‹ › qui l'entourent au survol, glisser à deux doigts sur ce nom, Ctrl+Maj+Alt+↑ / ↓,
  ou « Aller au profil… ». Le profil s'ouvre sur le dernier espace qu'on y a affiché.
- **Nouvel espace** / **Nouveau profil** (palette, menu du nom) : on saisit son nom, puis sa
  couleur. Un nouveau profil a ses propres connexions et un premier espace « Perso ».
- **Couleur de l'espace** / **Couleur du profil** (palette, PLU-108) : une grille de 27 couleurs
  prêtes, chacune avec son nom (Jade, Saphir, Mimosa…), une rangée par famille. En passant sur une pastille (souris ou flèches), la fenêtre prend
  la couleur ; Entrée ou un clic la garde, Échap rend celle d'avant. Taper un nom, même
  courant (« bleu », « jaune »), filtre la grille. Les comptes de Plume Mail utilisent les mêmes couleurs
  (Paramètres > Mail, pastille du compte). Pour en ajouter une : une entrée dans
  `src/shared/space-colors.ts`, dont les commandes et la grille sont tirées ; `npm test` vérifie
  que le texte de la barre y reste lisible et qu'elle se distingue des autres.
- **Couleur personnalisée** de l'espace ou du profil (PLU-118) : la case « Personnalisée… » de la
  grille, ou la commande de la palette, ouvre un cercle de couleurs. L'angle donne la teinte, la
  distance au centre l'intensité. On y fait glisser sa pastille (ou ← → et ↑ ↓, Maj pour un plus
  grand pas) et le cadre change en direct ; lâchée tout près d'une couleur prête, elle s'y aimante.
  Entrée, « Choisir » ou un clic à côté garde la couleur, Échap rend celle d'avant. Les six
  dernières sont proposées sous le cercle (`custom-colors.json`). La couleur s'enregistre dans
  `spaces.json` sous la forme `{ "hue": 210, "intensity": 0.6 }` ; `src/shared/custom-color.ts` en
  tire le cadre, toujours de la même clarté dans chaque thème et de couleur plafonnée. Le dessin
  (deux canvas) est dans `src/renderer/color-wheel-scene.ts`.
- **Déplacer l'espace vers le profil…** : l'espace et ses onglets passent dans un autre
  profil ; ses pages se rouvrent avec les connexions de celui-ci.
- **Envoyer un onglet vers un autre espace** (PLU-106) : glisser l'onglet sur la pastille de
  l'espace (on reste où on est), s'attarder dessus (la fenêtre passe à l'espace et on lâche
  l'onglet où on veut dans sa liste), clic droit sur l'onglet > « Envoyer vers l'espace », ou
  « Envoyer l'onglet vers l'espace… » dans la palette. Maj enfoncée au dépôt ou au clic : on
  suit l'onglet. La barre annonce « Envoyé vers … · Y aller ». L'onglet arrive en tête des
  onglets non épinglés (en dernier des épinglés s'il l'est) ; le cadre entier d'une vue
  partagée glissé sur une pastille part avec ses deux onglets. Dans le même profil, rien ne se
  recharge (une musique continue) ; vers un autre profil, la page se rouvre avec les
  connexions de celui-ci, son historique gardé.
- **Supprimer le profil** : après confirmation, ses espaces disparaissent (leurs onglets
  rejoignent les onglets archivés) et ses données de connexion sont effacées.
- **Paramètres des profils** : les profils et leurs espaces, et de quoi les gérer.

Les favoris, l'historique et les onglets archivés sont communs à tous les profils.

Stockage : `%APPDATA%\Plume\spaces.json` (version 2 : profils, puis espaces avec leur
`profileId`). Chaque profil garde une session Chromium fixée à sa création (`session`, son nom
sur le disque) : le renommer ne déplace rien. Le profil créé avant PLU-45 utilise la session par
défaut (`session: null`). À la mise à jour depuis l'ancien format (un espace = un profil,
PLU-43), chaque session devient un profil avec ses espaces, sans toucher aux données ; une copie
de l'ancien fichier est gardée dans `spaces.v1.json`.

## Mots de passe

Plume enregistre et remplit les mots de passe des sites (Paramètres > Mots de passe), dans un coffre
par profil, chiffré par le système.

**Windows Hello ou Touch ID avant de les montrer** (PLU-120) : afficher, modifier, copier ou exporter
un mot de passe demande d'abord le visage, l'empreinte ou le code PIN (Windows), Touch ID ou le mot de
passe de la session (macOS).

- Une réponse acceptée vaut 60 secondes pour afficher, modifier et copier ; l'export la redemande
  toujours. Verrouiller la session ou mettre l'ordinateur en veille y met fin et masque les mots de
  passe affichés.
- Annuler ne montre, ne copie et n'exporte rien.
- Rien de configuré sur l'ordinateur (pas de Windows Hello, pas de mot de passe sur le Mac) : Plume
  montre les mots de passe comme avant, et les paramètres le disent.
- « Demander Windows Hello » (ou « Demander Touch ID ») se désactive dans Paramètres > Mots de passe,
  après une dernière vérification.
- Remplir un formulaire ne demande rien.

**Limites** : cette vérification protège contre quelqu'un devant ta session ouverte, pas contre un
logiciel malveillant qui y tourne. Quelqu'un devant l'écran peut encore remplir un site, puis lire le
champ avec les outils de développement. Et si tu quittes Plume pendant que Windows Hello est ouvert, sa
fenêtre reste à l'écran : « Annuler » la ferme.

Côté code : la logique est dans `src/shared/user-verification.ts`, la demande dans
`src/main/user-verification.ts`. Electron ne propose que Touch ID : Windows Hello passe par un module
natif (`native/user-verification/windows.cpp`), compilé par `scripts/build-user-verification.mjs`
pendant `npm install` et copié à côté de `app.asar`. Dans Plume installé, si ce fichier manque, les mots
de passe restent masqués : le supprimer ne contourne pas la protection.

## Extensions du Chrome Web Store

Plume installe les extensions **Manifest V3** du [Chrome Web Store](https://chromewebstore.google.com) :

- depuis la page d'une extension, avec le bouton « Ajouter » du store ;
- ou depuis la palette (Ctrl+K) : « Installer une extension », puis coller l'adresse de sa page.

Une fenêtre de confirmation dit ce que l'extension pourra faire. Les extensions se gèrent dans
les paramètres, section « Extensions » (activer, désactiver, options, autorisations, supprimer).
Celles qui ont un bouton se retrouvent derrière le bouton Extensions (la pièce de puzzle, au bout
de l'adresse) ; on peut en épingler trois au plus à côté de lui.

Fonctionnement et limites constatées (Electron 45) :

- **Par profil** : chaque profil a ses propres extensions (communes à ses espaces), rangées dans
  `%APPDATA%\Plume\Extensions\`. Leurs choix (désactivées, épinglées) sont dans
  `%APPDATA%\Plume\extensions.json`.
- **Jamais en navigation privée**, et **jamais dans les pages de Plume** (barre, palette,
  paramètres…), qui ont leur propre session.
- **Manifest V2 refusé**, comme dans Chrome. En pratique, le store ne fournit déjà plus ces
  extensions (essai avec uBlock Origin classique) : le téléchargement échoue avant même la
  vérification, et Plume l'annonce.
- **uBlock Origin Lite s'installe mais ne bloque rien.** Electron n'applique pas les listes de
  règles intégrées des extensions (`declarativeNetRequest`), et le service worker de uBOL plante
  au démarrage (`chrome.commands` absent). Comme toute extension de blocage active, il remplace
  pourtant le bloqueur intégré de son profil (le panneau du bloqueur et les paramètres le
  signalent) : **mieux vaut garder le bloqueur intégré** et ne pas installer de bloqueur en
  extension.
- **`chrome.webRequest`** : tant que le bloqueur intégré est actif dans un profil, les extensions
  de ce profil ne reçoivent pas les requêtes (le filtrage d'Electron passe avant le leur).
- **Gestionnaires de mots de passe** : ils fonctionnent à côté de celui de Plume ; les deux
  peuvent proposer de remplir le même champ. Le lien avec leur application de bureau
  (`nativeMessaging`) passe par les programmes déclarés pour Chrome dans Windows.
- **Liaison avec une application de bureau** (PLU-121) : Plume remplace celle de la bibliothèque,
  qui ne trouvait le programme que sur un Windows en anglais et abîmait les messages avec accents,
  découpés ou collés. `src/main/native-host.ts` cherche le programme dans le registre (utilisateur
  puis ordinateur, 32 puis 64 bits, comme Chrome), vérifie que son manifeste autorise l'extension, le
  lance et échange les messages (1 Mo au plus venant du programme) ; `src/main/native-messaging.ts`
  le relie aux extensions. Une conversation ouverte garde l'extension active, comme dans Chrome.
- **Popups** : chacune s'ouvre dans une petite fenêtre au coin de la page, qui se ferme quand
  elle perd le focus.
- **Non pris en charge** : panneau latéral (`sidePanel`), raccourcis clavier des extensions
  (`chrome.commands`), fenêtres ouvertes par une extension (`chrome.windows.create`),
  autorisations demandées après coup (`chrome.permissions.request`, toujours refusées),
  synchronisation entre appareils (`chrome.storage.sync` reste local).
- **Échecs d'installation** (PLU-107) : Plume répond lui-même au bouton « Ajouter » du store
  (canal `chromeWebstore.beginInstall`, repris à la bibliothèque) ; chaque échec s'affiche sur la
  page avec un message en français (« déjà installée mais désactivée », téléchargement
  impossible…), et Plume propose alors l'installation directe, celle de la palette. Une extension
  désactivée se réactive depuis le bouton « Ajouter ». L'icône de la confirmation est chargée par
  la session du profil (proxy et certificats du système) ; si elle ne vient pas, la confirmation
  s'affiche sans elle.
- **Journal des installations** : chaque tentative (store, palette, installation directe, mises à
  jour) est notée dans `%APPDATA%\Plume\extensions.log` (date, profil, extension, résultat,
  message d'erreur complet ; 512 Ko au plus, puis `extensions.1.log`). Un échec de la liaison avec
  une application de bureau y est noté aussi (« introuvable », « non_autorisée », « arrêt »…), sans
  le contenu des messages, et une fois toutes les 10 minutes au plus s'il se répète. « Ouvrir le
  journal des extensions » (palette, ou Paramètres > Extensions) l'ouvre pour le transmettre.
- **Mises à jour** automatiques une minute après le démarrage, puis toutes les 5 heures ; la
  commande « Mettre à jour les extensions » les cherche tout de suite.
- **Téléchargement des paquets** (PLU-142) : uniquement depuis les serveurs de Google, en HTTPS,
  par le réseau de Chromium (`fetch` de la session du profil) : mêmes certificats et même proxy
  que les pages. La bibliothèque passait par le `fetch` de Node, qui ignore les certificats du
  système : derrière un antivirus ou un proxy qui inspecte le HTTPS, rien ne s'installait.
  `src/main/extension-store.ts` télécharge et cherche les mises à jour ;
  `src/main/extension-crx.ts` n'accepte qu'un paquet CRX3 dont l'identifiant est celui demandé,
  tiré de sa clé publique, et dont la signature est valide.
- Les deux bibliothèques utilisées (`electron-chrome-extensions`, `electron-chrome-web-store`)
  ont leur version figée dans `package.json` : Plume s'appuie sur une partie interne de la
  première pour dessiner les boutons et répondre à la liaison avec les applications de bureau
  (`ctx.router`, canaux `crx-native-msg-…`), et remplace la réponse de la seconde au bouton « Ajouter »
  (elle n'enregistre ce canal qu'une fois) et ses téléchargements ; à revérifier à chaque mise à jour.

## Connexion Google

Google refuse la connexion (« Ce navigateur ou cette application ne sont peut-être pas
sécurisés ») dans ce qu'il prend pour une application qui embarque des pages web. Plume se
présente donc comme Chrome, dans toutes les sessions (profils, navigation privée) :

- **Identifiant du navigateur** (user agent) : celui de Chrome, au format réduit
  (`Chrome/<majeure>.0.0.0`), sans « Electron » ni « Plume » (`chromeUserAgent()`,
  `src/main/web-session.ts`). Les Client Hints (`Sec-CH-UA…`, `navigator.userAgentData`) sont
  ceux de Chromium, de la même version : ils restent cohérents sans être réécrits.
- **Objet `window.chrome`** : sur accounts.google.com seulement, `src/preload/chrome-page.ts`
  recrée `chrome.app`, `chrome.csi` et `chrome.loadTimes`, que Chrome ajoute à Chromium. C'est
  leur absence qui fait refuser la connexion.
- **Fenêtres de connexion** : un `window.open` avec des dimensions (« Se connecter avec
  Google » sur un autre site) s'ouvre dans une petite fenêtre qui garde son lien avec la page
  et se ferme toute seule (`src/main/popup-window.ts`). Les autres liens restent des onglets.

À revérifier après chaque montée de version d'Electron : Google peut changer ses contrôles.

## Vidéos protégées (Netflix, Widevine)

Netflix, Prime Video, Disney+, Canal+, Spotify et la plupart des plateformes payantes chiffrent
leurs vidéos ou leur musique (DRM) : pour les lire, le navigateur a besoin de **Widevine**, le
module de déchiffrement de Google. L'Electron officiel ne le fournit pas (Netflix s'arrête sur
l'erreur M7701-1003) : Plume utilise donc l'Electron de castlabs,
[ECS](https://github.com/castlabs/electron-releases) (« Electron for Content Security »), le même
Electron avec Widevine en plus (PLU-94).

- **Installation de Widevine** : au premier lancement, Plume le télécharge depuis les serveurs de
  Google, sans retarder l'ouverture de la fenêtre (une à deux secondes ; une page déjà ouverte le
  trouve dès qu'il est là). Il se met ensuite à jour tout seul, comme dans Chrome. Sans réseau,
  Plume réessaie de lui-même. Sa version est dans Paramètres > À propos (ligne « Widevine ») et
  dans le journal du main (« Plume : Widevine prêt en … ms »).
- **Autorisation** : les sites obtiennent les clés de déchiffrement sans rien demander, comme dans
  Chrome (réglage « Contenu protégé »), dans tous les profils, espaces et fenêtres privées ;
  jamais les interfaces de Plume ni Plume Mail (`src/shared/permission-defaults.ts`).
- **Signature VMP** (Verified Media Path) : Netflix, Disney+ et Prime Video ne donnent la clé
  d'une vidéo qu'à un navigateur signé, qui prouve qu'il n'a pas été modifié pour copier les
  vidéos. Chaque version publiée de Plume est signée par **EVS**, le service gratuit de castlabs,
  pendant sa construction (`scripts/vmp-sign.mjs`, appelé par electron-builder ; voir plus bas).

### Ce qu'il faut faire une fois : le compte EVS

C'est Alexandre qui crée le compte et le donne à GitHub ; aucun identifiant n'est jamais écrit
dans le code, les journaux ou les tickets. **À faire avant de fusionner PLU-94** : sans ces
secrets, la publication suivante échoue et sa release reste en brouillon (voulu : une version
sans signature ne lirait plus Netflix).

1. Installer le client EVS ([Python](https://www.python.org/downloads/) 3.7 ou plus récent) :

   ```powershell
   python -m pip install --upgrade castlabs-evs
   ```

2. Créer le compte (e-mail, nom, organisation : « Plume », nom de compte et mot de passe ; un
   code de confirmation arrive par e-mail) :

   ```powershell
   python -m castlabs_evs.account signup
   ```

3. Donner le compte à GitHub : dépôt > **Settings** > **Secrets and variables** > **Actions** >
   **New repository secret**, deux fois : `EVS_ACCOUNT_NAME` (le nom de compte) et `EVS_PASSWD`
   (le mot de passe). Ou, avec GitHub CLI, qui demande chaque valeur sans l'afficher :

   ```powershell
   gh secret set EVS_ACCOUNT_NAME --repo Eoloc/Plume
   gh secret set EVS_PASSWD --repo Eoloc/Plume
   ```

Les jetons d'EVS expirent environ tous les mois : la publication se reconnecte à chaque version
(Windows dans `release.yml`, macOS dans `mac.yml`) et vérifie la signature (`verify-pkg`). Si
elle échoue (« EVS refuse la connexion »), vérifier les deux secrets (mot de passe changé ?),
puis **Re-run all jobs**. Mot de passe oublié : `python -m castlabs_evs.account reset` (ne pas
créer un second compte).

### Signer une construction locale

`npm run build` reste utilisable sans compte : la signature est sautée avec un avertissement
(« Signature VMP sautée »), et Plume lit alors Widevine en test (page de shaka-player) mais pas
Netflix. Pour signer en local, se connecter une fois par mois :

```powershell
python -m castlabs_evs.account reauth
npm run build
```

electron-builder signe alors `dist\win-unpacked\Plume.exe` avant de construire l'installeur. Pour
signer à la main une construction déjà faite (l'installeur, lui, reste non signé) :

```powershell
python -m castlabs_evs.vmp sign-pkg dist\win-unpacked
python -m castlabs_evs.vmp verify-pkg dist\win-unpacked
.\dist\win-unpacked\Plume.exe
```

(`win-unpacked` utilise les données de la version installée, `%APPDATA%\Plume`.) En
développement, `npm run dev` lance l'Electron de `node_modules`, signé pour le développement
seulement : `python -m castlabs_evs.vmp sign-pkg node_modules\electron\dist` le signe pour de
bon, à refaire après chaque `npm install` qui change Electron.

### Vérifier

- **[Widevine VMP Lab](https://castlabs.github.io/wv-vmp-lab/)** (castlabs) : **Load Content**,
  puis lire le journal : `PLATFORM_SOFTWARE_VERIFIED` sur une version signée ;
  `PLATFORM_TAMPERED` (signature cassée ou absente) ou `PLATFORM_UNVERIFIED` signalent un
  problème.
- **[Shaka Player](https://shaka-player-demo.appspot.com)** : un contenu « Widevine » se lit même
  sans signature (serveur de test).
- Netflix, Prime Video, Disney+, Spotify, un film loué sur YouTube, sur la version installée.

### Limites

- **Widevine logiciel (L3)**, comme Chrome sur ordinateur : ni 4K ni HDR ; la définition dépend
  de chaque service et de ce qu'il accorde aux navigateurs (souvent 720p ou 1080p sur Netflix).
  Plume ne fera pas mieux que Chrome.
- **Sans signature VMP de production**, la plupart des services refusent la lecture, ou la
  limitent à une basse définition : la signature n'est pas optionnelle pour Netflix.
- **Fuses** : EVS ne signe qu'un jeu fixe de fuses, exactement celui d'`electron-builder.yml`.
  En ajouter ou en changer un ferait refuser la signature (« Binary signature denied »).
- **Un peu de retard sur Electron** : castlabs reprend chaque version d'Electron quelques jours à
  quelques semaines après sa sortie ; les correctifs de sécurité de Chromium arrivent donc dans
  Plume un peu plus tard qu'avec l'Electron officiel. « À propos » le dit par une note grise (« Une
  mise à jour de sécurité arrive bientôt… »), le détail sous « Détails » ; le rouge est réservé à une
  mise à jour de Plume à installer (PLU-119).
- **Linux** (PLU-36) : Widevine y fonctionne sans VMP, mais Netflix peut refuser ; hors périmètre
  pour l'instant.
- **Electron 46** : ECS n'y installe plus Widevine qu'après `components.whenReady()` (ou
  `components.start()`) ; Plume l'appelle déjà au démarrage (`src/main/widevine.ts`), à
  revérifier lors de la montée.

## Plume Mail

Plume Mail est une page de Plume qui réunit les boîtes de plusieurs comptes (Gmail, Outlook, et
toute autre adresse : iCloud, Orange, Free, OVH…) dans une seule liste. Elle n'existe pas en
navigation privée.

**Un panneau attaché au bouton Apps, pas un onglet** (PLU-82, PLU-132). Mail dans la bulle du
bouton Apps (voir « La barre »), Ctrl+Maj+M, « Ouvrir Plume Mail » dans la palette, `plume://mail`, un lien `mailto:` ou
« Plume Mail : nouveau message » font sortir Plume Mail du bouton : une carte grandit depuis
le bouton jusqu'à la zone des pages, puis la vraie page se pose dessous. Aucune ligne « Mail »
n'apparaît dans la barre d'onglets : Plume Mail n'appartient à aucun espace, ne s'épingle pas,
n'entre pas en vue partagée, ni dans « Aller à l'onglet », l'historique, les onglets fermés ou
archivés.

- Pendant qu'il est affiché, le bouton Apps est à l'état « sélectionné » et aucun onglet n'est actif ;
  l'adresse montre « Plume Mail », Précédent et Suivant sont désactivés (Alt+← garde son rôle
  dans un transfert, PLU-67), Actualiser lance « Plume Mail : actualiser ».
- **Le ranger** : nouveau clic sur Mail dans la bulle, Ctrl+Maj+M à nouveau, Ctrl+W, clic sur un onglet,
  nouvel onglet choisi dans la palette (Ctrl+T), lien ouvert depuis un mail (il arrive à la fin de
  l'espace affiché). La capture de la page rentre dans le bouton pendant que l'onglet d'avant (ou
  celui choisi) réapparaît dessous. Un clic pendant l'animation l'inverse d'où elle en est.
- **Gardé en vie** : la page est créée à la première ouverture, puis seulement masquée ; la
  conversation ouverte et un brouillon en cours sont retrouvés, et la réouverture est immédiate.
- Changer d'espace ou de profil laisse Plume Mail affiché. Affiché à la fermeture de Plume, il
  revient affiché au démarrage (sans animation). L'onglet Plume Mail d'une session d'avant
  PLU-82 n'est pas rouvert.
- Bouton masqué par le réglage : Ctrl+Maj+M et la palette marchent toujours, la carte part de
  l'endroit où serait le bouton. « Réduire les animations » (Windows) : un simple fondu.
- Technique : la page est une `WebContentsView` native, que le CSS n'anime pas. Comme l'aperçu
  d'un lien, un voile transparent (`src/renderer/app-panel.ts`) dessine la carte animée par-dessus
  la zone des pages ; `src/main/app-panel.ts` capture la page (`capturePage()`) et pose ou
  retire la vraie vue au bon moment (`src/main/tabs.ts`, `placeApp`). Logique pure testée :
  `src/shared/app-panel.ts`.

- **Ajouter un compte** (PLU-73) : « Ajouter un compte » (accueil, rail de Plume Mail,
  Paramètres > Mail) ou « Plume Mail : ajouter un compte » dans la palette ouvre la même fenêtre :
  les boutons **Se connecter avec Google** et **Se connecter avec Microsoft**, ou l'adresse mail
  et le mot de passe, rien d'autre. Voir « N'importe quelle adresse mail » ci-dessous.
- **Gmail** : « Se connecter avec Google » (palette : « Plume Mail : se connecter avec Google ») ouvre la page de Google dans un nouvel
  onglet, dans le profil affiché (où l'on est en général déjà connecté à Google) ; l'onglet se
  ferme tout seul une fois le compte connecté. Si Google refuse la connexion dans Plume, la
  page s'ouvre dans le navigateur du système. Nom court (« Perso », « Pro »), couleur et
  « Retirer » se règlent dans Paramètres > Mail ; retirer un compte révoque son accès chez
  Google.
- **Outlook.com et Microsoft 365** (PLU-49) : « Se connecter avec Microsoft » (palette : « Plume
  Mail : se connecter avec Microsoft ») ouvre la page de Microsoft de la même façon. Le compte
  rejoint les autres : boîte réunie, conversations, vrai mail, réponse, archivage, suppression,
  lu / non lu, suivi, nouveaux mails et pastille, comme pour Gmail. Plume Mail passe par
  Microsoft Graph (`src/main/mail/outlook.ts`) et présente chaque message comme un message de
  Gmail (`src/main/mail/outlook-format.ts`) : un fil est une conversation d'Outlook ; archiver
  déplace vers le dossier **Archive** (créé s'il n'existe pas), supprimer vers **Éléments
  supprimés**, et « Suivre » pose l'indicateur de suivi d'Outlook ; « Envoyés », « Tous les
  messages » (tous les dossiers, sans brouillons, corbeille ni courrier indésirable) et
  « Corbeille » correspondent aux dossiers d'Outlook. La recherche accepte la même syntaxe
  (`from:`, `subject:`, `has:attachment`), traduite pour Outlook ; `is:`, `in:` et `label:` n'y
  ont pas d'équivalent et sont ignorés. Limites : un message envoyé depuis un compte Outlook ne
  dépasse pas 3 Mo, pièces jointes comprises (limite d'une requête de Microsoft Graph) ; la
  fraîcheur suit la boîte de réception et les éléments envoyés des 7 derniers jours (requêtes
  `delta`) ; retirer un compte Outlook efface sa connexion dans Plume, mais Microsoft n'offre pas
  de révocation à une application de bureau (voir plus bas).
- **Liste, comme une messagerie** (PLU-61) : deux colonnes, la liste et la conversation. À
  gauche, un rail étroit : « Toutes les boîtes » et chaque compte (pastilles), puis
  Principale, Promotions, Réseaux sociaux et Notifications avec leurs non lus, Envoyés, Tous les
  messages et Corbeille (icônes, libellés en infobulle) ; son bouton du bas, Ctrl+Maj+B
  dans la page ou « Mail : déplier / replier les comptes et les boîtes » le déplie en colonne
  (choix mémorisé). En haut de la liste, la recherche (syntaxe de Gmail en infobulle : `from:`,
  `has:attachment`…) et les pastilles « Tous · Non lus », qui filtrent la boîte affichée. Chaque
  conversation montre un rond d'initiales (couleur tirée de l'adresse ; deux ronds à plusieurs ;
  avec plusieurs comptes, une pastille de la couleur du compte), les personnes sans soi-même
  (« Jean », « Jean et Paul », « Jean, Paul et 2 autres » ; les destinataires dans Envoyés),
  l'heure, puis la dernière phrase (« Toi : … » si elle vient du compte, sans l'historique cité
  que Gmail met dans l'extrait) et l'objet en petit. Non lue : nom en gras et point bleu. Le
  titre de l'onglet compte les conversations non lues de Principale (« Mail (3) »).
- **Principale, Promotions, Réseaux sociaux, Notifications** (PLU-136) : la boîte de réception
  est partagée en quatre boîtes, comme dans Gmail. Plume Mail s'ouvre sur Principale, où va
  **tout ce qui n'est pas dans les trois autres** (mails sans catégorie et onglet « Forums »
  compris) : aucun mail ne peut devenir introuvable. Une conversation est dans une seule boîte,
  celle de son dernier message **reçu** : y répondre ne la déplace pas. Une recherche lancée
  depuis l'une d'elles porte sur les quatre, et chaque résultat hors de Principale dit où il est
  rangé. Seule Principale compte dans la pastille et le titre, sonne et notifie. **Corriger** :
  glisser une conversation (ou celles choisies) sur une boîte, ou « Classer dans… » (V), puis
  « Annuler » si besoin ; une conversation archivée ou rangée dans un dossier revient ainsi dans
  la boîte de réception. Palette : « Plume Mail : Principale », « Plume Mail : Promotions »,
  « Plume Mail : Réseaux sociaux », « Plume Mail : Notifications ».
  - _Gmail_ : Plume suit les libellés `CATEGORY_…` de Gmail et les change quand on déplace un
    mail ; le site et le téléphone montrent le même rangement.
  - _Outlook et IMAP_ n'ont pas ces catégories : Plume classe lui-même, sur cet ordinateur, sans
    rien changer sur le serveur. La première règle qui convient décide : 1. la boîte choisie à la
    main pour cet expéditeur ; 2. quelqu'un à qui l'on a déjà écrit, Principale ; 3. un réseau
    social (Facebook, LinkedIn, Discord…) ; 4. une lettre d'information (`List-Unsubscribe`),
    Promotions ; 5. un envoi automatique (`Auto-Submitted`, `no-reply@`, `notifications@`…),
    Notifications ; 6. le reste, Principale. Déplacer un mail retient le choix pour son
    expéditeur (`%APPDATA%\Plume\mail-categories.json`, oublié quand on retire le compte) : ses
    autres mails suivent. Une boîte clairsemée propose « Chercher dans les mails plus anciens ».
  - Règles pures et testées dans `src/shared/mail-categories.ts`, choix dans
    `src/main/mail/category-choices.ts`. Le cache des fils passe en version 3 (chaque fil garde
    sa boîte) : un cache plus ancien est repris, la liste s'affiche tout de suite et ses fils
    sont relus au fur et à mesure.
- **Une ligne par conversation** (PLU-59) : comme dans une messagerie, une conversation
  n'occupe qu'une ligne, qui remonte en haut à l'heure de son dernier message, avec le nombre
  total de messages. Gmail range une réponse dans un fil à part quand elle n'a pas les en-têtes
  de réponse (mail envoyé par un script, « Re: » écrit à la main) ; Plume Mail réunit ces fils
  à l'affichage, sans rien changer chez Gmail, quand ils ont le même objet (sans « Re: »,
  « TR: », « Fwd: »…), un correspondant commun, que le plus récent est une réponse ou un
  transfert et qu'il commence moins de 60 jours après l'autre. Les lettres d'information et les
  objets vides restent seuls. L'ouvrir montre les messages de tous ses fils (et d'un fil plus
  ancien pas encore chargé, cherché par objet) ; archiver, supprimer, lu / non lu et suivre
  s'appliquent à tous. Une réponse part dans le fil Gmail du message auquel on répond.
  **Changement d'objet** (PLU-65) : Gmail ouvre aussi un nouveau fil quand une réponse change
  d'objet. Plume Mail le rattache à la conversation d'origine quand son premier message y
  répond (en-têtes `In-Reply-To` / `References`) et partage un correspondant avec elle, quels
  que soient les objets et le délai : la ligne prend le nouvel objet, l'en-tête de la
  conversation affiche « Auparavant : « Ancien objet » » et une ligne « Jean a changé l'objet :
  « Nouveau » » marque l'endroit du changement. Un nouveau mail écrit avec « Nouveau message »
  (sans ces en-têtes) reste une conversation à part, comme un transfert (« Fwd: », « TR: ») à
  d'autres personnes. Si le fil d'origine n'est pas chargé dans la liste (recherche,
  « Envoyés »), l'ouverture le cherche dans le compte par son Message-ID (`rfc822msgid:`).
- **Transferts** (PLU-67) : un transfert part à d'autres personnes, c'est donc une conversation
  à part, même quand Gmail le range dans le fil de l'original (c'est le cas d'un transfert fait
  depuis Plume ou Gmail web) : Plume Mail découpe le fil Gmail (`src/shared/mail-forward.ts`).
  Un message est un transfert si son objet commence par « Fwd: », « Fw: », « TR: », « WG: »,
  « RV: »… ou si son texte contient le bloc « ---------- Message transféré --------- » (ou
  « Forwarded message ») ; envoyé à quelqu'un qui n'était pas dans la conversation, il forme la
  sienne, avec les réponses qu'il reçoit (leurs en-têtes le citent). Envoyé aux mêmes personnes,
  il reste une bulle de la conversation. Sous le message transféré, une ligne « Tu as
  transféré ce message à Paul → » ouvre la conversation du transfert ; celle-ci commence par une
  carte « Mail d'origine » (expéditeur, objet, date, deux lignes du texte) qui ouvre l'original,
  mis en surbrillance, et la bulle du transfert ne répète plus le message transféré (le vrai
  mail le montre). L'original est retrouvé par les en-têtes `In-Reply-To` / `References`, sinon
  par le bloc du transfert (recherche `from:` et `subject:`, même date à 5 minutes près) ;
  introuvable (mail transféré par quelqu'un d'autre), la carte n'est pas cliquable. Alt+← (Cmd+[
  sous macOS) ou le bouton retour de la souris ramène à la conversation précédente ; sans lien
  suivi, Alt+← reste « Page précédente ». Ranger (archiver, supprimer, lu / non lu, suivre) la
  conversation d'un fil découpé ne touche que ses messages (`messages.batchModify`). Limite :
  la ligne « transféré à » n'apparaît que pour un transfert dont les en-têtes citent l'original
  et que Plume connaît (même fil Gmail, liste chargée, ou fil du même objet).
- **Par sujet ou par personne** (PLU-64) : le petit sélecteur « Sujet · Personne » en haut de
  la liste (à droite des pastilles ; icônes seules quand la liste est compacte), la commande
  « Plume Mail : regrouper par sujet / par personne » ou Paramètres > Mail choisissent comment
  la liste se range ; le choix est mémorisé (par défaut : par sujet, comme ci-dessus). **Par
  personne**, comme Messenger : une ligne par correspondant ou par groupe de correspondants
  (même ensemble d'adresses, À et Cc compris : Jean seul et Jean avec Paul font deux lignes),
  quels que soient l'objet et la date ; les lettres d'information se rangent par expéditeur
  (une ligne « Le Monde ») et les mails envoyés à soi-même sur la ligne « Toi ». Au plus 50
  fils Gmail par ligne. La ligne montre l'objet du dernier message, le titre de l'onglet compte
  les lignes non lues du mode choisi. Ouverte, la conversation montre tous les échanges avec ces
  personnes ; une petite ligne « Objet : … » signale chaque changement d'objet. Seuls les
  messages les plus récents (une vingtaine) sont lus d'abord : remonter en haut charge les plus
  anciens (« Messages plus anciens » : les autres fils de la ligne, puis la recherche Gmail de
  ces adresses), sans faire sauter la vue. La réponse part dans le fil Gmail du message ouvert
  en vrai mail, sinon du dernier, sous son objet ; « Nouveau sujet » (menu « + ») écrit un
  nouveau mail aux mêmes personnes, avec un objet à saisir. Archiver, supprimer, lu / non lu et
  suivre visent toutes les conversations chargées avec ces personnes (« Archiver les 12
  conversations avec Jean »), avec « Annuler » comme d'habitude. Changer de mode garde la boîte,
  le compte et la recherche ; la conversation ouverte se referme, sauf si la même ligne existe
  dans l'autre mode.
- **Conversation** : un clic sur un fil l'ouvre comme une messagerie instantanée (et le marque
  comme lu) : une bulle par message, les vôtres à droite, sans l'historique cité ni la
  signature, avec leur mise en forme simple (gras, italique, souligné, barré, surligné, listes,
  liens). Les longs messages se replient. Des pastilles signalent les images, les pièces
  jointes et une mise en forme riche (tableaux, couleurs…). Comme une messagerie (PLU-62) : en
  haut, les personnes (ronds et noms, sans vous ; la liste complète en infobulle), l'objet en
  petit dessous ; vos bulles en bleu plein à droite, les autres en gris à gauche, à une largeur
  de lecture confortable ; les messages qui se suivent d'une même personne forment un groupe
  (coupé après une heure d'écart), son nom en tête, son avatar à côté de la dernière bulle et
  l'heure dessous (la date complète en infobulle sur chaque bulle) ; un séparateur entre deux
  jours (« Aujourd'hui », « Hier », « mardi 1 décembre »). Un message reçu pendant la lecture
  (en moins de 30 s, voir « Fraîcheur ») s'ajoute en bas, sans recharger la conversation, et sans
  son ; la vue ne descend que si vous étiez déjà en bas.
- **Vrai mail** : il ne s'ouvre qu'au clic (sur une bulle ou une pastille, ou Entrée sur une
  bulle choisie au clavier), jamais tout seul : une lettre d'information s'affiche en bulle comme
  les autres messages (son texte, replié au-delà d'une douzaine de lignes, et ses pastilles ;
  « Voir le mail » si elle n'est faite que d'images). Il partage alors la zone de lecture, la
  conversation à gauche, le message à droite avec sa mise en forme, ses images et ses pièces
  jointes (« Télécharger » passe par Ctrl+J). On tire l'écart entre les deux pour changer leur
  part ; Échap ou ✕ referme. Dans une réponse, le message précédent cité est replié derrière
  « ··· », comme dans Gmail. La liste des fils reste visible : un clic sur un autre fil l'ouvre
  aussitôt et referme le vrai mail, et le rail reste replié. Quand la fenêtre rétrécit, la liste devient compacte (sans l'objet), puis le rail
  s'efface et la conversation se resserre ; sous 760 px, une seule colonne à la fois (bouton
  retour).
  Les images distantes ne s'affichent d'elles-mêmes que pour les personnes à qui le compte a
  déjà écrit ; pour les autres, « Images masquées · Afficher · Toujours afficher pour cet
  expéditeur ». Le réglage « Afficher les images distantes » (Paramètres > Mail, ou la palette
  « Plume Mail : images distantes… ») propose Correspondants (par défaut), Toujours ou Demander.
- **Répondre** : comme dans une messagerie, une ligne toujours prête en bas de la conversation :
  « + » à gauche, le champ « Message… » (il grandit jusqu'à huit lignes environ, puis défile),
  l'envoi rond à droite. **Entrée envoie**, Maj+Entrée va à la ligne (Ctrl+Entrée envoie aussi) ;
  dans une liste à puces, Entrée crée une puce et une puce vide + Entrée sort de la liste.
  Au-dessus du champ, une ligne discrète dit à qui part la réponse (« À Jean Dupont », « À tous
  (3) ») : un clic déplie les champs À / Cc / Cci, modifiables. Le menu « + » range le reste :
  Répondre, Répondre à tous (sans sa propre adresse), Transférer (avec les pièces jointes du
  message), Nouveau sujet (par personne seulement), Joindre un fichier, Mise en forme (affiche la barre gras / italique / lien / liste ;
  choix mémorisé). Ctrl+B et Ctrl+I marchent sans la barre. Les pièces jointes s'affichent en
  pastilles au-dessus du champ ; un fichier glissé ou une image collée n'importe où dans la
  conversation en devient une. Après l'envoi, le champ se vide et garde le clavier. Le compte
  d'envoi est celui qui a reçu le fil, et l'historique cité (« Le … a écrit : ») est ajouté sous
  la réponse pour le destinataire, sans s'afficher dans la conversation. On répond au message
  ouvert en vrai mail, sinon au dernier.
- **Nouveau message** : bouton discret en haut de la liste, touche C ou « Plume Mail : nouveau
  message » dans la palette. Compte d'envoi (celui choisi à gauche par défaut), À / Cc / Cci,
  objet, mise en forme et Envoyer. Plus proche d'un mail, pour un texte plus long : Entrée va à
  la ligne, **Ctrl+Entrée envoie** (Cmd+Entrée sous macOS). Les adresses se complètent à partir des correspondants des mails chargés (pas
  d'accès aux contacts Google). Le brouillon est enregistré chez Gmail trois secondes après la
  dernière frappe (`drafts.create` puis `drafts.update`) : fermer l'onglet ne perd rien. Fermer
  le panneau affiche 5 s, à côté du bouton « Nouveau message », « Brouillon enregistré ·
  Rouvrir » (rouvre ce brouillon) ; « Supprimer le brouillon », « Brouillon supprimé ».
- **Signature** (PLU-78) : une par compte, dans Paramètres > Mail (bouton « Signature » du
  compte, ou « Plume Mail : signature » dans la palette). Un petit éditeur avec la même mise en
  forme que les mails (gras, italique, lien), vide par défaut, enregistré quand on le quitte ;
  « Ajouter aussi aux réponses et transferts » (activé par défaut). Un compte Gmail a en plus
  « Reprendre la signature de Gmail » : Plume Mail la lit avec l'autorisation déjà accordée
  (`gmail.modify` suffit pour `users.settings.sendAs`), sans en demander de nouvelle ; Microsoft
  Graph ne donne pas la signature d'Outlook, d'où pas de bouton pour Outlook (ni pour IMAP).
  Nouveau message : la signature s'affiche sous le texte, en gris, modifiable pour ce mail
  seulement ; « Retirer pour ce mail » la retire (« Ajouter la signature » la
  remet), et changer de compte d'envoi change la signature. Réponse, transfert et nouveau sujet
  (écrits en bas de la conversation) : elle n'encombre pas le champ ; « + signature », près de
  l'envoi, dit qu'elle sera ajoutée, et un clic la retire pour ce mail (barrée). À l'envoi, le
  main l'ajoute à la fin du texte, avant l'historique cité, telle qu'elle a été écrite, en texte
  comme en HTML (`buildMime`, `src/main/mail/mime.ts`) : aucun séparateur n'est ajouté (des
  tirets « -- », on les met soi-même dans la signature si on les veut). En HTML, elle est
  enveloppée dans un bloc `gmail_signature` (invisible) : Gmail et Plume Mail la replient dans
  les conversations. Elle est gardée en clair avec le compte
  (`mail-accounts.json`, champ `signature` facultatif : un fichier plus ancien se relit tel
  quel), 8 Ko au plus, son HTML nettoyé par le main (`src/shared/mail-signature.ts` : seuls
  gras, italique, souligné, liens http / https / mailto, listes et retours à la ligne restent ;
  pas d'images). « Annuler » l'envoi et les brouillons la gardent telle qu'elle était.
- **Envoi** : le message part au bout de 5 s. La bulle envoyée apparaît tout de suite à
  droite, grisée, avec juste dessous « Envoi dans 5 s · Annuler » (le décompte descend chaque
  seconde), puis « Envoyé » un instant (PLU-71). « Annuler » le retient : la bulle s'en va et le
  texte revient dans la zone d'écriture. Chaque envoi a sa propre ligne : deux messages envoyés
  à la suite restent annulables chacun, et changer de conversation n'arrête rien (en revenant,
  la bulle et sa ligne sont toujours là). Nouveau message : le panneau reste ouvert, figé, avec
  la même ligne à la place des boutons, puis se ferme une fois le message parti. En cas
  d'erreur, la bulle le dit et propose « Réessayer ». Limite de Gmail : 25 Mo de pièces jointes.
- **Ranger** : archiver, supprimer (corbeille, jamais de suppression définitive), lu / non lu,
  suivre (étoile). Au survol d'un fil, en haut de la conversation, dans la palette (« Mail :
  archiver »…, proposées quand Plume Mail est affiché) et au clavier. Sur un seul
  message, depuis l'en-tête du vrai mail : supprimer, marquer non lu. Ctrl+clic et Maj+clic
  choisissent plusieurs fils, à archiver ou supprimer d'un coup. Le fil quitte la liste tout de
  suite, et une ligne fine prend sa place : « Conversation archivée · Annuler » (une seule pour
  plusieurs fils, « 3 conversations archivées »), 8 s, ou tant que la souris est dessus ;
  « Annuler » ou Z le remet à la même place. Si Gmail refuse, le fil revient avec, sous lui,
  « Gmail a refusé : … · Réessayer ». Un message mis à la corbeille laisse de même, à la place
  de sa bulle, « Message placé dans la corbeille · Annuler ». Dans la corbeille, « Restaurer »
  le remet dans la boîte de réception (PLU-72 : chaque message s'affiche là où l'action a eu
  lieu ; seuls l'avertissement d'un lien trompeur et le refus d'une action sur une boîte qu'on
  a quittée restent en bas de la page).
- **Dossiers** (PLU-89) : les libellés Gmail, les dossiers IMAP (OVH, Orange…) et les dossiers
  Outlook déjà créés apparaissent dans la colonne des comptes et des boîtes (dépliée par son
  bouton du bas ou Ctrl+Maj+B ; repliée, une icône « Dossiers » la déplie), sous les boîtes :
  section « Dossiers », groupée par compte dans « Toutes les boîtes » (pastille de sa couleur),
  en arborescence repliable (« Factures/2026 » chez Gmail, le délimiteur du serveur en IMAP, les
  sous-dossiers chez Outlook), avec leurs non lus et, chez Gmail, la couleur du libellé. Ils
  sont relus à l'ouverture de Plume Mail et à chaque actualisation (au plus une fois par minute
  sinon). Un dossier s'ouvre comme une boîte (recherche, défilement, actions comprises).
  **Classer** : « Classer dans… » (V, bouton au survol d'une ligne, en haut de la conversation,
  barre de sélection, palette « Mail : classer dans un dossier… ») ouvre un petit sélecteur
  filtrable. Gmail : des cases à cocher (un fil peut avoir plusieurs libellés ; à moitié cochée
  quand seules certaines conversations choisies l'ont), « Archiver aussi », puis Entrée ou
  « Appliquer ». IMAP et Outlook : un clic déplace (MOVE IMAP, `move` de Graph) et la
  conversation quitte la boîte. Dans les deux cas, ligne fine « Conversation classée dans … ·
  Annuler ». Glisser une conversation (ou celles choisies) sur un dossier du même compte la
  classe aussi. **Créer, renommer, supprimer** : clic droit sur un dossier (« Nouveau
  sous-dossier… », « Renommer… », « Supprimer… »), le « + » de la section ou d'un compte, ou
  « Nouveau dossier « … » » dans le sélecteur. Supprimer demande confirmation : chez Gmail, les
  mails restent (seul le libellé disparaît) ; chez Outlook, le dossier part avec ses mails dans
  les Éléments supprimés (on peut l'en sortir) ; en IMAP, Plume ne supprime qu'un dossier vide
  et sans sous-dossier (DELETE effacerait ses mails pour de bon), sinon il le dit. Sur les
  lignes d'un compte Gmail, de petites pastilles montrent les libellés de la conversation (hors
  dossier ouvert). Logique pure dans `src/shared/mail-folders.ts` (testée) ; page dans
  `src/renderer/mail-folders.ts`. Le cache des fils passe en version 2 (chaque fil garde ses
  dossiers) : un cache plus ancien est repris, ses fils relus la première fois qu'ils
  s'affichent (`src/main/mail/cache-format.ts`).
- **Se désabonner d'une newsletter** (PLU-79) : sous l'objet d'une lettre d'information, un
  lien discret « Se désabonner » (ou « Mail : se désabonner de cette newsletter » dans la
  palette). Un clic le remplace, sur la même ligne, par « Ne plus recevoir les mails de _Nom_ ?
  · Se désabonner · Annuler » (Échap annule) : rien ne part sans ce clic. Plume Mail lit les
  en-têtes `List-Unsubscribe` et `List-Unsubscribe-Post` (RFC 2369 et 8058) du message ouvert
  et choisit, dans cet ordre : **un clic** (adresse `https:` et
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`) : le main envoie lui-même la requête
  `POST` (corps `List-Unsubscribe=One-Click`) depuis une session en mémoire, à part : aucun
  cookie ni identifiant, aucune redirection suivie, 10 s au plus ; **par mail** (`mailto:`) :
  un court message part du compte qui a reçu la lettre, à l'adresse indiquée (montrée dans la
  confirmation), objet repris du lien sinon « unsubscribe » ; **lien seul** (`https:` sans
  `List-Unsubscribe-Post`) : la page du site s'ouvre dans un nouvel onglet, « Confirmez sur la
  page du site ». Une adresse `http:` n'est jamais utilisée. Après : « Désabonnement envoyé ·
  Archiver aussi cette conversation ». Plume retient la demande sur cet ordinateur
  (`%APPDATA%\Plume\mail-unsubscribes.json` : compte, `List-Id` de la lettre sinon adresse de
  l'expéditeur, date ; oublié quand on retire le compte) : le lien devient « Désabonnement
  demandé le 9 déc. » (un clic propose de recommencer). Jamais pour un message marqué
  « Expéditeur non vérifié » (PLU-66) ni dans les spams (courrier indésirable) : s'y
  désabonner confirmerait son adresse à un expéditeur douteux. Gmail, Outlook (en-têtes
  Internet du message) et IMAP, lus seulement à l'ouverture de la conversation : aucun appel de
  plus pour la liste. Logique pure dans `src/shared/mail-unsubscribe.ts` (testée), réseau et
  fichier dans `src/main/mail/unsubscribe.ts`.
- **Liens `mailto:`** : cliqués dans une page web ou dans un mail, ils ouvrent un nouveau
  message prérempli (destinataires, objet, texte), si au moins un compte est connecté ; sinon
  le comportement habituel.
- **Clavier** (jamais pendant la saisie, ni dans la zone de réponse, et sans masquer un
  raccourci de Plume) : dans la liste ↑ / ↓ (ou J / K) et Entrée ; ouvrir une conversation
  donne le clavier à la dernière bulle : ↑ / ↓ entre les bulles et Entrée pour le vrai mail ;
  Échap pour revenir. E archiver, # ou Suppr supprimer, V classer, Maj+U lu / non lu, S suivre, Z annuler
  la dernière action ; R
  répondre, A répondre à tous, F transférer (ou un clic dans le champ) mettent le clavier dans
  la zone de réponse, où les lettres s'écrivent ; C nouveau message. Dans la réponse, Entrée
  envoie et Maj+Entrée va à la ligne ; dans le nouveau message, Ctrl+Entrée envoie. Ctrl+Maj+B
  déplie ou replie le rail (dans la page seulement : les pages web gardent ce raccourci).
- **Fraîcheur** (PLU-68) : Plume surveille lui-même les comptes connectés, que Plume Mail soit
  affiché, rangé ou jamais ouvert : toutes les 30 s si Plume Mail est affiché, toutes
  les 60 s sinon, et tout de suite quand Plume reprend le focus ou que le réseau revient. Seuls
  les changements sont demandés à Gmail (`history.list`, une requête par compte). La liste, la
  conversation ouverte et le titre (« Mail (3) », celui de la fenêtre quand Plume Mail est
  affiché) suivent, même Plume Mail rangé. Hors ligne ou en cas d'erreur, nouvel essai au bout de 1, 2 puis 5 min (jamais en
  boucle) ; un compte à reconnecter n'est plus interrogé. Rien en navigation privée. « Plume
  Mail : actualiser » recharge la liste à la demande.
- **Nouveau mail** : un petit son discret (moins d'une demi-seconde,
  `src/renderer/sounds/new-mail.wav`, fabriqué par `scripts/render-mail-sound.mjs`), un seul par
  actualisation même si plusieurs mails arrivent ensemble, au plus un toutes les 10 s. Seulement
  pour un vrai mail reçu : dans Principale (PLU-136), non lu, ni envoyé par le compte, ni
  brouillon, ni indésirable, ni corbeille ; jamais pour les messages déjà là au premier
  chargement. Pas de son pour un mail que la conversation ouverte montre déjà à l'écran, fenêtre
  au premier plan. Dans Paramètres > Mail et la palette : « Son à la réception d'un mail »
  (activé), « Son aussi pour les lettres d'information » (désactivé : un message avec
  `List-Unsubscribe`), « Notification Windows à la réception » (désactivée). La notification
  montre l'expéditeur, l'objet, la première ligne et le compte (« 3 nouveaux messages » s'il en
  arrive plusieurs) ; un clic met Plume au premier plan et ouvre la conversation dans Plume
  Mail. Elle est muette (le son est celui de Plume) et Windows peut la masquer
  (Paramètres > Système > Notifications, Assistant de concentration). En développement
  (`npm run dev`), Windows l'attribue à « Electron ».
- **Pastille du bouton Apps** (PLU-69, PLU-132) : dans la barre et sur Mail dans la bulle, elle
  compte les conversations non lues de Principale, même Plume Mail jamais ouvert, et un point orange signale un compte à reconnecter. Le main relit ce nombre
  après chaque regard qui trouve du nouveau, après un changement de comptes et peu après une
  conversation lue ou rangée, puis l'envoie à la barre et à la bulle de chaque fenêtre (canal
  `mail-accounts:unread-changed`). Masquable : voir « La barre ».
- **Quotas de Gmail** (PLU-70) : Google accorde 6 000 unités par minute et par compte, et chaque
  appel en coûte (`threads.get` 40, ou 120 pour un fil ouvert ; `threads.list` 10 ;
  `history.list` 2…). Plume s'en tient à 5 500 par minute et par compte, dont l'arrière-plan
  (surveillance, compteur de non-lus, boîtes préparées) ne dépasse jamais 4 000 : il reste de la
  place pour ouvrir trois ou quatre boîtes à la suite (`src/main/mail/quota.ts`, PLU-140).
  Au-delà, une requête attend son tour, celles d'Alexandre (conversation, envoi, rangement,
  recherche) avant la liste, la liste avant l'arrière-plan, au plus 5 à la fois dont 3 en
  arrière-plan. Quand Google
  freine (429, 403 `rateLimitExceeded`) ou a une panne passagère (500 à 504), l'appel est refait
  seul après 1, 2, 4, 8 puis 16 s (ou le délai de `Retry-After`), sans rien afficher ; jamais un
  envoi : le bouton « Réessayer » reste le chemin. Si cela dure, la page le dit : « Le serveur
  de mail ralentit Plume Mail, nouvel essai dans 30 s » ou « Le serveur de mail ne répond pas
  pour le moment ». Pour dépenser moins : les compteurs de non-lus des quatre boîtes ne relisent aucun fil (une
  recherche par boîte, refaite seulement si l'historique de Gmail a bougé, complétée par les fils
  déjà connus ; ceux de Principale sont lus peu à peu en arrière-plan), un regard qui trouve du nouveau ne relit que les fils changés,
  et un mail déjà ouvert ne se relit plus : rouvert, il coûte un regard sur l'historique
  (2 unités) au lieu de 120 (« Mails gardés sur le PC »).
- **Mails gardés sur le PC** (PLU-141, comptes Gmail) : un mail déjà ouvert se rouvre tout de
  suite, même après un redémarrage ou sans réseau, et Plume ne demande plus à Gmail que ce qui a
  changé depuis la dernière fois.
  - **Affiché, puis vérifié.** Le contenu d'un message reçu ne change jamais : il est gardé tel
    que Gmail l'a donné, avant tout nettoyage. Ses libellés et les messages ajoutés ou supprimés
    suivent l'historique (`history.list`). La copie s'affiche d'abord ; si le fil a bougé, la
    conversation se met à jour sans sauter, et un mail supprimé ailleurs le dit. Une réponse
    arrivée se lit seule (60 unités), sans relire le fil.
  - **Au démarrage**, Plume reprend au point de l'historique enregistré avec les fils, dans la
    même transaction : une coupure ne laisse jamais l'un sans l'autre. Point expiré (404, une
    semaine environ) : les listes sont relues, et chaque fil gardé est vérifié avant de
    resservir, par pages de 500 versions (10 unités) ; les contenus restent. Plus de 30 fils
    changés d'un coup : eux seuls sont à vérifier.
  - **Lus d'avance** : les 25 premiers mails de Principale, non lus d'abord, par lots de 10 au
    plus, au plafond de l'arrière-plan. Jamais de pièce jointe ni d'image distante ; les images
    intégrées (8 Mo au plus chacune) sont gardées.
  - **Limites** par compte : 500 Mo et 10 000 conversations ; les moins récemment ouvertes
    s'effacent d'abord, par petits lots. Moins de 5 Go libres sur le disque : plus rien ne
    s'ajoute. Paramètres > Mail montre la place utilisée ; « Vider le cache » (aussi dans la
    palette, « Plume Mail : vider le cache ») efface tout, et retirer un compte efface le sien.
  - **Stockage** : `%APPDATA%\Plume\mail-cache\<compte>.sqlite`, une base SQLite par compte
    (`node:sqlite`). Résumés, contenus et images sont chiffrés (AES-256-GCM) avec une clé
    protégée par `safeStorage` ; seuls restent lisibles des identifiants, des dates, des noms de
    boîtes et des tailles. Sans chiffrement du système, rien n'est enregistré. L'ancien fichier
    `<compte>.cache` est repris puis effacé.
  - **Outlook et IMAP** : leurs résumés sont dans la même base, mais pas le contenu des mails ;
    leurs boîtes se vérifient à chaque démarrage, comme avant.
  - Code : `src/main/mail/mail-store.ts` (la base), `cache-store.ts` (fichiers et limites),
    `thread-cache.ts` (mémoire et confiance), `mail-sync.ts` (suivre l'historique).
- **Changer de boîte sans attendre** (PLU-140) : une boîte déjà lue s'affiche tout de suite
  depuis le cache, à chaque clic ; Plume regarde derrière ce qui a changé et la liste se corrige sans se vider.
  Une boîte jamais lue se remplit au fur et à mesure (fils déjà connus d'abord, puis par groupes
  de 5), et un compte lent ne retient pas les autres. Changer de boîte abandonne la lecture de la
  précédente : ses fils pas encore demandés ne partent plus. Une fois Principale affichée, les
  10 premiers fils des trois autres boîtes se préparent en arrière-plan (410 unités par boîte au
  plus ; Gmail et Outlook, pas les comptes IMAP). Un fil archivé, supprimé ou déplacé dans Plume
  change aussi dans le cache (`src/main/mail/thread-cache.ts`), et revient si le serveur refuse ou
  avec « Annuler » ; un fil rangé ailleurs, même Plume fermé, disparaît dès la première réponse.
- **Journal** : chaque erreur de Google et chaque nouvel essai sont notés dans
  `%APPDATA%\Plume\plume-mail.log` (`Plume-dev` en développement ; 1 Mo au plus, l'ancien devient
  `plume-mail.1.log`) : heure, nom court du compte, appel, code et raison, numéro d'essai, délai,
  unités dépensées dans la minute ; chaque requête retenue plus de 2 s par le budget (appel,
  priorité, durée, unités, PLU-140) ; chaque désabonnement aussi (PLU-79 : méthode et issue,
  « désabonnement un clic envoyé (200) »). Jamais de jeton, d'adresse, d'objet ni de contenu de mail.
  « Ouvrir le journal de Plume Mail » (Paramètres > Mail, palette) l'ouvre.

### N'importe quelle adresse mail (IMAP et SMTP)

Toute adresse qui n'est ni chez Google ni chez Microsoft se connecte avec **son adresse et son
mot de passe** : iCloud, Yahoo, Orange, Free, SFR, La Poste, GMX, un domaine perso (chez OVH,
par exemple), Proton… Plume trouve seul ses serveurs (`src/main/mail/discover.ts`), en
parallèle et dans cet ordre de confiance : le domaine lui-même (« autoconfig »), la base de
Mozilla (ISPDB, qui ne reçoit que le domaine), les serveurs MX du domaine (`asousa.eu` → MX chez
OVH → réglages d'OVH), les enregistrements SRV, Autodiscover, puis une devinette (`imap.`,
`mail.`, `smtp.`) validée par une vraie connexion TLS. Si le DNS du système ne répond pas, les MX
sont demandés à des DNS publics (1.1.1.1, 9.9.9.9, 8.8.8.8), qui ne reçoivent que le domaine.
Une adresse dont le domaine (ou les MX) est chez Google ou Microsoft cache le champ mot de passe
et met leur bouton en avant : **le mot de passe n'est jamais envoyé à Google ou à Microsoft**.

- **Ce qu'il faut faire chez certains fournisseurs** (l'étape s'affiche dans la fenêtre dès que
  l'adresse est reconnue, avec un bouton qui ouvre la bonne page dans un onglet) :
  - **iCloud** (`icloud.com`, `me.com`, `mac.com`, domaines perso iCloud+) : un **mot de passe
    pour les apps**, sur https://account.apple.com › Connexion et sécurité › Mots de passe pour
    les apps (aide : https://support.apple.com/102654). Le mot de passe habituel est refusé.
  - **Yahoo** et **AOL** : un mot de passe d'application, dans la sécurité du compte.
  - **GMX** et **WEB.DE** : activer d'abord l'accès POP3/IMAP dans les réglages de la boîte.
  - **Proton Mail** : l'application **Proton Mail Bridge** (offres payantes), ouverte ; on colle
    le mot de passe qu'elle affiche. Plume se connecte à Bridge en local (127.0.0.1, IMAP 1143,
    SMTP 1025, STARTTLS) ; son certificat auto-signé est accepté **seulement pour 127.0.0.1**,
    et épinglé au premier ajout.
  - Orange, Free, SFR, La Poste, OVH… : rien, l'adresse et le mot de passe habituel.
- **Paramètres avancés** (repliés sous le mot de passe) : serveurs IMAP et SMTP (nom, port,
  SSL/TLS ou STARTTLS) et nom d'utilisateur, remplis par la recherche. Ils ne s'ouvrent seuls
  que si Plume n'a rien trouvé. Jamais de connexion sans chiffrement.
- **Avant d'enregistrer**, Plume se connecte en IMAP puis en SMTP (sans rien envoyer) : un
  mauvais mot de passe n'enregistre rien. Les réglages qui ont marché servent ensuite à tout le
  domaine (un deuxième compte du même domaine est immédiat).
- **Mot de passe** : chiffré par le système (`safeStorage`, comme les jetons), déchiffré
  seulement au moment de se connecter, jamais renvoyé à la page ni écrit dans le journal (les
  traces d'ImapFlow et de Nodemailer sont coupées). Sans chiffrement du système, rien n'est
  enregistré. S'il est refusé plus tard (changé, révoqué), le compte affiche « Reconnecter »,
  qui ne redemande que le mot de passe. Retirer le compte efface son mot de passe et son index.
- **Comment ça marche** (`src/main/mail/imap.ts`) : IMAP (ImapFlow) pour lire, SMTP
  (Nodemailer) pour envoyer, une seule connexion par compte, rouverte seule si elle tombe. IMAP
  n'a pas de fils : Plume les reconstruit (Message-ID, In-Reply-To, References) sur la boîte de
  réception, Envoyés, Archive et Corbeille, à partir d'un index local des messages les plus
  récents (200 par dossier, puis davantage en faisant défiler), enregistré chiffré dans
  `mail-cache\<compte>.imap`. Archiver déplace vers **Archive** (créé s'il n'existe pas),
  supprimer vers la **Corbeille**, restaurer vers le dossier d'origine. Un message envoyé part en
  SMTP après le délai d'annulation, puis est copié dans **Envoyés** si le serveur ne l'y a pas
  déjà mis. Nouveaux mails : IDLE sur la boîte de réception (Plume est prévenu tout de suite),
  et le même regard que Gmail toutes les 30 s / 60 s. La recherche accepte `from:`, `to:`,
  `subject:`, `is:unread`, `is:starred` et du texte libre ; les autres mots de Gmail sont ignorés.
- **Limites** : la recherche ne regarde que la boîte de réception, Envoyés et Archive ; les
  autres dossiers (créés par soi) ne sont pas listés ; les quotas de Gmail (PLU-70) ne
  s'appliquent pas. Les comptes Outlook.com passent par « Se connecter avec Microsoft » :
  Microsoft a coupé la connexion par mot de passe.

### Ce qu'il faut faire une fois, avant de connecter un compte Gmail

Le dépôt est public : l'identifiant du client OAuth de Google n'y est pas. Chacun crée le sien,
gratuitement, pour son usage personnel (aucune validation de Google n'est nécessaire) :

1. Sur https://console.cloud.google.com, créer un projet « Plume Mail ».
2. « API et services » > « Bibliothèque » : activer **Gmail API**.
3. « Google Auth Platform » (écran de consentement) : type d'utilisateurs **Externe**, nom
   « Plume Mail », son adresse comme contact.
4. « Clients » > « Créer un client » : type **Application de bureau**. Copier l'ID client et le
   code secret.
5. « Audience » : **Publier l'application** (passer en production), sans demander de
   validation. En mode « Test », Google coupe la connexion au bout de 7 jours. Une application
   non validée affiche « Google n'a pas validé cette application » : cliquer « Paramètres
   avancés » puis « Accéder à Plume Mail ». C'est normal pour un usage personnel (limite de 100
   utilisateurs). Si Google bloque malgré tout, rester en mode « Test » avec ses deux adresses
   comme utilisateurs test, et reconnecter les comptes chaque semaine (bouton « Reconnecter »).
6. Gmail pro : si c'est un compte Google Workspace d'entreprise, l'administrateur peut bloquer
   les applications non validées. Si la connexion est refusée, il doit autoriser l'ID client
   (console d'administration > Sécurité > Contrôle des accès aux API).
7. Dans Plume : Paramètres > Mail, coller l'ID client et le code secret, puis « Ajouter un
   compte Gmail ».

### Ce qu'il faut faire une fois, avant de connecter un compte Outlook

De même, l'application Microsoft n'est pas dans le dépôt. Son inscription est gratuite, sans
abonnement Azure ni carte bancaire, et sans validation de Microsoft pour un usage personnel :

1. Sur https://entra.microsoft.com (ou https://portal.azure.com, « Microsoft Entra ID »), se
   connecter avec un compte Microsoft (le compte Outlook.com convient ; sans annuaire,
   Microsoft en crée un, gratuit).
2. « Applications » > « Inscriptions d'applications » > « Nouvelle inscription » : nom
   « Plume Mail » ; types de comptes : **Comptes dans un annuaire organisationnel et comptes
   Microsoft personnels** (Outlook.com et Microsoft 365) ; URI de redirection : plateforme
   **Client public/natif (mobile et bureau)**, adresse `http://localhost`. Inscrire.
3. Page de l'application, « Vue d'ensemble » : copier l'**ID d'application (client)**.
4. « Authentification » : vérifier que `http://localhost` figure sous « Applications mobiles et
   de bureau », puis, dans « Paramètres avancés », mettre **Autoriser les flux de clients
   publics** sur **Oui**. Enregistrer. Aucun code secret n'est nécessaire.
5. « Autorisations des API » : « Ajouter une autorisation » > Microsoft Graph > Autorisations
   déléguées : `Mail.ReadWrite`, `Mail.Send`, `offline_access` et `User.Read` (déjà présente).
   Microsoft les demandera aussi à la première connexion.
6. Compte professionnel (Microsoft 365) : selon les règles de l'organisation, l'administrateur
   doit approuver l'application (Microsoft Entra > Applications d'entreprise > Plume Mail >
   Autorisations > « Accorder un consentement administrateur »). Plume Mail l'indique si la
   connexion est refusée : lui transmettre l'ID d'application.
7. Dans Plume : Paramètres > Mail, coller l'ID d'application dans « Application Microsoft
   (Outlook) », puis « Ajouter un compte Outlook ou Microsoft 365 ».

Pour retirer l'accès de Plume Mail chez Microsoft : https://account.live.com/consent/Manage
(compte personnel) ou https://myapps.microsoft.com (compte professionnel).

### Sécurité

- **Une seule autorisation** : `gmail.modify` (lire, envoyer, changer les libellés, mettre à la
  corbeille ; jamais de suppression définitive). Outlook : `Mail.ReadWrite`, `Mail.Send`,
  `User.Read` et `offline_access` ; Plume Mail ne fait que déplacer les messages (Archive,
  Éléments supprimés), jamais de suppression définitive.
- **Connexion** : OAuth 2.0 « application de bureau » avec PKCE ; Plume écoute sur
  `http://127.0.0.1:<port libre>` le temps de la connexion seulement, vérifie le paramètre
  `state`, puis ferme ce serveur (`src/main/mail/oauth.ts`). Cette page de retour n'entre pas
  dans l'historique. Pour Microsoft, l'adresse de retour est `http://localhost:<port>` (la seule
  qu'Entra accepte pour une application de bureau), sans code secret (client public) ; Microsoft
  renouvelle le jeton d'actualisation à chaque usage, et Plume enregistre le nouveau.
- **Jetons** : tout l'accès à Gmail se fait dans le main ; la page ne reçoit que des fils et des
  messages. L'ID client, le code secret, l'ID d'application de Microsoft et le jeton
  d'actualisation de chaque compte sont chiffrés par le système (`safeStorage`, comme les mots de passe) dans
  `%APPDATA%\Plume\mail-accounts.json` ; le jeton d'accès reste en mémoire.
- **Page isolée** : l'onglet a sa propre session (`persist:plume-mail` : ni extension, ni
  bloqueur, aucune autorisation) et son propre preload (`src/preload/mail.ts`), qui n'expose
  que `window.plumeMail`. Le main n'accepte les messages de Plume Mail que de cette page
  (`src/main/ipc-guard.ts`), et elle n'a accès à aucun autre canal. Elle ne quitte jamais
  `plume://mail` : un lien s'ouvre dans un onglet normal.
- **Envoi** : le message est construit dans le main (`src/main/mail/mime.ts`, testé par
  `src/main/mail/mime.test.ts`) : `multipart/alternative` (texte et HTML), `multipart/mixed`
  avec les pièces jointes, en-têtes non ASCII encodés (RFC 2047), aucun retour à la ligne
  accepté dans un en-tête ; `In-Reply-To` et `References` reprennent le message auquel on
  répond, et l'envoi passe par `users.messages.send` avec le `threadId` du fil (au-delà de
  3 Mo, par le point d'accès `/upload`). La page ne fournit que le texte, les adresses et ses
  pièces jointes : le main vérifie leur forme et leur taille, et ne répond (ou ne transfère)
  qu'un message du fil qu'il lui a remis. Le texte écrit ne garde que gras, italique, liens
  http/https/mailto et listes (`src/renderer/mail-editor.ts`, testé) ; un texte collé
  arrive en texte brut.
- **Contenu des messages** : le HTML d'un message n'est jamais inséré dans la page. Une bulle
  est construite élément par élément à partir du texte (`src/renderer/mail-content.ts`). Le
  vrai mail s'affiche dans une `<iframe sandbox>` sans scripts ni accès à la page, avec sa
  propre politique de sécurité (images, styles et polices seulement), après retrait des
  `<script>`, `<form>` et ses champs, `<meta http-equiv>`, `<base>`, `<iframe>`, `<object>`,
  attributs `on…` et adresses `javascript:` / `data:` hors images (`src/renderer/mail-html.ts`,
  testé avec des exemples piégés : `src/renderer/mail-html.test.ts`). Ses liens deviennent des onglets ; toute autre navigation
  est refusée par le main.
- **Pistage par les images (PLU-66)** : les pixels espions (images distantes invisibles : 1 × 1,
  minuscules ou masquées) sont retirés du vrai mail quel que soit le réglage
  (`removeTrackingPixels`), et les images des traqueurs connus des listes du bloqueur
  (catégorie « Traqueurs » : EasyPrivacy, uBlock – Privacy, Peter Lowe) ne sont jamais
  demandées. Le contenu distant d'un message part sans cookie ni `Referer`, et aucun cookie
  n'est enregistré dans la session `persist:plume-mail` : un expéditeur ne peut pas reconnaître
  Plume d'un message à l'autre. **Limite** : quand les images s'affichent, l'expéditeur voit
  toujours l'adresse IP et l'heure d'ouverture. Gmail web cache l'adresse IP en faisant passer
  les images par ses propres serveurs ; Plume n'a pas de serveur relais. D'où le réglage par
  défaut « Correspondants » : les images d'un inconnu attendent un clic.
- **Pièces jointes (PLU-66)** : le fichier enregistré porte la marque « venant d'Internet »
  (Mark-of-the-Web : flux `Zone.Identifier` avec `ZoneId=3` sous Windows, attribut
  `com.apple.quarantine` sous macOS), comme un fichier téléchargé dans un navigateur :
  SmartScreen et le mode protégé d'Office s'appliquent. Chromium la pose déjà ; Plume la
  vérifie à la fin du téléchargement et l'écrit si elle manque. Un type de fichier qui peut
  contenir un programme (`.exe`, `.html`, `.svg`, `.js`, `.lnk`, `.iso`, `.msi`, `.ps1`,
  documents Office à macros `.docm`/`.xlsm`/`.pptm`…, liste dans `src/shared/mail-safety.ts`),
  y compris derrière une double extension (`facture.pdf.exe`) ou dans une archive zip (le main
  lit sa liste de fichiers), affiche « Ce type de fichier peut contenir un programme » et
  demande « Télécharger quand même ».
- **Expéditeurs usurpés (PLU-66)** : l'API de Gmail ne donne pas les alertes de Gmail web. Plume
  lit l'en-tête `Authentication-Results` écrit par Google à la réception (le premier seulement,
  et seulement s'il vient de `mx.google.com` : un expéditeur peut en écrire un faux plus bas).
  DMARC en échec, ou ni SPF ni DKIM valides : une icône d'alerte sur la bulle et le bandeau
  « Expéditeur non vérifié : Google n'a pas pu confirmer que ce message vient de exemple.fr. »
  en haut du vrai mail (jamais pour ses propres messages). Un nom affiché qui imite une autre
  adresse (« support@paypal.com <x@autre.fr> ») est suivi de la vraie adresse, en rouge.
- **Liens trompeurs (PLU-66)** : l'adresse du lien survolé s'affiche en bas à droite, comme la
  barre d'état d'un navigateur (événement `update-target-url` du main). L'iframe n'ayant pas de
  script, un clic sur un lien passe par le main (`setWindowOpenHandler`), qui donne l'adresse à
  la page ; la page retrouve le texte du lien dans le document nettoyé. Si ce texte est
  l'adresse d'un autre site (« https://www.banque.fr » vers autre-site.fr), « Ce lien mène à
  autre-site.fr… · Ouvrir quand même » s'affiche avant d'ouvrir l'onglet. Le main n'ouvre que
  les adresses qu'il vient de signaler à la page.

## Notes

Notes est une application de Plume pour écrire (PLU-131) : un panneau comme Plume Mail, pas un
onglet, avec trois colonnes (les dossiers, la liste, la note). Elle est commune à tous les profils et
à tous les espaces, et n'existe pas en navigation privée.

- **L'ouvrir** : Notes dans la bulle du bouton Apps, Ctrl+Maj+E, « Ouvrir Notes » ou « Nouvelle note » dans la palette. Le même
  raccourci, Ctrl+W ou un clic sur un onglet la rangent. Une seule application est affichée à la
  fois : passer de Plume Mail à Notes ne montre pas la page entre les deux.
- **Écrire** : chaque ligne est un bloc. `#`, `-`, `[]` ou `>` puis espace en font un titre, une liste,
  une case à cocher ou une citation ; « / » ouvre le même choix. Ctrl+B, Ctrl+I, Ctrl+Z. Coller du
  texte ou du Markdown marche, coller du HTML n'en garde que le texte. Il n'y a pas de bouton
  Enregistrer : la note est écrite 300 ms après la dernière frappe, et toujours avant de fermer.
- **Se corriger** (PLU-144) : un mot fautif est souligné en rouge, dans le titre et dans le texte. Un clic
  droit dessus propose jusqu'à cinq corrections, puis « Ajouter au dictionnaire » ; choisir garde la mise
  en forme, et Ctrl+Z rend le mot d'avant. Ailleurs dans le texte : Couper, Copier, Coller, Tout
  sélectionner. Voir « Le correcteur » plus bas.
- **Ranger** : glisser une note sur un dossier, le menu en haut de la note, ou un clic droit. Un clic
  droit sur un dossier le renomme ou le supprime (ses notes en sortent d'abord). Tout ce qui est
  supprimé part à la corbeille du système, avec « Annuler ».
- **Le ciel** d'une note est celui de l'heure où elle a été créée (`docs/DA.md`, « Le ciel d'une
  note »).

**Des fichiers, dans un dossier choisi.** À la première ouverture, Plume demande où les garder et
propose OneDrive ou iCloud Drive s'il existe, sinon Documents. Chaque note est un fichier
Markdown, lisible sans Plume :

```text
<dossier choisi>/Notes/Lisbonne.md
<dossier choisi>/Notes/Idées/Ce que je veux dans Plume.md
```

```text
---
id: 5f0c…
cree: 2026-12-24T09:42:00+01:00
---
Le texte de la note.
```

- Le dossier se change dans Paramètres > Général. Les fichiers déjà écrits ne sont ni déplacés ni
  supprimés. Seul ce chemin est gardé sur chaque ordinateur : la synchronisation est l'affaire du
  dossier choisi.
- Un `.md` ajouté à la main apparaît aussi, avec l'heure du fichier. Ce que l'éditeur ne sait pas
  montrer (tableau, bloc de code) reste en texte brut et n'est pas modifié.
- **Rien ne se perd** : un fichier modifié ailleurs met la note à jour. S'il a changé des deux côtés,
  les deux textes sont gardés, le second dans « Titre (autre version) ». Dossier introuvable ou en
  lecture seule : un message le dit, le texte est gardé et rejoint le dossier dès que possible.
- **Sécurité** : la page ne donne au main que des identifiants, jamais un chemin
  (`src/preload/notes.ts`). Le main vérifie que chaque fichier reste dans le dossier choisi, liens
  symboliques compris (`src/main/notes/note-files.ts`), écrit dans un fichier temporaire puis le
  renomme. Le texte n'est jamais inséré comme du HTML (`src/renderer/notes-editor-dom.ts`).
- **Ajouter une application** : le panneau est commun (`src/main/app-panel.ts`,
  `src/shared/apps.ts`). Plume Mail, Notes et Tâches y sont décrites, avec leur page dans
  `src/main/app-pages.ts` ; la bulle du bouton Apps les montre dans l'ordre de cette liste, avec leur
  symbole (`src/renderer/app-symbols.ts`, `docs/DA.md`, « Les symboles des applications »).

### Le correcteur

C'est celui de Windows ou de macOS (PLU-144) : rien de ce qui est écrit ne quitte l'ordinateur, et un mot
ajouté au dictionnaire l'est pour tous les logiciels qui s'en servent. Pour l'en retirer, sous Windows :
effacer sa ligne dans `%APPDATA%\Microsoft\Spelling\neutral\default.dic`.

- **La langue est celle du clavier**, une seule à la fois, dans les notes comme dans les pages web : FRA
  corrige en français, ENG en anglais (Win+Espace). Le changement prend effet aussitôt. Un clavier dont le
  système n'a pas le correcteur garde la dernière langue.
- **Une ligne garde la langue dans laquelle on l'a écrite.** Passé au clavier anglais, le français déjà
  écrit n'est pas vérifié en anglais ; ses soulignements s'effacent et reviennent avec le clavier
  français. Écrire dans une ligne la fait passer à la langue du moment. Rouverte, une note est vérifiée en
  entier dans la langue du clavier.
- Un tableau, un bloc de code et du `code` dans une phrase ne sont pas vérifiés.
- **Technique** : Electron ne donne pas la langue du clavier. Un petit module natif la lit
  (`native/keyboard-language`, compilé par `scripts/build-keyboard-language.mjs`), et
  `src/main/spelling.ts` règle le correcteur de toutes les sessions. Sans ce module, le correcteur garde
  la langue du système. Chromium ne vérifie un texte entier que s'il a reçu le clavier par un geste
  (clic, Tab), pour qu'un site ne puisse pas lire le dictionnaire : `src/renderer/notes-spelling.ts`
  explique comment une note le relance sans lever cette protection.

### Note rapide (Ctrl+E)

Une idée en passant (PLU-133) : une carte en bas à droite de la page, on écrit, on referme, c'est
gardé dans Notes.

![Une note rapide : on l'ouvre, on écrit, elle se plie et file dans le bouton Apps](docs/captures/plu-133/note-rapide.gif)

- **L'ouvrir** : Ctrl+E, « Note rapide » en bas de la bulle du bouton Apps ou dans la palette, ou la
  souris arrêtée dans le coin en bas à droite de la page, puis un clic sur la feuille qui se lève.
  « Garder dans une note » (clic droit sur un texte sélectionné) l'ouvre avec le passage en citation
  et le lien de la page.
- **Écrire** : la première ligne est le titre, Entrée passe à la suite, comme dans Notes. Le fichier
  est écrit pendant la frappe : même Plume arrêté net, le texte est là. Même correcteur et même clic
  droit que dans Notes, aussi par-dessus un autre logiciel (PLU-144).
- **La refermer** : Ctrl+E, Échap, la croix ou « Fermer ». Le clavier revient aussitôt à la page, et
  « Gardé dans Notes · Ouvrir » reste quelques secondes dans la barre. Une note vide n'est pas gardée.
- **La déplacer** en la tenant par son ciel. Elle reste quand on change d'onglet ou d'espace. Tirée
  jusqu'à un côté de la page, elle s'y pose (voir plus bas).
- **Depuis un autre logiciel** : Ctrl+Alt+N (Ctrl+Option+N sur un Mac) l'ouvre et la referme en bas à
  droite de l'écran où est la souris, tant que Plume est ouvert, même réduit. Plume ne passe pas
  devant. Paramètres > Général > « Note rapide partout » change ce raccourci, le coupe, et dit s'il
  est déjà pris par un autre logiciel. Un raccourci qui écrit un caractère avec AltGr (« € ») est
  refusé.
- Jamais en navigation privée. Sans dossier choisi, Notes s'ouvre et en propose un.
- **Ctrl+E est pris à la page** : un site qui s'en sert (centrer un paragraphe dans Google Docs, par
  exemple) ne le reçoit plus.
- **Technique** : la carte est une `WebContentsView` transparente, chargée d'avance et déplacée image
  par image par le main (`src/main/quick-note/window-notes.ts`). Deux vues se relaient, pour en rouvrir
  une pendant que l'autre vole encore. Par-dessus un autre logiciel, c'est une petite `BrowserWindow`
  transparente, toujours au-dessus et absente de la barre des tâches (`alone.ts`), ouverte par
  `globalShortcut` (`shortcut.ts`). Le coin de la page (`corner.ts`) lit la souris dans les
  événements de la page : sa vue n'existe à l'écran que feuille levée.

#### Écrire à côté de la page

La même note, en vue partagée (PLU-134) : la page d'un côté, la note de l'autre.

![La note rapide tirée vers un bord de la page s'y pose, change de largeur, se détache, passe de l'autre côté et se referme](docs/captures/plu-134/note-cote-page.gif)

- **La poser** : la tirer par son ciel jusqu'à un bord, gauche ou droit. À moins de 96 px, sa future
  place s'allume en lavande ; on lâche. Revenir en arrière éteint l'indicateur et ne change rien. Au
  clavier : « Écrire une note à côté de la page » dans la palette, avec la note ouverte ou une neuve.
- **La largeur** : 42 % au départ, puis le trait entre les deux se glisse ; un double-clic dessus la
  remet comme au début.
- **La détacher** : tirer son ciel, le bouton à côté de la croix, ou « Détacher la note de la page ».
  Elle redevient une carte qui flotte.
- **La refermer** : Ctrl+E, la croix ou « Fermer ». Elle part dans Notes et la page reprend toute la
  place. Échap ne la ferme pas ici.
- **Elle appartient à l'onglet**, qui porte une petite icône de note : un autre onglet la cache, y
  revenir la montre, et le clavier revient là où il était. Elle revient aussi au redémarrage, et avec
  un onglet rouvert (Ctrl+Maj+T).
- **Jamais trois colonnes** : posée sur un onglet déjà en vue partagée, elle prend la place de la page
  où on la lâche, qui redevient un onglet normal. Un onglet glissé du côté de la page prend sa place à
  côté de la note ; glissé sur la note, il la remplace, et elle part dans Notes.
- Fenêtre trop étroite, Plume Mail ou Notes affiché : rien ne s'allume, et la carte se repose.
- **Ouverte aussi dans Notes**, ou modifiée dans le Bloc-notes : un seul texte, à jour partout.
- **Technique** : la note n'entre pas dans la vue partagée des onglets, qui reste deux onglets.
  L'onglet garde seulement son identifiant, son côté et sa part (`src/shared/side-note.ts`), et les
  places viennent du même calcul (`splitArea`, `src/shared/layout.ts`). La carte garde sa vue : elle
  change vraiment de taille, image par image, donc le texte ne s'étire pas et le curseur ne bouge pas.
  La page, elle, passe par le voile de la vue partagée (`src/main/page-motion.ts`).

## Tâches

Tâches est l'application de Plume pour savoir quoi faire (PLU-135) : les objectifs et les tâches du
jour, la semaine, les projets. Un panneau comme Plume Mail et Notes, commun à tous les profils et à
tous les espaces, absent en navigation privée.

- **L'ouvrir** : Tâches dans la bulle du bouton Apps, Ctrl+Maj+K, « Ouvrir Tâches » dans la palette
  (« to do » suffit). « Nouvelle tâche » met tout de suite le clavier dans la ligne d'ajout.
- **Ajouter** : une phrase. « Réserver le train samedi #Lisbonne » pose la tâche samedi, dans le
  projet Lisbonne. Compris : aujourd'hui, demain, les jours de la semaine (« samedi » dit un samedi :
  aujourd'hui ; « lundi » dit un jeudi : lundi qui vient) et `#` suivi du début d'un projet. Le reste
  demeure dans le texte (`src/shared/tasks-phrase.ts`).
- **Cocher** : la tâche se barre, puis descend sous les autres une seconde plus tard. Pas faite, elle
  passe au lendemain avec « depuis hier » écrit doucement. Jamais de rouge, jamais de retard compté.
- **Déplacer** : « Demain » au survol, ou glisser la tâche sur un jour, un projet, un objectif de la
  semaine ou « Un jour ». S'attarder sur les flèches de la semaine la tourne sans lâcher la tâche. Un
  clic droit propose le reste : une date plus lointaine, le projet, l'objectif, Supprimer.
- **Modifier** : double clic sur le texte d'une tâche, d'un objectif, le nom d'un projet ; un clic sur
  la phrase d'un projet. Entrée garde, Échap abandonne. « Annuler » reste quelques secondes après un
  déplacement ou une suppression.
- **Au clavier** : ↑ et ↓ d'une tâche à l'autre, Espace coche, F2 modifie, Suppr supprime, touche Menu
  pour les autres actions.
- **Un jour** réunit les tâches sans date. **Un projet** a un nom, une phrase et ses tâches ; un clic
  sur le jour d'une tâche le change. Terminé, il reste sous « Terminés » et peut reprendre.
- **Objectifs** : ceux du jour, et ceux de la semaine, dont la barre avance quand les tâches qu'ils
  regroupent sont cochées. Un objectif reste à son jour ou à sa semaine, il ne suit pas.
- Pas de rappel, de notification ni de tâche qui se répète.

**Des fichiers, dans le même dossier que les notes** (Paramètres > Général). Un fichier par projet,
lisible et modifiable sans Plume :

```text
<dossier choisi>/Tâches/Lisbonne.md
<dossier choisi>/Tâches/Sans projet.md
<dossier choisi>/Tâches/Objectifs.md
```

```text
---
cree: 2026-12-25T09:42:00+01:00
couleur: 2
---
Cinq jours en février.

- [ ] Réserver le train @2026-12-26 ^k3f9
- [x] Poser les congés @2026-12-23
```

- `@2026-12-26` est le jour, sans heure ni fuseau. Dans `Objectifs.md`, `@2026-S52` est une semaine.
  `^k3f9` relie une tâche à son objectif de la semaine, qui porte la même marque ; Plume l'écrit seul.
- **Une ligne que Plume ne comprend pas est gardée telle quelle** (titre, tableau, bloc de code), et
  chaque changement ne touche que sa ligne (`src/main/tasks/task-file.ts`).
- **Rien ne se perd** : mêmes règles que Notes (`src/main/tasks/store.ts`). Un fichier modifié
  ailleurs met la vue à jour, et ce qui venait d'être changé ici est rejoué dessus ; un texte modifié
  des deux côtés donne deux tâches. Deux tâches au même texte ne sont jamais confondues.
- **Le jour change à minuit**, Plume ouvert ou au réveil de l'ordinateur (`src/main/tasks/index.ts`).
  Les tâches pas faites suivent sans que rien ne soit écrit : le fichier garde leur jour d'origine.
- **Sécurité** : la page ne connaît que des identifiants, jamais un chemin (`src/preload/tasks.ts`), et
  le main vérifie tout ce qu'elle envoie (`src/shared/tasks.ts`).
