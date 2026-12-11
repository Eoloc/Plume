// Téléchargements : les fichiers reçus des sites, communs à toutes les
// fenêtres. Le main les suit et les enregistre (src/main/downloads.ts) ; la
// barre affiche leur progression, la page des téléchargements (Ctrl+J) les
// liste, et la palette propose les actions possibles sur le plus récent.

// Identifiant d'un téléchargement, unique pendant toute la vie de
// l'application (il n'est pas enregistré : le fichier ne garde que l'ordre).
export type DownloadId = number

// progressing : en cours ; paused : mis en pause ; completed : terminé ;
// cancelled : annulé ; interrupted : interrompu (réseau coupé, disque plein,
// Plume fermé pendant le téléchargement…).
export type DownloadState = 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted'

export interface Download {
  id: DownloadId
  // Nom du fichier enregistré, sans son dossier.
  filename: string
  // Chemin complet du fichier sur le disque.
  path: string
  // Adresse d'où vient le fichier.
  url: string
  state: DownloadState
  receivedBytes: number
  // Taille du fichier, 0 si le site ne la donne pas.
  totalBytes: number
  // Vrai si un téléchargement interrompu peut reprendre là où il s'est arrêté.
  canResume: boolean
  // Début et fin du téléchargement (millisecondes depuis 1970) ; fin null tant
  // qu'il n'est pas terminé.
  startTime: number
  endTime: number | null
  // Fichier terminé introuvable : supprimé ou déplacé depuis.
  isMissing: boolean
  // Page enregistrée en PDF par Plume (PLU-76), et non fichier reçu d'un site :
  // la barre l'annonce « PDF enregistré ».
  isSavedPdf: boolean
}

// Actions possibles sur un téléchargement, chacune lancée par sa commande.
export type DownloadAction = 'open' | 'showInFolder' | 'pause' | 'resume' | 'cancel'

// Vrai tant que le fichier arrive (ou attend d'être repris).
export function isActiveDownload(download: Download): boolean {
  return download.state === 'progressing' || download.state === 'paused'
}

// Vrai si l'action a un sens pour ce téléchargement : on n'ouvre qu'un fichier
// terminé et présent, on ne met en pause qu'un téléchargement en cours…
export function canRunDownloadAction(action: DownloadAction, download: Download): boolean {
  switch (action) {
    case 'open':
    case 'showInFolder':
      return download.state === 'completed' && !download.isMissing
    case 'pause':
      return download.state === 'progressing'
    case 'resume':
      return download.state === 'paused' || (download.state === 'interrupted' && download.canResume)
    case 'cancel':
      return isActiveDownload(download)
  }
}

// Téléchargement visé par une commande lancée sans en préciser un (depuis la
// palette) : le plus récent sur lequel l'action est possible, null s'il n'y
// en a pas. La liste va du plus récent au plus ancien.
export function defaultDownload(
  action: DownloadAction,
  downloads: readonly Download[]
): Download | null {
  return downloads.find((download) => canRunDownloadAction(action, download)) ?? null
}

// Avancement d'un téléchargement, de 0 à 1 ; null si la taille est inconnue.
export function downloadProgress(download: Download): number | null {
  if (download.totalBytes <= 0) return null
  return Math.min(1, download.receivedBytes / download.totalBytes)
}

const SIZE_UNITS = ['o', 'Ko', 'Mo', 'Go', 'To']
const SIZE_FORMAT = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 })

// Taille lisible, à la française : « 850 o », « 12,3 Mo ».
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024
    unit++
  }
  return `${SIZE_FORMAT.format(value)} ${SIZE_UNITS[unit] ?? ''}`
}
