// Mises à jour de Plume (src/main/updates.ts) : état affiché par l'indicateur
// de la barre et la section « À propos » des paramètres.

// Dépôt GitHub dont les releases publient les nouvelles versions de Plume. À
// garder identique à la section « publish » de electron-builder.yml.
export const UPDATE_REPOSITORY = 'Eoloc/Plume'

// Page des releases, où l'on télécharge Plume à la main.
export const RELEASES_URL = `https://github.com/${UPDATE_REPOSITORY}/releases`

// Page d'une version, avec ses notes.
export function releaseUrl(version: string): string {
  return `${RELEASES_URL}/tag/v${version}`
}

// La mue (PLU-124) : Plume se lance-t-il pour la première fois dans cette
// version ? lastVersion : celle du dernier lancement, null si elle est inconnue
// (toute première installation, ou Plume d'avant la mue : seul le redémarrage
// d'une mise à jour le dit alors). Un retour à une version plus ancienne n'est
// pas une mue.
export function isMolting(
  lastVersion: string | null,
  version: string,
  isUpdateRestart: boolean
): boolean {
  return lastVersion === null ? isUpdateRestart : compareVersions(version, lastVersion) > 0
}

// Façon dont Plume se met à jour sur ce système :
// - « install » : téléchargée en arrière-plan, la mise à jour s'installe au
//   redémarrage (Windows, AppImage de Linux) ;
// - « download » : Plume prévient, un clic télécharge l'image disque, à
//   installer soi-même (macOS sans signature Apple, PLU-143) ;
// - « link » : Plume prévient seulement, avec un lien vers la release (paquet
//   .deb de Linux) ;
// - « none » : pas de mise à jour (npm run dev, npm run preview).
export type UpdateMethod = 'install' | 'download' | 'link' | 'none'

// Image disque de macOS dans une release : « artifactName » de
// electron-builder.yml, vérifié par release.yml avant la publication.
function diskImageName(version: string): string {
  return `Plume-${version}-universal.dmg`
}

// La release (réponse de l'API de GitHub) contient-elle l'image disque de cette
// version ? Sa liste de fichiers ne sert qu'à cela : l'adresse à télécharger
// est toujours construite par Plume (manualUpdate).
export function hasDiskImage(release: unknown, version: string): boolean {
  if (typeof release !== 'object' || release === null || !('assets' in release)) return false
  const { assets } = release
  if (!Array.isArray(assets)) return false
  return assets.some(
    (asset: unknown) =>
      typeof asset === 'object' &&
      asset !== null &&
      'name' in asset &&
      asset.name === diskImageName(version)
  )
}

// Clic sur une mise à jour à installer soi-même : télécharger l'image disque
// (macOS), ou ouvrir la page de la version (.deb, et macOS si l'image manque).
export type ManualUpdate = { type: 'download'; url: string } | { type: 'page'; url: string }

export function manualUpdate(
  method: UpdateMethod,
  version: string,
  hasImage: boolean
): ManualUpdate {
  if (method !== 'download' || !hasImage) return { type: 'page', url: releaseUrl(version) }
  return {
    type: 'download',
    url: `${RELEASES_URL}/download/v${version}/${diskImageName(version)}`
  }
}

// Raison d'un échec de vérification (src/main/update-errors.ts) :
// - « offline » : pas de connexion à Internet ;
// - « unreachable » : GitHub ne répond pas (délai dépassé, erreur 5xx, limite
//   de requêtes atteinte) ;
// - « incomplete » : la dernière release ne contient pas le fichier de mise à
//   jour (latest.yml) ;
// - « unknown » : tout le reste.
export type UpdateFailure = 'offline' | 'unreachable' | 'incomplete' | 'unknown'

export type UpdateStatus =
  // Rien de vérifié depuis le démarrage.
  | { type: 'idle' }
  | { type: 'checking' }
  | { type: 'upToDate' }
  // Aucune version de Plume publiée sur GitHub : rien à installer. Ce n'est
  // pas un échec.
  | { type: 'noRelease' }
  // Impossible de vérifier. detail : message brut de l'erreur, sur une ligne,
  // pour le diagnostic.
  | { type: 'failed'; reason: UpdateFailure; detail: string }
  // Nouvelle version, pas encore téléchargée : réglage « seulement prévenir »,
  // ou méthodes « download » et « link ». url : page de sa release.
  | { type: 'available'; version: string; url: string }
  // progress : avancement entre 0 et 1, null tant qu'il est inconnu.
  // background : téléchargement automatique, que la barre n'affiche pas.
  | { type: 'downloading'; version: string; progress: number | null; background: boolean }
  // Téléchargée : elle s'installe au redémarrage.
  | { type: 'ready'; version: string }

export interface UpdateState {
  method: UpdateMethod
  status: UpdateStatus
  // Heure de la dernière vérification réussie (Date.now()), null : aucune.
  checkedAt: number | null
  // Un clic sur la mise à jour cherche s'il y a plus récent (PLU-138), depuis
  // assez longtemps pour le dire.
  isVerifying: boolean
}

// Version à venir : annoncée, en téléchargement ou prête à installer. null :
// rien de plus récent que la version installée.
export function upcomingVersion(status: UpdateStatus): string | null {
  switch (status.type) {
    case 'available':
    case 'downloading':
    case 'ready':
      return status.version
    default:
      return null
  }
}

// Suite d'une vérification (PLU-138) :
// - « restart » : installer la version prête et redémarrer ;
// - « download » : télécharger cette version ;
// - « announce » : la proposer, sans rien télécharger ;
// - « keep » : rien de nouveau, la version prête (s'il y en a une) le reste.
export type UpdateStep =
  | { type: 'restart' }
  | { type: 'download'; version: string }
  | { type: 'announce'; version: string }
  | { type: 'keep' }

// Que faire de la version trouvée ? electron-updater la compare à la version
// installée : il faut encore la comparer à celle qui est prête, sinon elle
// serait annoncée à chaque vérification.
export function nextUpdateStep({
  ready,
  found,
  isClicked,
  autoInstall
}: {
  // Version téléchargée, prête à installer.
  ready: string | null
  // Version publiée, plus récente que celle installée ; null : aucune.
  found: string | null
  // Vérification lancée d'un clic sur la mise à jour, pas en arrière-plan.
  isClicked: boolean
  // Réglage : faux, « seulement prévenir ».
  autoInstall: boolean
}): UpdateStep {
  const isNewer = found !== null && (ready === null || compareVersions(found, ready) > 0)
  if (!isNewer) return isClicked && ready !== null ? { type: 'restart' } : { type: 'keep' }
  if (isClicked || autoInstall) return { type: 'download', version: found }
  // « Seulement prévenir » : la version prête reste proposée, le clic prendra
  // la plus récente.
  return ready === null ? { type: 'announce', version: found } : { type: 'keep' }
}

// Compare deux versions « 1.2.3 » (un éventuel « v » devant et un suffixe
// « -beta.1 » sont ignorés) : positif si a est plus récente que b.
export function compareVersions(a: string, b: string): number {
  const parts = (version: string): number[] =>
    (version.replace(/^v/, '').split('-')[0] ?? '')
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0)
  const [left, right] = [parts(a), parts(b)]
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}
