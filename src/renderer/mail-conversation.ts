// Plume Mail : le fil ouvert, en conversation, et le vrai mail d'un message.
//
// - Conversation : une bulle par message, comme dans une messagerie
//   instantanée (PLU-62). En haut, les personnes (sans soi), l'objet en
//   petit. Les messages du compte lui-même sont à droite, en couleur
//   d'accent, les autres à gauche, en gris. Ceux qui se suivent du même
//   expéditeur forment un groupe, coupé après une heure d'écart ou à un
//   nouveau jour (mail-timeline.ts) : le nom en tête d'un groupe des autres,
//   l'avatar à côté de sa dernière bulle, l'heure dessous ; un séparateur
//   entre deux jours. Une bulle ne montre que le nouveau texte
//   (mail-content.ts), replié au-delà d'une douzaine de lignes, et des
//   pastilles (images, pièces jointes, mise en forme) qui invitent à ouvrir
//   le vrai mail. Un message arrivé pendant la lecture (actualisation de la
//   liste) s'ajoute en bas, sans relire toute la conversation.
// - Par personne (PLU-64) : la conversation réunit tous les échanges avec ces
//   personnes. Une petite ligne « Objet : … » signale chaque changement
//   d'objet ; seuls les messages les plus récents sont lus d'abord, et
//   remonter en haut charge les plus anciens (« Messages plus anciens »),
//   sans faire sauter la vue.
// - Changement d'objet (PLU-65) : une réponse qui change l'objet reste dans
//   la conversation, et une ligne « Jean a changé l'objet : « Nouveau » » le
//   signale à cet endroit (par sujet comme par personne). L'en-tête montre le
//   nouvel objet, et dessous « Auparavant : « Ancien » ».
// - Vrai mail : il ne s'ouvre jamais tout seul (PLU-64), seulement par un
//   clic sur une bulle ou une pastille, ou Entrée sur une bulle. Il partage
//   alors la zone de lecture, la conversation à gauche, le message à droite,
//   dans une iframe isolée (mail-frame.ts) ; la liste des fils reste visible
//   à côté. On tire l'écart entre les deux pour changer leur part, mémorisée.
//   Choisir un autre fil le referme aussitôt. Dans une fenêtre étroite, le
//   message recouvre la conversation (bouton retour).
// - Réponse : la zone d'écriture en bas de la conversation (mail-composer.ts).
//   La bulle envoyée apparaît tout de suite à droite, grisée jusqu'à la
//   confirmation de Gmail, avec dessous « Envoi dans 5 s · Annuler », puis
//   « Envoyé » (PLU-71, mail-send-status.ts) ; en cas d'erreur, elle le dit
//   et propose « Réessayer ». Changer de conversation n'arrête pas l'envoi :
//   en revenant, la bulle et sa ligne sont toujours là. On répond au message
//   affiché en vrai mail, sinon au dernier.
//   Par personne, le menu « + » propose aussi un nouveau sujet.
// - Ranger : en haut de la conversation (archiver, supprimer, lu / non lu,
//   suivre) et dans l'en-tête du vrai mail (supprimer ce message, le marquer
//   non lu) ; la page (mail.ts) fait le reste. Un message mis à la corbeille
//   laisse à la place de sa bulle une ligne fine « Message placé dans la
//   corbeille · Annuler » (PLU-72, mail-note.ts) ; « Annuler » fait revenir
//   la bulle, et un refus de Gmail s'affiche sous elle.
// - Transferts (PLU-67) : sous un message transféré à d'autres personnes,
//   une ligne centrée « Tu as transféré ce message à Paul → » ouvre la
//   conversation du transfert. Celle d'un transfert commence par une carte
//   « Mail d'origine » (expéditeur, objet, date, début du texte) qui ouvre
//   la conversation d'origine sur ce message, mis en surbrillance un instant ;
//   la bulle du transfert ne répète pas le message transféré.
// - Désabonnement (PLU-79) : sous l'objet d'une lettre d'information, un
//   lien discret « Se désabonner », puis sur la même ligne la confirmation
//   (« Ne plus recevoir les mails de Nom ? ») et l'issue, avec « Archiver
//   aussi cette conversation ». Jamais pour un expéditeur non vérifié ni un
//   spam (le main n'en propose pas).
// - Sécurité (PLU-66) : une petite icône d'alerte sur la bulle et un bandeau
//   en haut du vrai mail pour un expéditeur que Google n'a pas pu vérifier ;
//   la vraie adresse à côté d'un nom affiché qui en imite une autre ; les
//   images distantes seulement selon le réglage (par défaut, pour les
//   personnes à qui le compte a déjà écrit) ; un avertissement et une
//   confirmation avant de télécharger une pièce jointe à risque.
//
// Tout ce qui vient d'un message est inséré comme du texte ou construit
// élément par élément ; son HTML ne va que dans l'iframe.

import { formatBytes } from '../shared/downloads'
import { clampSplitRatio } from '../shared/layout'
import {
  MAIL_UNSUBSCRIBE_ERROR_MESSAGES,
  mailActionErrorMessage,
  requestedLabel,
  type MailAccount,
  type MailAccountId,
  type MailConversation,
  type MailConversationChange,
  type MailForwardLine,
  type MailMessage,
  type MailOriginCard,
  type MailOutgoing,
  type MailPart,
  type MailPartRef,
  type MailThread,
  type MailUnsubscribeMethod
} from '../shared/mail'
import {
  formatRecipient,
  forwardSubject,
  hasOtherRecipients,
  replyRecipients,
  replySubject
} from '../shared/mail-compose'
import { forwardLineText } from '../shared/mail-forward'
import {
  emailDomain,
  isRiskyFilename,
  isZipAttachment,
  misleadingName,
  visibleFilename
} from '../shared/mail-safety'
import {
  displayName,
  emailAddress,
  firstName,
  MAX_CONVERSATION_THREADS,
  normalizeSubject,
  splitAddresses,
  subjectHistory,
  threadPeople
} from '../shared/mail-list'
import { countLabel } from '../shared/mail-text'
import { dayLabel, groupMessages } from '../shared/mail-timeline'
import type { MailRemoteImages } from '../shared/settings'
import { SPACE_COLORS } from '../shared/space-colors'
import { createComposer, type ComposerSnapshot, type ReplyMode } from './mail-composer'
import { renderLines, summarize, type MessageSummary } from './mail-content'
import { frameDocument, type InlineImages } from './mail-frame'
import { mailIcon, type MailIcon } from './mail-icons'
import { conversationPeople, peopleAvatar, peopleText } from './mail-people'
import { createMailLoader } from './mail-loader'
import type { Note } from './mail-note'
import { newSendId, sendErrorText, sendWithUndo } from './mail-send'
import { readMotion } from './tab-motion'

// Part de la conversation quand le vrai mail est ouvert, mémorisée par la page.
const SPLIT_RATIO_KEY = 'plume-mail:conversation-ratio'
const DEFAULT_SPLIT_RATIO = 0.4
// Pièce jointe image au-delà de laquelle aucune miniature n'est demandée.
const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024
// Distance du bas sous laquelle on est « en bas » de la conversation : un
// nouveau message y fait descendre la vue.
const AT_BOTTOM_MARGIN_PX = 48
// Distance du haut sous laquelle les messages plus anciens se chargent (Par personne).
const LOAD_OLDER_MARGIN_PX = 200

// Une réponse envoyée d'ici : son message provisoire, sa bulle (gardée d'une
// conversation à l'autre), où elle a été écrite et où en est son envoi.
interface Outbound {
  message: MailMessage
  item: HTMLElement
  outgoing: MailOutgoing
  snapshot: ComposerSnapshot
  accountId: MailAccountId
  threadIds: readonly string[]
  state: 'sending' | 'sent' | 'failed'
}

// Actions sur le fil, en haut de la conversation (comme les touches E, #,
// Maj+U et S).
export type ThreadCommand =
  | 'archive'
  | 'restore'
  | 'trash'
  | 'toggleRead'
  | 'toggleStar'
  // « Classer dans… » (PLU-89) : le sélecteur de dossiers, sous le bouton.
  | 'fileTo'

// Ce que la conversation demande au reste de la page.
export interface ConversationHost {
  account: (id: MailAccountId) => MailAccount | undefined
  // Réglage des images distantes, et expéditeurs dont elles s'affichent toujours.
  remoteImages: () => MailRemoteImages
  imageSenders: () => readonly string[]
  // Vrai : la liste est regroupée par personne (PLU-64).
  byPeople: () => boolean
  // Correspondants déjà vus, pour compléter les adresses.
  contacts: () => readonly string[]
  // Le fil vient d'être lu : la liste et le titre de l'onglet se mettent à jour.
  onRead: (thread: MailThread) => void
  // La conversation s'est fermée ; restoreFocus : par Échap ou ✕, la liste
  // reprend alors le clavier.
  onClose: (thread: MailThread, restoreFocus: boolean) => void
  threadCommand: (command: ThreadCommand) => void
  // Supprimer ce message, ou le marquer comme non lu (en-tête du vrai mail).
  messageAction: (message: MailMessage, action: 'trash' | 'unread') => void
  // Une réponse est partie : la liste se met à jour.
  onSent: () => void
  // Un lien entre un transfert et son original (PLU-67) : ouvrir cette
  // conversation, sur ce message s'il y en a un.
  openLinked: (thread: MailThread, messageId: string | null) => void
}

// Comment ouvrir une conversation : byPeople remplace le regroupement de la
// liste (un lien ouvre toujours la conversation par sujet) ; focusMessage :
// le message à montrer, mis en surbrillance un instant.
export interface OpenOptions {
  byPeople?: boolean
  focusMessage?: string | null
}

export interface ConversationView {
  // replyMode : la zone de réponse s'ouvre ainsi une fois le fil lu (R, A, F
  // sur un fil de la liste).
  open: (thread: MailThread, replyMode?: ReplyMode, options?: OpenOptions) => void
  // Vrai : la conversation ouverte réunit les échanges avec des personnes (PLU-64).
  isByPeople: () => boolean
  // restoreFocus : rendre le clavier à la liste (faux quand on change de boîte
  // ou qu'on tape une recherche).
  close: (restoreFocus: boolean) => void
  current: () => MailThread | null
  // Le réglage des images distantes a changé.
  refreshImages: () => void
  // Lien trompeur du vrai mail affiché pour cette adresse (texte affiché et
  // site où il mène vraiment), ou null.
  linkWarning: (url: string) => { shown: string; target: string } | null
  // Échap, ↑ / ↓ et Entrée dans la conversation ; vrai si la touche a servi.
  handleKey: (event: KeyboardEvent) => boolean
  // Ouvre la zone de réponse (R, A, F) ; faux si aucun fil n'est ouvert.
  reply: (mode: ReplyMode) => boolean
  // Le fil a changé (lu, suivi, archivé) : les boutons du haut suivent.
  refreshActions: () => void
  // Un message mis à la corbeille : sa bulle laisse la place à la ligne fine
  // note (PLU-72), jusqu'à showMessage (Annuler, refus de Gmail) ou
  // dropMessage (la ligne s'est effacée). Quitter la conversation ferme la ligne.
  hideMessage: (messageId: string, note: Note) => void
  showMessage: (messageId: string) => void
  dropMessage: (messageId: string) => void
  // Gmail a refusé une action sur ce message : la raison sous sa bulle, avec
  // « Réessayer ». Faux si la bulle n'est plus affichée.
  messageFailure: (messageId: string, text: string, retry: () => void) => boolean
  // La liste vient d'être relue : le fil ouvert suit, et ses nouveaux
  // messages s'ajoutent en bas de la conversation.
  sync: (threads: readonly MailThread[]) => void
  // « Se désabonner de cette newsletter » (palette, PLU-79) : la confirmation
  // sous l'objet ; faux si la conversation ouverte n'en permet pas.
  unsubscribe: () => boolean
}

const { plumeMail } = window

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Élément de Plume Mail introuvable : ${selector}`)
  return found
}

// Heure sous un groupe de bulles ; le jour est dans le séparateur au-dessus.
const hourOf = (time: number): string =>
  new Date(time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

const fullDate = (time: number): string =>
  new Date(time).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })

const senderName = (message: MailMessage): string =>
  message.isOwn ? 'Moi' : displayName(message.from) || '(expéditeur inconnu)'

// Ce qui sépare deux groupes de bulles : l'adresse de l'expéditeur, une même
// clé pour tous les messages du compte lui-même (alias compris).
const senderKey = (message: MailMessage): string =>
  message.isOwn ? '' : emailAddress(message.from)

// Extension affichée à la place d'une miniature (« PDF », « DOCX »).
function extensionOf(part: MailPart): string {
  const extension = /\.([a-z0-9]{1,5})$/i.exec(visibleFilename(part.filename))?.[1]
  return (extension ?? part.mimeType.split('/')[1] ?? '').slice(0, 4).toUpperCase() || '—'
}

// Texte d'alerte d'un expéditeur que Google n'a pas pu vérifier (PLU-66).
const unverifiedText = (message: MailMessage): string =>
  `Expéditeur non vérifié : Google n’a pas pu confirmer que ce message vient de ${
    emailDomain(emailAddress(message.from)) || 'son expéditeur'
  }.`

// Vraie adresse d'un expéditeur dont le nom en imite une autre, à côté de ce
// nom (« support@paypal.com (x@autre.fr) ») ; null si le nom est honnête.
function realAddress(from: string): HTMLElement | null {
  const real = misleadingName(displayName(from), emailAddress(from))
  if (real === null) return null
  const span = document.createElement('span')
  span.className = 'mail-real-address'
  span.textContent = ` (${real})`
  span.title = `Le nom affiché ressemble à une autre adresse : ce message vient de ${real}`
  return span
}

function chip(icon: MailIcon, label: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mail-chip'
  button.dataset['openMessage'] = ''
  button.title = 'Voir le mail'
  const text = document.createElement('span')
  text.textContent = label
  button.append(mailIcon(icon), text)
  return button
}

function iconButton(button: HTMLElement, icon: MailIcon): void {
  button.replaceChildren(mailIcon(icon))
}

// Libellé et infobulle d'un bouton, avec sa touche (« Archiver (E) »).
function labelButton(button: HTMLElement, label: string, key: string | null): void {
  button.title = key === null ? label : `${label} (${key})`
  button.setAttribute('aria-label', label)
}

export function setupConversation(host: ConversationHost): ConversationView {
  const app = element('[data-app]')
  const reading = element('[data-reading]')
  const pane = element('[data-conversation]')
  const headerAvatar = element('[data-conversation-avatar]')
  const peopleTitle = element('[data-conversation-people]')
  const meta = element('[data-conversation-meta]')
  const previousSubject = element('[data-conversation-previous-subject]')
  const unsubscribeLine = element('[data-conversation-unsubscribe]')
  const messagesBox = element('[data-conversation-messages]')
  const handle = element('[data-split-handle]')
  const viewer = element('[data-viewer]')
  const viewerSubject = element('[data-viewer-subject]')
  const viewerFields = element('[data-viewer-fields]')
  const attachmentsList = element('[data-viewer-attachments]')
  const notice = element('[data-viewer-notice]')
  const allowSender = element('[data-viewer-allow-sender]')
  const alertBanner = element('[data-viewer-alert]')
  element('[data-viewer-alert-icon]').append(mailIcon('alert'))
  const frameElement = element('[data-viewer-frame]')
  if (!(frameElement instanceof HTMLIFrameElement)) throw new Error('Cadre du message introuvable')
  let frame: HTMLIFrameElement = frameElement
  const closeButton = element('[data-conversation-close]')
  const viewerClose = element('[data-viewer-close]')
  const viewerBack = element('[data-viewer-back]')
  iconButton(closeButton, 'close')
  iconButton(viewerClose, 'close')
  iconButton(viewerBack, 'back')
  const replyBox = element('[data-reply]')
  const threadButtons = new Map<ThreadCommand, HTMLElement>(
    (['archive', 'restore', 'trash', 'toggleRead', 'toggleStar', 'fileTo'] as const).map(
      (command) => [command, element(`[data-thread-command="${command}"]`)]
    )
  )
  const messageUnread = element('[data-message-action="unread"]')
  const messageTrash = element('[data-message-action="trash"]')
  iconButton(messageUnread, 'unread')
  iconButton(messageTrash, 'trash')
  labelButton(messageUnread, 'Marquer ce message comme non lu', null)
  labelButton(messageTrash, 'Supprimer ce message', null)

  let thread: MailThread | null = null
  let conversation: MailConversation | null = null
  // Numéros de la dernière lecture et du dernier vrai mail ouvert : une
  // réponse arrivée après qu'on est passé à autre chose est ignorée.
  let readId = 0
  let viewId = 0
  // Message affiché en vrai mail : ses images intégrées, si le compte a déjà
  // écrit à son expéditeur (null : pas encore demandé au main), et ses liens
  // trompeurs.
  let viewed: {
    message: MailMessage
    images: InlineImages
    isKnown: boolean | null
    links: Map<string, { shown: string; target: string }>
  } | null = null
  // Messages dont on a demandé les images distantes (réglage « demander »).
  const remoteShown = new Set<string>()
  // Mode de réponse à ouvrir une fois le fil lu (R, A, F depuis la liste).
  let pendingReply: ReplyMode | null = null
  // Réponses envoyées d'ici, montrées avant que Gmail ne les renvoie dans la
  // conversation affichée.
  let locals: MailMessage[] = []
  // Toutes les réponses envoyées d'ici que Gmail n'a pas encore renvoyées,
  // de toutes les conversations (PLU-71) : changer de conversation pendant
  // le délai n'arrête pas l'envoi, et en revenant on retrouve la bulle et
  // sa ligne d'envoi, ou son erreur.
  const outbox = new Map<string, Outbound>()
  // Bulle de chaque message affiché, gardée d'une mise en page à l'autre
  // (texte déplié, clavier, vrai mail ouvert).
  const articles = new Map<string, HTMLElement>()
  // Messages mis à la corbeille dont la ligne fine est encore affichée à la
  // place de la bulle (PLU-72) : ils gardent leur place dans la conversation.
  const hidden = new Map<string, { message: MailMessage; note: Note }>()
  // Numéro de la dernière relecture d'un fil déjà ouvert (sync).
  let syncId = 0
  let pendingChange: MailConversationChange | null = null
  // Mouvement (PLU-85) : bulle du vrai mail affiché (d'où il sort, où il
  // retourne), sa sortie en cours, calque de l'ancienne conversation pendant
  // le fondu croisé, et fondus d'apparition de la nouvelle.
  let viewerBubble: string | null = null
  let viewerExit: Animation | null = null
  let ghost: HTMLElement | null = null
  const fadeIns = new Map<HTMLElement, Animation>()
  // Conversation « Par personne » : d'autres messages restent à charger, et
  // un chargement est en cours (en haut de la conversation).
  let byPeople = false
  let hasOlder = false
  let isLoadingOlder = false
  // Le dernier chargement a échoué (hors ligne…) : on attend un clic pour réessayer.
  let olderFailed = false
  const olderLine = document.createElement('div')
  olderLine.className = 'mail-older'
  const olderButton = document.createElement('button')
  olderButton.type = 'button'
  olderButton.className = 'mail-link'
  // Plume factrice (PLU-88), version d'une ligne : à l'ouverture d'une
  // conversation, et à la place du bouton pendant que les messages plus
  // anciens arrivent.
  const olderLoader = createMailLoader('mini', 'Je remonte le fil…')
  const openLoader = createMailLoader('mini', 'Je vais chercher la conversation…')
  olderLine.append(olderButton, olderLoader.element)

  // ----- Boutons du fil -----

  for (const [command, button] of threadButtons) {
    button.addEventListener('click', () => {
      host.threadCommand(command)
    })
  }
  const buttonOf = (command: ThreadCommand): HTMLElement =>
    threadButtons.get(command) ?? element(`[data-thread-command="${command}"]`)
  iconButton(buttonOf('archive'), 'archive')
  iconButton(buttonOf('restore'), 'restore')
  iconButton(buttonOf('trash'), 'trash')
  labelButton(buttonOf('archive'), 'Archiver', 'E')
  labelButton(buttonOf('restore'), 'Restaurer', null)
  labelButton(buttonOf('trash'), 'Supprimer', '#')
  iconButton(buttonOf('fileTo'), 'folder')
  labelButton(buttonOf('fileTo'), 'Classer dans…', 'V')

  // « Par personne », les actions visent toutes les conversations chargées
  // avec ces personnes, et le disent : « les 12 conversations avec Jean ».
  // null : une seule conversation.
  function scopeLabel(current: MailThread): string | null {
    if (!byPeople || current.threadIds.length <= 1) return null
    const people = peopleText(conversationPeople(current, host.account(current.accountId)))
    return `les ${String(current.threadIds.length)} conversations avec ${people}`
  }

  function refreshActions(): void {
    const current = thread
    if (!current) return
    const scope = scopeLabel(current)
    const scoped = (verb: string): string => (scope === null ? verb : `${verb} ${scope}`)
    buttonOf('archive').hidden = !current.inInbox || current.inTrash
    buttonOf('restore').hidden = !current.inTrash
    buttonOf('trash').hidden = current.inTrash
    buttonOf('fileTo').hidden = current.inTrash
    labelButton(buttonOf('archive'), scoped('Archiver'), 'E')
    labelButton(buttonOf('restore'), scoped('Restaurer'), null)
    labelButton(buttonOf('trash'), scoped('Supprimer'), '#')
    const read = buttonOf('toggleRead')
    iconButton(read, current.unread ? 'read' : 'unread')
    const readLabel =
      scope === null
        ? `Marquer comme ${current.unread ? 'lu' : 'non lu'}`
        : `Marquer ${scope} comme ${current.unread ? 'lues' : 'non lues'}`
    labelButton(read, readLabel, 'Maj+U')
    const star = buttonOf('toggleStar')
    iconButton(star, 'star')
    star.classList.toggle('is-starred', current.starred)
    star.setAttribute('aria-pressed', String(current.starred))
    labelButton(star, scoped(current.starred ? 'Ne plus suivre' : 'Suivre'), 'S')
  }

  messageUnread.addEventListener('click', () => {
    if (viewed) host.messageAction(viewed.message, 'unread')
  })
  // Le seul message du fil : c'est le fil entier qui part à la corbeille.
  messageTrash.addEventListener('click', () => {
    if (!viewed) return
    if ((conversation?.messages.length ?? 0) <= 1) host.threadCommand('trash')
    else host.messageAction(viewed.message, 'trash')
  })

  // ----- Se désabonner (PLU-79) -----

  // Sous l'objet, un lien discret « Se désabonner » pour une lettre
  // d'information (dernier message qui le permet). Un clic le remplace par la
  // confirmation, puis par l'issue, sur la même ligne ; rien ne part sans
  // « Se désabonner » de la confirmation.
  type UnsubscribeStep =
    | { kind: 'idle' }
    | { kind: 'confirm' }
    | { kind: 'pending' }
    | { kind: 'done'; method: MailUnsubscribeMethod }
    | { kind: 'failed'; text: string }
  let unsubscribeStep: UnsubscribeStep = { kind: 'idle' }

  // Message dont on peut se désabonner : le plus récent qui le permet.
  const unsubscribeTarget = (): MailMessage | undefined =>
    conversation?.messages.findLast(({ unsubscribe }) => unsubscribe !== null)

  function linkButton(label: string, run: () => void, title?: string): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mail-link'
    button.textContent = label
    if (title !== undefined) button.title = title
    button.addEventListener('click', run)
    return button
  }

  const textSpan = (text: string): HTMLSpanElement => {
    const span = document.createElement('span')
    span.textContent = text
    return span
  }

  function setUnsubscribeStep(step: UnsubscribeStep): void {
    unsubscribeStep = step
    renderUnsubscribe()
  }

  function renderUnsubscribe(): void {
    const target = unsubscribeTarget()
    const offer = target?.unsubscribe
    unsubscribeLine.hidden = !target || !offer
    if (!target || !offer) {
      unsubscribeLine.replaceChildren()
      return
    }
    const step = unsubscribeStep
    unsubscribeLine.classList.toggle('is-asking', step.kind === 'confirm')
    if (step.kind === 'idle') {
      const label = offer.requestedAt === null ? 'Se désabonner' : requestedLabel(offer.requestedAt)
      const title =
        offer.requestedAt === null
          ? 'Ne plus recevoir cette newsletter'
          : 'Se désabonner à nouveau de cette newsletter'
      unsubscribeLine.replaceChildren(linkButton(label, askUnsubscribe, title))
      return
    }
    if (step.kind === 'confirm') {
      const question = document.createElement('span')
      const name = document.createElement('strong')
      name.textContent = displayName(target.from) || emailAddress(target.from)
      question.append('Ne plus recevoir les mails de ', name, ' ?')
      const detail =
        offer.method === 'mailto'
          ? textSpan(`Un mail partira à ${offer.target}.`)
          : offer.method === 'link'
            ? textSpan(`La page de ${offer.target} s’ouvrira dans un onglet.`)
            : null
      detail?.classList.add('mail-unsubscribe__detail')
      const confirmButton = linkButton('Se désabonner', () => {
        void unsubscribe(target)
      })
      confirmButton.classList.add('mail-unsubscribe__confirm')
      const cancel = linkButton('Annuler', () => {
        setUnsubscribeStep({ kind: 'idle' })
      })
      unsubscribeLine.replaceChildren(
        ...[question, detail, confirmButton, cancel].filter((item) => item !== null)
      )
      return
    }
    if (step.kind === 'pending') {
      unsubscribeLine.replaceChildren(textSpan('Désabonnement…'))
      return
    }
    if (step.kind === 'failed') {
      unsubscribeLine.replaceChildren(
        textSpan(step.text),
        linkButton('Réessayer', () => {
          void unsubscribe(target)
        })
      )
      return
    }
    const done = textSpan(
      step.method === 'link' ? 'Confirme sur la page du site' : 'Désabonnement envoyé'
    )
    // Archiver aussi, tant que la conversation est dans la boîte de réception.
    const canArchive = thread !== null && thread.inInbox && !thread.inTrash
    unsubscribeLine.replaceChildren(
      done,
      ...(canArchive
        ? [
            linkButton('Archiver aussi cette conversation', () => {
              setUnsubscribeStep({ kind: 'idle' })
              host.threadCommand('archive')
            })
          ]
        : [])
    )
  }

  // Lien « Se désabonner », ou commande de la palette : la confirmation.
  // Faux s'il n'y a pas de quoi se désabonner dans la conversation ouverte.
  function askUnsubscribe(): boolean {
    if (!unsubscribeTarget()) return false
    if (unsubscribeStep.kind === 'pending') return true
    setUnsubscribeStep({ kind: 'confirm' })
    unsubscribeLine.querySelector<HTMLElement>('.mail-unsubscribe__confirm')?.focus()
    return true
  }

  async function unsubscribe(target: MailMessage): Promise<void> {
    if (!conversation) return
    const id = readId
    setUnsubscribeStep({ kind: 'pending' })
    const result = await plumeMail.unsubscribe({
      accountId: conversation.accountId,
      messageId: target.id
    })
    // Une autre conversation s'est ouverte entre-temps : rien à afficher.
    if (id !== readId) return
    if (!result.ok) {
      const { error } = result
      setUnsubscribeStep({
        kind: 'failed',
        text:
          error === 'timeout' || error === 'siteRefused' || error === 'unavailable'
            ? MAIL_UNSUBSCRIBE_ERROR_MESSAGES[error]
            : mailActionErrorMessage(error)
      })
      return
    }
    // La date reste affichée pour toute la lettre (« Désabonnement demandé le… ») ;
    // même conversation (readId) : elle est toujours ouverte.
    for (const message of conversation.messages) {
      if (message.unsubscribe) message.unsubscribe.requestedAt = result.requestedAt
    }
    setUnsubscribeStep({ kind: 'done', method: result.method })
  }

  // ----- Réponse -----

  const composer = createComposer({
    kind: 'reply',
    accounts: () => [],
    contacts: host.contacts,
    dropZone: pane,
    onSend: () => {
      sendReply()
    },
    onChange: () => undefined,
    onModeChange: (mode) => {
      applyMode(mode)
      composer.focus(focusTarget(mode))
    }
  })
  replyBox.append(composer.root)
  replyBox.hidden = true

  // Où va le clavier : les destinataires d'un transfert, l'objet d'un
  // nouveau sujet, sinon le texte.
  function focusTarget(mode: ReplyMode): 'body' | 'to' | 'subject' {
    if (mode === 'forward') return 'to'
    return mode === 'newSubject' ? 'subject' : 'body'
  }

  // Message auquel on répond : celui du vrai mail ouvert, sinon le dernier.
  function replyTarget(): MailMessage | undefined {
    const shownId = viewed?.message.id
    return conversation?.messages.find(({ id }) => id === shownId) ?? conversation?.messages.at(-1)
  }

  // Nouveau sujet : les personnes de la conversation (soi-même pour la ligne « Toi »).
  function peopleRecipients(account: MailAccount): string {
    const people = thread ? threadPeople(thread) : []
    if (people.length === 0) return account.email
    return people.map(({ name, email }) => formatRecipient({ name, email })).join(', ')
  }

  function applyMode(mode: ReplyMode): void {
    const target = replyTarget()
    const account = conversation ? host.account(conversation.accountId) : undefined
    if (!target || !account) return
    // Signature du compte (PLU-78) : « + signature » près de l’envoi.
    composer.setSignature(account.signature)
    composer.setMode(mode, hasOtherRecipients(target, account.email), byPeople)
    if (mode === 'newSubject') {
      composer.setRecipients(peopleRecipients(account), '')
      composer.setSubject('')
    } else if (mode === 'forward') {
      composer.setRecipients('', '')
      composer.setForwardParts(target.parts.filter(({ isInline }) => !isInline))
    } else {
      const { to, cc } = replyRecipients(target, account.email, mode === 'replyAll')
      composer.setRecipients(to, cc)
    }
  }

  function reply(mode: ReplyMode): boolean {
    if (!conversation) {
      if (!thread) return false
      pendingReply = mode
      return true
    }
    applyMode(mode)
    composer.focus(focusTarget(mode))
    return true
  }

  // Bulle d'un message en cours d'envoi, à droite, grisée. Elle est gardée
  // avec son envoi (outbox) jusqu'à ce que Gmail renvoie le vrai message.
  function pendingBubble(
    outgoing: MailOutgoing,
    account: MailAccount,
    snapshot: ComposerSnapshot
  ): Outbound {
    const message: MailMessage = {
      id: `envoi-${outgoing.sendId}`,
      threadId: outgoing.context?.threadId ?? '',
      from: account.email,
      to: outgoing.to,
      cc: outgoing.cc,
      replyTo: '',
      date: Date.now(),
      subject: outgoing.subject,
      isOwn: true,
      isUnverified: false,
      text: outgoing.text,
      html: outgoing.html,
      parts: outgoing.attachments.map(({ name, mimeType, data }, index) => ({
        partId: String(index),
        filename: name,
        mimeType,
        size: data.byteLength,
        contentId: null,
        isInline: false
      })),
      isNewsletter: false,
      unsubscribe: null,
      isReply: outgoing.context?.kind === 'reply'
    }
    const item = bubble(message, summarize(message))
    // Pas de vrai mail pour une bulle qui n'est pas encore partie.
    delete item.dataset['message']
    for (const chipButton of item.querySelectorAll('[data-open-message]')) {
      chipButton.removeAttribute('data-open-message')
    }
    item.querySelector('.mail-bubble__hint')?.remove()
    const entry: Outbound = {
      message,
      item,
      outgoing,
      snapshot,
      accountId: account.id,
      threadIds: thread?.threadIds ?? [],
      state: 'sending'
    }
    outbox.set(message.id, entry)
    articles.set(message.id, item)
    locals.push(message)
    // On vient d'écrire : la conversation descend sur la bulle, toujours.
    layout(true, true)
    requestAnimationFrame(() => {
      foldLongTexts([item])
      riseFromComposer(item)
    })
    return entry
  }

  // Réponse envoyée (PLU-85) : sa bulle part de la zone de saisie, qui vient
  // de se vider, et monte jusqu'à sa place (la ligne « Envoi dans 5 s ·
  // Annuler » la suit, dessous). Mesurée une fois la conversation descendue
  // sur elle. L'envoi n'attend pas l'animation.
  function riseFromComposer(item: HTMLElement): void {
    const motion = readMotion()
    if (motion.still || !item.isConnected) return
    const distance = replyBox.getBoundingClientRect().top - item.getBoundingClientRect().top
    item.animate(
      motion.reduced || distance <= 0
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ transform: `translateY(${String(distance)}px)` }, { transform: 'none' }],
      { duration: motion.long, easing: motion.pose }
    )
  }

  // Réponses en cours d'envoi (ou refusées) écrites dans cette conversation.
  // Celles déjà parties n'y reviennent pas : Gmail les renvoie avec le fil.
  function outboundOf(next: MailThread): MailMessage[] {
    for (const [id, entry] of outbox) if (entry.state === 'sent') outbox.delete(id)
    return [...outbox.values()]
      .filter(
        ({ accountId, threadIds }) =>
          accountId === next.accountId && threadIds.some((id) => next.threadIds.includes(id))
      )
      .map(({ message }) => message)
  }

  // Une réponse retenue (Annuler) quitte la conversation.
  function removeLocal(id: string): void {
    locals = locals.filter((message) => message.id !== id)
    layout(false, false)
  }

  function sendReply(): void {
    const account = conversation ? host.account(conversation.accountId) : undefined
    const target = replyTarget()
    if (!conversation || !account || !target) return
    const values = composer.values()
    const mode = composer.mode()
    // Par personne, la réponse reprend l'objet du message auquel on répond.
    const repliedSubject = byPeople ? target.subject || conversation.subject : conversation.subject
    const subject =
      mode === 'newSubject'
        ? values.subject.trim()
        : mode === 'forward'
          ? forwardSubject(target.subject || conversation.subject)
          : replySubject(repliedSubject)
    const outgoing: MailOutgoing = {
      sendId: newSendId(),
      accountId: account.id,
      to: values.to,
      cc: values.cc,
      bcc: values.bcc,
      subject,
      text: values.content.text,
      html: values.content.html,
      attachments: values.attachments,
      // Nouveau sujet : un nouveau fil Gmail, sans en-têtes de réponse.
      context:
        mode === 'newSubject'
          ? null
          : {
              kind: mode === 'forward' ? 'forward' : 'reply',
              // Dans le fil Gmail du message auquel on répond (une conversation
              // peut en réunir plusieurs).
              threadId: target.threadId,
              messageId: target.id,
              forwardParts: values.forwardParts
            },
      draftId: null,
      signature: values.signature
    }
    const snapshot = composer.snapshot()
    composer.clear()
    applyMode('reply')
    // Comme dans une messagerie : le champ vide garde le clavier.
    composer.focus()
    void deliver(pendingBubble(outgoing, account, snapshot))
  }

  // Envoie, avec « Envoi dans 5 s · Annuler » sous la bulle (PLU-71), et met
  // la bulle à jour, qu'elle soit affichée ou non (on a pu changer de
  // conversation entre-temps).
  async function deliver(entry: Outbound): Promise<void> {
    const { item, message } = entry
    entry.state = 'sending'
    item.classList.add('is-pending')
    item.classList.remove('is-failed')
    item.querySelector('.mail-bubble__failure')?.remove()
    const status = sendWithUndo(entry.outgoing)
    item.append(status.line)
    const result = await status.result
    item.classList.remove('is-pending')
    if (result.status === 'sent') {
      entry.state = 'sent'
      host.onSent()
      return
    }
    if (result.status === 'cancelled') {
      outbox.delete(message.id)
      if (!locals.includes(message)) return
      // Le message revient dans la zone de réponse, comme dans Gmail.
      removeLocal(message.id)
      if (composer.isBlank()) composer.restore(entry.snapshot)
      composer.focus()
      return
    }
    entry.state = 'failed'
    item.classList.add('is-failed')
    const failure = document.createElement('p')
    failure.className = 'mail-bubble__failure'
    const text = document.createElement('span')
    text.textContent = sendErrorText(result)
    const retry = document.createElement('button')
    retry.type = 'button'
    retry.className = 'mail-link'
    retry.textContent = 'Réessayer'
    retry.addEventListener('click', () => {
      // Nouvel essai : nouvel envoi, de nouveau annulable pendant 5 s.
      entry.outgoing = { ...entry.outgoing, sendId: newSendId() }
      void deliver(entry)
    })
    failure.append(text, retry)
    item.append(failure)
  }

  const storedRatio = Number(localStorage.getItem(SPLIT_RATIO_KEY))
  let ratio = Number.isFinite(storedRatio) && storedRatio > 0 ? storedRatio : DEFAULT_SPLIT_RATIO
  app.style.setProperty('--mail-conversation-ratio', String(ratio))

  const refOf = (message: MailMessage, part: MailPart): MailPartRef | null =>
    conversation
      ? { accountId: conversation.accountId, messageId: message.id, partId: part.partId }
      : null

  const bubbles = (): HTMLElement[] => [
    ...messagesBox.querySelectorAll<HTMLElement>('[data-message]')
  ]

  function statusLine(text: string): HTMLElement {
    const line = document.createElement('p')
    line.className = 'mail-list__status'
    line.textContent = text
    return line
  }

  // Une bulle : le nouveau texte du message et ses pastilles ; la date
  // complète en infobulle. Le nom, l'avatar et l'heure sont ceux du groupe.
  function bubble(message: MailMessage, summary: MessageSummary, isForward = false): HTMLElement {
    const article = document.createElement('article')
    article.className = 'mail-bubble'
    article.tabIndex = 0
    article.setAttribute('role', 'listitem')
    article.dataset['message'] = message.id
    article.setAttribute('aria-label', `${senderName(message)}, ${fullDate(message.date)}`)
    // L'apparition ne se rejoue pas quand la bulle change de groupe.
    article.addEventListener('animationend', () => {
      article.classList.remove('is-new')
    })

    const body = document.createElement('div')
    body.className = 'mail-bubble__body'
    body.title = fullDate(message.date)
    if (message.isUnverified) {
      article.classList.add('is-unverified')
      const alert = document.createElement('span')
      alert.className = 'mail-bubble__alert'
      alert.title = unverifiedText(message)
      alert.setAttribute('role', 'img')
      alert.setAttribute('aria-label', 'Expéditeur non vérifié')
      alert.append(mailIcon('alert'))
      article.append(alert)
    }
    const chips: HTMLButtonElement[] = []
    if (summary.images > 0) chips.push(chip('image', countLabel(summary.images, 'image', 'images')))
    if (summary.attachments > 0) {
      chips.push(
        chip('attachment', countLabel(summary.attachments, 'pièce jointe', 'pièces jointes'))
      )
    }
    if (summary.isFormatted) chips.push(chip('formatting', 'Mise en forme'))

    if (summary.lines.length > 0) {
      const text = document.createElement('div')
      text.className = 'mail-bubble__text is-folded'
      text.append(renderLines(summary.lines))
      const more = document.createElement('button')
      more.type = 'button'
      more.className = 'mail-link mail-bubble__more'
      more.dataset['more'] = ''
      more.textContent = 'Afficher plus'
      more.hidden = true
      body.append(text, more)
    } else if (chips.length === 0) {
      // Un transfert sans mot ajouté : la carte « Mail d'origine » montre le reste.
      body.append(statusLine(isForward ? 'Message transféré' : '(message vide)'))
    }
    if (chips.length > 0) {
      article.classList.add('has-chips')
      const row = document.createElement('div')
      row.className = 'mail-bubble__chips'
      row.append(...chips)
      const hint = document.createElement('span')
      hint.className = 'mail-bubble__hint'
      hint.textContent = 'Voir le mail'
      body.append(row, hint)
    }
    article.append(body)
    return article
  }

  // Les longs messages se replient : « Afficher plus » n'apparaît que si le
  // texte dépasse vraiment la hauteur repliée. Seulement pour les bulles
  // neuves : un texte déplié à la main le reste.
  function foldLongTexts(items: readonly HTMLElement[]): void {
    for (const item of items) {
      const text = item.querySelector<HTMLElement>('.mail-bubble__text')
      const more = text?.nextElementSibling
      if (!text || !(more instanceof HTMLElement)) continue
      const overflows = text.scrollHeight > text.clientHeight + 1
      text.classList.toggle('is-folded', overflows)
      more.hidden = !overflows
    }
  }

  // Messages affichés, du plus ancien au plus récent : ceux de Gmail, puis
  // les réponses envoyées d'ici qu'il n'a pas encore renvoyées.
  function displayed(): MailMessage[] {
    const messages = [...(conversation?.messages ?? []), ...locals]
    const ids = new Set(messages.map(({ id }) => id))
    for (const { message } of hidden.values()) if (!ids.has(message.id)) messages.push(message)
    return messages.sort((a, b) => a.date - b.date)
  }

  // Transferts de chaque message (PLU-67), dans l'ordre.
  function forwardsByMessage(): Map<string, MailForwardLine[]> {
    const found = new Map<string, MailForwardLine[]>()
    for (const line of conversation?.forwards ?? []) {
      found.set(line.messageId, [...(found.get(line.messageId) ?? []), line])
    }
    return found
  }

  // Clé d'un groupe affiché : ses messages, et le nombre de lignes de
  // transfert sous le dernier (« #2 ») : si elles changent, le groupe est refait.
  const groupKey = (
    messages: readonly MailMessage[],
    forwards: ReadonlyMap<string, readonly MailForwardLine[]> = new Map()
  ): string => {
    const ids = messages.map(({ id }) => id).join(' ')
    const lines = forwards.get(messages.at(-1)?.id ?? '')?.length ?? 0
    return lines === 0 ? ids : `${ids} #${String(lines)}`
  }

  // Bulle d'un message : celle déjà affichée, sinon une neuve (ajoutée à fresh).
  // La bulle du transfert que la carte « Mail d'origine » présente ne répète
  // pas le message transféré (PLU-67).
  function articleOf(message: MailMessage, fresh: HTMLElement[], animate: boolean): HTMLElement {
    const known = articles.get(message.id)
    if (known) return known
    const isForward = !byPeople && conversation?.origin?.forwardId === message.id
    const item = bubble(message, summarize(message, isForward), isForward)
    item.classList.toggle('is-new', animate)
    articles.set(message.id, item)
    fresh.push(item)
    return item
  }

  // Avatar (groupes des autres) à côté de la dernière bulle, et heure du
  // dernier message dessous.
  function groupFooter(group: HTMLElement, last: MailMessage): void {
    group.querySelector(':scope > .mail-group__avatar')?.remove()
    group.querySelector(':scope > .mail-group__time')?.remove()
    if (!last.isOwn) {
      const avatar = peopleAvatar([{ name: senderName(last), email: emailAddress(last.from) }])
      avatar.classList.add('mail-group__avatar')
      group.prepend(avatar)
    }
    const time = document.createElement('time')
    time.className = 'mail-group__time'
    time.dateTime = new Date(last.date).toISOString()
    time.textContent = hourOf(last.date)
    time.title = fullDate(last.date)
    group.append(time)
  }

  // Groupe de bulles d'un même expéditeur : son nom en tête (les autres
  // seulement, jamais soi), les bulles, puis l'avatar et l'heure.
  function groupElement(
    messages: readonly MailMessage[],
    key: string,
    fresh: HTMLElement[],
    animate: boolean
  ): HTMLElement {
    const [first] = messages
    const last = messages.at(-1)
    const group = document.createElement('div')
    group.className = 'mail-group'
    group.classList.toggle('is-own', first?.isOwn ?? false)
    group.dataset['group'] = key
    const column = document.createElement('div')
    column.className = 'mail-group__bubbles'
    if (first && !first.isOwn) {
      const name = document.createElement('span')
      name.className = 'mail-group__name'
      name.textContent = senderName(first)
      name.title = first.from
      const real = realAddress(first.from)
      if (real) name.append(real)
      column.append(name)
    }
    column.append(...messages.map((message) => articleOf(message, fresh, animate)))
    group.append(column)
    if (last) groupFooter(group, last)
    return group
  }

  // Séparateur entre deux jours : « Aujourd'hui », « Hier », « lundi 1 décembre ».
  function daySeparator(time: number): HTMLElement {
    const line = document.createElement('p')
    line.className = 'mail-day'
    line.setAttribute('aria-hidden', 'true')
    const label = document.createElement('span')
    label.textContent = dayLabel(time, Date.now())
    line.append(label)
    return line
  }

  // Changement d'objet, centré comme un séparateur de jour : « Objet :
  // Facture de décembre » pour un nouveau sujet (Par personne), « Jean a
  // changé l'objet : « Nouveau » » pour une réponse qui le change (PLU-65).
  function subjectSeparator(text: string): HTMLElement {
    const line = document.createElement('p')
    line.className = 'mail-day mail-subject-change'
    const label = document.createElement('span')
    label.textContent = text
    label.title = text
    line.append(label)
    return line
  }

  // Ligne d'un message dont l'objet diffère du précédent, ou null : « … a
  // changé l'objet » pour un objet encore jamais vu (isNew) dans une réponse
  // (par sujet, tout message de la conversation en est une) ; sinon « Objet :
  // … » (nouveau sujet par personne, retour à un objet précédent). Par
  // personne, le premier message a aussi sa ligne « Objet : … ». « Re: »,
  // « TR: » ou la casse ne comptent pas (normalizeSubject).
  function subjectLine(
    message: MailMessage,
    previous: MailMessage | undefined,
    isNew: boolean
  ): string | null {
    const subject = message.subject || '(sans objet)'
    if (previous === undefined) return byPeople ? `Objet : ${subject}` : null
    if (normalizeSubject(previous.subject) === normalizeSubject(message.subject)) return null
    if (isNew && (!byPeople || message.isReply)) {
      const who = message.isOwn ? 'Tu as' : `${firstName(senderName(message))} a`
      return `${who} changé l’objet : « ${subject} »`
    }
    return `Objet : ${subject}`
  }

  // Ligne sous un message transféré (PLU-67), centrée comme un séparateur :
  // « Tu as transféré ce message à Paul Martin → ». Un clic ouvre la
  // conversation du transfert.
  function forwardLine(line: MailForwardLine): HTMLElement {
    const row = document.createElement('p')
    row.className = 'mail-day mail-forward-line'
    row.dataset['forwardLine'] = ''
    const link = document.createElement('button')
    link.type = 'button'
    link.className = 'mail-forward-line__link'
    const text = document.createElement('span')
    text.className = 'mail-forward-line__text'
    text.textContent = forwardLineText(line.isOwn, line.by, line.to)
    const arrow = document.createElement('span')
    arrow.className = 'mail-forward-line__arrow'
    arrow.setAttribute('aria-hidden', 'true')
    arrow.textContent = '→'
    link.append(text, arrow)
    link.title = `Ouvrir la conversation du transfert (${fullDate(line.date)})`
    link.addEventListener('click', () => {
      host.openLinked(line.target, null)
    })
    row.append(link)
    return row
  }

  // Carte « Mail d'origine » (PLU-67), en tête de la conversation d'un
  // transfert : l'avatar et le nom de l'expéditeur d'origine, la date,
  // l'objet et les deux premières lignes. Un clic ouvre la conversation
  // d'origine sur ce message ; sans original retrouvé, elle ne s'ouvre pas.
  function originElement(card: MailOriginCard): HTMLElement {
    const { link } = card
    const item = document.createElement(link ? 'button' : 'div')
    item.className = 'mail-origin'
    item.dataset['origin'] = ''
    if (item instanceof HTMLButtonElement) item.type = 'button'
    const name = displayName(card.from) || '(expéditeur inconnu)'
    const label = document.createElement('span')
    label.className = 'mail-origin__label'
    label.textContent = 'Mail d’origine'
    const head = document.createElement('span')
    head.className = 'mail-origin__head'
    const sender = document.createElement('span')
    sender.className = 'mail-origin__sender'
    sender.textContent = name
    sender.title = card.from
    head.append(peopleAvatar([{ name, email: emailAddress(card.from) }]), sender)
    if (card.date > 0) {
      const date = document.createElement('time')
      date.className = 'mail-origin__date'
      date.dateTime = new Date(card.date).toISOString()
      date.textContent = `${dayLabel(card.date, Date.now())}, ${hourOf(card.date)}`
      date.title = fullDate(card.date)
      head.append(date)
    }
    const subject = document.createElement('span')
    subject.className = 'mail-origin__subject'
    subject.textContent = card.subject || '(sans objet)'
    item.append(label, head, subject)
    if (card.excerpt.trim() !== '') {
      const excerpt = document.createElement('span')
      excerpt.className = 'mail-origin__excerpt'
      excerpt.textContent = card.excerpt
      item.append(excerpt)
    }
    if (link) {
      item.title = 'Ouvrir la conversation d’origine'
      item.addEventListener('click', () => {
        host.openLinked(link.thread, link.messageId)
      })
    } else {
      item.classList.add('is-missing')
      item.title = 'Mail d’origine absent de tes boîtes'
    }
    return item
  }

  // Ligne « Messages plus anciens », en tête de la conversation « Par personne ».
  function renderOlder(): void {
    olderButton.textContent = olderFailed
      ? 'Messages plus anciens : réessayer'
      : 'Messages plus anciens'
    olderButton.disabled = isLoadingOlder
    if (byPeople && hasOlder && conversation) {
      if (messagesBox.firstElementChild !== olderLine) messagesBox.prepend(olderLine)
    } else olderLine.remove()
  }

  // Met la conversation en page en ne touchant qu'à ce qui a changé : les
  // groupes du début restent tels quels, un groupe qui s'allonge reçoit ses
  // nouvelles bulles, la suite est refaite (en reprenant les bulles déjà
  // affichées). animate : les bulles neuves apparaissent en glissant.
  // toBottom : descendre sur la dernière bulle (sinon seulement si on y était).
  // keepPosition : des messages plus anciens arrivent au-dessus ; ce qu'on
  // regardait reste à sa place à l'écran.
  function layout(animate: boolean, toBottom: boolean, keepPosition = false): void {
    const messages = displayed()
    // Un changement d'objet commence aussi un nouveau groupe, comme un
    // message transféré : sa ligne de transfert suit son groupe (PLU-67).
    const forwards = forwardsByMessage()
    const segments = new Map<string, number>()
    let segment = 0
    for (const message of messages) {
      segments.set(message.id, segment)
      if (forwards.has(message.id)) segment++
    }
    const groups = groupMessages(
      messages,
      (message) =>
        `${senderKey(message)}\n${normalizeSubject(message.subject)}\n${String(segments.get(message.id) ?? 0)}`
    )
    const linesAfter = (last: MailMessage | undefined): HTMLElement[] =>
      (forwards.get(last?.id ?? '') ?? []).map(forwardLine)
    // Les lignes de transfert qui suivent un groupe gardé restent avec lui.
    const pastLines = (block: Element): Element => {
      let last = block
      while (
        last.nextElementSibling instanceof HTMLElement &&
        'forwardLine' in last.nextElementSibling.dataset
      ) {
        last = last.nextElementSibling
      }
      return last
    }
    const blocks = [...messagesBox.querySelectorAll<HTMLElement>(':scope > [data-group]')]
    const wasAtBottom =
      messagesBox.scrollHeight - messagesBox.scrollTop - messagesBox.clientHeight <=
      AT_BOTTOM_MARGIN_PX
    const fromBottom = messagesBox.scrollHeight - messagesBox.scrollTop
    const focused = messagesBox.contains(document.activeElement) ? document.activeElement : null
    const fresh: HTMLElement[] = []
    const previousOf = new Map(messages.map((message, index) => [message.id, messages[index - 1]]))
    // Messages qui emploient leur objet pour la première fois.
    const seen = new Set<string>()
    const newSubject = new Set(
      messages.flatMap(({ id, subject }) => {
        const key = normalizeSubject(subject)
        if (seen.has(key)) return []
        seen.add(key)
        return [id]
      })
    )

    let kept = 0
    let anchor: Element | null = null
    for (const group of groups) {
      const block = blocks[kept]
      if (!block) break
      const key = groupKey(group.messages, forwards)
      const shown = block.dataset['group'] ?? ''
      if (shown === key) {
        anchor = pastLines(block)
        kept++
        continue
      }
      // Même début : le groupe s'allonge de nouveaux messages.
      if (shown !== '' && key.startsWith(`${shown} `)) {
        const count = shown.split(' ').length
        block
          .querySelector(':scope > .mail-group__bubbles')
          ?.append(
            ...group.messages.slice(count).map((message) => articleOf(message, fresh, animate))
          )
        block.dataset['group'] = key
        const last = group.messages.at(-1)
        if (last) groupFooter(block, last)
        const lines = linesAfter(last)
        block.after(...lines)
        anchor = lines.at(-1) ?? block
        kept++
      }
      break
    }
    // Le reste est refait : séparateurs et groupes suivants (la ligne
    // « Messages plus anciens » reste en tête).
    let next = anchor ? anchor.nextElementSibling : messagesBox.firstElementChild
    while (next) {
      const following = next.nextElementSibling
      if (next !== olderLine) next.remove()
      next = following
    }
    // La carte « Mail d'origine » en tête, avant le premier groupe (PLU-67).
    const origin = byPeople ? null : (conversation?.origin ?? null)
    if (kept === 0 && origin) messagesBox.append(originElement(origin))
    for (const group of groups.slice(kept)) {
      const [first] = group.messages
      if (group.newDay && first) messagesBox.append(daySeparator(first.date))
      const line = first
        ? subjectLine(first, previousOf.get(first.id), newSubject.has(first.id))
        : null
      if (line !== null) messagesBox.append(subjectSeparator(line))
      const key = groupKey(group.messages, forwards)
      messagesBox.append(groupElement(group.messages, key, fresh, animate))
      messagesBox.append(...linesAfter(group.messages.at(-1)))
    }
    renderOlder()

    const ids = new Set(messages.map(({ id }) => id))
    for (const id of articles.keys()) if (!ids.has(id)) articles.delete(id)
    // Une bulle qui avait le clavier et a changé de groupe le reprend.
    if (
      focused instanceof HTMLElement &&
      focused.isConnected &&
      document.activeElement !== focused
    ) {
      focused.focus({ preventScroll: true })
    }
    if (keepPosition) {
      // Les bulles neuves sont au-dessus de la vue : repliées tout de suite,
      // pour que la vue ne bouge plus ensuite.
      foldLongTexts(fresh)
      messagesBox.scrollTop = messagesBox.scrollHeight - fromBottom
      return
    }
    requestAnimationFrame(() => {
      foldLongTexts(fresh)
      if (toBottom || wasAtBottom) messagesBox.scrollTop = messagesBox.scrollHeight
      loadOlderIfNeeded()
    })
  }

  // Le vrai mail ne s'ouvre jamais tout seul (PLU-64) : une lettre
  // d'information s'affiche en bulle, comme les autres messages.
  // focusMessage : le message d'origine d'un transfert (PLU-67), montré au
  // milieu de la vue et mis en surbrillance un instant.
  function renderConversation(focusMessage: string | null = null): void {
    messagesBox.replaceChildren()
    articles.clear()
    // Les réponses en cours d'envoi gardent leur bulle (et sa ligne d'envoi).
    for (const message of locals) {
      const entry = outbox.get(message.id)
      if (entry) articles.set(message.id, entry.item)
    }
    // Comme une messagerie : on arrive sur le dernier message.
    layout(false, true)
    replyBox.hidden = false
    applyMode('reply')
    const replyMode = pendingReply
    pendingReply = null
    requestAnimationFrame(() => {
      const focused = focusMessage === null ? undefined : articles.get(focusMessage)
      if (focused) {
        focused.scrollIntoView({ block: 'center' })
        focused.focus({ preventScroll: true })
        highlight(focused)
      } else if (replyMode) reply(replyMode)
      else bubbles().at(-1)?.focus({ preventScroll: true })
    })
  }

  // Surbrillance passagère d'une bulle (animation d'opacité, mail.css).
  function highlight(item: HTMLElement): void {
    const done = (event: AnimationEvent): void => {
      if (event.animationName !== 'mail-highlight') return
      item.classList.remove('is-highlighted')
      item.removeEventListener('animationend', done)
    }
    item.addEventListener('animationend', done)
    item.classList.add('is-highlighted')
  }

  // Par personne : remonter près du haut charge les messages plus anciens, et
  // une conversation trop courte pour défiler les charge d'elle-même.
  function loadOlderIfNeeded(): void {
    if (byPeople && hasOlder && !olderFailed && messagesBox.scrollTop <= LOAD_OLDER_MARGIN_PX) {
      void loadOlder()
    }
  }

  async function loadOlder(): Promise<void> {
    if (!byPeople || !hasOlder || isLoadingOlder || !conversation) return
    const id = readId
    isLoadingOlder = true
    olderLoader.start()
    renderOlder()
    const result = await plumeMail.olderMessages()
    if (id !== readId) return
    await olderLoader.finish()
    if (id !== readId) return
    isLoadingOlder = false
    olderFailed = !result.ok
    if (!result.ok) {
      renderOlder()
      return
    }
    conversation = result.value
    hasOlder = result.value.hasOlder
    adoptThreadIds(result.value)
    if (thread) renderHeader(thread, result.value.messages.length)
    refreshActions()
    layout(false, false, true)
  }

  // Fils visés par les actions (archiver, lu…) : ceux que le main a lus ; par
  // personne, ceux de la ligne aussi, même pas encore lus.
  function adoptThreadIds(value: MailConversation): void {
    if (!thread) return
    thread.threadIds = byPeople
      ? [...new Set([...thread.threadIds, ...value.threadIds])]
      : value.threadIds
  }

  // En-tête : les personnes de la conversation (sans soi), avec leurs ronds
  // comme dans la liste, la liste complète en infobulle ; dessous, en petit,
  // l'objet actuel, le nombre de messages et le compte. Si l'objet a changé
  // (PLU-65), « Auparavant : « Ancien » » encore dessous, avec tous les
  // objets précédents en infobulle. Par personne, pas d'objet : les lignes
  // « Objet : … » le donnent dans la conversation.
  function renderHeader(current: MailThread, count: number): void {
    renderUnsubscribe()
    const account = host.account(current.accountId)
    const people = conversationPeople(current, account)
    headerAvatar.replaceChildren(peopleAvatar(people))
    peopleTitle.textContent = peopleText(people)
    peopleTitle.title = people
      .map(({ name, email }) => (name === email || name === 'Toi' ? name : `${name} <${email}>`))
      .join(', ')
    const details = document.createElement('span')
    details.className = 'mail-pane-header__details'
    const parts = [countLabel(count, 'message', 'messages'), account?.name ?? ''].filter(
      (part) => part !== ''
    )
    previousSubject.hidden = true
    if (byPeople) {
      details.textContent = parts.join(' · ')
      meta.replaceChildren(details)
      return
    }
    // La conversation lue fait foi (un fil d'origine a pu s'y ajouter) ;
    // avant, l'objet de la ligne de la liste.
    const subjects = subjectHistory(
      conversation ? conversation.messages.map(({ subject }) => subject) : [current.subject]
    )
    const subjectText = subjects.current || '(sans objet)'
    const subjectSpan = document.createElement('span')
    subjectSpan.className = 'mail-pane-header__subject'
    subjectSpan.textContent = subjectText
    subjectSpan.title = subjectText
    details.textContent = parts.map((part) => ` · ${part}`).join('')
    meta.replaceChildren(subjectSpan, details)
    const [before] = subjects.previous
    if (before === undefined) return
    previousSubject.hidden = false
    previousSubject.textContent = `Auparavant : « ${before || '(sans objet)'} »`
    previousSubject.title = subjects.previous
      .map((subject) => `« ${subject || '(sans objet)'} »`)
      .join('\n')
  }

  // Changement de conversation (PLU-85) : fondu croisé court, sans
  // glissement. L'en-tête (copié) et les bulles (déplacées, pas copiées,
  // même pour 200 messages) de l'ancienne conversation passent dans un
  // calque posé au même endroit, qui s'efface pendant que la nouvelle
  // apparaît.
  function crossFade(): void {
    removeGhost()
    const motion = readMotion()
    const header = pane.querySelector<HTMLElement>(':scope > .mail-pane-header')
    if (motion.still || !header) return
    const origin = pane.getBoundingClientRect()
    const place = (target: HTMLElement, rect: DOMRect): void => {
      target.style.left = `${String(rect.left - origin.left)}px`
      target.style.top = `${String(rect.top - origin.top)}px`
      target.style.width = `${String(rect.width)}px`
      target.style.height = `${String(rect.height)}px`
    }
    const layer = document.createElement('div')
    layer.className = 'mail-conversation__ghost'
    layer.setAttribute('aria-hidden', 'true')
    layer.inert = true
    const headerCopy = header.cloneNode(true) as HTMLElement
    // La copie ne doit pas répondre aux recherches de la page.
    for (const node of [headerCopy, ...headerCopy.querySelectorAll<HTMLElement>('*')]) {
      for (const name of node.getAttributeNames()) {
        if (name.startsWith('data-') || name === 'id') node.removeAttribute(name)
      }
    }
    place(headerCopy, header.getBoundingClientRect())
    // Les bulles gardent leur place à l'écran : la boîte qui les contient,
    // de la taille de ce qui défilait, remonte de ce qu'on avait fait défiler.
    const messages = document.createElement('div')
    messages.className = 'mail-conversation__ghost-messages'
    place(messages, messagesBox.getBoundingClientRect())
    const content = document.createElement('div')
    content.className = messagesBox.className
    content.style.width = `${String(messagesBox.clientWidth)}px`
    content.style.height = `${String(messagesBox.scrollHeight)}px`
    content.style.transform = `translateY(${String(-messagesBox.scrollTop)}px)`
    content.append(...[...messagesBox.children].filter((child) => child !== olderLine))
    messages.append(content)
    layer.append(headerCopy, messages)
    pane.append(layer)
    ghost = layer
    const exit = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: motion.courtSortie,
      easing: motion.envol,
      fill: 'forwards'
    })
    exit.onfinish = removeGhost
    fadeIn(header)
    fadeIn(messagesBox)
  }

  function removeGhost(): void {
    ghost?.remove()
    ghost = null
  }

  // Apparition en fondu (fondu croisé), sauf si elle est déjà en cours.
  function fadeIn(target: HTMLElement): void {
    if (fadeIns.get(target)?.playState === 'running') return
    const motion = readMotion()
    if (motion.still) return
    fadeIns.set(
      target,
      target.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: motion.court,
        easing: motion.pose
      })
    )
  }

  function open(next: MailThread, replyMode?: ReplyMode, options: OpenOptions = {}): void {
    // D'une conversation affichée à une autre : fondu croisé.
    const isSwitching = thread !== null && !pane.hidden
    if (isSwitching) crossFade()
    // Un vrai mail ouvert se referme tout de suite : la liste et la
    // conversation reprennent leur largeur pendant la lecture du fil.
    closeViewer(false)
    forgetHidden()
    thread = next
    conversation = null
    pendingChange = null
    byPeople = options.byPeople ?? host.byPeople()
    hasOlder = false
    isLoadingOlder = false
    olderLoader.cancel()
    olderFailed = false
    // Les réponses encore en cours d'envoi dans cette conversation reviennent.
    locals = outboundOf(next)
    unsubscribeStep = { kind: 'idle' }
    pendingReply = replyMode ?? null
    remoteShown.clear()
    composer.clear()
    replyBox.hidden = true
    refreshActions()
    const id = ++readId
    app.classList.add('is-reading')
    pane.hidden = false
    renderHeader(next, next.messageCount)
    articles.clear()
    messagesBox.replaceChildren(openLoader.element)
    openLoader.start()
    const ref = {
      accountId: next.accountId,
      threadIds: next.threadIds.slice(0, MAX_CONVERSATION_THREADS),
      byPeople,
      keepOlder: false
    }
    void plumeMail.conversation(ref).then(async (result) => {
      if (id !== readId) return
      // Plume visible : la conversation attend qu'elle ait fait au moins un
      // tour, puis arrive en fondu pendant qu'elle s'efface.
      const wasWaiting = await openLoader.finish()
      if (id !== readId) return
      if (!result.ok) {
        messagesBox.replaceChildren(statusLine(mailActionErrorMessage(result.error)))
        return
      }
      conversation = result.value
      hasOlder = result.value.hasOlder
      // Le main a pu trouver un fil plus ancien de la conversation : les
      // actions (archiver, lu…) le visent aussi.
      adoptThreadIds(result.value)
      refreshActions()
      renderHeader(next, result.value.messages.length)
      renderConversation(options.focusMessage ?? null)
      // Les bulles arrivées après la fin du fondu croisé, ou après la plume
      // factrice, apparaissent aussi en fondu, plutôt que d'un coup.
      if (isSwitching || wasWaiting) fadeIn(messagesBox)
      if (next.unread) host.onRead(next)
      if (pendingChange) applyChange(pendingChange)
      pendingChange = null
    })
  }

  // La liste relue (toutes les 60 s, ou après un envoi) : le fil ouvert est
  // remplacé par sa nouvelle version. S'il a changé (nouveau message), la
  // conversation est relue et ses nouveaux messages s'ajoutent en bas, sans
  // tout refaire ; la vue ne descend que si on était déjà en bas. Par
  // personne, les messages plus anciens déjà chargés restent.
  function sync(threads: readonly MailThread[]): void {
    const current = thread
    if (!current || !conversation) return
    const fresh = threads.find(
      (candidate) =>
        candidate.accountId === current.accountId &&
        (candidate.id === current.id ||
          candidate.threadIds.some((threadId) => current.threadIds.includes(threadId)))
    )
    if (!fresh || fresh === current) return
    const changed = fresh.date !== current.date || fresh.messageCount !== current.messageCount
    const rowThreadIds = fresh.threadIds
    fresh.threadIds = [...new Set([...fresh.threadIds, ...current.threadIds])]
    thread = fresh
    refreshActions()
    if (!changed) return
    const id = readId
    const currentSync = ++syncId
    const ref = {
      accountId: fresh.accountId,
      threadIds: (byPeople ? rowThreadIds : fresh.threadIds).slice(0, MAX_CONVERSATION_THREADS),
      byPeople,
      keepOlder: byPeople
    }
    void plumeMail.conversation(ref).then((result) => {
      if (id !== readId || currentSync !== syncId || !result.ok) return
      adopt(fresh, result.value)
      if (fresh.unread) host.onRead(fresh)
    })
  }

  // La conversation ouverte prend sa nouvelle version, sans sauter : ses bulles
  // restent, les nouvelles s'ajoutent.
  function adopt(current: MailThread, next: MailConversation): void {
    if (!conversation) return
    const known = new Set(conversation.messages.map((message) => message.id))
    // Les réponses envoyées d'ici que Gmail renvoie maintenant : leur
    // bulle provisoire laisse la place à la vraie.
    const ownAdded = next.messages.filter((message) => message.isOwn && !known.has(message.id))
    const replaced: Outbound[] = []
    locals = locals.filter((local) => {
      const entry = outbox.get(local.id)
      if (replaced.length === ownAdded.length || entry?.state !== 'sent') return true
      outbox.delete(local.id)
      replaced.push(entry)
      return false
    })
    conversation = next
    // Un message dont la ligne « placé dans la corbeille » est affichée
    // garde sa ligne, même si Gmail le renvoie encore.
    conversation.messages = conversation.messages.filter(({ id }) => !hidden.has(id))
    hasOlder = next.hasOlder
    adoptThreadIds(next)
    const shownId = viewed?.message.id
    if (shownId !== undefined && !next.messages.some((message) => message.id === shownId)) {
      closeViewer(false)
    }
    refreshActions()
    renderHeader(current, next.messages.length)
    layout(true, false)
    // La vraie bulle prend la place de la bulle provisoire sans
    // réapparaître ; « Envoyé », s'il est encore affiché, passe dessous.
    replaced.forEach(({ item }, index) => {
      const real = articles.get(ownAdded[index]?.id ?? '')
      if (!real) return
      real.classList.remove('is-new')
      const line = item.querySelector('.mail-send-status:not(.is-done)')
      if (line) real.append(line)
    })
  }

  // La conversation affichée depuis le PC a changé chez le service (PLU-141). Arrivé
  // avant ses bulles, le changement les attend (pendingChange).
  function applyChange(change: MailConversationChange): void {
    const current = thread
    if (
      current?.accountId !== change.accountId ||
      !change.threadIds.some((id) => current.threadIds.includes(id))
    ) {
      return
    }
    if (!conversation) {
      pendingChange = change
      return
    }
    // Une relecture demandée avant ne la remplace pas.
    syncId++
    if (change.conversation) {
      adopt(current, change.conversation)
      return
    }
    closeViewer(false)
    forgetHidden()
    conversation = null
    hasOlder = false
    articles.clear()
    // Une réponse commencée reste, le temps de copier son texte.
    if (composer.isBlank()) replyBox.hidden = true
    refreshActions()
    messagesBox.replaceChildren(statusLine('Cette conversation a été supprimée ailleurs.'))
  }
  plumeMail.onConversationChange(applyChange)

  function close(restoreFocus: boolean): void {
    const closed = thread
    closeViewer(false)
    forgetHidden()
    readId++
    thread = null
    conversation = null
    hasOlder = false
    isLoadingOlder = false
    olderLoader.cancel()
    openLoader.cancel()
    locals = []
    pendingReply = null
    app.classList.remove('is-reading')
    pane.hidden = true
    removeGhost()
    articles.clear()
    messagesBox.replaceChildren()
    composer.clear()
    replyBox.hidden = true
    if (closed) host.onClose(closed, restoreFocus)
  }

  // ----- Message mis à la corbeille (PLU-72) -----

  // La bulle laisse la place à la ligne fine, au même endroit : le groupe
  // garde le message (displayed), seule la bulle change.
  function hideMessage(messageId: string, note: Note): void {
    const message = conversation?.messages.find(({ id }) => id === messageId)
    if (!conversation || !message) {
      note.close()
      return
    }
    if (viewed?.message.id === messageId) closeViewer(false)
    conversation.messages = conversation.messages.filter(({ id }) => id !== messageId)
    note.element.classList.add('mail-note--centered')
    note.element.setAttribute('role', 'listitem')
    const article = articles.get(messageId)
    const hadFocus = article?.contains(document.activeElement) ?? false
    article?.replaceWith(note.element)
    articles.set(messageId, note.element)
    hidden.set(messageId, { message, note })
    if (hadFocus) note.element.querySelector('button')?.focus({ preventScroll: true })
  }

  // La bulle revient à la place de la ligne (Annuler, refus de Gmail).
  function showMessage(messageId: string): void {
    const entry = hidden.get(messageId)
    if (!entry || !conversation) return
    hidden.delete(messageId)
    if (!conversation.messages.some(({ id }) => id === messageId)) {
      conversation.messages = [...conversation.messages, entry.message].sort(
        (a, b) => a.date - b.date
      )
    }
    articles.delete(messageId)
    const fresh: HTMLElement[] = []
    const item = articleOf(entry.message, fresh, false)
    if (entry.note.element.isConnected) entry.note.element.replaceWith(item)
    else layout(false, false)
    entry.note.close()
    requestAnimationFrame(() => {
      foldLongTexts(fresh)
    })
  }

  // La ligne s'est effacée : le message quitte la conversation.
  function dropMessage(messageId: string): void {
    if (!hidden.delete(messageId) || !conversation) return
    articles.delete(messageId)
    conversation.messages = conversation.messages.filter(({ id }) => id !== messageId)
    layout(false, false)
  }

  // Une autre conversation, ou plus aucune : les lignes s'en vont (Z
  // n'annule plus rien ici).
  function forgetHidden(): void {
    const notes = [...hidden.values()].map(({ note }) => note)
    hidden.clear()
    for (const note of notes) note.close()
  }

  function messageFailure(messageId: string, text: string, retry: () => void): boolean {
    const article = articles.get(messageId)
    if (!article?.isConnected || hidden.has(messageId)) return false
    article.querySelector('.mail-bubble__failure')?.remove()
    const failure = document.createElement('p')
    failure.className = 'mail-bubble__failure'
    failure.setAttribute('role', 'alert')
    const reason = document.createElement('span')
    reason.textContent = text
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mail-link'
    button.textContent = 'Réessayer'
    button.addEventListener('click', (event) => {
      // Le clic ne doit pas ouvrir le vrai mail de la bulle.
      event.stopPropagation()
      failure.remove()
      retry()
    })
    failure.append(reason, button)
    article.append(failure)
    return true
  }

  // ----- Vrai mail -----

  function field(label: string, value: string): HTMLElement[] {
    const term = document.createElement('dt')
    term.textContent = label
    const detail = document.createElement('dd')
    detail.textContent = value
    detail.title = value
    return [term, detail]
  }

  function renderFields(message: MailMessage): void {
    const account = conversation ? host.account(conversation.accountId) : undefined
    const people = (header: string): string => splitAddresses(header).join(', ')
    const [fromTerm, fromDetail] = field('De', message.from)
    const real = realAddress(message.from)
    if (fromDetail && real) {
      fromDetail.textContent = displayName(message.from)
      fromDetail.append(real)
    }
    const items = [
      ...(fromTerm && fromDetail ? [fromTerm, fromDetail] : []),
      ...field('À', people(message.to) || '—'),
      ...(message.cc.trim() === '' ? [] : field('Cc', people(message.cc))),
      ...field('Date', fullDate(message.date))
    ]
    if (account) {
      const [term, detail] = field('Compte', `${account.name} · ${account.email}`)
      if (term && detail) {
        const dot = document.createElement('span')
        dot.className = 'mail-nav__dot'
        dot.style.setProperty('--mail-account-color', SPACE_COLORS[account.color].swatch)
        detail.prepend(dot)
        items.push(term, detail)
      }
    }
    viewerFields.replaceChildren(...items)
  }

  // Pièce jointe à risque (PLU-66) : un avertissement discret sous son nom,
  // et « Télécharger » demande une confirmation.
  function markRisky(row: HTMLElement, text: HTMLElement): void {
    if (row.classList.contains('is-risky')) return
    row.classList.add('is-risky')
    const warning = document.createElement('span')
    warning.className = 'mail-attachment__warning'
    warning.append(mailIcon('alert'), 'Ce type de fichier peut contenir un programme')
    text.append(warning)
  }

  function attachmentRow(message: MailMessage, part: MailPart): HTMLElement {
    const ref = refOf(message, part)
    const filename = visibleFilename(part.filename)
    const row = document.createElement('li')
    row.className = 'mail-attachment'
    const thumb = document.createElement('span')
    thumb.className = 'mail-attachment__thumb'
    thumb.textContent = extensionOf(part)
    if (ref && part.mimeType.startsWith('image/') && part.size <= MAX_THUMBNAIL_BYTES) {
      const id = viewId
      void plumeMail.image(ref).then((data) => {
        if (!data || id !== viewId) return
        const image = document.createElement('img')
        image.alt = ''
        image.src = data
        thumb.replaceChildren(image)
      })
    }
    const text = document.createElement('span')
    text.className = 'mail-attachment__text'
    const name = document.createElement('span')
    name.className = 'mail-attachment__name'
    name.textContent = filename || 'Pièce jointe'
    name.title = filename
    const size = document.createElement('span')
    size.className = 'mail-attachment__size'
    size.textContent = formatBytes(part.size)
    text.append(name, size)
    const download = document.createElement('button')
    download.type = 'button'
    download.className = 'mail-icon-button'
    download.title = `Télécharger ${filename}`
    download.setAttribute('aria-label', `Télécharger ${filename}`)
    download.append(mailIcon('download'))
    // Confirmation d'un fichier à risque, à la place du bouton.
    const confirm = document.createElement('span')
    confirm.className = 'mail-attachment__confirm'
    confirm.hidden = true
    const confirmDownload = document.createElement('button')
    confirmDownload.type = 'button'
    confirmDownload.className = 'mail-link mail-attachment__confirm-download'
    confirmDownload.textContent = 'Télécharger quand même'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'mail-link'
    cancel.textContent = 'Annuler'
    confirm.append(confirmDownload, cancel)
    const askConfirmation = (isAsking: boolean): void => {
      confirm.hidden = !isAsking
      download.hidden = isAsking
      if (isAsking) confirmDownload.focus()
      else download.focus()
    }
    download.addEventListener('click', () => {
      if (!ref) return
      if (row.classList.contains('is-risky')) askConfirmation(true)
      else plumeMail.download(ref)
    })
    confirmDownload.addEventListener('click', () => {
      askConfirmation(false)
      if (ref) plumeMail.download(ref)
    })
    cancel.addEventListener('click', () => {
      askConfirmation(false)
    })
    row.append(thumb, text, download, confirm)
    if (isRiskyFilename(part.filename)) markRisky(row, text)
    else if (ref && isZipAttachment(part.filename, part.mimeType)) {
      // Une archive : le main lit la liste de ses fichiers.
      const id = viewId
      void plumeMail.isRiskyArchive(ref).then((isRisky) => {
        if (isRisky && id === viewId) markRisky(row, text)
      })
    }
    return row
  }

  // Chaque message s'affiche dans une iframe neuve, son contenu posé avant
  // qu'elle n'entre dans la page : Chromium place une iframe sandbox dans
  // un processus à part, et deux contenus donnés coup sur coup à la même
  // iframe la laissent parfois blanche. null : une iframe vide.
  function replaceFrame(html: string | null): void {
    const next = frame.cloneNode(false)
    if (!(next instanceof HTMLIFrameElement)) return
    next.removeAttribute('srcdoc')
    if (html !== null) next.srcdoc = html
    frame.replaceWith(next)
    frame = next
  }

  // Vrai si les images distantes du message s'affichent : on l'a demandé
  // (« Afficher »), le réglage le veut toujours, ou (réglage
  // « Correspondants ») le compte a déjà écrit à l'expéditeur, ou on a choisi
  // « Toujours afficher pour cet expéditeur ».
  function showsRemote(message: MailMessage, isKnown: boolean | null): boolean {
    if (remoteShown.has(message.id)) return true
    const setting = host.remoteImages()
    if (setting !== 'known') return setting === 'always'
    return isKnown === true || host.imageSenders().includes(emailAddress(message.from))
  }

  function renderFrame(): void {
    if (!viewed) return
    const { message, images, isKnown } = viewed
    const { html, hasHiddenImages, links } = frameDocument(
      message,
      images,
      showsRemote(message, isKnown)
    )
    viewed.links = links
    replaceFrame(html)
    notice.hidden = !hasHiddenImages
    allowSender.hidden = host.remoteImages() !== 'known' || message.isOwn
  }

  // Le compte a-t-il déjà écrit à l'expéditeur ? Demandé au main seulement
  // quand le réglage « Correspondants » en dépend (null sinon).
  async function knownSender(message: MailMessage): Promise<boolean | null> {
    if (host.remoteImages() !== 'known' || !conversation) return null
    return plumeMail.isKnownSender({ accountId: conversation.accountId, messageId: message.id })
  }

  // Le réglage a changé : le message affiché suit, en demandant au besoin
  // si l'expéditeur est un correspondant.
  function refreshImages(): void {
    const current = viewed
    if (!current || current.isKnown !== null || host.remoteImages() !== 'known') {
      renderFrame()
      return
    }
    const id = viewId
    void knownSender(current.message).then((isKnown) => {
      if (id !== viewId || viewed !== current) return
      current.isKnown = isKnown
      renderFrame()
    })
  }

  // Images intégrées du message (cid:), lues par le main.
  async function inlineImages(message: MailMessage): Promise<InlineImages> {
    const images = new Map<string, string>()
    await Promise.all(
      message.parts.map(async (part) => {
        const ref = refOf(message, part)
        if (!ref || !part.isInline || part.contentId === null) return
        const data = await plumeMail.image(ref)
        if (data) images.set(part.contentId.toLowerCase(), data)
      })
    )
    return images
  }

  // Point d'où sort le vrai mail, et où il retourne (PLU-85) : le centre de
  // la bulle de son message, dans les coordonnées de la colonne du vrai mail
  // (transform-origin) ; à défaut (fenêtre étroite : la conversation est
  // cachée sous le vrai mail), son bord gauche, côté conversation.
  function viewerOrigin(): string {
    const bubble = articles
      .get(viewerBubble ?? '')
      ?.querySelector('.mail-bubble__body')
      ?.getBoundingClientRect()
    if (!bubble || bubble.width === 0) return 'left center'
    const rect = viewer.getBoundingClientRect()
    const x = bubble.left + bubble.width / 2 - rect.left
    const y = bubble.top + bubble.height / 2 - rect.top
    return `${String(x)}px ${String(y)}px`
  }

  // Taille de départ du vrai mail (1 en mouvements réduits : un fondu).
  function viewerScale(): string {
    const style = getComputedStyle(document.documentElement)
    return style.getPropertyValue('--mail-viewer-enter-scale').trim() || '1'
  }

  // Le vrai mail grandit depuis la bulle cliquée (ouvert depuis une autre
  // bulle, il reste en place). Rouvert pendant sa sortie, il reprend sa
  // place aussitôt.
  function showViewer(): void {
    const isClosing = viewerExit !== null
    viewerExit?.cancel()
    viewerExit = null
    const wasHidden = viewer.hidden
    viewer.inert = false
    app.classList.add('is-viewing')
    viewer.hidden = false
    handle.hidden = false
    const motion = readMotion()
    if (!wasHidden || isClosing || motion.still) return
    viewer.style.transformOrigin = viewerOrigin()
    viewer.animate(
      [
        { opacity: 0, transform: `scale(${viewerScale()})` },
        { opacity: 1, transform: 'none' }
      ],
      { duration: motion.moyen, easing: motion.pose }
    )
  }

  // Le vrai mail retourne dans sa bulle, puis la conversation reprend sa
  // largeur. Le reste (clavier, état) n'attend pas la fin de l'animation.
  function hideViewer(animate: boolean): void {
    const hide = (): void => {
      viewerExit = null
      viewer.inert = false
      app.classList.remove('is-viewing')
      viewer.hidden = true
      handle.hidden = true
      replaceFrame(null)
    }
    if (viewerExit !== null) {
      if (animate) return
      viewerExit.cancel()
    }
    const motion = readMotion()
    if (!animate || viewer.hidden || motion.still) {
      hide()
      return
    }
    viewer.style.transformOrigin = viewerOrigin()
    const exit = viewer.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: `scale(${viewerScale()})` }
      ],
      { duration: motion.moyenSortie, easing: motion.envol, fill: 'forwards' }
    )
    viewerExit = exit
    // Pendant sa sortie, il ne capte plus ni souris ni clavier.
    viewer.inert = true
    exit.onfinish = () => {
      hide()
      exit.cancel()
    }
  }

  async function openViewer(message: MailMessage): Promise<void> {
    const id = ++viewId
    viewed = null
    viewerBubble = message.id
    showViewer()
    for (const item of bubbles()) {
      item.classList.toggle('is-viewed', item.dataset['message'] === message.id)
    }
    viewerSubject.textContent = message.subject || conversation?.subject || '(sans objet)'
    renderFields(message)
    const attachments = message.parts.filter(({ isInline }) => !isInline)
    attachmentsList.replaceChildren(...attachments.map((part) => attachmentRow(message, part)))
    attachmentsList.hidden = attachments.length === 0
    notice.hidden = true
    alertBanner.hidden = !message.isUnverified
    alertBanner.lastElementChild?.replaceChildren(unverifiedText(message))
    // Une carte vide le temps de lire les images intégrées.
    replaceFrame(null)
    const [images, isKnown] = await Promise.all([inlineImages(message), knownSender(message)])
    if (id !== viewId) return
    viewed = { message, images, isKnown, links: new Map() }
    renderFrame()
  }

  // animate : fermé par la personne (bouton, Échap), il retourne dans sa
  // bulle ; sinon (autre conversation, message disparu) il disparaît aussitôt.
  function closeViewer(focusBubble: boolean, animate = false): void {
    const shown = viewed?.message.id ?? null
    viewId++
    viewed = null
    hideViewer(animate)
    for (const item of bubbles()) item.classList.remove('is-viewed')
    if (focusBubble && shown !== null) {
      bubbles()
        .find((item) => item.dataset['message'] === shown)
        ?.focus()
    }
  }

  const messageOf = (id: string | undefined): MailMessage | undefined =>
    conversation?.messages.find((message) => message.id === id)

  messagesBox.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    // Un lien s'ouvre dans un nouvel onglet (le main le capte), sans ouvrir le mail.
    if (event.target.closest('a')) return
    const more = event.target.closest<HTMLElement>('[data-more]')
    if (more) {
      const text = more.previousElementSibling
      const isFolded = text?.classList.toggle('is-folded') ?? false
      more.textContent = isFolded ? 'Afficher plus' : 'Afficher moins'
      return
    }
    // Du texte sélectionné à la souris : on le laisse, sans ouvrir le mail.
    if (!event.target.closest('[data-open-message]') && getSelection()?.toString()) return
    const item = event.target.closest<HTMLElement>('[data-message]')
    const message = messageOf(item?.dataset['message'])
    if (message) void openViewer(message)
  })

  olderButton.addEventListener('click', () => {
    void loadOlder()
  })
  messagesBox.addEventListener('scroll', loadOlderIfNeeded, { passive: true })

  closeButton.addEventListener('click', () => {
    close(true)
  })
  viewerClose.addEventListener('click', () => {
    closeViewer(true, true)
  })
  viewerBack.addEventListener('click', () => {
    closeViewer(true, true)
  })
  element('[data-viewer-show-images]').addEventListener('click', () => {
    if (!viewed) return
    remoteShown.add(viewed.message.id)
    renderFrame()
  })
  allowSender.addEventListener('click', () => {
    if (!viewed || !conversation) return
    plumeMail.allowImageSender({ accountId: conversation.accountId, messageId: viewed.message.id })
    remoteShown.add(viewed.message.id)
    renderFrame()
  })

  // Écart entre la conversation et le vrai mail : on le tire pour changer
  // leur part de la zone de lecture, gardée pour la prochaine fois. Les
  // largeurs minimales viennent des design tokens (elles changent avec la
  // largeur de la fenêtre) ; mail.css les applique aussi au redimensionnement.
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    handle.setPointerCapture(event.pointerId)
    handle.classList.add('is-dragging')
    document.documentElement.classList.add('is-resizing')
    const bounds = reading.getBoundingClientRect()
    const style = getComputedStyle(app)
    const minConversation = parseFloat(style.getPropertyValue('--mail-conversation-min-width'))
    const minViewer = parseFloat(style.getPropertyValue('--mail-viewer-min-width'))
    const onMove = (move: PointerEvent): void => {
      const min = minConversation / bounds.width
      const max = 1 - minViewer / bounds.width
      const wanted = clampSplitRatio((move.clientX - bounds.left) / bounds.width)
      ratio = Math.min(Math.max(wanted, min), Math.max(min, max))
      app.style.setProperty('--mail-conversation-ratio', String(ratio))
    }
    const onUp = (): void => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      handle.classList.remove('is-dragging')
      document.documentElement.classList.remove('is-resizing')
      localStorage.setItem(SPLIT_RATIO_KEY, String(ratio))
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  })

  function handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Escape') {
      // Échap annule d'abord la confirmation du désabonnement (PLU-79).
      if (unsubscribeStep.kind === 'confirm') {
        setUnsubscribeStep({ kind: 'idle' })
        return true
      }
      if (!viewer.hidden && viewerExit === null) {
        closeViewer(true, true)
        return true
      }
      if (thread) {
        close(true)
        return true
      }
      return false
    }
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !messagesBox.contains(active)) return false
    const items = bubbles()
    const current = active.closest<HTMLElement>('[data-message]')
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const index = current ? items.indexOf(current) : -1
      const next = items[event.key === 'ArrowDown' ? index + 1 : Math.max(0, index - 1)]
      next?.focus()
      next?.scrollIntoView({ block: 'nearest' })
      return true
    }
    if (event.key === 'Enter' && current === active) {
      const message = messageOf(current.dataset['message'])
      if (message) void openViewer(message)
      return true
    }
    return false
  }

  return {
    open,
    isByPeople: () => byPeople,
    close,
    current: () => thread,
    refreshImages,
    linkWarning: (url) => viewed?.links.get(url) ?? null,
    handleKey,
    reply,
    refreshActions,
    hideMessage,
    showMessage,
    dropMessage,
    messageFailure,
    sync,
    unsubscribe: askUnsubscribe
  }
}
