// Applications de Plume (PLU-82, PLU-131, PLU-135) : Plume Mail, Notes et Tâches. Ce ne sont
// pas des onglets, mais des pages de Plume affichées à la place des onglets,
// une seule à la fois, dans le panneau d'application (src/main/app-panel.ts).
// Chacune a son adresse plume://, servie par le main dans sa seule session.
//
// La bulle du bouton Apps (PLU-132, src/renderer/apps-bubble.ts) montre cette
// liste, dans cet ordre : une application de plus y est une ligne ici et un
// dessin dans src/renderer/app-symbols.ts.

import type { CommandId } from './commands'

// Nombre affiché sur le symbole d'une application : les conversations non
// lues de Plume Mail (src/shared/mail-badge.ts), les tâches du jour qui restent.
export type AppCounter = 'mailUnread' | 'tasksLeft'

const LIST = [
  { id: 'mail', label: 'Mail', command: 'mail.open', counter: 'mailUnread' },
  { id: 'notes', label: 'Notes', command: 'notes.open', counter: null },
  { id: 'tasks', label: 'Tâches', command: 'tasks.open', counter: 'tasksLeft' }
] as const satisfies readonly {
  id: string
  label: string
  // Commande qui l'affiche, ou la range si elle l'est déjà.
  command: CommandId
  counter: AppCounter | null
}[]

export type AppId = (typeof LIST)[number]['id']

export interface AppEntry {
  id: AppId
  label: string
  command: (typeof LIST)[number]['command']
  counter: AppCounter | null
}

export const APPS: readonly AppEntry[] = LIST

// Titre de la fenêtre tant que la page n'a pas donné le sien.
export const APP_TITLES = Object.fromEntries(LIST.map(({ id, label }) => [id, label])) as Readonly<
  Record<AppId, string>
>

export const APP_SCHEME = 'plume'

// Fond des vues avant que leur page ne s'affiche, dans chaque thème : égal à
// --color-surface (src/renderer/styles/tokens.css), pour qu'aucun flash blanc
// n'apparaisse en thème sombre.
export const APP_BACKGROUND = { light: '#ffffff', dark: '#1e1b26' } as const

export function isAppId(value: unknown): value is AppId {
  return LIST.some(({ id }) => id === value)
}

export function appUrl(app: AppId): string {
  return `${APP_SCHEME}://${app}`
}

// Application d'une adresse (plume://notes, avec ou sans « / » final), null
// pour toute autre. Node ne sait pas que plume: est un protocole standard :
// son chemin y est vide, quand Chromium y met « / ».
export function appOfUrl(address: string): AppId | null {
  try {
    const { protocol, host, pathname, search, hash } = new URL(address)
    const isRoot = (pathname === '' || pathname === '/') && search === '' && hash === ''
    return protocol === `${APP_SCHEME}:` && isRoot && isAppId(host) ? host : null
  } catch {
    return null
  }
}

// Application qu'affiche une commande (mail.open, notes.open…), null pour toute autre.
export function appOfCommand(command: CommandId): AppId | null {
  return LIST.find((app) => app.command === command)?.id ?? null
}

export function appCommand(app: AppId): AppEntry['command'] {
  return LIST.find(({ id }) => id === app)?.command ?? 'mail.open'
}
