# Plume — instructions pour les agents

## Le projet
Plume est un navigateur web personnel, minimaliste et orienté design, inspiré d'Arc et de Dia.
On ne développe pas de moteur de rendu : on construit une interface au-dessus de Chromium avec Electron.

- Plateforme de développement et cible : **Windows 11**
- Propriétaire : Alexandre, développeur data/automatisation (Python, SQL). Il débute en Electron.

## Stack
- Electron (version stable récente) + TypeScript (mode strict)
- Vite pour le build du renderer
- `WebContentsView` pour afficher les pages web (jamais la balise `<webview>`, dépréciée)
- UI en HTML/CSS/TypeScript, sans framework lourd (Lit ou Preact seulement si c'est justifié dans la PR)
- electron-builder pour le packaging
- ESLint + Prettier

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
- `npm run build` : compile main, preload et renderer dans `out/`
- `npm run preview` : lance la version compilée
- `npm run lint` : ESLint sur tout le projet
- `npm run typecheck` : vérification des types (`tsconfig.node.json` puis `tsconfig.web.json`)
- `npm run format` : formate le code avec Prettier

## Principes (à respecter dans chaque ticket)
1. **La palette de commandes est le cœur de Plume.** Toute action passe par un registre de commandes central (id, libellé, mots-clés, raccourci, action). La barre d'adresse EST la palette (Ctrl+K / Ctrl+L). Une nouvelle fonctionnalité = une nouvelle commande enregistrée.
2. **La fluidité passe avant les fonctionnalités.** Animations à 60 fps, aucune latence perceptible au changement d'onglet, pas de flash blanc, démarrage rapide.
3. **Design épuré.** Fenêtre frameless avec contrôles maison, typographie soignée, beaucoup d'espace, transitions douces, thèmes clair et sombre. Couleurs, espacements et durées passent par des variables CSS (design tokens), jamais en dur.
4. **Sécurité par défaut.** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` pour les pages web, preload minimal via `contextBridge`, messages IPC typés (types dans `src/shared`) et validés côté main.
5. **Simplicité.** Séparation claire main / preload / renderer. Pas d'abstraction prématurée, pas de dépendance ajoutée sans raison.

## Règles de travail
- Une pull request par ticket, ciblant `main`.
- Chaque PR doit se lancer avec `npm run dev` et montrer un résultat visible.
- La description de la PR contient :
  - ce qui a été fait ;
  - comment tester (commandes **PowerShell**) ;
  - si un concept Electron nouveau apparaît (IPC, preload, WebContentsView…), une explication en deux ou trois phrases.
- `npm run lint` et `npm run typecheck` doivent passer avant d'ouvrir la PR.
- Si une demande d'un ticket va à l'encontre des principes ci-dessus, le signaler en commentaire du ticket et proposer une alternative plutôt que de l'appliquer telle quelle.

## Hors périmètre V1
Onglets flottants, intégration IA, extensions Chrome, synchronisation, gestionnaire de mots de passe, espaces de travail.
