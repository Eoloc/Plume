// Applications de Plume (PLU-82, PLU-131) : Plume Mail et Notes. Ce ne sont
// pas des onglets, mais des pages de Plume affichées à la place des onglets,
// une seule à la fois, dans le panneau d'application (src/main/app-panel.ts).
// Chacune a son adresse plume://, servie par le main dans sa seule session.

export type AppId = 'mail' | 'notes'

export const APP_IDS: readonly AppId[] = ['mail', 'notes']

export const APP_SCHEME = 'plume'

// Titre de la fenêtre tant que la page n'a pas donné le sien.
export const APP_TITLES: Readonly<Record<AppId, string>> = { mail: 'Mail', notes: 'Notes' }

// Fond des vues avant que leur page ne s'affiche, dans chaque thème : égal à
// --color-surface (src/renderer/styles/tokens.css), pour qu'aucun flash blanc
// n'apparaisse en thème sombre.
export const APP_BACKGROUND = { light: '#ffffff', dark: '#1e1b26' } as const

export function isAppId(value: unknown): value is AppId {
  return APP_IDS.some((id) => id === value)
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
