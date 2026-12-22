// Réglages communs à toutes les pages web : identifiant du navigateur (celui
// de Chrome), autorisations des sites (caméra, micro, position… :
// src/main/permissions.ts) et bloqueur de publicités (src/main/adblock.ts).
// Hors navigation privée, chaque session de pages reçoit aussi les extensions
// de son profil (src/main/extensions.ts).
//
// Une session Chromium regroupe tout ce qu'un site laisse derrière lui :
// cookies (et donc les connexions aux sites), cache, stockage local. Chaque
// profil (src/main/spaces.ts) a la sienne, enregistrée sur le disque et
// partagée par tous ses espaces : la session par défaut pour le profil créé
// avant les profils, une session à part pour les autres. Chaque fenêtre
// privée a la sienne, en mémoire seulement (src/main/private-window.ts).

import { join } from 'node:path'
import { app, session } from 'electron'
import { sessionKey } from '../shared/spaces'
import { watchAdblock } from './adblock'
import { forgetFavicons } from './favicons'
import { forgetPrivateDownloads, watchDownloads } from './downloads'
import { addMediaScript } from './media'
import { profilesWithExtensions } from './extension-files'
import { whenExtensionsLoaded, watchExtensions } from './extensions'
import { checkPermission, handlePermissionRequest } from './permissions'
import { forgetPrivateZoom } from './zoom'

let nextPrivateSessionId = 1
// Session de chaque profil à part, par clé, préparée à sa première utilisation.
const profileSessions = new Map<string, Electron.Session>()
// Clé du profil de chaque session de pages : '' pour la session par défaut. Les
// sessions privées n'y figurent pas.
const sessionProfiles = new WeakMap<Electron.Session, string>()

// Script des pages de connexion Google (src/preload/chrome-page.ts).
const CHROME_PAGE_PRELOAD = join(__dirname, '../preload/chrome-page.js')

// Identifiant du navigateur (user agent) exactement comme celui de Chrome,
// au format réduit qu'il envoie depuis 2023 : seule la version majeure est
// donnée (Chrome/142.0.0.0), et le système est toujours décrit de la même
// façon (Windows 10 64 bits, même sous Windows 11). Celui d'Electron
// annonce « Electron/x » et « Plume/x », et la version complète de Chromium.
// La version majeure est celle du Chromium d'Electron : elle reste cohérente
// avec les Client Hints (en-têtes Sec-CH-UA et navigator.userAgentData),
// que Chromium calcule lui-même pour la marque « Chromium ».
function chromeUserAgent(): string {
  const [major = '0'] = process.versions.chrome.split('.')
  const system =
    process.platform === 'win32'
      ? 'Windows NT 10.0; Win64; x64'
      : process.platform === 'darwin'
        ? 'Macintosh; Intel Mac OS X 10_15_7'
        : 'X11; Linux x86_64'
  return `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`
}

// Prépare une session de pages :
// - elle s'annonce comme Chrome, et ses pages de connexion Google trouvent
//   l'objet window.chrome de Chrome (src/preload/chrome-page.ts) : sans lui,
//   Google refuse la connexion ;
// - une demande d'autorisation attend la réponse de l'utilisateur si aucun
//   choix n'est mémorisé ; une vérification ne répond oui que pour ce qui est
//   autorisé. Sans ces deux fonctions, Electron accorderait tout ;
// - le bloqueur de publicités filtre les requêtes de ses pages ;
// - le mini-lecteur de la barre suit ce que jouent ses pages
//   (src/preload/media-page.ts, PLU-90).
function preparePageSession(webSession: Electron.Session): void {
  webSession.setUserAgent(chromeUserAgent())
  webSession.registerPreloadScript({ type: 'frame', filePath: CHROME_PAGE_PRELOAD })
  addMediaScript(webSession)
  webSession.setPermissionRequestHandler(handlePermissionRequest)
  webSession.setPermissionCheckHandler(checkPermission)
  watchAdblock(webSession)
}

// À appeler une seule fois au démarrage, avant de créer la première fenêtre.
export function setupWebSession(): void {
  // Identifiant par défaut de toute session, même créée plus tard (les
  // interfaces de Plume, par exemple) ; chaque session de pages le reçoit
  // aussi elle-même (preparePageSession).
  app.userAgentFallback = chromeUserAgent()

  preparePageSession(session.defaultSession)
  watchDownloads(session.defaultSession, false)
  sessionProfiles.set(session.defaultSession, '')
  watchExtensions(session.defaultSession, '')
}

// Prépare, avant la première fenêtre, les sessions des profils qui ont des
// extensions, et attend qu'elles soient chargées : les pages rouvertes au
// démarrage les reçoivent dès leur premier affichage (un thème sombre comme
// Dark Reader, par exemple). Sans extension, rien n'est attendu.
export async function prepareExtensionSessions(): Promise<void> {
  const keys = await profilesWithExtensions()
  for (const key of keys) sessionForKey(key)
  await whenExtensionsLoaded()
}

// Session des pages d'un profil, d'après son nom de session
// (ProfileState.session) : la session par défaut pour null, sinon la sienne.
// Le préfixe « persist: » l'enregistre sur le disque, dans son propre
// dossier : les cookies, le cache et le stockage des sites d'un profil ne
// sont vus que par les espaces de ce profil. Identifiant du navigateur,
// autorisations et téléchargements sont suivis comme dans la session par défaut.
export function profileSession(name: string | null): Electron.Session {
  return sessionForKey(sessionKey(name))
}

// Session d'un profil d'après sa clé ('' : la session par défaut).
function sessionForKey(key: string): Electron.Session {
  if (key === '') return session.defaultSession
  let webSession = profileSessions.get(key)
  if (!webSession) {
    webSession = session.fromPartition(`persist:${key}`)
    preparePageSession(webSession)
    watchDownloads(webSession, false)
    profileSessions.set(key, webSession)
    sessionProfiles.set(webSession, key)
    watchExtensions(webSession, key)
  }
  return webSession
}

// Clé du profil d'une session de pages ('' pour la session par défaut) : elle
// désigne aussi son coffre de mots de passe (src/main/password-vault.ts).
// null pour une session privée, qui n'en a pas.
export function sessionProfileKey(webSession: Electron.Session): string | null {
  return sessionProfiles.get(webSession) ?? null
}

// Profil supprimé : sa session oublie tout ce que les sites y ont laissé
// (cookies, stockage des sites, cache, mots de passe HTTP). Ses pages sont
// déjà fermées. Les interfaces de Plume ont leur propre session
// (src/main/interface-page.ts) : vider la session par défaut n'y touche pas.
export async function clearProfileSession(name: string | null): Promise<void> {
  const webSession = profileSession(name)
  forgetFavicons(webSession)
  await Promise.all([
    webSession.clearStorageData(),
    webSession.clearCache(),
    webSession.clearAuthCache()
  ])
}

// Vide le cache HTTP d'un seul site dans une session (PLU-115) : les fichiers
// de son origine (https://exemple.fr). Ses cookies, son stockage et le cache
// des autres sites restent en place.
export async function clearSiteCache(webSession: Electron.Session, url: string): Promise<void> {
  await webSession.clearData({ dataTypes: ['cache'], origins: [new URL(url).origin] })
}

// Session d'une nouvelle fenêtre privée. Sans le préfixe « persist: », la
// partition ne vit qu'en mémoire : rien de ce que les sites y déposent ne
// touche le disque. Chaque fenêtre privée a sa propre partition : deux
// fenêtres privées ne partagent pas leurs connexions, et une nouvelle fenêtre
// privée repart de zéro.
export function createPrivateSession(): Electron.Session {
  const privateSession = session.fromPartition(`private-${String(nextPrivateSessionId++)}`)
  preparePageSession(privateSession)
  watchDownloads(privateSession, true)
  return privateSession
}

// Fenêtre privée fermée. Electron garde la session en mémoire jusqu'à la
// fermeture de Plume : on la vide donc tout de suite (cookies, stockage des
// sites, cache, mots de passe HTTP). Ses téléchargements en cours sont
// annulés et tous quittent la liste ; les fichiers terminés restent sur le disque.
export function endPrivateSession(privateSession: Electron.Session): void {
  forgetPrivateDownloads(privateSession)
  forgetPrivateZoom(privateSession)
  forgetFavicons(privateSession)
  const report = (error: unknown): void => {
    console.error('Plume : impossible de vider la session privée', error)
  }
  privateSession.clearStorageData().catch(report)
  privateSession.clearCache().catch(report)
  privateSession.clearAuthCache().catch(report)
}
