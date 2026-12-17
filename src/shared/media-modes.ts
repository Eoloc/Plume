// Lecture aléatoire et répétition du mini-lecteur (PLU-103).
//
// La Media Session n'a ni action « aléatoire » ni action « répétition » : le
// lecteur passe donc par les boutons du site lui-même. Le script des pages
// (src/preload/media-page.ts) cherche, dans la barre du lecteur du site, les
// boutons accessibles dont le nom parle d'aléatoire ou de répétition, relève
// ce qu'ils disent (ModeButtonFacts), et ce module en déduit leur état
// (readModeButton). Pour les piloter, le script clique le bouton du site :
// Plume suit le cycle du site, il ne le décide pas (Spotify : aléatoire
// désactivée → activée → intelligente → désactivée ; répétition désactivée →
// tout → un titre → désactivée).
//
// Les sites sérieux décrivent ces boutons pour les lecteurs d'écran, de deux
// façons :
// - par l'action du clic : « Activer la répétition d'un seul titre » (la
//   répétition est sur « tout »), « Désactiver la lecture aléatoire » (elle
//   est activée) ;
// - par l'état : « Répétition désactivée », « Repeat one », ou un simple
//   « Lecture aléatoire » avec aria-checked / aria-pressed.
// La recherche générique suffit seule ; MEDIA_MODE_HINTS ne fait que trouver
// plus vite les boutons de quelques sites (sélecteurs stables).

// État de la lecture aléatoire, de la répétition ; null : le site n'a pas ce
// bouton (ou il est caché, désactivé).
export type MediaShuffle = 'off' | 'on' | 'smart'
export type MediaRepeat = 'off' | 'all' | 'one'
export type MediaModeKind = 'shuffle' | 'repeat'

export const MEDIA_SHUFFLE_STATES: readonly MediaShuffle[] = ['off', 'on', 'smart']
export const MEDIA_REPEAT_STATES: readonly MediaRepeat[] = ['off', 'all', 'one']

// Ce que le script d'une page relève d'un bouton.
export interface ModeButtonFacts {
  // Son nom : aria-label, sinon title, sinon son texte.
  label: string
  // Attributs aria-checked et aria-pressed (« true », « false », « mixed »), null sans.
  checked: string | null
  pressed: string | null
  // Ses classes : certains sites y mettent l'état (SoundCloud : m-one, m-all).
  className: string
}

// Indices d'un site : sélecteurs de ses boutons, essayés avant la recherche
// générique. À mettre à jour ici quand un site change les siens ; sans eux,
// la recherche générique prend le relais.
export interface MediaModeHint {
  // Nom du site, ou sa fin : « spotify.com » vaut aussi pour open.spotify.com.
  site: string
  shuffle: string
  repeat: string
}

export const MEDIA_MODE_HINTS: readonly MediaModeHint[] = [
  {
    site: 'spotify.com',
    shuffle: '[data-testid="control-button-shuffle"]',
    repeat: '[data-testid="control-button-repeat"]'
  },
  {
    site: 'music.youtube.com',
    shuffle: 'ytmusic-player-bar .shuffle',
    repeat: 'ytmusic-player-bar .repeat'
  },
  {
    site: 'soundcloud.com',
    shuffle: '.playControls .shuffleControl',
    repeat: '.playControls .repeatControl'
  }
]

// Indices du site d'une page (son nom d'hôte), null s'il n'en a pas.
export function modeHintFor(hostname: string): MediaModeHint | null {
  const host = hostname.toLowerCase()
  return MEDIA_MODE_HINTS.find(({ site }) => host === site || host.endsWith(`.${site}`)) ?? null
}

// Texte comparable : minuscules, sans accents ni apostrophes typographiques.
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, ' ').toLowerCase()
}

// Mots cherchés dans les noms (normalisés), en français et en anglais.
const SHUFFLE_WORDS = /\b(aleatoire|shuffle|melange|melanger|random)\b/
const REPEAT_WORDS = /(repet|repeat|\bboucle|\bloop)/
// Le nom décrit l'action du clic : activer, ou désactiver.
const ENABLE_WORDS = /\b(activer|enable|activate|turn on|allumer)\b/
const DISABLE_WORDS = /\b(desactiver|disable|deactivate|turn off|arreter|stop)\b/
// Le nom décrit l'état.
const OFF_WORDS = /\b(off|desactivee?|none|aucune?|inactive?)\b/
const ON_WORDS = /\b(on|activee?)\b/
const SMART_WORDS = /\b(intelligente?|smart)\b/
const ONE_WORDS =
  /\b(one|1|un seul|une seule|ce titre|le titre|un titre|titre actuel|piste|morceau|chanson|track|song|single|current)\b/
const ALL_WORDS = /\b(all|tout|tous|toute|playlist|album|liste|queue|file|context)\b/

// Le bouton est-il un bouton d'aléatoire ou de répétition, d'après son nom ?
// null : ni l'un ni l'autre (ou les deux à la fois, trop flou).
export function modeKindOf(label: string): MediaModeKind | null {
  const text = normalize(label)
  const isShuffle = SHUFFLE_WORDS.test(text)
  const isRepeat = REPEAT_WORDS.test(text)
  if (isShuffle === isRepeat) return null
  return isShuffle ? 'shuffle' : 'repeat'
}

// État coché d'après aria-checked, sinon aria-pressed : true, false, 'mixed'
// (le troisième état d'un bouton à trois états), null si le bouton n'en dit rien.
function ariaState(facts: ModeButtonFacts): boolean | 'mixed' | null {
  const value = (facts.checked ?? facts.pressed)?.trim().toLowerCase()
  if (value === 'true') return true
  if (value === 'false') return false
  if (value === 'mixed') return 'mixed'
  return null
}

function readShuffle(text: string, facts: ModeButtonFacts): MediaShuffle {
  const isSmart = SMART_WORDS.test(text)
  // « Désactiver la lecture aléatoire (intelligente) » : elle l'est.
  if (DISABLE_WORDS.test(text)) return isSmart ? 'smart' : 'on'
  // « Activer la lecture aléatoire intelligente » : l'aléatoire simple est
  // activé ; « Activer la lecture aléatoire » : rien ne l'est.
  if (ENABLE_WORDS.test(text)) return isSmart ? 'on' : 'off'
  if (OFF_WORDS.test(text)) return 'off'
  const aria = ariaState(facts)
  const className = ` ${facts.className.toLowerCase()} `
  const isOn =
    aria === true ||
    aria === 'mixed' ||
    ON_WORDS.test(text) ||
    /[\s-](m-shuffling|is-active|active|selected|on)[\s]/.test(className)
  if (!isOn) return 'off'
  return isSmart ? 'smart' : 'on'
}

function readRepeat(text: string, facts: ModeButtonFacts): MediaRepeat {
  const aria = ariaState(facts)
  const isOne = ONE_WORDS.test(text)
  // « Désactiver la répétition (d'un titre) » : la répétition est active ;
  // sans précision, un bouton à trois états (aria-checked="mixed") est sur
  // « un titre ».
  if (DISABLE_WORDS.test(text)) return isOne || aria === 'mixed' ? 'one' : 'all'
  // « Activer la répétition d'un seul titre » : tout est répété ;
  // « Activer la répétition » : rien ne l'est.
  if (ENABLE_WORDS.test(text)) return isOne ? 'all' : 'off'
  if (OFF_WORDS.test(text)) return 'off'
  if (isOne) return 'one'
  if (ALL_WORDS.test(text)) return 'all'
  const className = ` ${facts.className.toLowerCase()} `
  if (/\s(m-one|repeat-one|is-one)\s/.test(className)) return 'one'
  if (/\s(m-all|repeat-all|is-all)\s/.test(className)) return 'all'
  if (/\s(m-none|repeat-off|repeat-none)\s/.test(className)) return 'off'
  if (aria === 'mixed') return 'one'
  return aria === true || ON_WORDS.test(text) ? 'all' : 'off'
}

// État d'un bouton du site. kind : connu d'après les indices du site, sinon
// déduit de son nom. null : ce n'est pas un bouton d'aléatoire ni de répétition.
export function readModeButton(
  facts: ModeButtonFacts,
  kind: MediaModeKind | null = null
): { kind: 'shuffle'; state: MediaShuffle } | { kind: 'repeat'; state: MediaRepeat } | null {
  const found = kind ?? modeKindOf(facts.label)
  if (!found) return null
  const text = normalize(facts.label)
  return found === 'shuffle'
    ? { kind: 'shuffle', state: readShuffle(text, facts) }
    : { kind: 'repeat', state: readRepeat(text, facts) }
}

// Vérifie un état envoyé par une page ; null (pas de bouton) pour tout le reste.
export function parseShuffle(value: unknown): MediaShuffle | null {
  return MEDIA_SHUFFLE_STATES.find((state) => state === value) ?? null
}

export function parseRepeat(value: unknown): MediaRepeat | null {
  return MEDIA_REPEAT_STATES.find((state) => state === value) ?? null
}

// Infobulle d'un bouton : l'état actuel, puis ce que fera le clic, d'après
// le cycle le plus courant (celui de Spotify). Un site qui saute un état
// (pas d'aléatoire intelligent, pas de répétition d'un titre) passe
// simplement au suivant qu'il propose.
export function shuffleLabel(state: MediaShuffle): { state: string; next: string } {
  switch (state) {
    case 'off':
      return { state: 'Lecture aléatoire : désactivée', next: 'Cliquer pour l’activer' }
    case 'on':
      return { state: 'Lecture aléatoire : activée', next: 'Cliquer pour changer de mode' }
    case 'smart':
      return { state: 'Lecture aléatoire : intelligente', next: 'Cliquer pour la désactiver' }
  }
}

export function repeatLabel(state: MediaRepeat): { state: string; next: string } {
  switch (state) {
    case 'off':
      return { state: 'Répétition : désactivée', next: 'Cliquer pour tout répéter' }
    case 'all':
      return { state: 'Répétition : tout', next: 'Cliquer pour répéter ce titre' }
    case 'one':
      return { state: 'Répétition : ce titre', next: 'Cliquer pour la désactiver' }
  }
}
