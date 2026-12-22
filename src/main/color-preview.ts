// Aperçu en direct d'une couleur (PLU-108) : tant que la palette est ouverte
// sur les couleurs de l'espace ou du profil, la fenêtre prend celle de la
// pastille choisie ; de même pendant que la pastille du cercle de couleurs
// bouge (PLU-118). Rien n'est enregistré, et les autres fenêtres ne changent
// pas. La palette arrête l'aperçu en se fermant (Échap) ; une couleur validée
// est d'abord enregistrée (src/main/commands.ts), puis l'aperçu s'arrête : le
// cadre ne repasse pas par l'ancienne couleur.
//
// L'aperçu vise un espace ou un profil précis : si la fenêtre en affiche un
// autre entre-temps (Ctrl+Tab, Ctrl+2…), celui-ci garde sa couleur.

import { isSameColor, type TintColor } from '../shared/custom-color'
import type { ProfileId, ProfileState, SpaceId, SpaceState } from '../shared/spaces'

export type ColorPreview =
  | { target: 'space'; id: SpaceId; color: TintColor }
  | { target: 'profile'; id: ProfileId; color: TintColor }

const previews = new WeakMap<Electron.BrowserWindow, ColorPreview>()

// Change l'aperçu d'une fenêtre (null : aucun). Vrai s'il a changé : le cadre
// est alors à mettre à jour (Bar.setColorPreview).
export function setColorPreview(
  window: Electron.BrowserWindow,
  preview: ColorPreview | null
): boolean {
  const current = previews.get(window) ?? null
  if (
    current?.target === preview?.target &&
    current?.id === preview?.id &&
    isSameColor(current?.color ?? null, preview?.color ?? null)
  ) {
    return false
  }
  if (preview) previews.set(window, preview)
  else previews.delete(window)
  return true
}

// L'espace ou le profil tel que la fenêtre le montre : avec la couleur de
// l'aperçu, s'il le vise.
export function previewedSpace(window: Electron.BrowserWindow, space: SpaceState): SpaceState {
  const preview = previews.get(window)
  if (preview?.target !== 'space' || preview.id !== space.id) return space
  return { ...space, color: preview.color }
}

export function previewedProfile(
  window: Electron.BrowserWindow,
  profile: ProfileState
): ProfileState {
  const preview = previews.get(window)
  if (preview?.target !== 'profile' || preview.id !== profile.id) return profile
  return { ...profile, color: preview.color }
}
