// Zoom mémorisé par site (src/shared/zoom.ts), commun à toutes les fenêtres :
// une page s'affiche au zoom choisi la dernière fois sur son site, même après
// un redémarrage. Les commandes zoom.in, zoom.out et zoom.reset le changent
// (src/main/commands.ts) ; les onglets l'appliquent à chaque nouvelle page
// (src/main/tabs.ts).
//
// Stockage : le fichier zoom.json du dossier de données de Plume
// (%APPDATA%\plume sous Windows). Seuls les sites qui ne sont pas à 100 % y figurent :
//   { "version": 1, "sites": { "fr.wikipedia.org": 125 } }

import { isWebUrl } from '../shared/address'
import { DEFAULT_ZOOM, isZoomLevel } from '../shared/zoom'
import { readSettings, writeSettings } from './settings-file'

const ZOOM_FILE = 'zoom.json'
// Version du format du fichier, enregistrée dans le fichier lui-même.
const ZOOM_VERSION = 1
// Longueur maximale d'un nom de domaine.
const MAX_SITE_LENGTH = 253
const VIEW_SOURCE = 'view-source:'

// Zoom de chaque site, par nom de domaine. Comme dans Chrome, un site est son
// domaine complet : www.exemple.fr et exemple.fr sont deux sites.
let sites = new Map<string, number>()

// Site d'une page web, null pour une autre adresse (fichier, page interne…),
// qui ne se zoome pas. Comme dans Chromium, le code source d'une page
// (view-source:https://…) partage le zoom de son site.
function siteOf(url: string): string | null {
  const page = url.startsWith(VIEW_SOURCE) ? url.slice(VIEW_SOURCE.length) : url
  return isWebUrl(page) ? new URL(page).hostname : null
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
        entry[0] !== '' && entry[0].length <= MAX_SITE_LENGTH && isZoomLevel(entry[1])
    )
  )
}

// Zoom auquel afficher une page : celui mémorisé pour son site, sinon 100 %.
// null si l'adresse n'a pas de site : Plume ne touche pas à son zoom.
export function siteZoom(url: string): number | null {
  const site = siteOf(url)
  return site === null ? null : (sites.get(site) ?? DEFAULT_ZOOM)
}

// Mémorise le zoom du site d'une page ; revenir à 100 % l'oublie. Renvoie
// faux si l'adresse n'est pas une page web : elle ne se zoome pas.
export function setSiteZoom(url: string, zoom: number): boolean {
  const site = siteOf(url)
  if (!site || !isZoomLevel(zoom)) return false
  if (zoom === DEFAULT_ZOOM) sites.delete(site)
  else sites.set(site, zoom)
  writeSettings(ZOOM_FILE, { version: ZOOM_VERSION, sites: Object.fromEntries(sites) }, true)
  return true
}

// À appeler une seule fois au démarrage, avant d'ouvrir les onglets.
export function setupZoom(): void {
  sites = loadSites()
}
