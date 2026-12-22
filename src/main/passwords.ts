// Gestionnaire de mots de passe (src/shared/passwords.ts), côté main. Electron
// n'embarque pas celui de Chromium : Plume a le sien, en trois temps.
//
// 1. Enregistrer. Le script des pages web (src/preload/web.ts) signale l'envoi
//    d'un formulaire de connexion. Le main garde l'identifiant et le mot de
//    passe (chiffré) le temps de voir si la connexion réussit : la page change
//    d'adresse, ou le formulaire disparaît. Il propose alors de les
//    enregistrer, dans l'invite posée au-dessus de la page
//    (src/main/permission-prompt.ts) : « Enregistrer le mot de passe ? », ou
//    « Mettre à jour le mot de passe ? » si l'identifiant existe déjà avec un
//    autre mot de passe.
// 2. Remplir. Un clic dans un champ identifiant ou mot de passe d'un site
//    connu affiche ses comptes dans une liste sous le champ
//    (src/main/autofill.ts) ; choisir un compte remplit les deux champs. Sur
//    un champ de création de compte, la liste propose un mot de passe fort,
//    enregistré sans rien demander une fois le formulaire envoyé. La palette
//    remplit aussi (« Mots de passe de ce site », icône clé de l'adresse).
// 3. Gérer. La section « Mots de passe » des paramètres liste les comptes du
//    profil de l'espace affiché : chercher, afficher, copier, modifier,
//    supprimer ; importer et exporter au format CSV de Chrome. Afficher,
//    modifier, copier et exporter demandent d'abord Windows Hello ou Touch ID
//    (src/main/user-verification.ts, PLU-120) ; remplir ne demande rien.
//
// Sécurité :
// - les coffres sont chiffrés avec safeStorage (src/main/password-vault.ts) ;
//   un mot de passe n'est déchiffré qu'au moment de s'en servir ;
// - un mot de passe ne part que vers la page de son site : le main vérifie
//   l'origine réelle du document principal de la page (pas celle que dit le
//   script), juste avant de l'envoyer à ce document-là ; les iframes n'ont pas
//   le script, rien n'y est jamais rempli ;
// - rien n'est rempli sans un choix de l'utilisateur dans l'interface de
//   Plume, qu'une page ne peut pas atteindre ;
// - les messages des pages sont vérifiés : expéditeur (une page d'onglet),
//   origine, longueur de chaque valeur ;
// - aucun mot de passe dans le journal ; un mot de passe copié quitte le
//   presse-papiers au bout de 30 secondes ;
// - rien n'est proposé ni enregistré dans une fenêtre privée (ses pages n'ont
//   même pas le script).

import { app, BrowserWindow, clipboard, dialog, ipcMain, shell, type IpcMainEvent } from 'electron'
import { createHash, randomInt } from 'node:crypto'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { IPC_CHANNELS } from '../shared/ipc'
import {
  CLIPBOARD_CLEAR_DELAY_MS,
  GENERATED_PASSWORD_LENGTH,
  isPassword,
  isPasswordId,
  isUsername,
  VAULT_STATUS_MESSAGES,
  type PasswordId,
  type PasswordPromptAnswer,
  type PasswordPromptState,
  type PasswordsState,
  type VaultStatus
} from '../shared/passwords'
import { formatSite, siteOrigin } from '../shared/permissions'
import { sessionKey } from '../shared/spaces'
import {
  WEB_PAGE_CHANNELS,
  type FieldRect,
  type FillMessage,
  type LoginFieldMessage,
  type LoginSubmittedMessage
} from '../shared/web-page'
import { getAutofill } from './autofill'
import { sendToInterfaces, windowFromEvent } from './ipc-guard'
import { getPanels } from './panels'
import { readPasswordCsv, writePasswordCsv } from './password-csv'
import {
  addNeverSaved,
  addPasswords,
  decryptSecret,
  deletePassword,
  encryptSecret,
  exportPasswords,
  findPassword,
  getPassword,
  isNeverSaved,
  listPasswords,
  neverSavedSites,
  onVaultChange,
  removeNeverSaved,
  revealPassword,
  savePassword,
  sitePasswords,
  touchPassword,
  updatePassword,
  vaultStatus
} from './password-vault'
import { isPrivateWindow } from './private-window'
import { getTabManager } from './tabs'
import { mayShowPasswords } from './user-verification'
import { sessionProfileKey } from './web-session'

// Une connexion envoyée plus tôt que ce délai ne déclenche plus l'invite.
const SUBMISSION_TIMEOUT_MS = 60_000
// Identifiant envoyé seul (connexion en deux temps) : il sert au mot de passe
// envoyé ensuite sur le même site, dans ce délai.
const USERNAME_STEP_TIMEOUT_MS = 5 * 60_000
// L'invite survit aux changements de page qui suivent de près la connexion
// (redirections) ; passé ce délai, la page suivante l'efface.
const PROMPT_NAVIGATION_GRACE_MS = 10_000
// Taille maximale d'un fichier CSV importé.
const MAX_CSV_BYTES = 20 * 1024 * 1024
// Valeur maximale (en valeur absolue) d'une coordonnée de champ.
const MAX_FIELD_COORDINATE = 100_000

// Caractères des mots de passe générés : lettres, chiffres et symboles, sans
// ceux qu'on confond (l, I, O, 0, 1).
const PASSWORD_CHARACTERS = [
  'abcdefghijkmnopqrstuvwxyz',
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  '23456789',
  '-_.!?@#%+='
]

const EXPORT_FILE_NAME = 'Mots de passe Plume.csv'

// Connexion envoyée par une page, en attente de réussite.
interface Submission {
  origin: string
  vault: string
  username: string
  // Mot de passe chiffré (safeStorage), comme tous ceux gardés en mémoire ;
  // le chiffrement se termine pendant que la page attend la réponse du site.
  password: Promise<Buffer>
  at: number
}

// Invite affichée au-dessus de la page.
interface PendingPrompt {
  id: number
  origin: string
  vault: string
  username: string
  password: Buffer
  isUpdate: boolean
  shownAt: number
}

// Ce que le gestionnaire sait d'une page (la WebContents d'un onglet).
interface PageLogins {
  submission: Submission | null
  prompt: PendingPrompt | null
  // Identifiant envoyé seul (connexion en deux temps).
  username: { origin: string; value: string; at: number } | null
  // Mot de passe généré rempli dans la page, à enregistrer une fois envoyé.
  generated: { origin: string; password: Buffer } | null
  // Numéro du dernier clic dans un champ (ou de son départ) : une liste
  // préparée pour un clic plus ancien n'est pas affichée.
  fieldRequest: number
}

// Page web d'onglet qui envoie un message.
interface WebPageSender {
  page: Electron.WebContents
  window: Electron.BrowserWindow
  // Origine réelle du document principal de la page.
  origin: string
  // Coffre du profil de la page.
  vault: string
}

const pages = new WeakMap<Electron.WebContents, PageLogins>()
const promptListeners: (() => void)[] = []
let nextPromptId = 1
// Empreinte du mot de passe copié (jamais le mot de passe lui-même), et le
// minuteur qui l'efface du presse-papiers.
let copied: { digest: string; timer: NodeJS.Timeout } | null = null

function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

// Fenêtre dont un onglet affiche la page, null si ce n'est pas une page d'onglet.
function windowOfPage(page: Electron.WebContents): Electron.BrowserWindow | null {
  for (const window of BrowserWindow.getAllWindows()) {
    if (getTabManager(window)?.ownsPage(page)) return window
  }
  return null
}

// Coffre du profil de l'espace affiché dans une fenêtre, null pour une fenêtre privée.
function windowVault(window: Electron.BrowserWindow): string | null {
  if (isPrivateWindow(window)) return null
  const profile = getTabManager(window)?.getProfile()
  return profile ? sessionKey(profile.session) : null
}

// Vérifie l'expéditeur d'un message du script des pages : le document
// principal d'une page d'onglet, hors navigation privée, sur une page web.
// L'origine retenue est celle que connaît Chromium, pas celle que dirait le script.
function webPageSender(event: IpcMainEvent): WebPageSender | null {
  const page = event.sender
  const frame = event.senderFrame
  if (!frame || frame !== page.mainFrame) return null
  const origin = siteOrigin(frame.origin)
  if (origin === null || origin !== frame.origin) return null
  const window = windowOfPage(page)
  const vault = sessionProfileKey(page.session)
  if (!window || isPrivateWindow(window) || vault === null) return null
  return { page, window, origin, vault }
}

function isFieldRect(value: unknown): value is FieldRect {
  if (typeof value !== 'object' || value === null) return false
  const { x, y, width, height } = value as Record<string, unknown>
  return [x, y, width, height].every(
    (coordinate) =>
      typeof coordinate === 'number' &&
      Number.isFinite(coordinate) &&
      Math.abs(coordinate) <= MAX_FIELD_COORDINATE
  )
}

function isLoginFieldMessage(value: unknown): value is LoginFieldMessage {
  if (typeof value !== 'object' || value === null) return false
  const { rect, isNewPassword, openList } = value as Record<string, unknown>
  return isFieldRect(rect) && typeof isNewPassword === 'boolean' && typeof openList === 'boolean'
}

// Le mot de passe peut être vide (identifiant envoyé seul).
function isLoginSubmittedMessage(value: unknown): value is LoginSubmittedMessage {
  if (typeof value !== 'object' || value === null) return false
  const { username, password } = value as Record<string, unknown>
  return isUsername(username) && (password === '' || isPassword(password))
}

function notifyPrompts(): void {
  for (const listener of promptListeners) listener()
}

// Mot de passe fort : au moins une minuscule, une majuscule, un chiffre et un
// symbole, tirés au hasard par le générateur cryptographique du système.
function generatePassword(): string {
  const all = PASSWORD_CHARACTERS.join('')
  const pick = (characters: string): string => characters.charAt(randomInt(characters.length))
  const characters = PASSWORD_CHARACTERS.map(pick)
  while (characters.length < GENERATED_PASSWORD_LENGTH) characters.push(pick(all))
  // Mélange (Fisher-Yates) : les caractères imposés ne restent pas au début.
  for (let index = characters.length - 1; index > 0; index--) {
    const other = randomInt(index + 1)
    ;[characters[index], characters[other]] = [characters[other] ?? '', characters[index] ?? '']
  }
  return characters.join('')
}

// État d'une page, créé à son premier message. Une nouvelle page (lien,
// rechargement) confirme la connexion envoyée juste avant ; passé un court
// délai, elle efface l'invite restée sans réponse.
function pageLogins(page: Electron.WebContents): PageLogins {
  const existing = pages.get(page)
  if (existing) return existing
  const state: PageLogins = {
    submission: null,
    prompt: null,
    username: null,
    generated: null,
    fieldRequest: 0
  }
  pages.set(page, state)

  page.on('did-navigate', () => {
    for (const window of BrowserWindow.getAllWindows()) getAutofill(window)?.hideFor(page)
    if (state.prompt && Date.now() - state.prompt.shownAt > PROMPT_NAVIGATION_GRACE_MS) {
      state.prompt = null
      notifyPrompts()
    }
    void confirmSubmission(page)
  })
  // Application web qui change d'adresse sans recharger la page.
  page.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
    if (isMainFrame) void confirmSubmission(page)
  })
  page.once('destroyed', () => {
    if (state.prompt) notifyPrompts()
    state.prompt = null
  })
  return state
}

// La connexion envoyée par la page a réussi : on propose de l'enregistrer,
// sauf si le compte est déjà enregistré tel quel (on retient seulement qu'il
// a servi) ou si le site est dans « Jamais pour ce site ». Un mot de passe
// généré par Plume est enregistré sans rien demander.
async function confirmSubmission(page: Electron.WebContents): Promise<void> {
  const state = pages.get(page)
  const submission = state?.submission
  if (!state || !submission) return
  state.submission = null
  const { origin, vault, username } = submission
  if (Date.now() - submission.at > SUBMISSION_TIMEOUT_MS) return
  const encrypted = await submission.password
  const password = await decryptSecret(encrypted)

  const { generated } = state
  if (generated?.origin === origin && (await decryptSecret(generated.password)) === password) {
    state.generated = null
    await savePassword(vault, { origin, username, password: encrypted })
    return
  }
  if (await isNeverSaved(vault, origin)) return
  const existing = await findPassword(vault, origin, username)
  if (existing && (await revealPassword(existing.id)) === password) {
    touchPassword(existing.id)
    return
  }
  // Sans identifiant, un compte du site qui a déjà ce mot de passe suffit.
  if (username === '') {
    for (const { id } of await sitePasswords(vault, origin)) {
      if ((await revealPassword(id)) !== password) continue
      touchPassword(id)
      return
    }
  }
  if (page.isDestroyed()) return
  state.prompt = {
    id: nextPromptId++,
    origin,
    vault,
    username,
    password: encrypted,
    isUpdate: existing !== null,
    shownAt: Date.now()
  }
  notifyPrompts()
}

// Formulaire de connexion envoyé par une page. Un identifiant envoyé seul est
// gardé pour le mot de passe qui suit (connexion en deux temps).
async function onLoginSubmitted(
  sender: WebPageSender,
  message: LoginSubmittedMessage
): Promise<void> {
  const state = pageLogins(sender.page)
  const now = Date.now()
  if (message.password === '') {
    state.username = { origin: sender.origin, value: message.username, at: now }
    return
  }
  const step = state.username
  const username =
    message.username ||
    (step && step.origin === sender.origin && now - step.at < USERNAME_STEP_TIMEOUT_MS
      ? step.value
      : '')
  // Gardée tout de suite : la page peut changer avant la fin du chiffrement.
  const password = encryptSecret(message.password)
  state.submission = { origin: sender.origin, vault: sender.vault, username, password, at: now }
  if ((await vaultStatus(sender.vault)) !== 'ready' && state.submission.password === password) {
    state.submission = null
  }
}

// Clic dans un champ de connexion : la liste des comptes du site, ou un mot
// de passe fort sur un champ de création de compte.
async function onLoginField(sender: WebPageSender, message: LoginFieldMessage): Promise<void> {
  const autofill = getAutofill(sender.window)
  if (!autofill) return
  const state = pageLogins(sender.page)
  const request = ++state.fieldRequest
  const isReady = (await vaultStatus(sender.vault)) === 'ready'
  const suggestion = isReady && message.isNewPassword ? generatePassword() : null
  const accounts =
    isReady && suggestion === null
      ? (await sitePasswords(sender.vault, sender.origin)).map(({ id, username }) => ({
          id,
          username
        }))
      : []
  // Un autre clic, ou une frappe, est arrivé entre-temps.
  if (request !== state.fieldRequest || sender.page.isDestroyed()) return
  if (accounts.length === 0 && suggestion === null) {
    autofill.hideFor(sender.page)
    return
  }
  autofill.show({
    page: sender.page,
    origin: sender.origin,
    vault: sender.vault,
    field: message.rect,
    accounts,
    suggestion,
    focus: message.openList
  })
}

// Envoie de quoi remplir le formulaire au document principal de la page,
// s'il est toujours du site attendu. On vérifie le document lui-même, juste
// avant l'envoi : une page partie sur un autre site ne reçoit rien.
function sendFill(
  page: Electron.WebContents,
  origin: string,
  fill: Omit<FillMessage, 'origin'>
): boolean {
  if (page.isDestroyed()) return false
  const frame = page.mainFrame
  if (frame.origin !== origin) return false
  frame.send(WEB_PAGE_CHANNELS.fill, { origin, ...fill } satisfies FillMessage)
  return true
}

// Compte d'un coffre, seulement s'il appartient au coffre attendu.
function entryIn(
  vault: string | null,
  id: PasswordId
): { origin: string; username: string } | null {
  const found = getPassword(id)
  return found && vault !== null && found.key === vault ? found.entry : null
}

// Choix dans la liste des comptes (choice : un compte, ou null pour le mot de
// passe fort proposé).
export async function chooseAutofill(
  window: Electron.BrowserWindow,
  id: number,
  choice: PasswordId | null
): Promise<void> {
  const shown = getAutofill(window)?.take(id)
  if (!shown) return
  if (choice === null) {
    if (shown.suggestion === null) return
    const fill = { username: null, password: shown.suggestion, isGenerated: true }
    if (sendFill(shown.page, shown.origin, fill)) {
      const password = await encryptSecret(shown.suggestion)
      pageLogins(shown.page).generated = { origin: shown.origin, password }
    }
    return
  }
  const entry = shown.accountIds.includes(choice) ? entryIn(shown.vault, choice) : null
  if (entry?.origin !== shown.origin) return
  const password = await revealPassword(choice)
  if (password === null) return
  if (
    sendFill(shown.page, shown.origin, { username: entry.username, password, isGenerated: false })
  ) {
    touchPassword(choice)
  }
}

// Remplit la page de l'onglet actif avec un compte de son site (palette).
export async function fillActivePage(
  window: Electron.BrowserWindow,
  id: PasswordId
): Promise<void> {
  const tab = getTabManager(window)?.getActiveTab()
  const page = tab?.hasPage ? tab.view.webContents : null
  const vault = page ? sessionProfileKey(page.session) : null
  const entry = entryIn(vault, id)
  if (!page || !entry || isPrivateWindow(window)) return
  const password = await revealPassword(id)
  if (password === null) return
  if (sendFill(page, entry.origin, { username: entry.username, password, isGenerated: false })) {
    touchPassword(id)
    page.focus()
  }
}

// Vide le presse-papiers s'il contient toujours le mot de passe copié : ce
// que l'utilisateur a copié depuis n'est pas effacé.
async function clearCopiedPassword(digest: string): Promise<void> {
  const text = await clipboard.readText().catch(() => '')
  if (digestOf(text) === digest) clipboard.clear()
}

// Mot de passe d'un compte du profil de l'espace affiché, pour le montrer à
// l'utilisateur, une fois son identité vérifiée ; null s'il refuse. action :
// « Afficher » ou « Copier ». La vérification est ici et non dans
// revealPassword, qui sert aussi au remplissage.
async function showablePassword(
  window: Electron.BrowserWindow,
  id: PasswordId,
  action: 'Afficher' | 'Copier'
): Promise<string | null> {
  const entry = entryIn(windowVault(window), id)
  if (!entry) return null
  const reason = `${action} le mot de passe de ${formatSite(entry.origin)}`
  if (!(await mayShowPasswords(window, reason)) || window.isDestroyed()) return null
  // Le profil affiché a pu changer pendant la vérification.
  return entryIn(windowVault(window), id) ? revealPassword(id) : null
}

// Copie un mot de passe, effacé du presse-papiers 30 secondes plus tard s'il
// y est encore. On ne garde que son empreinte pour le reconnaître. Les
// interfaces sont prévenues une fois la copie faite.
export async function copyPassword(window: Electron.BrowserWindow, id: PasswordId): Promise<void> {
  const password = await showablePassword(window, id, 'Copier')
  if (password === null) return
  await clipboard.writeText(password)
  if (!window.isDestroyed()) sendToInterfaces(window, IPC_CHANNELS.passwordsCopied, id)
  if (copied) clearTimeout(copied.timer)
  const digest = digestOf(password)
  copied = {
    digest,
    timer: setTimeout(() => {
      copied = null
      void clearCopiedPassword(digest)
    }, CLIPBOARD_CLEAR_DELAY_MS)
  }
}

// Nouvel identifiant et nouveau mot de passe d'un compte (paramètres).
export async function editPassword(
  window: Electron.BrowserWindow,
  id: PasswordId,
  username: string,
  password: string
): Promise<void> {
  if (entryIn(windowVault(window), id)) await updatePassword(id, username.trim(), password)
}

export function removePassword(window: Electron.BrowserWindow, id: PasswordId): void {
  if (entryIn(windowVault(window), id)) deletePassword(id)
}

// Retire un site de « Jamais pour ce site ».
export async function allowSite(window: Electron.BrowserWindow, origin: string): Promise<void> {
  const vault = windowVault(window)
  if (vault !== null) await removeNeverSaved(vault, origin)
}

// Invite à afficher pour une page, null s'il n'y en a pas.
export function pendingPasswordPrompt(page: Electron.WebContents): PasswordPromptState | null {
  const prompt = pages.get(page)?.prompt
  if (!prompt) return null
  return {
    id: prompt.id,
    site: formatSite(prompt.origin),
    username: prompt.username,
    isUpdate: prompt.isUpdate
  }
}

// Appelée à chaque changement des invites, dans toutes les fenêtres.
export function onPasswordPromptChange(listener: () => void): void {
  promptListeners.push(listener)
}

// Réponse de l'utilisateur à l'invite d'une page. Sans effet si l'invite a
// disparu entre-temps.
export function answerPasswordPrompt(
  page: Electron.WebContents,
  id: number,
  answer: PasswordPromptAnswer
): void {
  const state = pages.get(page)
  const prompt = state?.prompt
  if (!state || prompt?.id !== id) return
  state.prompt = null
  notifyPrompts()
  if (answer === 'save') {
    void savePassword(prompt.vault, {
      origin: prompt.origin,
      username: prompt.username,
      password: prompt.password
    })
  } else if (answer === 'never') {
    void addNeverSaved(prompt.vault, prompt.origin)
  }
}

// Coffre du profil de l'espace affiché, tel que les interfaces le reçoivent.
async function passwordsState(window: Electron.BrowserWindow): Promise<PasswordsState> {
  const vault = windowVault(window)
  const profile = getTabManager(window)?.getProfile()?.name ?? null
  if (vault === null) return { status: 'private', profile: null, entries: [], neverSaved: [] }
  const status = await vaultStatus(vault)
  if (status !== 'ready') return { status, profile, entries: [], neverSaved: [] }
  return {
    status,
    profile,
    entries: await listPasswords(vault),
    neverSaved: await neverSavedSites(vault)
  }
}

async function sendState(window: Electron.BrowserWindow): Promise<void> {
  const state = await passwordsState(window)
  if (!window.isDestroyed()) {
    sendToInterfaces(window, IPC_CHANNELS.passwordsStateChanged, state)
  }
}

// Message expliquant pourquoi le coffre n'est pas disponible.
async function explainUnavailable(
  window: Electron.BrowserWindow,
  status: VaultStatus
): Promise<void> {
  if (status === 'ready') return
  await dialog.showMessageBox(window, {
    type: 'info',
    message: 'Mots de passe indisponibles',
    detail: VAULT_STATUS_MESSAGES[status],
    noLink: true
  })
}

// Coffre prêt de l'espace affiché dans une fenêtre ; sinon, explique pourquoi
// il ne l'est pas et renvoie null.
async function readyWindowVault(window: Electron.BrowserWindow): Promise<string | null> {
  const vault = windowVault(window)
  const status = vault === null ? 'private' : await vaultStatus(vault)
  if (vault !== null && status === 'ready') return vault
  await explainUnavailable(window, status)
  return null
}

// Importe un fichier CSV exporté depuis Chrome, Brave ou Edge dans le coffre
// de l'espace affiché. Un compte déjà enregistré (même site, même
// identifiant) est gardé tel quel. Plume ne supprime pas le fichier, mais
// rappelle de le faire : il contient les mots de passe en clair.
export async function importPasswordsCsv(window: Electron.BrowserWindow): Promise<void> {
  const vault = await readyWindowVault(window)
  if (vault === null) return
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title: 'Importer des mots de passe',
    filters: [{ name: 'Fichier CSV', extensions: ['csv'] }],
    properties: ['openFile']
  })
  const [path] = filePaths
  if (canceled || path === undefined || window.isDestroyed()) return

  let text: string
  try {
    if ((await stat(path)).size > MAX_CSV_BYTES) throw new Error('Fichier trop gros')
    text = await readFile(path, 'utf8')
  } catch {
    await dialog.showMessageBox(window, {
      type: 'error',
      message: 'Plume n’arrive pas à lire ce fichier.',
      noLink: true
    })
    return
  }
  const parsed = readPasswordCsv(text)
  if (!parsed) {
    await dialog.showMessageBox(window, {
      type: 'error',
      message: 'Ce fichier n’est pas un export de mots de passe.',
      detail:
        'Plume attend le fichier CSV exporté par Chrome, Brave ou Edge (colonnes name, url, username, password).',
      noLink: true
    })
    return
  }
  const encrypted = await Promise.all(
    parsed.passwords.map(async ({ origin, username, password }) => ({
      origin,
      username,
      password: await encryptSecret(password)
    }))
  )
  const added = await addPasswords(vault, encrypted)
  const kept = parsed.passwords.length - added
  const details = [
    kept > 0 ? `Déjà enregistrés, gardés tels quels : ${String(kept)}.` : '',
    parsed.skipped > 0
      ? `Lignes ignorées (adresse qui n’est pas un site web, mot de passe vide) : ${String(parsed.skipped)}.`
      : '',
    `Pense à supprimer « ${basename(path)} » : il contient tes mots de passe en clair.`
  ].filter((line) => line !== '')
  const { response } = await dialog.showMessageBox(window, {
    type: 'info',
    message: `Mots de passe importés : ${String(added)}`,
    detail: details.join('\n'),
    buttons: ['OK', 'Afficher le fichier'],
    defaultId: 0,
    noLink: true
  })
  if (response === 1) shell.showItemInFolder(path)
}

// Exporte les comptes de l'espace affiché au format CSV de Chrome, après une
// confirmation explicite : le fichier contiendra les mots de passe en clair.
// L'identité est vérifiée à chaque export, même juste après une autre fois.
export async function exportPasswordsCsv(window: Electron.BrowserWindow): Promise<void> {
  const vault = await readyWindowVault(window)
  if (vault === null) return
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning',
    message: 'Exporter les mots de passe en clair ?',
    detail:
      'Le fichier contiendra tous les mots de passe de ce profil, sans chiffrement : toute personne ou tout programme qui y a accès pourra les lire. Supprime-le dès qu’il ne sert plus.',
    buttons: ['Annuler', 'Exporter…'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  })
  if (response !== 1 || window.isDestroyed()) return
  const isAllowed = await mayShowPasswords(window, 'Exporter tous les mots de passe', {
    isAlwaysAsked: true
  })
  if (!isAllowed || window.isDestroyed()) return
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'Exporter les mots de passe',
    defaultPath: join(app.getPath('documents'), EXPORT_FILE_NAME),
    filters: [{ name: 'Fichier CSV', extensions: ['csv'] }]
  })
  if (canceled || !filePath) return
  try {
    await writeFile(filePath, writePasswordCsv(await exportPasswords(vault)), 'utf8')
  } catch {
    await dialog.showMessageBox(window, {
      type: 'error',
      message: 'Plume n’a pas pu enregistrer le fichier.',
      noLink: true
    })
  }
}

// Suit l'espace affiché d'une fenêtre : son coffre change avec son profil.
export function watchPasswords(window: Electron.BrowserWindow): void {
  let vault = windowVault(window)
  getTabManager(window)?.onSpaceChange(() => {
    const next = windowVault(window)
    if (next === vault) return
    vault = next
    void sendState(window)
  })
}

// À appeler une seule fois au démarrage : les canaux sont communs à toutes
// les fenêtres et à toutes les pages.
export function setupPasswords(): void {
  onVaultChange(() => {
    for (const window of BrowserWindow.getAllWindows()) void sendState(window)
  })

  ipcMain.handle(IPC_CHANNELS.passwordsGetState, (event) => {
    const window = windowFromEvent(event)
    if (!window) throw new Error('Émetteur IPC non autorisé')
    return passwordsState(window)
  })
  // Seule la page des paramètres peut afficher un mot de passe, et seulement
  // un compte du profil de l'espace affiché, une fois l'identité vérifiée.
  ipcMain.handle(IPC_CHANNELS.passwordsReveal, (event, id: unknown) => {
    const window = windowFromEvent(event)
    if (!window || !getPanels(window)?.isSettings(event.sender)) {
      throw new Error('Émetteur IPC non autorisé')
    }
    return isPasswordId(id) ? showablePassword(window, id, 'Afficher') : null
  })

  ipcMain.on(WEB_PAGE_CHANNELS.loginField, (event, message: unknown) => {
    const sender = webPageSender(event)
    if (sender && isLoginFieldMessage(message)) void onLoginField(sender, message)
  })
  ipcMain.on(WEB_PAGE_CHANNELS.loginFieldLeft, (event) => {
    const sender = webPageSender(event)
    if (!sender) return
    pageLogins(sender.page).fieldRequest++
    getAutofill(sender.window)?.hideFor(sender.page)
  })
  ipcMain.on(WEB_PAGE_CHANNELS.loginSubmitted, (event, message: unknown) => {
    const sender = webPageSender(event)
    if (sender && isLoginSubmittedMessage(message)) void onLoginSubmitted(sender, message)
  })
  ipcMain.on(WEB_PAGE_CHANNELS.loginFormGone, (event) => {
    const sender = webPageSender(event)
    if (sender) void confirmSubmission(sender.page)
  })

  // Plume se ferme avant les 30 secondes : le mot de passe copié ne reste pas
  // dans le presse-papiers. La fermeture attend qu'on l'ait vérifié.
  app.on('will-quit', (event) => {
    if (!copied) return
    event.preventDefault()
    clearTimeout(copied.timer)
    const { digest } = copied
    copied = null
    void clearCopiedPassword(digest).finally(() => {
      app.quit()
    })
  })
}
