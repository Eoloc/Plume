// Registre des commandes : toute action de Plume est une commande, déclarée ici
// une seule fois avec son libellé, ses mots-clés et ses raccourcis. L'interface
// lit ce registre pour ses infobulles et la palette ; le main y associe
// l'action de chaque commande (src/main/commands.ts) et intercepte ses raccourcis.
// Ajouter une fonctionnalité = ajouter une commande ici, puis son action côté main.

import type { TabId } from './ipc'
import type { Shortcut } from './shortcuts'

// Argument attendu par chaque commande ; undefined : aucun ou facultatif.
// Ce sont aussi les identifiants des commandes.
export interface CommandArgs {
  // Adresse à ouvrir dans le nouvel onglet ; sans adresse, l'onglet est vide.
  'tab.new': string | undefined
  // Onglet à fermer ; par défaut, l'onglet actif.
  'tab.close': TabId | undefined
  'tab.activate': TabId
  'tab.next': undefined
  'tab.previous': undefined
  // Onglet à déplacer et sa nouvelle position dans la liste (0 : en haut).
  'tab.move': { id: TabId; index: number }
  // Texte saisi : une adresse ou, à défaut, une recherche.
  'navigation.go': string
  'navigation.back': undefined
  'navigation.forward': undefined
  'navigation.reload': undefined
  'navigation.stop': undefined
  // Ouvre la palette, ou la ferme si elle est déjà ouverte.
  'palette.open': undefined
  // Ouvre la palette avec l'adresse de la page, prête à être modifiée.
  'palette.openAddress': undefined
  // Passe du thème clair au sombre, ou l'inverse.
  'theme.toggle': undefined
  // Revient au thème de Windows.
  'theme.system': undefined
}

export type CommandId = keyof CommandArgs

// Arguments à passer pour lancer une commande : rien si elle n'en attend pas,
// et une erreur de compilation si on oublie un argument obligatoire.
export type CommandRunArgs<Id extends CommandId> = undefined extends CommandArgs[Id]
  ? [arg?: CommandArgs[Id]]
  : [arg: CommandArgs[Id]]

export interface CommandInfo {
  // Nom affiché à l'utilisateur (infobulles, palette).
  label: string
  // Autres mots qui permettront de trouver la commande dans la palette.
  keywords: readonly string[]
  // Raccourcis clavier ; le premier est celui qu'on affiche.
  // Seules les commandes sans argument obligatoire peuvent en avoir.
  shortcuts: readonly Shortcut[]
  // Vrai si maintenir le raccourci répète la commande (Ctrl+Tab fait défiler
  // les onglets) ; sinon elle n'agit qu'une fois (Ctrl+W ne ferme qu'un onglet).
  repeatable?: boolean
  // Vrai si la commande n'est pas proposée telle quelle dans la palette : elle
  // attend un argument (la palette la propose alors sous une autre forme, comme
  // un onglet ou une adresse) ou n'a pas de sens depuis la palette elle-même.
  hiddenInPalette?: boolean
}

export const COMMANDS: Readonly<Record<CommandId, CommandInfo>> = {
  'tab.new': {
    label: 'Nouvel onglet',
    keywords: ['ouvrir', 'créer', 'ajouter', 'tab'],
    shortcuts: ['Ctrl+T']
  },
  'tab.close': {
    label: "Fermer l'onglet",
    keywords: ['supprimer', 'quitter', 'tab'],
    shortcuts: ['Ctrl+W']
  },
  'tab.activate': {
    label: "Aller à l'onglet",
    keywords: ['changer', 'afficher', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'tab.next': {
    label: 'Onglet suivant',
    keywords: ['changer', 'basculer', 'tab'],
    shortcuts: ['Ctrl+Tab', 'Ctrl+PageDown'],
    repeatable: true
  },
  'tab.previous': {
    label: 'Onglet précédent',
    keywords: ['changer', 'basculer', 'tab'],
    shortcuts: ['Ctrl+Shift+Tab', 'Ctrl+PageUp'],
    repeatable: true
  },
  'tab.move': {
    label: "Déplacer l'onglet",
    keywords: ['réordonner', 'glisser', 'ranger', 'tab'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'navigation.go': {
    label: 'Ouvrir une adresse ou rechercher',
    keywords: ['aller', 'naviguer', 'url', 'recherche', 'site'],
    shortcuts: [],
    hiddenInPalette: true
  },
  'navigation.back': {
    label: 'Page précédente',
    keywords: ['retour', 'arrière', 'historique'],
    shortcuts: ['Alt+ArrowLeft']
  },
  'navigation.forward': {
    label: 'Page suivante',
    keywords: ['avancer', 'avant', 'historique'],
    shortcuts: ['Alt+ArrowRight']
  },
  'navigation.reload': {
    label: 'Recharger la page',
    keywords: ['actualiser', 'rafraîchir'],
    shortcuts: ['Ctrl+R', 'F5']
  },
  'navigation.stop': {
    label: 'Arrêter le chargement',
    keywords: ['stop', 'annuler'],
    shortcuts: []
  },
  'palette.open': {
    label: 'Palette de commandes',
    keywords: ['rechercher', 'commande', 'aller'],
    shortcuts: ['Ctrl+K'],
    hiddenInPalette: true
  },
  'palette.openAddress': {
    label: "Modifier l'adresse",
    keywords: ['url', 'barre', 'adresse'],
    shortcuts: ['Ctrl+L'],
    hiddenInPalette: true
  },
  'theme.toggle': {
    label: 'Changer de thème',
    keywords: ['clair', 'sombre', 'apparence', 'mode', 'couleurs', 'nuit', 'jour'],
    shortcuts: []
  },
  'theme.system': {
    label: 'Thème du système',
    keywords: ['windows', 'automatique', 'apparence', 'clair', 'sombre', 'mode'],
    shortcuts: []
  }
}

export function isCommandId(value: unknown): value is CommandId {
  return typeof value === 'string' && Object.hasOwn(COMMANDS, value)
}
