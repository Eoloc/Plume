// Script du bloqueur de publicités dans les pages web (src/main/adblock.ts),
// ajouté à toutes les sessions de pages et chargé dans chaque document : celui
// de l'onglet et ceux de ses iframes (une vidéo YouTube intégrée à un autre
// site, par exemple).
//
// Certaines publicités ne passent par aucune adresse qu'on pourrait bloquer :
// celles de YouTube arrivent avec la vidéo, dans les données que lit le
// lecteur (ytInitialPlayerResponse, réponses de /youtubei/v1/player). Les
// listes de uBlock Origin les retirent avec de petits scripts, les scriptlets
// (json-prune, set-constant…), qui interceptent ces données avant le lecteur.
// Ils doivent donc s'exécuter avant tout script de la page : ce script les
// demande au main de façon synchrone, dès la création du document, et les
// exécute aussitôt dans le monde de la page (webFrame.executeJavaScript).
//
// Compteur : les scriptlets de uBlock Origin savent signaler ce qu'ils font
// (« Pruned », « Replaced »…) sur un BroadcastChannel dont le nom, secret,
// leur est donné par scriptletGlobals.bcSecret. Ce script l'écoute, et dès
// qu'une règle a retiré quelque chose, le signale au main une fois par
// adresse : une vidéo YouTube débarrassée de ses publicités compte pour une.
// Les scriptlets ne disent pas combien de publicités ils ont retirées :
// plusieurs règles agissent sur les mêmes données.
//
// Sécurité : comme tout preload, il s'exécute isolé et sandboxé, et n'expose
// rien à la page. Les scripts exécutés viennent des listes du bloqueur : le
// main les choisit d'après l'adresse réelle du document, pas d'après ce que
// dirait ce script.

import { ipcRenderer, webFrame } from 'electron'
import { ADBLOCK_PAGE_CHANNELS } from '../shared/adblock'

// Message d'un scriptlet qui vient d'agir : la règle entre crochets, puis ce
// qu'elle a fait (« [www.youtube.com][json-prune ⁝ adPlacements] Pruned »).
// Les autres messages (« Trap installed »…) décrivent sa mise en place.
const ACTION_PATTERN =
  /\] (?:Pruned|Replaced|Match|Edited|Property read|Bypass prevented|Text after:)/

// Écoute les messages des scriptlets de la page.
function watchScriptlets(secret: string): void {
  const channel = new BroadcastChannel(secret)
  // Adresse déjà comptée. Une application web change d'adresse sans
  // recharger la page (une autre vidéo sur YouTube) : elle compte de nouveau.
  let countedUrl: string | null = null
  channel.addEventListener('message', (event: MessageEvent) => {
    const data: unknown = event.data
    // Les scriptlets attendent qu'on leur réponde avant d'envoyer leurs messages.
    if (data === 'areyouready?') {
      channel.postMessage('iamready!')
      return
    }
    if (typeof data !== 'object' || data === null) return
    const { what, text } = data as Record<string, unknown>
    if (what !== 'messageToLogger' || typeof text !== 'string') return
    if (countedUrl === location.href || !ACTION_PATTERN.test(text)) return
    countedUrl = location.href
    ipcRenderer.send(ADBLOCK_PAGE_CHANNELS.scriptletApplied)
  })
}

function injectScriptlets(): void {
  const scripts: unknown = ipcRenderer.sendSync(ADBLOCK_PAGE_CHANNELS.scriptlets)
  if (!Array.isArray(scripts) || scripts.length === 0) return
  const secret = crypto.randomUUID()
  watchScriptlets(secret)
  // Une règle que le site a rendue invalide échoue seule, sans bloquer les
  // autres : rien à signaler.
  const run = (code: string): void => {
    void webFrame.executeJavaScript(code).catch(() => undefined)
  }
  // Variables communes à tous les scriptlets de la page (var : globale).
  run(`var scriptletGlobals = { bcSecret: ${JSON.stringify(secret)} };`)
  // Chaque scriptlet dans son propre bloc : ceux qui utilisent les mêmes
  // outils (class JSONPath…) ne se gênent pas en les déclarant chacun.
  for (const script of scripts) {
    if (typeof script === 'string') run(`{\n${script}\n}`)
  }
}

if (location.protocol === 'https:' || location.protocol === 'http:') injectScriptlets()
