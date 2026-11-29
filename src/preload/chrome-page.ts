// Script des pages de connexion Google (accounts.google.com), ajouté à toutes
// les sessions de pages (src/main/web-session.ts) : profil commun, profils
// des espaces, fenêtres privées et fenêtres de connexion qu'ouvrent les sites.
//
// Google refuse la connexion (« Ce navigateur ou cette application ne sont
// peut-être pas sécurisés ») quand la page ne trouve pas, dans l'objet
// window.chrome, les trois membres qu'y met Chrome : chrome.app, chrome.csi et
// chrome.loadTimes. Chromium seul ne les fournit pas : c'est Chrome qui les
// ajoute, et Electron n'en a aucun. Le user agent et les Client Hints, eux,
// ne suffisent pas à faire passer la connexion (diagnostic de PLU-39). Ce
// script les recrée, sur accounts.google.com seulement : les autres sites
// voient Plume tel qu'il est.
//
// Sécurité : comme tout preload, il s'exécute isolé et sandboxé. Le code
// ajouté à la page (executeInMainWorld) ne reçoit aucun accès à Plume : ce
// sont de simples fonctions JavaScript, qui ne lisent que ce que la page
// voit déjà (ses mesures de chargement). Il ne remplace rien de ce qui existe.

import { contextBridge } from 'electron'

// Recrée chrome.app, chrome.csi et chrome.loadTimes comme dans Chrome. Cette
// fonction est recopiée telle quelle dans la page : elle ne doit rien
// utiliser d'extérieur.
function addChromeMembers(): void {
  const page = window as unknown as { chrome?: Record<string, unknown> }
  const chrome = page.chrome ?? {}
  page.chrome = chrome

  // Mesures de chargement de la page, en millisecondes depuis son début.
  const navigation = (): PerformanceNavigationTiming | undefined =>
    performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  // Date d'une mesure, en secondes (format de chrome.loadTimes).
  const seconds = (ms: number | undefined): number =>
    ms === undefined || ms === 0 ? 0 : (performance.timeOrigin + ms) / 1000
  const paint = (): number => performance.getEntriesByName('first-paint')[0]?.startTime ?? 0

  // Comme dans Chrome, ce sont des propriétés ordinaires, énumérables
  // (Object.keys(chrome) les liste) : Google le vérifie.
  const define = (name: string, value: unknown): void => {
    if (!(name in chrome)) chrome[name] = value
  }

  // Même ordre que dans Chrome.
  define('loadTimes', () => {
    const timing = navigation()
    const protocol = timing?.nextHopProtocol ?? ''
    return {
      requestTime: seconds(timing?.requestStart),
      startLoadTime: performance.timeOrigin / 1000,
      commitLoadTime: seconds(timing?.responseStart),
      finishDocumentLoadTime: seconds(timing?.domContentLoadedEventEnd),
      finishLoadTime: seconds(timing?.loadEventEnd),
      firstPaintTime: seconds(paint()),
      firstPaintAfterLoadTime: 0,
      navigationType: 'Other',
      wasFetchedViaSpdy: protocol === 'h2' || protocol === 'h3',
      wasNpnNegotiated: protocol === 'h2' || protocol === 'h3',
      npnNegotiatedProtocol: protocol === 'h2' || protocol === 'h3' ? protocol : 'unknown',
      wasAlternateProtocolAvailable: false,
      connectionInfo: protocol === '' ? 'http/1.1' : protocol
    }
  })

  define('csi', () => {
    const timing = navigation()
    return {
      startE: Math.round(performance.timeOrigin),
      onloadT: Math.round(performance.timeOrigin + (timing?.domContentLoadedEventEnd ?? 0)),
      pageT: performance.now(),
      tran: 15
    }
  })

  define('app', {
    isInstalled: false,
    InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
    RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
    getDetails: () => null,
    getIsInstalled: () => false,
    installState: (callback?: (state: string) => void) => callback?.('not_installed'),
    runningState: () => 'cannot_run'
  })
}

if (location.protocol === 'https:' && location.hostname === 'accounts.google.com') {
  contextBridge.executeInMainWorld({ func: addChromeMembers })
}
