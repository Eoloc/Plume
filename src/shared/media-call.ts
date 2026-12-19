// Micro et caméra d'une réunion dans le mini-lecteur (PLU-104) : WorkAdventure,
// Teams, Google Meet, Jitsi…
//
// Le script des pages (src/preload/media-page.ts) sait si une page est en
// réunion : elle a une piste de micro ou de caméra vivante (obtenue par
// getUserMedia), ou elle l'a dit à sa Media Session (setMicrophoneActive /
// setCameraActive, gestionnaires togglemicrophone / togglecamera). Pour
// couper ou rétablir le micro et la caméra, il essaie, du plus propre au plus
// direct :
// 1. la Media Session : le gestionnaire de la page (Google Meet) ;
// 2. les boutons du site : leur nom accessible (MediaCallFacts, lu ici par
//    readCallButton), et un clic sur le bouton du site, qui reste à jour ;
// 3. le repli Plume : la piste elle-même (enabled = false : du silence, une
//    image noire, sans quitter la réunion). Le bouton du site ne change pas,
//    l'infobulle du lecteur le dit (fallback).
//
// Plume ne lit ni n'enregistre le son ou l'image : il ne fait qu'activer ou
// désactiver des pistes que la page a déjà obtenues avec ton accord.

// Micro, caméra ; état d'un périphérique en réunion (null : la page ne
// l'utilise pas).
export type CallDevice = 'microphone' | 'camera'
export type CallDeviceState = 'on' | 'off'
export const CALL_DEVICES: readonly CallDevice[] = ['microphone', 'camera']

// Ce que le script d'une page relève d'un bouton de son site.
export interface CallButtonFacts {
  // Son nom : aria-label, sinon title, sinon son texte.
  label: string
  // Attributs aria-pressed et aria-checked (« true », « false »), null sans.
  pressed: string | null
  checked: string | null
  // Attribut data-is-muted (Google Meet), null sans.
  muted: string | null
}

// Indices d'un site : sélecteurs de ses boutons, essayés avant la recherche
// générique (comme MEDIA_MODE_HINTS de src/shared/media-modes.ts). À mettre
// à jour ici quand un site change les siens ; sans eux, la recherche
// générique prend le relais. Google Meet passe par sa Media Session, Jitsi et
// WorkAdventure par la recherche générique (leurs boutons ont un nom clair).
export interface MediaCallHint {
  // Nom du site, ou sa fin : « teams.microsoft.com » vaut aussi pour ses sous-domaines.
  site: string
  microphone: string
  camera: string
}

export const MEDIA_CALL_HINTS: readonly MediaCallHint[] = [
  { site: 'teams.microsoft.com', microphone: '#microphone-button', camera: '#video-button' },
  { site: 'teams.live.com', microphone: '#microphone-button', camera: '#video-button' },
  { site: 'teams.cloud.microsoft', microphone: '#microphone-button', camera: '#video-button' }
]

// Indices du site d'une page (son nom d'hôte), null s'il n'en a pas.
export function callHintFor(hostname: string): MediaCallHint | null {
  const host = hostname.toLowerCase()
  return MEDIA_CALL_HINTS.find(({ site }) => host === site || host.endsWith(`.${site}`)) ?? null
}

// Texte comparable : minuscules, sans accents ni apostrophes typographiques.
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').toLowerCase()
}

// Mots cherchés dans les noms (normalisés), en français et en anglais.
const MICROPHONE_WORDS = /\b(micro|microphone|mic|mike)\b/
const CAMERA_WORDS = /\b(camera|video|webcam|cam)\b/
// Le nom décrit l'action du clic : couper (le périphérique est en marche),
// ou rétablir (il est coupé). « Unmute » avant « mute ».
const UNMUTE_WORDS =
  /\b(unmute|retablir|reactiver|activer|allumer|demarrer|turn on|start|enable|show|afficher|ouvrir)\b/
const MUTE_WORDS =
  /\b(mute|couper|desactiver|eteindre|arreter|turn off|stop|disable|hide|masquer|fermer)\b/
// Le nom décrit l'état.
const OFF_WORDS = /\b(muted|off|coupee?|desactivee?|eteinte?|arretee?|muet|muette)\b/
const ON_WORDS = /\b(on|activee?|allumee?|unmuted)\b/
// Boutons qui parlent du micro sans le couper : réglages, choix du
// périphérique, micro d'un autre participant (« Couper le micro de Bob »).
const OTHER_WORDS =
  /\b(parametres?|reglages?|settings?|options?|choisir|choose|select|selectionner|peripheriques?|devices?|source|tester|test|plus|more|tous|everyone|all|participants?|arriere-plan|background|effets?|effects?|flou|blur|filtre|filter|partager|share|ecran|screen)\b|\b(de|du|of|for)\s+[a-z]/

// État coché d'après aria-pressed, sinon aria-checked : true, false, null
// si le bouton n'en dit rien.
function ariaState(facts: CallButtonFacts): boolean | null {
  const value = (facts.pressed ?? facts.checked)?.trim().toLowerCase()
  if (value === 'true') return true
  if (value === 'false') return false
  return null
}

// Le bouton est-il celui du micro ou de la caméra, d'après son nom ? null :
// ni l'un ni l'autre, les deux à la fois, ou un bouton voisin (réglages,
// micro d'un autre participant).
export function callKindOf(label: string): CallDevice | null {
  const text = normalize(label).replace(/\(.*?\)/g, ' ')
  if (OTHER_WORDS.test(text)) return null
  const isMicrophone = MICROPHONE_WORDS.test(text)
  const isCamera = CAMERA_WORDS.test(text)
  if (isMicrophone === isCamera) {
    // « Mute » / « Unmute » seuls (Teams, Jitsi) : le micro.
    return !isMicrophone && /^\s*(un)?mute\s*$/.test(text) ? 'microphone' : null
  }
  return isMicrophone ? 'microphone' : 'camera'
}

// État d'un bouton du site, et sa clarté (score : plus il est haut, plus le
// bouton dit clairement son état). kind : connu d'après les indices du site,
// sinon déduit de son nom. null : ce n'est pas un bouton du micro ni de la
// caméra, ou il ne dit pas son état.
export function readCallButton(
  facts: CallButtonFacts,
  kind: CallDevice | null = null
): { kind: CallDevice; state: CallDeviceState; score: number } | null {
  const found = kind ?? callKindOf(facts.label)
  if (!found) return null
  const text = normalize(facts.label).replace(/\(.*?\)/g, ' ')
  const aria = ariaState(facts)
  const muted = facts.muted?.trim().toLowerCase()
  const result = (state: CallDeviceState, score: number) => ({ kind: found, state, score })
  // Google Meet : data-is-muted dit l'état sans détour.
  if (muted === 'true') return result('off', 3)
  if (muted === 'false') return result('on', 3)
  // « Rétablir le micro », « Activer la caméra » : il est coupé.
  if (UNMUTE_WORDS.test(text)) return result('off', 2)
  // « Couper le micro » : il est en marche, sauf si le bouton est enfoncé
  // (Jitsi garde « Mute microphone » et met aria-pressed à true une fois coupé).
  if (MUTE_WORDS.test(text)) return result(aria === true ? 'off' : 'on', 2)
  if (OFF_WORDS.test(text)) return result('off', 2)
  if (ON_WORDS.test(text)) return result('on', 2)
  // Un simple « Micro » avec aria-pressed : enfoncé, il est en marche.
  if (aria !== null) return result(aria ? 'on' : 'off', 1)
  return null
}

// Vérifie un état envoyé par une page ; null (pas utilisé) pour tout le reste.
export function parseCallState(value: unknown): CallDeviceState | null {
  return value === 'on' || value === 'off' ? value : null
}

// Vérifie la liste des périphériques coupés par le repli Plume.
export function parseCallDevices(value: unknown): CallDevice[] {
  if (!Array.isArray(value)) return []
  return CALL_DEVICES.filter((device) => value.includes(device))
}

// Ce qu'affiche le lecteur à la place de l'artiste d'une réunion.
export const CALL_ARTIST = 'Réunion en cours'

// Libellé d'un bouton du micro ou de la caméra : l'action du clic, et la
// remarque du repli Plume (fallback : le site ne montre pas ce que fait Plume).
export function callDeviceLabel(
  device: CallDevice,
  state: CallDeviceState,
  fallback: boolean
): { action: string; note: string | null } {
  const action =
    device === 'microphone'
      ? state === 'on'
        ? 'Couper le micro'
        : 'Rétablir le micro'
      : state === 'on'
        ? 'Couper la caméra'
        : 'Rétablir la caméra'
  if (!fallback) return { action, note: null }
  const it =
    device === 'microphone' ? { cut: 'Coupé', pronoun: 'le' } : { cut: 'Coupée', pronoun: 'la' }
  return {
    action,
    note:
      state === 'off'
        ? `${it.cut} par Plume : le site ne le montre pas`
        : `Plume ${it.pronoun} coupera elle-même : le site ne le montrera pas`
  }
}
