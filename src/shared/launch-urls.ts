// Adresses reçues sur la ligne de commande de Plume (PLU-75) : un lien cliqué
// ailleurs (Outlook, Teams, un PDF, un raccourci) lance Plume.exe avec son
// adresse, inscrite par l'installeur sous la forme « Plume.exe -- "%1" »
// (build/installer.nsh). Plume déjà ouvert reçoit la ligne de commande de
// cette seconde instance (événement second-instance) ; sinon, c'est celle du
// démarrage (process.argv).
//
// Le texte d'un lien vient de n'importe où : il ne doit jamais devenir une
// option de Chromium ou d'Electron (« --gpu-launcher=… », attaque connue des
// gestionnaires de protocole). Le « -- » de la commande inscrite l'empêche
// déjà côté Chromium ; ici, seules les adresses http: et https: valides sont
// gardées, tout le reste est ignoré : options, « -- », chemins de fichiers,
// javascript:, file:…
//
// Sans dépendance, pour être testé directement par Node (launch-urls.test.ts) :
// même règle que isWebUrl (src/shared/address.ts).

const WEB_PROTOCOLS = new Set(['http:', 'https:'])

// Adresse web reçue d'ailleurs, normalisée (« https://exemple.fr/ ») ; null
// si ce n'en est pas une, ou si elle pourrait passer pour une option.
export function parseLaunchUrl(arg: string): string | null {
  const text = arg.trim()
  // Option de Chromium ou d'Electron (--, -, et / sous Windows), ou « -- ».
  if (/^[-/]/.test(text)) return null
  try {
    const url = new URL(text)
    return WEB_PROTOCOLS.has(url.protocol) && url.hostname !== '' ? url.href : null
  } catch {
    return null
  }
}

// Adresses web à ouvrir, dans l'ordre. argv[0] est l'exécutable (Plume.exe,
// ou electron.exe en développement).
export function extractLaunchUrls(argv: readonly string[]): string[] {
  return argv.slice(1).flatMap((arg) => parseLaunchUrl(arg) ?? [])
}
