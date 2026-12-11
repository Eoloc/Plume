// Transforme le texte saisi dans la palette en URL à charger : une adresse si
// le texte en a l'air, sinon une recherche avec le moteur choisi dans les
// paramètres. Partagé : la palette s'en sert pour annoncer ce qu'elle va
// ouvrir, le main pour vérifier ce qu'il charge.

import { SEARCH_ENGINES, type SearchEngineId } from './settings.ts'

// Seuls ces protocoles peuvent être ouverts depuis la palette :
// file:, javascript:, data:… sont refusés et deviennent une recherche.
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

// Vrai si l'adresse est une page web (http ou https).
export function isWebUrl(address: string): boolean {
  const url = parseUrl(address)
  return url !== null && ALLOWED_PROTOCOLS.has(url.protocol)
}

export function searchUrl(text: string, engine: SearchEngineId): string {
  return SEARCH_ENGINES[engine].url + encodeURIComponent(text)
}

// Adresse d'icône de site acceptée : une adresse web, ou une image intégrée à la page.
export function isFaviconUrl(url: string): boolean {
  return isWebUrl(url) || url.startsWith('data:image/')
}

function parseUrl(text: string): URL | null {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

// Adresse IPv4 (192.168.1.1) ou IPv6 entre crochets ([::1]).
function isIpAddress(hostname: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[')
}

// Nom de domaine plausible : au moins un point et une extension en lettres (.com, .fr…).
function looksLikeDomain(hostname: string): boolean {
  return /\.[a-z]{2,}$/i.test(hostname)
}

export function resolveAddress(input: string, engine: SearchEngineId): string | null {
  const text = input.trim()
  if (text === '') return null

  // Un espace n'apparaît jamais dans une adresse : c'est une recherche.
  if (/\s/.test(text)) return searchUrl(text, engine)

  // Protocole explicite : « https://exemple.fr ».
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
    const url = parseUrl(text)
    return url && ALLOWED_PROTOCOLS.has(url.protocol) ? url.href : searchUrl(text, engine)
  }

  // Sans protocole : « exemple.fr/page », « localhost:5173 », « 192.168.1.1 ».
  const url = parseUrl(`https://${text}`)
  if (!url) return searchUrl(text, engine)
  const { hostname } = url
  // Les adresses locales n'ont en général pas de certificat : on les ouvre en http.
  // On vérifie que l'IP a bien été saisie telle quelle : « 12345 » serait sinon
  // interprété comme l'adresse 0.0.48.57.
  const isTypedIp = isIpAddress(hostname) && text.toLowerCase().startsWith(hostname)
  if (hostname === 'localhost' || isTypedIp) {
    url.protocol = 'http:'
    return url.href
  }
  return looksLikeDomain(hostname) ? url.href : searchUrl(text, engine)
}

// Adresse telle qu'on l'affiche : sans « https:// » ni « / » final, plus
// lisible. « http:// » reste visible : la connexion n'est pas chiffrée.
export function formatAddress(url: string): string {
  return url.replace(/^https:\/\//, '').replace(/\/$/, '')
}

// Domaine de la page, tel que la barre l'affiche : « wikipedia.org » pour
// « https://www.wikipedia.org/wiki/Plume ». Pour une adresse qui n'est pas une
// page web, l'adresse complète.
export function formatDomain(url: string): string {
  const parsed = parseUrl(url)
  if (!parsed || !ALLOWED_PROTOCOLS.has(parsed.protocol) || parsed.hostname === '') {
    return formatAddress(url)
  }
  return parsed.hostname.replace(/^www\./, '')
}

// Site d'une adresse : son domaine sans les sous-domaines (« google.com » pour
// « mail.google.com »). Faute de connaître la liste des suffixes publics
// (« co.uk »…), on garde les deux derniers éléments du nom : deux sites en
// « .co.uk » passent donc pour le même, ce qui ne fait que limiter l'aperçu.
// Une adresse IP ou « localhost » reste entière. null si ce n'est pas une page web.
function siteOf(address: string): string | null {
  const url = parseUrl(address)
  if (!url || !ALLOWED_PROTOCOLS.has(url.protocol)) return null
  const { hostname } = url
  if (isIpAddress(hostname)) return hostname
  return hostname.split('.').slice(-2).join('.')
}

// Vrai si les deux adresses sont des pages web du même site.
export function isSameSite(first: string, second: string): boolean {
  const site = siteOf(first)
  return site !== null && site === siteOf(second)
}
