// Liens mailto: : cliqués dans une page web ou dans un mail, ils ouvrent
// Plume Mail sur un nouveau message prérempli, si au moins un compte est
// connecté. Les onglets (src/main/tabs.ts) passent par ici, et Plume Mail
// (src/main/mail/index.ts) y branche son action : ainsi les onglets ne
// dépendent pas du reste de Plume Mail.

type MailtoHandler = (window: Electron.BrowserWindow, address: string) => boolean

let handler: MailtoHandler | null = null

export function setMailtoHandler(next: MailtoHandler): void {
  handler = next
}

export const isMailtoUrl = (address: string): boolean => /^mailto:/i.test(address.trim())

// Ouvre le nouveau message ; faux si Plume Mail ne peut pas s'en charger
// (aucun compte, fenêtre privée) : le lien garde alors son comportement habituel.
export function openMailto(window: Electron.BrowserWindow, address: string): boolean {
  if (!isMailtoUrl(address) || window.isDestroyed()) return false
  return handler?.(window, address) ?? false
}
