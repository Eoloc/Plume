// Plume Mail : la fenêtre « Ajouter un compte mail » (PLU-73), la même depuis
// la page, Paramètres > Mail et la palette (« Plume Mail : ajouter un
// compte »). On n'y tape que son adresse et son mot de passe : Plume trouve
// seul les serveurs (main, src/main/mail/discover.ts).
//
// - Google et Microsoft gardent leur bouton. Une adresse chez eux (domaine,
//   ou MX d'un domaine personnel) cache le champ mot de passe et met leur
//   bouton en avant : le mot de passe ne leur est jamais envoyé.
// - Un fournisseur qui demande autre chose que le mot de passe habituel
//   (iCloud, Yahoo, GMX, Proton… src/shared/mail-providers.ts) affiche son
//   étape guidée dès que l'adresse est reconnue, avant même le mot de passe,
//   avec un bouton qui ouvre sa page dans un onglet de Plume.
// - « Se connecter » attend les réglages (« Je cherche les réglages de ta
//   messagerie… »), puis la connexion (« Connexion… ») : le main vérifie IMAP
//   et SMTP avant d'enregistrer quoi que ce soit.
// - Paramètres avancés, repliés : serveurs IMAP et SMTP, sécurité, nom
//   d'utilisateur, remplis par la recherche. Ils ne s'ouvrent seuls que si
//   elle n'a rien trouvé.
// - Reconnecter un compte IMAP : seulement son mot de passe (et l'étape
//   guidée s'il y a lieu).
// Entrée : Se connecter ; Échap : fermer (fenêtre <dialog> modale).

import {
  isMailAddress,
  isMailServerSettings,
  MAIL_ERROR_MESSAGES,
  type MailAccount,
  type MailDiscovery,
  type MailErrorKind,
  type MailOAuthService,
  type MailSecurity,
  type MailServerSettings
} from '../shared/mail'
import {
  addressDomain,
  mailProvider,
  providerOfDomain,
  type MailProviderGuide
} from '../shared/mail-providers'
import { createMailLoader } from './mail-loader'

const { plumeMail } = window

const OAUTH_NAMES: Readonly<Record<MailOAuthService, string>> = {
  gmail: 'Google',
  outlook: 'Microsoft'
}

function element(root: ParentNode, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`Élément introuvable : ${selector}`)
  return found
}

export interface AddAccountDialog {
  open: (reconnect: MailAccount | null) => void
}

export function setupAddAccount(dialog: HTMLDialogElement): AddAccountDialog {
  const form = element(dialog, '[data-add-form]') as HTMLFormElement
  const title = element(dialog, '[data-add-title]')
  const oauth = element(dialog, '[data-add-oauth]')
  const serviceButtons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-add-service]')]
  const email = element(dialog, '[data-add-email]') as HTMLInputElement
  const hint = element(dialog, '[data-add-hint]')
  const guide = element(dialog, '[data-add-guide]')
  const guideIntro = element(dialog, '[data-add-guide-intro]')
  const guideSteps = element(dialog, '[data-add-guide-steps]')
  const guideLink = element(dialog, '[data-add-guide-link]') as HTMLButtonElement
  const passwordField = element(dialog, '[data-add-password-field]')
  const passwordLabel = element(dialog, '[data-add-password-label]')
  const password = element(dialog, '[data-add-password]') as HTMLInputElement
  const advanced = element(dialog, '[data-add-advanced]') as HTMLDetailsElement
  const advancedNote = element(dialog, '[data-add-advanced-note]')
  const status = element(dialog, '[data-add-status]')
  // Plume factrice (PLU-88), version d'une ligne, devant le statut pendant
  // que Plume cherche les réglages puis se connecte.
  const loader = createMailLoader('mini')
  element(dialog, '[data-add-progress]').prepend(loader.element)
  const submit = element(dialog, '[data-add-submit]') as HTMLButtonElement
  const cancel = element(dialog, '[data-add-cancel]') as HTMLButtonElement
  const server = (
    name: 'imap' | 'smtp'
  ): {
    host: HTMLInputElement
    port: HTMLInputElement
    security: HTMLSelectElement
  } => ({
    host: element(dialog, `[data-add-${name}-host]`) as HTMLInputElement,
    port: element(dialog, `[data-add-${name}-port]`) as HTMLInputElement,
    security: element(dialog, `[data-add-${name}-security]`) as HTMLSelectElement
  })
  const imap = server('imap')
  const smtp = server('smtp')
  const username = element(dialog, '[data-add-username]') as HTMLInputElement
  const advancedInputs = [
    imap.host,
    imap.port,
    imap.security,
    smtp.host,
    smtp.port,
    smtp.security,
    username
  ]

  // Compte à reconnecter (mot de passe seul), ou null.
  let reconnect: MailAccount | null = null
  // Adresse de la dernière recherche, et son résultat (une promesse).
  let searched = ''
  let discovery: Promise<MailDiscovery> | null = null
  let found: MailDiscovery | null = null
  // Fournisseur à bouton reconnu, et fournisseur de l'étape guidée.
  let oauthService: MailOAuthService | null = null
  let provider: MailProviderGuide | null = null
  // Paramètres avancés changés à la main : la recherche ne les remplace plus.
  let isEdited = false
  let isBusy = false

  const setStatus = (text: string, tone: 'info' | 'error' = 'info'): void => {
    status.textContent = text
    status.classList.toggle('is-error', tone === 'error')
    status.setAttribute('role', tone === 'error' ? 'alert' : 'status')
  }

  const fillAdvanced = (settings: MailServerSettings): void => {
    if (isEdited) return
    for (const [fields, value] of [
      [imap, settings.imap],
      [smtp, settings.smtp]
    ] as const) {
      fields.host.value = value.host
      fields.port.value = String(value.port)
      fields.security.value = value.security
    }
    username.value = settings.username
  }

  const clearAdvanced = (): void => {
    for (const input of advancedInputs) {
      if (input instanceof HTMLSelectElement) input.value = 'tls'
      else input.value = ''
    }
  }

  // Réglages des Paramètres avancés ; null s'ils sont incomplets.
  const advancedSettings = (): MailServerSettings | null => {
    const read = (fields: typeof imap): { host: string; port: number; security: MailSecurity } => ({
      host: fields.host.value.trim().toLowerCase(),
      port: Number(fields.port.value),
      security: fields.security.value === 'starttls' ? 'starttls' : 'tls'
    })
    const settings = {
      imap: read(imap),
      smtp: read(smtp),
      username: username.value.trim() || email.value.trim()
    }
    return isMailServerSettings(settings) ? settings : null
  }

  // Affiche l'étape du fournisseur et le bon champ mot de passe.
  const render = (): void => {
    const isOAuth = oauthService !== null
    oauth.hidden = reconnect !== null
    for (const button of serviceButtons) {
      const isChosen = button.dataset['addService'] === oauthService
      button.classList.toggle('mail-button--primary', isChosen)
    }
    hint.hidden = !isOAuth
    hint.textContent =
      oauthService === null ? '' : `Cette adresse se connecte avec ${OAUTH_NAMES[oauthService]}.`
    passwordField.hidden = isOAuth
    advanced.hidden = isOAuth || reconnect !== null
    const showsGuide = !isOAuth && provider !== null && provider.kind !== 'oauth'
    guide.hidden = !showsGuide
    if (showsGuide && provider) {
      guideIntro.textContent = provider.intro
      guideSteps.replaceChildren(
        ...provider.steps.map((step) => {
          const item = document.createElement('li')
          item.textContent = step
          return item
        })
      )
      guideLink.hidden = provider.link === null
      guideLink.textContent = provider.link?.label ?? ''
    }
    passwordLabel.textContent = showsGuide && provider ? provider.passwordLabel : 'Mot de passe'
    submit.textContent =
      isOAuth && oauthService ? `Continuer avec ${OAUTH_NAMES[oauthService]}` : 'Se connecter'
  }

  // Ce que l'adresse seule dit du fournisseur (sans attendre le réseau).
  const detectFromAddress = (): void => {
    const known = providerOfDomain(addressDomain(email.value))
    provider = known
    oauthService = known?.id === 'google' ? 'gmail' : known?.id === 'microsoft' ? 'outlook' : null
    render()
  }

  // Résultat de la recherche : fournisseur reconnu par les MX, réglages.
  const applyDiscovery = (result: MailDiscovery): void => {
    found = result
    if (result.kind === 'oauth') {
      oauthService = result.service
      provider = mailProvider(result.service === 'gmail' ? 'google' : 'microsoft')
    } else {
      oauthService = null
      provider =
        result.provider === null
          ? providerOfDomain(addressDomain(email.value))
          : mailProvider(result.provider)
      if (result.kind === 'imap') fillAdvanced(result.settings)
    }
    render()
  }

  // Lance la recherche des réglages de l'adresse (une fois par adresse).
  const startDiscovery = (): Promise<MailDiscovery> | null => {
    const address = email.value.trim()
    if (!isMailAddress(address)) return null
    if (address.toLowerCase() === searched && discovery) return discovery
    searched = address.toLowerCase()
    found = null
    const pending = plumeMail.discover(address)
    discovery = pending
    pending.then(
      (result) => {
        if (discovery === pending && !isBusy) applyDiscovery(result)
      },
      () => undefined
    )
    return pending
  }

  const setBusy = (busy: boolean): void => {
    isBusy = busy
    if (busy) loader.start()
    else void loader.finish()
    for (const input of [email, password, submit, ...serviceButtons, ...advancedInputs]) {
      input.disabled = busy
    }
    email.readOnly = reconnect !== null
  }

  const close = (): void => {
    if (dialog.open) dialog.close()
  }

  // Message d'un échec de connexion : celui du fournisseur s'il refuse le
  // mot de passe habituel (iCloud, Yahoo…).
  const errorText = (error: MailErrorKind): string => {
    if ((error === 'badCredentials' || error === 'appPassword') && provider?.refused) {
      return provider.refused
    }
    return MAIL_ERROR_MESSAGES[error]
  }

  const connectOAuth = (service: MailOAuthService): void => {
    close()
    plumeMail.addAccount(service)
  }

  const connect = async (): Promise<void> => {
    if (isBusy) return
    if (oauthService !== null) {
      connectOAuth(oauthService)
      return
    }
    const address = email.value.trim()
    if (!isMailAddress(address)) {
      setStatus('Il me faut ton adresse mail.', 'error')
      email.focus()
      return
    }
    if (password.value === '') {
      setStatus(`Il me faut ton ${passwordLabel.textContent.toLowerCase()}.`, 'error')
      password.focus()
      return
    }
    setBusy(true)
    try {
      let settings: MailServerSettings | null = null
      if (reconnect === null) {
        setStatus('Je cherche les réglages de ta messagerie…')
        const result =
          found ?? (await (startDiscovery() ?? Promise.resolve(null)).catch(() => null))
        if (result) applyDiscovery(result)
        if (result?.kind === 'oauth') {
          setStatus('')
          return
        }
        settings = advancedSettings()
        if (settings === null) {
          advanced.open = true
          advancedNote.hidden = false
          const reason = result?.kind === 'notFound' ? result.reason : 'none'
          setStatus(
            reason === 'insecure'
              ? MAIL_ERROR_MESSAGES.insecureServer
              : reason === 'oauthOnly'
                ? MAIL_ERROR_MESSAGES.oauthOnly
                : 'Je n’ai pas trouvé ses serveurs : renseigne-les dans les Paramètres avancés.',
            'error'
          )
          return
        }
      }
      setStatus('Connexion…')
      const outcome = await plumeMail.connectImap({
        email: address,
        password: password.value,
        settings,
        reconnectId: reconnect?.id ?? null
      })
      if (outcome.ok) {
        password.value = ''
        setStatus('')
        close()
        return
      }
      setStatus(errorText(outcome.error), 'error')
      if (outcome.error === 'serverNotFound' || outcome.error === 'insecureServer') {
        if (reconnect === null) advanced.open = true
      } else {
        password.select()
      }
    } catch {
      setStatus(MAIL_ERROR_MESSAGES.unknown, 'error')
    } finally {
      setBusy(false)
      // Le mot de passe ne reste pas affiché dans un champ après un échec
      // qui ne le concerne pas : il reste, pour réessayer.
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    void connect()
  })
  cancel.addEventListener('click', close)
  for (const button of serviceButtons) {
    button.addEventListener('click', () => {
      const service = button.dataset['addService']
      if (service === 'gmail' || service === 'outlook') connectOAuth(service)
    })
  }
  email.addEventListener('input', () => {
    searched = ''
    discovery = null
    found = null
    if (!isEdited) clearAdvanced()
    advancedNote.hidden = true
    setStatus('')
    detectFromAddress()
  })
  // À la sortie du champ : la recherche commence (étape guidée par les MX).
  email.addEventListener('change', () => {
    void startDiscovery()
  })
  email.addEventListener('blur', () => {
    void startDiscovery()
  })
  for (const input of advancedInputs) {
    input.addEventListener('input', () => {
      isEdited = true
    })
  }
  guideLink.addEventListener('click', () => {
    if (provider) plumeMail.openProviderPage(provider.id)
  })
  dialog.addEventListener('close', () => {
    password.value = ''
  })

  return {
    open: (account) => {
      reconnect = account
      isEdited = false
      searched = ''
      discovery = null
      found = null
      email.value = account?.email ?? ''
      password.value = ''
      clearAdvanced()
      advanced.open = false
      advancedNote.hidden = true
      setStatus('')
      setBusy(false)
      loader.cancel()
      title.textContent = account ? `Reconnecter ${account.email}` : 'Ajouter un compte mail'
      detectFromAddress()
      if (account) void startDiscovery()
      if (!dialog.open) dialog.showModal()
      ;(account ? password : email).focus()
    }
  }
}
