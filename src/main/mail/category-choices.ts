// Plume Mail, IMAP et Outlook : les expéditeurs rangés à la main (PLU-136).
// Ces services n'ont pas les catégories de Gmail : quand on déplace une
// conversation vers Principale, Promotions, Réseaux sociaux ou Notifications,
// Plume retient cette boîte pour l'adresse de son expéditeur, et y range aussi
// ses autres mails (classifyMessage, src/shared/mail-categories.ts). Rien n'est
// écrit sur le serveur : le choix reste dans mail-categories.json (dossier de
// données de Plume), par compte et par adresse. Gmail garde ses propres libellés.

import { isMailCategory, type MailAccountId, type MailCategory } from '../../shared/mail'
import { readSettings, writeSettings } from '../settings-file'

const FILE = 'mail-categories.json'
// Choix retenus au plus (les plus anciens partent au-delà).
const MAX_ENTRIES = 5000

// Boîte choisie, par « compte|adresse », du plus ancien choix au plus récent.
let entries: Map<string, MailCategory> | null = null

const entryKey = (accountId: MailAccountId, address: string): string =>
  `${accountId}|${address.toLowerCase()}`

function loaded(): Map<string, MailCategory> {
  if (entries) return entries
  const stored = readSettings(FILE)?.['entries']
  // Une liste de paires, pas un objet : l'ordre des choix est gardé.
  entries = new Map(
    (Array.isArray(stored) ? stored : []).filter(
      (entry): entry is [string, MailCategory] =>
        Array.isArray(entry) && typeof entry[0] === 'string' && isMailCategory(entry[1])
    )
  )
  return entries
}

function save(): void {
  entries = new Map([...loaded()].slice(-MAX_ENTRIES))
  writeSettings(FILE, { version: 1, entries: [...entries] })
}

// Boîte choisie pour les mails de cette adresse ; null : aucun choix.
export function chosenCategory(accountId: MailAccountId, address: string): MailCategory | null {
  return loaded().get(entryKey(accountId, address)) ?? null
}

// Retient une boîte pour cette adresse ; null : oublie le choix.
export function chooseCategory(
  accountId: MailAccountId,
  address: string,
  category: MailCategory | null
): void {
  const all = loaded()
  const key = entryKey(accountId, address)
  all.delete(key)
  if (category !== null) all.set(key, category)
  save()
}

// Un compte retiré : ses choix sont oubliés.
export function forgetCategoryChoices(accountId: MailAccountId): void {
  const all = loaded()
  const before = all.size
  for (const key of [...all.keys()]) if (key.startsWith(`${accountId}|`)) all.delete(key)
  if (all.size !== before) save()
}
