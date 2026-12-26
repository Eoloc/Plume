// Déclare l'API exposée par le preload pour que TypeScript la connaisse dans le renderer.

import type { PlumeApi } from '../shared/ipc'
import type { MailApi } from '../shared/mail'
import type { NotesApi } from '../shared/notes'
import type { TasksApi } from '../shared/tasks'

declare global {
  interface Window {
    plume: PlumeApi
    // Seulement dans la page de Plume Mail (src/preload/mail.ts), qui n'a
    // pas window.plume ; les interfaces n'ont pas window.plumeMail.
    plumeMail: MailApi
    // De même pour Notes (src/preload/notes.ts).
    plumeNotes: NotesApi
    // Et pour Tâches (src/preload/tasks.ts).
    plumeTasks: TasksApi
  }
}
