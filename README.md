# Plume

Plume est un navigateur web personnel, minimaliste et orienté design, inspiré d'Arc et de Dia.
Il ne réinvente pas le moteur de rendu : c'est une interface soignée construite au-dessus de
Chromium avec [Electron](https://www.electronjs.org/) et TypeScript.

## Prérequis

- Windows 11
- [Node.js](https://nodejs.org/) 22.12 ou plus récent (npm est fourni avec)
- Git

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
- **Essai sans installer** : `.\dist\win-unpacked\Plume.exe` est la version installée, telle quelle.
- **Données** : la version installée range les siennes dans `%APPDATA%\Plume` ; en développement
  (`npm run dev`, `npm run preview`), Plume utilise `%APPDATA%\Plume-dev`, pour que les deux ne
  se mélangent pas (les cookies de la version installée sont chiffrés, illisibles en
  développement).
- **Un seul Plume à la fois** : relancer Plume ramène sa fenêtre au premier plan.
- **Verrouillage** : la version installée ne peut pas servir à lancer du code Node, refuse le
  débogueur (`--inspect`, `NODE_OPTIONS`) et ne charge que son archive `app.asar`, vérifiée au
  démarrage ([fuses d'Electron](https://www.electronjs.org/docs/latest/tutorial/fuses)).
- **Icône** (provisoire) : `build/icon.svg` ; après une retouche, `npx electron scripts/render-icon.mjs`
  redessine `build/icon.png`.

## Autres commandes

```powershell
npm run lint        # vérifie la qualité du code (ESLint)
npm run typecheck   # vérifie les types TypeScript
npm run format      # formate le code (Prettier)
npm run compile     # compile seulement l'application dans out/ (sans installeur)
npm run preview     # compile puis lance la version compilée
```

## Extensions du Chrome Web Store

Plume installe les extensions **Manifest V3** du [Chrome Web Store](https://chromewebstore.google.com) :

- depuis la page d'une extension, avec le bouton « Ajouter » du store ;
- ou depuis la palette (Ctrl+K) : « Installer une extension », puis coller l'adresse de sa page.

Une fenêtre de confirmation dit ce que l'extension pourra faire. Les extensions se gèrent dans
les paramètres, section « Extensions » (activer, désactiver, options, autorisations, supprimer).
Celles qui ont un bouton se retrouvent derrière le bouton Extensions (la pièce de puzzle, au bout
de l'adresse) ; on peut en épingler trois au plus à côté de lui.

Fonctionnement et limites constatées (Electron 45) :

- **Par profil** : chaque profil d'espace a ses propres extensions, rangées dans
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
- **Popups** : chacune s'ouvre dans une petite fenêtre au coin de la page, qui se ferme quand
  elle perd le focus.
- **Non pris en charge** : panneau latéral (`sidePanel`), raccourcis clavier des extensions
  (`chrome.commands`), fenêtres ouvertes par une extension (`chrome.windows.create`),
  autorisations demandées après coup (`chrome.permissions.request`, toujours refusées),
  synchronisation entre appareils (`chrome.storage.sync` reste local).
- **Mises à jour** automatiques une minute après le démarrage, puis toutes les 5 heures ; la
  commande « Mettre à jour les extensions » les cherche tout de suite. Les paquets viennent
  uniquement des serveurs de Google, en HTTPS ; leur signature n'est pas revérifiée par Plume.
- Les deux bibliothèques utilisées (`electron-chrome-extensions`, `electron-chrome-web-store`)
  ont leur version figée dans `package.json` : Plume s'appuie sur une partie interne de la
  première pour dessiner les boutons, à revérifier à chaque mise à jour.
