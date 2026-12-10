// Plume Mail (PLU-73) : trouve seul les serveurs IMAP et SMTP d'une adresse,
// pour qu'on n'ait à taper que l'adresse et le mot de passe. Sans Electron :
// l'accès au réseau est injecté (DiscoverNet), ce qui permet de tester chaque
// étape sans réseau (src/main/mail/discover.test.ts).
//
// Les recherches partent en parallèle ; on garde la meilleure, dans cet ordre
// de confiance :
// 1. fournisseurs à bouton (Google, Microsoft), par le domaine ou les MX :
//    pas d'IMAP, et le mot de passe ne leur est jamais envoyé ;
// 2. le domaine lui-même (autoconfig, en HTTPS) ;
// 3. la base de Mozilla (ISPDB), qui ne reçoit que le domaine ;
// 4. les MX du domaine : leur domaine de base, cherché dans l'ISPDB
//    (asousa.eu → mx0.mail.ovh.net → ovh.net) ;
// 5. les enregistrements SRV (RFC 6186) ;
// 6. Autodiscover (format de Microsoft), si un SRV _autodiscover existe ;
// 7. une devinette (imap.<domaine>, mail.<domaine>, smtp.<domaine>),
//    validée par une vraie connexion TLS au certificat valide pour ce nom ;
// 8. en dernier recours, l'autoconfig du domaine en HTTP sans S : retenue
//    seulement si ses serveurs sont sous le domaine de l'adresse ou de son MX.
//
// Seul compte un vrai XML clientConfig (une page d'accueil servie en 200 ne
// compte pas). On garde IMAP (jamais POP3) et SMTP, SSL/TLS de préférence à
// STARTTLS, et jamais un serveur sans chiffrement.

import { Resolver, resolveMx, resolveSrv } from 'node:dns/promises'
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect, type PeerCertificate, type TLSSocket } from 'node:tls'
import type { MailDiscovery, MailSecurity, MailServer, MailServerSettings } from '../../shared/mail'
import {
  addressDomain,
  isMailHost,
  providerOfDomain,
  providerOfMx,
  PROTON_BRIDGE_HOST,
  PROTON_BRIDGE_IMAP_PORT,
  PROTON_BRIDGE_SMTP_PORT,
  type MailProviderGuide
} from '../../shared/mail-providers.ts'

// Délai de chaque requête (HTTP, DNS, connexion TLS).
export const DISCOVER_TIMEOUT_MS = 4000

export const ISPDB_URL = 'https://autoconfig.thunderbird.net/v1.1/'

// Accès au réseau, injecté.
export interface DiscoverNet {
  // Texte d'une adresse ; null : pas de réponse (hors délai, erreur).
  fetchText: (
    url: string,
    init?: { body: string; contentType: string }
  ) => Promise<{ status: number; contentType: string; text: string } | null>
  resolveMx: (domain: string) => Promise<{ exchange: string; priority: number }[]>
  resolveSrv: (
    name: string
  ) => Promise<{ name: string; port: number; priority: number; weight: number }[]>
  // Vrai si le serveur répond en TLS (dès le départ, ou après STARTTLS) avec
  // un certificat valide pour ce nom.
  probeTls: (server: MailServer, protocol: 'imap' | 'smtp') => Promise<boolean>
}

// ----- Fonctions pures -----

// Remplace %EMAILADDRESS%, %EMAILLOCALPART% et %EMAILDOMAIN%.
export function fillPlaceholders(text: string, email: string): string {
  const address = email.trim()
  const at = address.lastIndexOf('@')
  const local = at === -1 ? address : address.slice(0, at)
  const domain = at === -1 ? '' : address.slice(at + 1).toLowerCase()
  return text
    .replace(/%EMAILADDRESS%/g, address)
    .replace(/%EMAILLOCALPART%/g, local)
    .replace(/%EMAILDOMAIN%/g, domain)
}

// Suffixes publics à deux niveaux les plus courants (liste des suffixes
// publics, réduite : un domaine de MX y tombe rarement ailleurs).
const SECOND_LEVEL_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'ltd.uk',
  'plc.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.nz',
  'net.nz',
  'org.nz',
  'co.jp',
  'ne.jp',
  'or.jp',
  'co.kr',
  'co.in',
  'co.za',
  'com.br',
  'com.mx',
  'com.ar',
  'com.tr',
  'com.cn',
  'com.tw',
  'com.hk',
  'com.sg',
  'co.il',
  'gouv.fr',
  'asso.fr',
  'com.fr',
  'co.at',
  'or.at'
])

// Domaine de base d'un nom d'hôte : mx0.mail.ovh.net → ovh.net,
// mx.exemple.co.uk → exemple.co.uk.
export function baseDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean)
  if (labels.length <= 2) return labels.join('.')
  const lastTwo = labels.slice(-2).join('.')
  return labels.slice(SECOND_LEVEL_SUFFIXES.has(lastTwo) ? -3 : -2).join('.')
}

// Serveur d'un fichier clientConfig.
export interface ConfigServer {
  type: string
  host: string
  port: number
  socketType: string
  username: string
  authentication: string[]
}

const decodeXml = (text: string): string =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()

const tagValues = (block: string, tag: string): string[] =>
  [...block.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi'))].map((match) =>
    decodeXml(match[1] ?? '')
  )

const tagValue = (block: string, tag: string): string => tagValues(block, tag)[0] ?? ''

// Serveurs d'un XML clientConfig (format de Thunderbird) ; null si le texte
// n'en est pas un (une page HTML, par exemple).
export function parseClientConfig(xml: string): ConfigServer[] | null {
  const text = xml.replace(/<!--[\s\S]*?-->/g, '')
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<clientConfig[\s>]/i.test(text)) return null
  if (!/<\/clientConfig>\s*$/i.test(text)) return null
  const servers: ConfigServer[] = []
  const blocks = text.matchAll(
    /<(incomingServer|outgoingServer)\s+type="([a-z0-9]+)"\s*>([\s\S]*?)<\/\1>/gi
  )
  for (const match of blocks) {
    const body = match[3] ?? ''
    const port = Number(tagValue(body, 'port'))
    servers.push({
      type: (match[2] ?? '').toLowerCase(),
      host: tagValue(body, 'hostname'),
      port: Number.isInteger(port) ? port : 0,
      socketType: tagValue(body, 'socketType').toUpperCase(),
      username: tagValue(body, 'username'),
      authentication: tagValues(body, 'authentication').map((value) => value.toLowerCase())
    })
  }
  return servers
}

// Ce qu'une source a trouvé : des réglages, ou un refus (serveurs sans
// chiffrement, ou qui ne prennent pas de mot de passe) ; null : rien.
export type Candidate =
  { settings: MailServerSettings } | { reason: 'insecure' | 'oauthOnly' } | null

const securityOf = (socketType: string): MailSecurity | null =>
  socketType === 'SSL' || socketType === 'TLS'
    ? 'tls'
    : socketType === 'STARTTLS'
      ? 'starttls'
      : null

// Authentifications par mot de passe (sans indication : on essaie le mot de passe).
const takesPassword = (server: ConfigServer): boolean =>
  server.authentication.length === 0 ||
  server.authentication.some((auth) => auth.startsWith('password'))

// Le meilleur serveur d'un type : chiffré, avec mot de passe, SSL/TLS de
// préférence à STARTTLS (à égalité, le premier).
function pickServer(
  servers: readonly ConfigServer[],
  type: 'imap' | 'smtp',
  email: string
): { server: MailServer; username: string } | { reason: 'insecure' | 'oauthOnly' } | null {
  const ofType = servers.filter((server) => server.type === type)
  if (ofType.length === 0) return null
  const usable = ofType
    .map((server) => ({
      server,
      security: securityOf(server.socketType),
      host: fillPlaceholders(server.host, email).toLowerCase()
    }))
    .filter(({ host, server }) => isMailHost(host) && server.port > 0 && server.port < 65536)
  const secure = usable.filter(({ security }) => security !== null)
  if (secure.length === 0) return usable.length > 0 ? { reason: 'insecure' } : null
  const withPassword = secure.filter(({ server }) => takesPassword(server))
  if (withPassword.length === 0) return { reason: 'oauthOnly' }
  const best = withPassword.find(({ security }) => security === 'tls') ?? withPassword[0]
  if (!best || best.security === null) return null
  const username = fillPlaceholders(best.server.username, email).trim()
  return {
    server: { host: best.host, port: best.server.port, security: best.security },
    username: username === '' ? email.trim() : username
  }
}

// Réglages tirés des serveurs d'un clientConfig.
export function settingsFromConfig(servers: readonly ConfigServer[], email: string): Candidate {
  const imap = pickServer(servers, 'imap', email)
  const smtp = pickServer(servers, 'smtp', email)
  if (imap === null || smtp === null) return null
  if ('reason' in imap) return { reason: imap.reason }
  if ('reason' in smtp) return { reason: smtp.reason }
  return { settings: { imap: imap.server, smtp: smtp.server, username: imap.username } }
}

// Réponse d'Autodiscover (format POX de Microsoft) : ses protocoles IMAP et SMTP.
export function parseAutodiscover(xml: string, email: string): Candidate {
  if (!/<Autodiscover[\s>]/i.test(xml)) return null
  const protocols = [...xml.matchAll(/<Protocol>([\s\S]*?)<\/Protocol>/gi)].map(
    (match) => match[1] ?? ''
  )
  const serverOf = (type: string): { server: MailServer; login: string } | 'insecure' | null => {
    const block = protocols.find((item) => tagValue(item, 'Type').toUpperCase() === type)
    if (block === undefined) return null
    const host = tagValue(block, 'Server').toLowerCase()
    const port = Number(tagValue(block, 'Port'))
    if (!isMailHost(host) || !Number.isInteger(port) || port <= 0 || port >= 65536) return null
    const encryption = tagValue(block, 'Encryption').toUpperCase()
    const ssl = tagValue(block, 'SSL').toLowerCase()
    let security: MailSecurity | null
    if (encryption === 'SSL') security = 'tls'
    else if (encryption === 'TLS') security = 'starttls'
    else if (encryption === 'NONE') security = null
    else if (ssl === 'off') security = null
    // SSL « on » sans précision : TLS dès le départ sur les ports dédiés.
    else security = port === 993 || port === 465 ? 'tls' : 'starttls'
    if (security === null) return 'insecure'
    return { server: { host, port, security }, login: tagValue(block, 'LoginName') }
  }
  const imap = serverOf('IMAP')
  const smtp = serverOf('SMTP')
  if (imap === null || smtp === null) return null
  if (imap === 'insecure' || smtp === 'insecure') return { reason: 'insecure' }
  return {
    settings: { imap: imap.server, smtp: smtp.server, username: imap.login || email.trim() }
  }
}

// Vrai si tous les serveurs sont sous l'un de ces domaines (autoconfig en
// HTTP sans S : un réseau piégé ne doit pas pouvoir détourner le mot de passe).
export function serversUnder(settings: MailServerSettings, domains: readonly string[]): boolean {
  const isUnder = (host: string): boolean =>
    domains.some((domain) => domain !== '' && (host === domain || host.endsWith(`.${domain}`)))
  return isUnder(settings.imap.host) && isUnder(settings.smtp.host)
}

// Réglages de Proton Mail Bridge, en local.
export function protonBridgeSettings(email: string): MailServerSettings {
  return {
    imap: { host: PROTON_BRIDGE_HOST, port: PROTON_BRIDGE_IMAP_PORT, security: 'starttls' },
    smtp: { host: PROTON_BRIDGE_HOST, port: PROTON_BRIDGE_SMTP_PORT, security: 'starttls' },
    username: email.trim()
  }
}

// Requête Autodiscover (POX) pour une adresse.
export function autodiscoverRequest(email: string): string {
  const address = email.trim().replace(/[<>&"']/g, '')
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/requestschema/2006">' +
    `<Request><EMailAddress>${address}</EMailAddress>` +
    '<AcceptableResponseSchema>http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a</AcceptableResponseSchema>' +
    '</Request></Autodiscover>'
  )
}

// ----- Recherche -----

const sortedMx = async (
  net: DiscoverNet,
  domain: string
): Promise<{ exchange: string; priority: number }[]> => {
  try {
    const records = await net.resolveMx(domain)
    return [...records]
      .filter(({ exchange }) => exchange !== '' && exchange !== '.')
      .sort((a, b) => a.priority - b.priority)
  } catch {
    return []
  }
}

// Un clientConfig à cette adresse.
async function fromConfigUrl(net: DiscoverNet, url: string, email: string): Promise<Candidate> {
  const response = await net.fetchText(url).catch(() => null)
  if (!response || response.status !== 200) return null
  const servers = parseClientConfig(response.text)
  return servers === null ? null : settingsFromConfig(servers, email)
}

const SRV_SERVICES = {
  imap: [
    { name: '_imaps._tcp', security: 'tls' },
    { name: '_imap._tcp', security: 'starttls' }
  ],
  smtp: [
    { name: '_submissions._tcp', security: 'tls' },
    { name: '_submission._tcp', security: 'starttls' }
  ]
} as const

// Serveurs annoncés par SRV (RFC 6186) ; « . » : service absent.
async function fromSrv(net: DiscoverNet, domain: string, email: string): Promise<Candidate> {
  const lookup = async (protocol: 'imap' | 'smtp'): Promise<MailServer | null> => {
    for (const { name, security } of SRV_SERVICES[protocol]) {
      const records = await net.resolveSrv(`${name}.${domain}`).catch(() => [])
      const best = [...records]
        .filter((record) => record.name !== '' && record.name !== '.' && record.port > 0)
        .sort((a, b) => a.priority - b.priority || b.weight - a.weight)[0]
      const host = best?.name.toLowerCase().replace(/\.$/, '') ?? ''
      if (best && isMailHost(host)) return { host, port: best.port, security }
    }
    return null
  }
  const [imap, smtp] = await Promise.all([lookup('imap'), lookup('smtp')])
  if (!imap || !smtp) return null
  return { settings: { imap, smtp, username: email.trim() } }
}

// Autodiscover, à l'adresse annoncée par le SRV _autodiscover._tcp.
async function fromAutodiscover(
  net: DiscoverNet,
  domain: string,
  email: string
): Promise<Candidate> {
  const records = await net.resolveSrv(`_autodiscover._tcp.${domain}`).catch(() => [])
  const best = [...records].sort((a, b) => a.priority - b.priority)[0]
  const host = best?.name.toLowerCase().replace(/\.$/, '') ?? ''
  if (!best || !isMailHost(host)) return null
  const port = best.port === 443 ? '' : `:${String(best.port)}`
  const response = await net
    .fetchText(`https://${host}${port}/autodiscover/autodiscover.xml`, {
      body: autodiscoverRequest(email),
      contentType: 'text/xml'
    })
    .catch(() => null)
  if (!response || response.status !== 200) return null
  return parseAutodiscover(response.text, email)
}

// Devinette : imap.<domaine> ou mail.<domaine> en 993, smtp.<domaine> ou
// mail.<domaine> en 465 puis 587. Validée par une connexion TLS au
// certificat valide pour ce nom.
async function fromGuess(net: DiscoverNet, domain: string, email: string): Promise<Candidate> {
  const first = async (
    servers: MailServer[],
    protocol: 'imap' | 'smtp'
  ): Promise<MailServer | null> => {
    const results = await Promise.all(
      servers.map((server) => net.probeTls(server, protocol).catch(() => false))
    )
    return servers[results.indexOf(true)] ?? null
  }
  const [imap, smtp] = await Promise.all([
    first(
      ['imap', 'mail'].map((name) => ({ host: `${name}.${domain}`, port: 993, security: 'tls' })),
      'imap'
    ),
    first(
      [
        { host: `smtp.${domain}`, port: 465, security: 'tls' },
        { host: `mail.${domain}`, port: 465, security: 'tls' },
        { host: `smtp.${domain}`, port: 587, security: 'starttls' },
        { host: `mail.${domain}`, port: 587, security: 'starttls' }
      ],
      'smtp'
    )
  ])
  if (!imap || !smtp) return null
  return { settings: { imap, smtp, username: email.trim() } }
}

const oauthOf = (provider: MailProviderGuide | null): MailDiscovery | null =>
  provider?.id === 'google'
    ? { kind: 'oauth', service: 'gmail' }
    : provider?.id === 'microsoft'
      ? { kind: 'oauth', service: 'outlook' }
      : null

// Cherche les réglages d'une adresse. Les sources partent ensemble ; la
// première qui trouve, dans l'ordre de confiance, l'emporte.
export async function discoverMail(email: string, net: DiscoverNet): Promise<MailDiscovery> {
  const domain = addressDomain(email)
  if (domain === '') return { kind: 'notFound', reason: 'none', provider: null }
  const byDomain = providerOfDomain(domain)
  const known = oauthOf(byDomain)
  if (known) return known
  if (byDomain?.kind === 'bridge') {
    return { kind: 'imap', settings: protonBridgeSettings(email), provider: byDomain.id }
  }

  const address = encodeURIComponent(email.trim())
  const mxRecords = sortedMx(net, domain)
  const sources: Promise<Candidate>[] = [
    fromConfigUrl(
      net,
      `https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${address}`,
      email
    ),
    fromConfigUrl(net, `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`, email),
    fromConfigUrl(net, `${ISPDB_URL}${encodeURIComponent(domain)}`, email),
    mxRecords.then(async (records) => {
      const top = records[0]?.exchange ?? ''
      const mxDomain = top === '' ? '' : baseDomain(top)
      if (mxDomain === '' || mxDomain === domain) return null
      return fromConfigUrl(net, `${ISPDB_URL}${encodeURIComponent(mxDomain)}`, email)
    }),
    fromSrv(net, domain, email),
    fromAutodiscover(net, domain, email),
    fromGuess(net, domain, email),
    // HTTP sans S : sans l'adresse, et seulement sous le domaine ou son MX.
    Promise.all([
      fromConfigUrl(net, `http://autoconfig.${domain}/mail/config-v1.1.xml`, email),
      mxRecords
    ]).then(([candidate, records]) => {
      const mxDomain = baseDomain(records[0]?.exchange ?? '')
      if (
        candidate &&
        'settings' in candidate &&
        serversUnder(candidate.settings, [domain, mxDomain])
      )
        return candidate
      return null
    })
  ]
  // Évite les rejets non suivis pendant qu'on attend les sources une à une.
  for (const source of sources) source.catch(() => undefined)

  // Les MX d'abord : ils reconnaissent Google, Microsoft, iCloud ou Proton
  // derrière un domaine personnel.
  const records = await mxRecords
  const byMx = records.length > 0 ? providerOfMx(records[0]?.exchange ?? '') : null
  const viaMx = oauthOf(byMx)
  if (viaMx) return viaMx
  const provider = byDomain ?? byMx
  if (provider?.kind === 'bridge') {
    return { kind: 'imap', settings: protonBridgeSettings(email), provider: provider.id }
  }

  let reason: 'none' | 'insecure' | 'oauthOnly' = 'none'
  for (const source of sources) {
    const candidate = await source.catch((): Candidate => null)
    if (candidate === null) continue
    if ('settings' in candidate) {
      return { kind: 'imap', settings: candidate.settings, provider: provider?.id ?? null }
    }
    if (reason === 'none') reason = candidate.reason
  }
  return { kind: 'notFound', reason, provider: provider?.id ?? null }
}

// ----- Réseau réel -----

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('délai dépassé'))
    }, ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })

// Lit les lignes d'une socket jusqu'à une ligne qui satisfait done.
function readUntil(socket: Socket, done: (line: string) => boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = ''
    const onData = (chunk: Buffer): void => {
      buffer += chunk.toString('latin1')
      const lines = buffer.split('\r\n')
      buffer = lines.pop() ?? ''
      const found = lines.find(done)
      if (found !== undefined) {
        cleanup()
        resolve(found)
      } else if (buffer.length > 16384) {
        cleanup()
        reject(new Error('réponse trop longue'))
      }
    }
    const onEnd = (): void => {
      cleanup()
      reject(new Error('connexion fermée'))
    }
    const cleanup = (): void => {
      socket.off('data', onData)
      socket.off('error', onEnd)
      socket.off('close', onEnd)
    }
    socket.on('data', onData)
    socket.on('error', onEnd)
    socket.on('close', onEnd)
  })
}

// Passe une connexion en clair à TLS par STARTTLS (IMAP ou SMTP).
async function startTls(socket: Socket, protocol: 'imap' | 'smtp'): Promise<void> {
  if (protocol === 'imap') {
    await readUntil(socket, (line) => line.startsWith('* '))
    socket.write('p1 STARTTLS\r\n')
    const answer = await readUntil(socket, (line) => line.startsWith('p1 '))
    if (!/^p1 OK/i.test(answer)) throw new Error('STARTTLS refusé')
    return
  }
  await readUntil(socket, (line) => /^220 /.test(line))
  socket.write('EHLO plume.local\r\n')
  await readUntil(socket, (line) => /^\d{3} /.test(line))
  socket.write('STARTTLS\r\n')
  const answer = await readUntil(socket, (line) => /^\d{3} /.test(line))
  if (!answer.startsWith('220')) throw new Error('STARTTLS refusé')
}

// Connexion TLS à un serveur (directe, ou après STARTTLS). trustAny : le
// certificat n'est pas vérifié (seulement pour lire celui de Proton Mail
// Bridge en local, puis l'épingler).
async function openTls(
  server: MailServer,
  protocol: 'imap' | 'smtp',
  trustAny: boolean
): Promise<TLSSocket> {
  const options = {
    servername: isIpAddress(server.host) ? undefined : server.host,
    rejectUnauthorized: !trustAny
  }
  if (server.security === 'tls') {
    return new Promise((resolve, reject) => {
      const socket = tlsConnect({ ...options, host: server.host, port: server.port }, () => {
        resolve(socket)
      })
      closeIfSilent(socket)
      socket.once('error', reject)
    })
  }
  const plain = await new Promise<Socket>((resolve, reject) => {
    const socket = netConnect({ host: server.host, port: server.port }, () => {
      resolve(socket)
    })
    closeIfSilent(socket)
    socket.once('error', reject)
  })
  try {
    await startTls(plain, protocol)
  } catch (error) {
    plain.destroy()
    throw error
  }
  return new Promise((resolve, reject) => {
    const socket = tlsConnect({ ...options, socket: plain }, () => {
      resolve(socket)
    })
    socket.once('error', reject)
  })
}

// Une connexion muette au-delà du délai se ferme (sinon elle resterait ouverte
// après l'abandon de la recherche).
const closeIfSilent = (socket: Socket): void => {
  socket.setTimeout(DISCOVER_TIMEOUT_MS, () => {
    socket.destroy(new Error('délai dépassé'))
  })
}

const isIpAddress = (host: string): boolean => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)

// Certificat d'un serveur local (Proton Mail Bridge), lu sans le vérifier,
// pour l'épingler au premier ajout : son empreinte et sa forme PEM.
export async function readLocalCertificate(
  server: MailServer,
  protocol: 'imap' | 'smtp'
): Promise<{ fingerprint: string; pem: string } | null> {
  if (server.host !== PROTON_BRIDGE_HOST) return null
  let socket: TLSSocket | null = null
  try {
    socket = await withTimeout(openTls(server, protocol, true), DISCOVER_TIMEOUT_MS)
    const certificate: PeerCertificate = socket.getPeerCertificate(false)
    if (certificate.raw.length === 0) return null
    const base64 = certificate.raw.toString('base64').replace(/(.{64})/g, '$1\n')
    return {
      fingerprint: certificate.fingerprint256,
      pem: `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`
    }
  } catch {
    return null
  } finally {
    socket?.destroy()
  }
}

// DNS publics, en repli quand celui du système ne répond pas (vu sous
// Windows : Node interroge 127.0.0.1, laissé par une carte réseau virtuelle,
// quand Windows passe lui-même au DNS de la box). Ils ne reçoivent que le
// domaine.
const FALLBACK_DNS = ['1.1.1.1', '9.9.9.9', '8.8.8.8']
let fallbackResolver: Resolver | null = null

// Une requête DNS par le système, puis par les DNS publics si le système
// n'a pas pu répondre (pas si le domaine n'a simplement pas cet enregistrement).
async function withFallback<T>(
  system: () => Promise<T>,
  fallback: (resolver: Resolver) => Promise<T>
): Promise<T> {
  try {
    return await withTimeout(system(), DISCOVER_TIMEOUT_MS)
  } catch (error) {
    const code = (error as { code?: unknown }).code
    if (code === 'ENODATA' || code === 'ENOTFOUND') throw error
    if (!fallbackResolver) {
      fallbackResolver = new Resolver({ timeout: DISCOVER_TIMEOUT_MS / 2, tries: 1 })
      fallbackResolver.setServers(FALLBACK_DNS)
    }
    return withTimeout(fallback(fallbackResolver), DISCOVER_TIMEOUT_MS)
  }
}

// Le réseau réel ; fetchText est donné par le main (net.fetch d'Electron,
// qui suit les réglages de proxy du système).
export function realDiscoverNet(
  fetchUrl: (url: string, init: RequestInit) => Promise<Response>
): DiscoverNet {
  return {
    fetchText: async (url, init) => {
      const controller = new AbortController()
      const timer = setTimeout(() => {
        controller.abort()
      }, DISCOVER_TIMEOUT_MS)
      try {
        const response = await fetchUrl(url, {
          method: init ? 'POST' : 'GET',
          redirect: 'follow',
          signal: controller.signal,
          ...(init ? { body: init.body, headers: { 'Content-Type': init.contentType } } : {})
        })
        // Un clientConfig tient en quelques Ko.
        const text = (await response.text()).slice(0, 256 * 1024)
        return {
          status: response.status,
          contentType: response.headers.get('content-type') ?? '',
          text
        }
      } catch {
        return null
      } finally {
        clearTimeout(timer)
      }
    },
    resolveMx: (domain) =>
      withFallback(
        () => resolveMx(domain),
        (resolver) => resolver.resolveMx(domain)
      ),
    resolveSrv: (name) =>
      withFallback(
        () => resolveSrv(name),
        (resolver) => resolver.resolveSrv(name)
      ),
    probeTls: async (server, protocol) => {
      let socket: TLSSocket | null = null
      try {
        socket = await withTimeout(openTls(server, protocol, false), DISCOVER_TIMEOUT_MS)
        return socket.authorized
      } catch {
        return false
      } finally {
        socket?.destroy()
      }
    }
  }
}
