import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

// Configuration de build : un bloc par process Electron.
// Le main et le preload sont compilés pour Node, le renderer pour le navigateur.
export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/main/index.ts')
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/preload/index.ts')
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      rollupOptions: {
        // Deux pages : l'interface de la fenêtre et la palette de commandes.
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          palette: resolve(__dirname, 'src/renderer/palette.html')
        }
      }
    }
  }
})
