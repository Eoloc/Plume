// Capture d'une page, pour l'animer dans un voile (docs/DA.md, technique du
// voile) : la vue native d'une page ne se déplace pas en CSS, sa capture si.

// Qualité de la capture (JPEG, de 0 à 100) : nette à pleine taille, rapide à
// encoder et à transmettre au voile.
const CAPTURE_QUALITY = 85
// Une page masquée peut ne jamais répondre : au-delà, on anime sans elle
// plutôt que de faire attendre l'action.
const CAPTURE_TIMEOUT_MS = 250

// Capture JPEG de la page, null si elle n'a pas pu être prise (page masquée
// jamais dessinée, plantée, fenêtre réduite) ou si elle a trop tardé.
export async function capturePage(webContents: Electron.WebContents): Promise<Uint8Array | null> {
  if (webContents.isDestroyed()) return null
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null)
    }, CAPTURE_TIMEOUT_MS)
  })
  try {
    const image = await Promise.race([webContents.capturePage(), timeout])
    if (!image || image.isEmpty()) return null
    const bytes = image.toJPEG(CAPTURE_QUALITY)
    return bytes.length > 0 ? bytes : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
