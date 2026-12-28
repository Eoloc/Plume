// Adresses qu'un onglet peut afficher. Module sans dépendance lourde, pour les
// tests de la session (src/main/session-format.ts) ; repris par ./mail.

import { isWebUrl } from './address.ts'
import { appOfUrl } from './apps.ts'

// Vrai pour l'adresse de Plume Mail (plume://mail, src/shared/apps.ts).
export function isMailUrl(address: string): boolean {
  return appOfUrl(address) === 'mail'
}

// Adresse qu'un onglet peut afficher, enregistrer avec la session et
// épingler : une page web, ou Plume Mail.
export function isTabUrl(address: string): boolean {
  return isWebUrl(address) || isMailUrl(address)
}
