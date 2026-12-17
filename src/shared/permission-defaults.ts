// Autorisations que Chrome accorde à tous les sites sans rien demander, et
// Plume aussi (src/main/permissions.ts) :
// - le plein écran d'une vidéo ;
// - l'écriture dans le presse-papiers (bouton « Copier ») ;
// - les clés de déchiffrement des vidéos et musiques protégées (DRM :
//   Netflix, Prime Video, Disney+, Spotify…), le réglage « Contenu protégé »
//   de Chrome, autorisé par défaut. Le module Widevine qui les lit est
//   installé par src/main/widevine.ts (PLU-94).
// Seules les sessions des pages web passent par là : les interfaces de Plume
// et Plume Mail ont leurs propres sessions, qui refusent tout.
//
// Ce fichier est aussi lu directement par Node pour les tests : il n'importe rien.

const GRANTED_WITHOUT_ASKING: ReadonlySet<string> = new Set([
  'fullscreen',
  'clipboard-sanitized-write',
  'mediaKeySystem'
])

// Nom de l'autorisation tel que Chromium le donne à Electron
// (session.setPermissionRequestHandler, setPermissionCheckHandler).
export function isGrantedWithoutAsking(permission: string): boolean {
  return GRANTED_WITHOUT_ASKING.has(permission)
}
