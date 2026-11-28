# Plume

Plume est un navigateur web personnel, minimaliste et orienté design, inspiré d'Arc et de Dia.
Il ne réinvente pas le moteur de rendu : c'est une interface soignée construite au-dessus de
Chromium avec [Electron](https://www.electronjs.org/) et TypeScript.

## Prérequis

- Windows 11
- [Node.js](https://nodejs.org/) 24 (LTS), avec npm 11 qui est fourni avec : le `package-lock.json`
  est écrit par npm 11, que la CI utilise aussi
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

## Autres commandes

```powershell
npm run lint        # vérifie la qualité du code (ESLint)
npm run typecheck   # vérifie les types TypeScript
npm run format      # formate le code (Prettier)
npm run build       # compile l'application dans out/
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
  `%APPDATA%\plume\Extensions\`. Leurs choix (désactivées, épinglées) sont dans
  `%APPDATA%\plume\extensions.json`.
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
