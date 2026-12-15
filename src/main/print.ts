// Imprimer la page affichée, ou l'enregistrer en PDF (PLU-76), comme Ctrl+P
// dans Chrome. Chaque page web est un WebContents : c'est lui qui sait
// s'imprimer. print() ouvre la boîte d'impression du système (Electron n'a
// pas l'aperçu de Chrome) ; printToPDF() met la page en pages A4 et renvoie
// le PDF obtenu, que Plume écrit là où on l'a choisi.
//
// Seule une page web s'imprime (src/shared/print.ts) : ni un onglet vide, ni
// Plume Mail, dont Ctrl+P imprimerait toute l'interface. Un échec affiche un
// message, sans jamais faire tomber le main.

import { dialog } from 'electron'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isPrintableUrl, pdfFilename } from '../shared/print'
import { addSavedPdf, downloadFolder } from './downloads'

// Pages dont l'impression ou l'enregistrement est en cours : un deuxième
// Ctrl+P pendant que la boîte est ouverte ne l'ouvre pas une seconde fois.
const busyPages = new WeakSet<Electron.WebContents>()

// Message d'échec, attaché à la fenêtre.
function showFailure(window: Electron.BrowserWindow, message: string, detail: string): void {
  if (window.isDestroyed()) return
  void dialog.showMessageBox(window, { type: 'error', message, detail, noLink: true })
}

// Raison d'un échec à montrer à l'utilisateur.
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Ouvre la boîte d'impression du système pour la page. Annuler la boîte
// n'est pas un échec.
export function printPage(window: Electron.BrowserWindow, page: Electron.WebContents): void {
  if (!isPrintableUrl(page.getURL()) || busyPages.has(page)) return
  busyPages.add(page)
  const done = (success: boolean, reason: string): void => {
    busyPages.delete(page)
    if (success || /cancel/i.test(reason)) return
    showFailure(window, 'Plume n’a pas pu imprimer cette page.', reason)
  }
  try {
    page.print({ printBackground: true }, done)
  } catch (error) {
    done(false, errorText(error))
  }
}

// Boîte « Enregistrer sous » (dossier de téléchargement, titre de la page),
// puis la page en PDF A4, arrière-plans compris, marges par défaut. Le PDF
// rejoint la liste des téléchargements, que la barre annonce.
export async function savePageAsPdf(
  window: Electron.BrowserWindow,
  page: Electron.WebContents
): Promise<void> {
  const url = page.getURL()
  if (!isPrintableUrl(url) || busyPages.has(page)) return
  busyPages.add(page)
  try {
    const { canceled, filePath } = await dialog.showSaveDialog(window, {
      title: 'Enregistrer la page en PDF',
      defaultPath: join(downloadFolder(), pdfFilename(page.getTitle(), url)),
      filters: [{ name: 'Document PDF', extensions: ['pdf'] }]
    })
    if (canceled || !filePath || page.isDestroyed() || window.isDestroyed()) return
    let data: Buffer
    try {
      data = await page.printToPDF({ pageSize: 'A4', printBackground: true })
    } catch (error) {
      showFailure(window, 'Plume n’a pas pu enregistrer cette page en PDF.', errorText(error))
      return
    }
    try {
      await writeFile(filePath, data)
    } catch (error) {
      showFailure(window, 'Plume n’a pas pu écrire le fichier PDF.', errorText(error))
      return
    }
    if (!window.isDestroyed()) addSavedPdf(window, filePath, url, data.length)
  } finally {
    busyPages.delete(page)
  }
}
