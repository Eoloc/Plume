// Plume Mail (PLU-73) : les fournisseurs de mail qui demandent autre chose
// que l'adresse et le mot de passe habituel. Partagé entre le main (recherche
// des réglages, src/main/mail/discover.ts) et la fenêtre « Ajouter un compte
// mail » (src/renderer/mail-add-account.ts), qui affiche leur étape guidée.
//
// - Google et Microsoft : connexion par leur bouton (OAuth), jamais par mot
//   de passe ; le mot de passe tapé ne leur est jamais envoyé.
// - iCloud, Yahoo, AOL : un « mot de passe pour app » à créer d'abord.
// - GMX, WEB.DE : l'accès IMAP à activer dans les réglages de la boîte.
// - Proton : l'application Proton Mail Bridge, qui sert IMAP et SMTP en local.
// Les autres (Orange, Free, SFR, La Poste, OVH…) : rien de plus à faire.
//
// Liens et consignes vérifiés le 09/12/2026 (pages des fournisseurs) ; ils
// changent de temps en temps : les revérifier si un utilisateur s'y perd.

// Fournisseur reconnu par le domaine de l'adresse, ou par ses serveurs MX
// (domaine personnel hébergé chez lui : Google Workspace, iCloud+…).
export type MailProviderId =
  'google' | 'microsoft' | 'icloud' | 'yahoo' | 'aol' | 'gmx' | 'webde' | 'proton'

// oauth : bouton « Se connecter avec… » ; appPassword : mot de passe pour app ;
// enableImap : accès IMAP à activer ; bridge : application locale (Proton).
export type MailProviderKind = 'oauth' | 'appPassword' | 'enableImap' | 'bridge'

export interface MailProviderGuide {
  id: MailProviderId
  name: string
  kind: MailProviderKind
  // Domaines des adresses (expressions entières, en minuscules).
  domains: readonly RegExp[]
  // Noms des serveurs MX du domaine.
  mx: readonly RegExp[]
  // Phrase d'introduction de l'étape, puis ses étapes numérotées.
  intro: string
  steps: readonly string[]
  // Bouton qui ouvre la page du fournisseur dans un onglet de Plume.
  link: { url: string; label: string } | null
  // Libellé du champ mot de passe.
  passwordLabel: string
  // Message quand le serveur refuse le mot de passe.
  refused: string
}

const anyTld = (name: string): RegExp => new RegExp(`^${name}\\.[a-z]{2,}(?:\\.[a-z]{2,})?$`)

export const MAIL_PROVIDERS: readonly MailProviderGuide[] = [
  {
    id: 'google',
    name: 'Google',
    kind: 'oauth',
    domains: [/^gmail\.com$/, /^googlemail\.com$/],
    // MX de Google Workspace : aspmx.l.google.com et ses variantes, ou smtp.google.com.
    mx: [/(^|\.)aspmx\.l\.google\.com$/, /^smtp\.google\.com$/, /(^|\.)googlemail\.com$/],
    intro: 'Cette adresse se connecte avec Google.',
    steps: [],
    link: null,
    passwordLabel: 'Mot de passe',
    refused: ''
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    kind: 'oauth',
    domains: [anyTld('outlook'), anyTld('hotmail'), anyTld('live'), /^msn\.com$/],
    // Microsoft 365 (…mail.protection.outlook.com) et Outlook.com (…olc.protection.outlook.com).
    mx: [/\.protection\.outlook\.com$/],
    intro: 'Cette adresse se connecte avec Microsoft.',
    steps: [],
    link: null,
    passwordLabel: 'Mot de passe',
    refused: ''
  },
  {
    id: 'icloud',
    name: 'iCloud',
    kind: 'appPassword',
    domains: [/^icloud\.com$/, /^me\.com$/, /^mac\.com$/],
    // Domaines personnels d'iCloud+ : mx01.mail.icloud.com, mx02.mail.icloud.com.
    mx: [/\.mail\.icloud\.com$/],
    // https://support.apple.com/102654
    intro: 'iCloud demande un mot de passe spécial pour les apps.',
    steps: [
      'Ouvrez votre compte Apple.',
      'Connexion et sécurité › Mots de passe pour les apps › créez-en un nommé « Plume ».',
      'Collez-le ci-dessous.'
    ],
    link: { url: 'https://account.apple.com', label: 'Ouvrir mon compte Apple' },
    passwordLabel: 'Mot de passe pour app',
    refused: 'iCloud refuse votre mot de passe habituel : il faut un mot de passe pour les apps.'
  },
  {
    id: 'yahoo',
    name: 'Yahoo',
    kind: 'appPassword',
    domains: [anyTld('yahoo'), /^ymail\.com$/, /^rocketmail\.com$/, /^myyahoo\.com$/],
    mx: [/\.yahoodns\.net$/],
    // https://help.yahoo.com/kb/SLN15241.html
    intro: 'Yahoo demande un mot de passe spécial pour les apps.',
    steps: [
      'Ouvrez la sécurité de votre compte Yahoo.',
      'Connexions externes › Créer un mot de passe d’application, nommé « Plume ».',
      'Collez-le ci-dessous.'
    ],
    link: {
      url: 'https://login.yahoo.com/myaccount/security/app-password',
      label: 'Ouvrir mon compte Yahoo'
    },
    passwordLabel: 'Mot de passe pour app',
    refused: 'Yahoo refuse votre mot de passe habituel : il faut un mot de passe pour les apps.'
  },
  {
    id: 'aol',
    name: 'AOL',
    kind: 'appPassword',
    domains: [anyTld('aol')],
    mx: [],
    // https://help.aol.com/articles/Create-and-manage-app-password
    intro: 'AOL demande un mot de passe spécial pour les apps.',
    steps: [
      'Ouvrez la sécurité de votre compte AOL.',
      'Créez un mot de passe d’application nommé « Plume ».',
      'Collez-le ci-dessous.'
    ],
    link: {
      url: 'https://login.aol.com/myaccount/security/app-password',
      label: 'Ouvrir mon compte AOL'
    },
    passwordLabel: 'Mot de passe pour app',
    refused: 'AOL refuse votre mot de passe habituel : il faut un mot de passe pour les apps.'
  },
  {
    id: 'gmx',
    name: 'GMX',
    kind: 'enableImap',
    domains: [anyTld('gmx'), /^gmx\.(?:net|de|at|ch|fr|com)$/],
    mx: [/\.gmx\.net$/],
    // https://support.gmx.com/pop-imap/toggle.html
    intro: 'Activez d’abord l’accès IMAP dans les réglages de votre boîte GMX.',
    steps: [
      'Dans GMX : E-mail › Paramètres › POP3 & IMAP.',
      'Cochez « Activer l’accès à ce compte via POP3 et IMAP », puis enregistrez.'
    ],
    link: { url: 'https://support.gmx.com/pop-imap/toggle.html', label: 'Ouvrir l’aide de GMX' },
    passwordLabel: 'Mot de passe',
    refused: 'GMX refuse la connexion : vérifiez que l’accès IMAP est activé, puis le mot de passe.'
  },
  {
    id: 'webde',
    name: 'WEB.DE',
    kind: 'enableImap',
    domains: [/^web\.de$/],
    mx: [/\.web\.de$/],
    // https://hilfe.web.de/pop-imap/einschalten.html
    intro: 'Activez d’abord l’accès IMAP dans les réglages de votre boîte WEB.DE.',
    steps: [
      'Dans WEB.DE : E-Mail-Einstellungen › POP3/IMAP.',
      'Activez « POP3- und IMAP-Zugriff erlauben ».'
    ],
    link: {
      url: 'https://hilfe.web.de/pop-imap/einschalten.html',
      label: 'Ouvrir l’aide de WEB.DE'
    },
    passwordLabel: 'Mot de passe',
    refused:
      'WEB.DE refuse la connexion : vérifiez que l’accès IMAP est activé, puis le mot de passe.'
  },
  {
    id: 'proton',
    name: 'Proton Mail',
    kind: 'bridge',
    domains: [/^proton\.me$/, /^protonmail\.com$/, /^protonmail\.ch$/, /^pm\.me$/],
    mx: [/(^|\.)protonmail\.ch$/],
    // https://proton.me/mail/bridge (offres payantes seulement)
    intro: 'Proton Mail demande l’application Proton Mail Bridge (offres payantes).',
    steps: [
      'Installez Proton Mail Bridge et ouvrez-le.',
      'Copiez le mot de passe qu’il affiche pour votre adresse.',
      'Collez-le ci-dessous.'
    ],
    link: { url: 'https://proton.me/mail/bridge', label: 'Télécharger Proton Mail Bridge' },
    passwordLabel: 'Mot de passe de Bridge',
    refused: 'Proton Mail Bridge refuse ce mot de passe : copiez celui qu’affiche Bridge.'
  }
]

// Nom d'hôte (ou adresse IPv4) : lettres, chiffres, tirets et points.
export function isMailHost(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i.test(
      value
    )
  )
}

export function mailProvider(id: MailProviderId): MailProviderGuide {
  return (
    MAIL_PROVIDERS.find((provider) => provider.id === id) ??
    (MAIL_PROVIDERS[0] as MailProviderGuide)
  )
}

export function isMailProviderId(value: unknown): value is MailProviderId {
  return MAIL_PROVIDERS.some(({ id }) => id === value)
}

// Domaine d'une adresse, en minuscules ; '' si ce n'est pas une adresse.
export function addressDomain(address: string): string {
  const match = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(address.trim())
  return (match?.[1] ?? '').toLowerCase().replace(/\.$/, '')
}

// Fournisseur reconnu par le domaine de l'adresse ; null : aucun de la table.
export function providerOfDomain(domain: string): MailProviderGuide | null {
  const lower = domain.toLowerCase()
  return (
    MAIL_PROVIDERS.find(({ domains }) => domains.some((pattern) => pattern.test(lower))) ?? null
  )
}

// Fournisseur reconnu par le nom d'un serveur MX ; null : aucun de la table.
export function providerOfMx(host: string): MailProviderGuide | null {
  const lower = host.toLowerCase().replace(/\.$/, '')
  return MAIL_PROVIDERS.find(({ mx }) => mx.some((pattern) => pattern.test(lower))) ?? null
}

// Serveurs de Proton Mail Bridge, en local : IMAP 1143 et SMTP 1025, STARTTLS
// (réglages par défaut de Bridge ; à changer dans les Paramètres avancés si
// Bridge en affiche d'autres).
export const PROTON_BRIDGE_HOST = '127.0.0.1'
export const PROTON_BRIDGE_IMAP_PORT = 1143
export const PROTON_BRIDGE_SMTP_PORT = 1025
