// Fichiers CSV de mots de passe, au format qu'exportent Chrome, Brave et Edge
// (« Exporter les mots de passe ») : une ligne d'en-tête
// name,url,username,password (Chrome y ajoute parfois note), puis un compte
// par ligne. Plume lit ce format à l'import et l'écrit à l'export, pour qu'on
// puisse passer d'un navigateur à l'autre dans les deux sens.

import { isPassword, isUsername } from '../shared/passwords'
import { formatSite, siteOrigin } from '../shared/permissions'

export interface CsvPassword {
  origin: string
  username: string
  password: string
}

const HEADER = ['name', 'url', 'username', 'password']

// Découpe un texte CSV (RFC 4180) en lignes de champs : virgules, guillemets
// doublés dans un champ entre guillemets, retours à la ligne dans un champ.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  // Le fichier peut commencer par la marque d'ordre des octets (UTF-8 BOM).
  const content = text.startsWith('﻿') ? text.slice(1) : text
  for (let index = 0; index < content.length; index++) {
    const char = content.charAt(index)
    if (inQuotes) {
      if (char !== '"') field += char
      else if (content.charAt(index + 1) === '"') {
        field += '"'
        index++
      } else inQuotes = false
    } else if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && content.charAt(index + 1) === '\n') index++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

// Comptes d'un fichier exporté par Chrome, Brave ou Edge, et le nombre de
// lignes ignorées (adresse qui n'est pas une page web, comme celles des
// applications Android, mot de passe vide ou trop long). null si le fichier
// n'a pas l'en-tête attendu.
export function readPasswordCsv(
  text: string
): { passwords: CsvPassword[]; skipped: number } | null {
  const [header, ...rows] = parseCsv(text)
  const columns = (header ?? []).map((name) => name.trim().toLowerCase())
  const urlColumn = columns.indexOf('url')
  const usernameColumn = columns.indexOf('username')
  const passwordColumn = columns.indexOf('password')
  if (urlColumn < 0 || usernameColumn < 0 || passwordColumn < 0) return null
  const passwords: CsvPassword[] = []
  let skipped = 0
  for (const row of rows) {
    // Ligne vide (fin de fichier).
    if (row.length === 1 && row[0] === '') continue
    const origin = siteOrigin(row[urlColumn] ?? '')
    const username = row[usernameColumn] ?? ''
    const password = row[passwordColumn] ?? ''
    if (origin === null || !isUsername(username) || !isPassword(password)) {
      skipped++
      continue
    }
    passwords.push({ origin, username, password })
  }
  return { passwords, skipped }
}

// Un champ entre guillemets s'il contient une virgule, un guillemet ou un
// retour à la ligne.
function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

// Texte CSV des comptes, au format de Chrome : le nom est le site.
export function writePasswordCsv(passwords: readonly CsvPassword[]): string {
  const rows = passwords.map(({ origin, username, password }) => [
    formatSite(origin),
    `${origin}/`,
    username,
    password
  ])
  return [HEADER, ...rows].map((row) => row.map(csvField).join(',')).join('\n') + '\n'
}
