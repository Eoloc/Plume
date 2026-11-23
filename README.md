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

## Autres commandes

```powershell
npm run lint        # vérifie la qualité du code (ESLint)
npm run typecheck   # vérifie les types TypeScript
npm run format      # formate le code (Prettier)
npm run build       # compile l'application dans out/
```
