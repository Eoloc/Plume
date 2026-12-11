// Plume Mail : se désabonner d'une lettre d'information (PLU-79), côté main.
// La logique pure (méthode d'après les en-têtes) est dans
// src/shared/mail-unsubscribe.ts ; ici, ce qui touche au réseau et au disque.
//
// - Un clic (RFC 8058) : une requête POST vers l'adresse https de la lettre,
//   envoyée depuis une session en mémoire, à part (aucun cookie, aucun
//   identifiant de navigation de Plume), sans suivre de redirection, abandonnée
//   au bout de UNSUBSCRIBE_TIMEOUT_MS.
// - Désabonnements demandés : retenus dans mail-unsubscribes.json (dossier de
//   données de Plume), par compte et par lettre (son List-Id, sinon
//   l'adresse de son expéditeur), avec leur date. Rien n'en part.

import { net, session } from 'electron'
import {
  ONE_CLICK_BODY,
  UNSUBSCRIBE_TIMEOUT_MS,
  type MailAccountId,
  type MailUnsubscribeError
} from '../../shared/mail'
import { readSettings, writeSettings } from '../settings-file'

const FILE = 'mail-unsubscribes.json'
// Session sans « persist: » : en mémoire seulement, vide à chaque lancement.
const PARTITION = 'plume-mail-unsubscribe'
// Désabonnements retenus au plus (les plus anciens partent au-delà).
const MAX_ENTRIES = 2000

// Date de chaque désabonnement demandé, par « compte|lettre ».
let entries: Map<string, number> | null = null

const entryKey = (accountId: MailAccountId, key: string): string => `${accountId}|${key}`

function loaded(): Map<string, number> {
  if (entries) return entries
  const data = readSettings(FILE)
  const stored = data?.['entries']
  entries = new Map(
    typeof stored === 'object' && stored !== null
      ? Object.entries(stored).filter(
          (entry): entry is [string, number] =>
            typeof entry[1] === 'number' && Number.isFinite(entry[1])
        )
      : []
  )
  return entries
}

function save(): void {
  const all = [...loaded()].sort(([, a], [, b]) => a - b).slice(-MAX_ENTRIES)
  entries = new Map(all)
  writeSettings(FILE, { version: 1, entries: Object.fromEntries(all) })
}

// Date du désabonnement déjà demandé de cette lettre ; null : jamais.
export function unsubscribedAt(accountId: MailAccountId, key: string): number | null {
  return loaded().get(entryKey(accountId, key)) ?? null
}

export function rememberUnsubscribe(accountId: MailAccountId, key: string, at: number): void {
  const all = loaded()
  all.delete(entryKey(accountId, key))
  all.set(entryKey(accountId, key), at)
  save()
}

// Un compte retiré : ses désabonnements sont oubliés.
export function forgetUnsubscribes(accountId: MailAccountId): void {
  const all = loaded()
  const prefix = `${accountId}|`
  const before = all.size
  for (const key of [...all.keys()]) if (key.startsWith(prefix)) all.delete(key)
  if (all.size !== before) save()
}

// Issue d'un désabonnement en un clic : le statut HTTP reçu (2xx : réussi),
// ou la raison de l'échec.
export type OneClickResult =
  { ok: true; status: number } | { ok: false; error: MailUnsubscribeError; status: number | null }

// Envoie la requête du désabonnement en un clic (RFC 8058).
export async function postOneClick(url: string): Promise<OneClickResult> {
  try {
    const response = await session.fromPartition(PARTITION).fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: ONE_CLICK_BODY,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(UNSUBSCRIBE_TIMEOUT_MS)
    })
    // Le corps de la réponse ne sert à rien : il n'est pas lu.
    void response.body?.cancel().catch(() => undefined)
    return response.ok
      ? { ok: true, status: response.status }
      : { ok: false, error: 'siteRefused', status: response.status }
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { ok: false, error: 'timeout', status: null }
    }
    // Pas de réseau, ou le site redirige, a un certificat invalide…
    return { ok: false, error: net.isOnline() ? 'siteRefused' : 'offline', status: null }
  }
}
