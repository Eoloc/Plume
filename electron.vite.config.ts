import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

// Configuration de build : un bloc par process Electron.
// Le main et le preload sont compilés pour Node, le renderer pour le navigateur.
export default defineConfig({
  main: {
    build: {
      rolldownOptions: {
        input: resolve(__dirname, 'src/main/index.ts')
      }
    }
  },
  // Huit preloads : celui des interfaces de Plume, celui des pages web
  // (gestionnaire de mots de passe), celui des pages de connexion Google
  // (objet window.chrome), celui du bloqueur de publicités (scriptlets),
  // celui du mini-lecteur (ce que jouent les pages), celui de Plume Mail
  // (plume://mail), celui de Notes (plume://notes) et celui de Tâches
  // (plume://tasks).
  // Sandboxés, ils ne peuvent charger aucun autre fichier : chacun est
  // compilé d'un seul tenant, sans partie commune.
  preload: {
    build: {
      isolatedEntries: true,
      rolldownOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          web: resolve(__dirname, 'src/preload/web.ts'),
          'chrome-page': resolve(__dirname, 'src/preload/chrome-page.ts'),
          'adblock-page': resolve(__dirname, 'src/preload/adblock-page.ts'),
          'media-page': resolve(__dirname, 'src/preload/media-page.ts'),
          mail: resolve(__dirname, 'src/preload/mail.ts'),
          notes: resolve(__dirname, 'src/preload/notes.ts'),
          tasks: resolve(__dirname, 'src/preload/tasks.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      // Icônes SVG (src/renderer/icons, PLU-99) : toujours des fichiers, jamais
      // des adresses data:, que la politique de sécurité des pages refuse.
      assetsInlineLimit: (filePath) => (filePath.endsWith('.svg') ? false : undefined),
      rolldownOptions: {
        // Vingt-quatre pages : le cadre de la fenêtre, la barre, la palette de
        // commandes, la recherche dans la page, la bulle du zoom, celle des applications,
        // la note rapide et son coin de papier, les demandes d'autorisation,
        // la liste des comptes d'un site, le voile de l'aperçu d'un lien, le
        // voile de dépôt d'un onglet glissé sur la page, la page d'erreur
        // posée sur une page qui ne s'affiche pas, la vignette d'un onglet glissé hors de Plume, les paramètres,
        // l'historique, les favoris, les téléchargements, le panneau du
        // bloqueur de publicités, le menu des extensions, le contenu d'un
        // dossier de la grille (barre horizontale), le cercle de couleurs et le ciel de l'accueil
        // du matin. Plus Plume Mail, Notes et Tâches,
        // servies par le protocole plume: (src/main/app-pages.ts).
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          bar: resolve(__dirname, 'src/renderer/bar.html'),
          palette: resolve(__dirname, 'src/renderer/palette.html'),
          find: resolve(__dirname, 'src/renderer/find.html'),
          'zoom-bubble': resolve(__dirname, 'src/renderer/zoom-bubble.html'),
          'apps-bubble': resolve(__dirname, 'src/renderer/apps-bubble.html'),
          'quick-note': resolve(__dirname, 'src/renderer/quick-note.html'),
          'quick-corner': resolve(__dirname, 'src/renderer/quick-corner.html'),
          permission: resolve(__dirname, 'src/renderer/permission.html'),
          autofill: resolve(__dirname, 'src/renderer/autofill.html'),
          preview: resolve(__dirname, 'src/renderer/preview.html'),
          'app-panel': resolve(__dirname, 'src/renderer/app-panel.html'),
          'page-motion': resolve(__dirname, 'src/renderer/page-motion.html'),
          'page-drop': resolve(__dirname, 'src/renderer/page-drop.html'),
          'tab-ghost': resolve(__dirname, 'src/renderer/tab-ghost.html'),
          'day-opening': resolve(__dirname, 'src/renderer/day-opening.html'),
          error: resolve(__dirname, 'src/renderer/error.html'),
          settings: resolve(__dirname, 'src/renderer/settings.html'),
          history: resolve(__dirname, 'src/renderer/history.html'),
          bookmarks: resolve(__dirname, 'src/renderer/bookmarks.html'),
          downloads: resolve(__dirname, 'src/renderer/downloads.html'),
          adblock: resolve(__dirname, 'src/renderer/adblock.html'),
          extensions: resolve(__dirname, 'src/renderer/extensions.html'),
          folder: resolve(__dirname, 'src/renderer/folder.html'),
          'color-wheel': resolve(__dirname, 'src/renderer/color-wheel.html'),
          mail: resolve(__dirname, 'src/renderer/mail.html'),
          notes: resolve(__dirname, 'src/renderer/notes.html'),
          tasks: resolve(__dirname, 'src/renderer/tasks.html')
        }
      }
    }
  }
})
