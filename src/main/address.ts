// Transforme le texte saisi dans la barre d'adresse en URL à charger :
// une adresse si le texte en a l'air, sinon une recherche.

// Moteur de recherche utilisé quand le texte n'est pas une adresse.
const SEARCH_URL = 'https://www.google.com/search?q='

// Seuls ces protocoles peuvent être ouverts depuis la barre d'adresse :
// file:, javascript:, data:… sont refusés et deviennent une recherche.
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:'])

// Vrai si l'adresse est une page web (http ou https).
export function isWebUrl(address: string): boolean {
  const url = parseUrl(address)
  return url !== null && ALLOWED_PROTOCOLS.has(url.protocol)
}

function searchUrl(text: string): string {
  return SEARCH_URL + encodeURIComponent(text)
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

export function resolveAddress(input: string): string | null {
  const text = input.trim()
  if (text === '') return null

  // Un espace n'apparaît jamais dans une adresse : c'est une recherche.
  if (/\s/.test(text)) return searchUrl(text)

  // Protocole explicite : « https://exemple.fr ».
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(text)) {
    const url = parseUrl(text)
    return url && ALLOWED_PROTOCOLS.has(url.protocol) ? url.href : searchUrl(text)
  }

  // Sans protocole : « exemple.fr/page », « localhost:5173 », « 192.168.1.1 ».
  const url = parseUrl(`https://${text}`)
  if (!url) return searchUrl(text)
  const { hostname } = url
  // Les adresses locales n'ont en général pas de certificat : on les ouvre en http.
  // On vérifie que l'IP a bien été saisie telle quelle : « 12345 » serait sinon
  // interprété comme l'adresse 0.0.48.57.
  const isTypedIp = isIpAddress(hostname) && text.toLowerCase().startsWith(hostname)
  if (hostname === 'localhost' || isTypedIp) {
    url.protocol = 'http:'
    return url.href
  }
  return looksLikeDomain(hostname) ? url.href : searchUrl(text)
}
