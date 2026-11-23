// Déclare l'API exposée par le preload pour que TypeScript la connaisse dans le renderer.

import type { PlumeApi } from '../shared/ipc'

declare global {
  interface Window {
    plume: PlumeApi
  }
}
