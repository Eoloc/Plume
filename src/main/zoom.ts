// Zoom mémorisé par site (src/shared/zoom.ts), commun à toutes les fenêtres :
// une page s'affiche au zoom choisi la dernière fois sur son site, même après
// un redémarrage. Les commandes zoom.in, zoom.out et zoom.reset le changent
// (src/main/commands.ts) ; les onglets l'appliquent à chaque nouvelle page
// (src/main/tabs.ts).
//
// Dans une fenêtre privée, un zoom choisi n'est gardé qu'en mémoire, pour sa
// session, et oublié à la fermeture de la fenêtre ; les zooms mémorisés
// restent appliqués aux sites qui n'en ont pas changé.
//
// Stockage : le fichier zoom.json du dossier de données de Plume
// (%APPDATA%\plume sous Windows). Seuls les sites qui ne sont pas à 100 % y figurent :
//   { "version": 1, "sites": { "fr.wikipedia.org": 125, "file:///C:/notes.html": 150 } }

import { MAX_ADDRESS_LENGTH } from '../shared/ipc'
import { DEFAULT_ZOOM, isZoomLevel } from '../shared/zoom'
import { isPrivateSession } from './private-window'
import { readSettings, writeSettings } from './settings-file'

const ZOOM_FILE = 'zoom.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const ZOOM_VERSION = 1
const VIEW_SOURCE = 'view-source:'

// Zoom de chaque site. Comme dans Chrome, un site est son domaine complet :
// www.exemple.fr et exemple.fr sont deux sites. Une page sans domaine (fichier
// local, page interne comme about:blank) est son propre site, désigné par son
// adresse complète.
let sites = new Map<string, number>()
// Zooms choisis dans chaque fenêtre privée, par session : ils priment sur
// ceux de `sites`. Un site revenu à 100 % y figure aussi.
const privateSites = new WeakMap<Electron.Session, Map<string, number>>()

// Site d'une page : son domaine, sinon son adresse sans l'ancre (#section).
// Comme dans Chromium, le code source d'une page (view-source:https://…)
// partage le zoom de son site. null pour un onglet vide ou une adresse trop
// longue pour être enregistrée : la page ne se zoome pas.
function siteOf(url: string): string | null {
  const page = url.startsWith(VIEW_SOURCE) ? url.slice(VIEW_SOURCE.length) : url
  let parsed: URL
  try {
    parsed = new URL(page)
  } catch {
    return null
  }
  if (parsed.hostname !== '') return parsed.hostname
  parsed.hash = ''
  return parsed.href.length <= MAX_ADDRESS_LENGTH ? parsed.href : null
}

// Le fichier vient du disque (et a pu être modifié à la main) : un site ou un
// zoom invalide est ignoré.
function loadSites(): Map<string, number> {
  const data = readSettings(ZOOM_FILE)
  const saved = data?.['version'] === ZOOM_VERSION ? data['sites'] : null
  if (typeof saved !== 'object' || saved === null) return new Map()
  return new Map(
    Object.entries(saved).filter(
      (entry): entry is [string, number] =>
        entry[0] !== '' && entry[0].length <= MAX_ADDRESS_LENGTH && isZoomLevel(entry[1])
    )
  )
}

// Zoom auquel afficher une page de la session donnée : celui choisi pour son
// site, sinon 100 %. null si la page n'a pas de site (onglet vide) : Plume ne
// touche pas à son zoom.
export function siteZoom(url: string, webSession: Electron.Session): number | null {
  const site = siteOf(url)
  if (site === null) return null
  return privateSites.get(webSession)?.get(site) ?? sites.get(site) ?? DEFAULT_ZOOM
}

// Retient le zoom du site d'une page ; revenir à 100 % l'oublie. Dans une
// fenêtre privée, il n'est retenu qu'en mémoire. Renvoie faux si la page n'a
// pas de site : elle ne se zoome pas.
export function setSiteZoom(url: string, zoom: number, webSession: Electron.Session): boolean {
  const site = siteOf(url)
  if (!site || !isZoomLevel(zoom)) return false
  if (isPrivateSession(webSession)) {
    const zooms = privateSites.get(webSession) ?? new Map<string, number>()
    zooms.set(site, zoom)
    privateSites.set(webSession, zooms)
    return true
  }
  if (zoom === DEFAULT_ZOOM) sites.delete(site)
  else sites.set(site, zoom)
  writeSettings(ZOOM_FILE, { version: ZOOM_VERSION, sites: Object.fromEntries(sites) }, true)
  return true
}

// Fenêtre privée fermée : ses zooms sont oubliés.
export function forgetPrivateZoom(privateSession: Electron.Session): void {
  privateSites.delete(privateSession)
}

// À appeler une seule fois au démarrage, avant d'ouvrir les onglets.
export function setupZoom(): void {
  sites = loadSites()
}
