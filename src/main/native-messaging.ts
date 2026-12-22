// Liaison d'une extension avec son application de bureau (PLU-121) :
// chrome.runtime.connectNative (conversation) et sendNativeMessage (une
// question, une réponse), par exemple entre un gestionnaire de mots de passe
// et son application.
//
// electron-chrome-extensions 4.10.0 fournit ces fonctions, mais ne trouve pas
// le programme sur un Windows qui n'est pas en anglais, tronque les messages
// avec accents et échoue sur les messages découpés ou collés. Plume remplace
// donc ses trois réponses dans le process principal ; le côté page (l'objet
// chrome.runtime que voit l'extension) reste celui de la bibliothèque, avec
// ses canaux :
//   crx-native-msg-<connexion>             messages, dans les deux sens
//   crx-native-msg-<connexion>-disconnect  fin de la conversation
// À revérifier à chaque mise à jour de la bibliothèque.
//
// Le programme lui-même est dans src/main/native-host.ts. Les échecs vont dans
// extensions.log, sans le contenu des messages.

import { app } from 'electron'
import { logNativeFailure } from './extension-log'
import {
  findHost,
  launchHost,
  openHost,
  type HostHandlers,
  type NativeHost,
  type NativeHostError
} from './native-host'

// Page de l'extension (popup, options…) ou son service worker.
type Sender = Electron.WebContents | Electron.ServiceWorkerMain

interface ExtensionCall {
  type: 'frame' | 'service-worker'
  sender: Sender
  extension: Electron.Extension
}

// Routeur interne de la bibliothèque : il vérifie l'extension et son
// autorisation nativeMessaging avant d'appeler Plume.
export interface NativeRouter {
  apiHandler: () => (
    name: string,
    callback: (call: ExtensionCall, ...args: unknown[]) => unknown,
    options: { permission: 'nativeMessaging' }
  ) => void
}

interface Connection {
  extensionId: string
  sender: Sender
  // Termine la conversation ; notify prévient l'extension.
  end: (notify: boolean) => void
}

const isConnectionId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\da-f-]{36}$/i.test(value)

const isWorker = (sender: Sender): sender is Electron.ServiceWorkerMain => 'versionId' in sender

// À appeler une fois par session, après la création de la bibliothèque.
// profile : nom du profil dans le journal.
export function handleNativeMessaging(
  router: NativeRouter,
  webSession: Electron.Session,
  profile: string
): void {
  const connections = new Map<string, Connection>()

  function open(call: ExtensionCall, name: unknown, handlers: HostHandlers): NativeHost {
    const { id, name: extensionName } = call.extension
    const origin = `chrome-extension://${id}/`
    return openHost(
      async () => launchHost(await findHost(name, origin, app.getPath('userData')), origin),
      {
        onMessage: handlers.onMessage,
        onFailure: (error) => {
          const host = typeof name === 'string' ? name.slice(0, 100) : '-'
          logNativeFailure(profile, { id, name: extensionName }, host, error)
          handlers.onFailure(error)
        }
      }
    )
  }

  function connect(call: ExtensionCall, connectionId: unknown, name: unknown): void {
    if (!isConnectionId(connectionId) || connections.has(connectionId)) return
    const { sender, extension } = call
    const channel = `crx-native-msg-${connectionId}`

    // La page ou le service worker a pu disparaître entre-temps.
    const send = (target: string, ...args: unknown[]): void => {
      try {
        if (!sender.isDestroyed()) sender.send(target, ...args)
      } catch {
        connections.get(connectionId)?.end(false)
      }
    }
    const host = open(call, name, {
      onMessage: (message) => {
        send(channel, message)
      },
      onFailure: () => {
        connections.get(connectionId)?.end(true)
      }
    })
    const receive = (_event: unknown, message: unknown): void => {
      host.send(message)
    }
    const onDestroyed = (): void => {
      connections.get(connectionId)?.end(false)
    }
    // Comme dans Chrome, une conversation ouverte garde le service worker en
    // vie : il s'arrêterait sinon après 30 secondes sans activité.
    const task = isWorker(sender) ? sender.startTask() : null

    connections.set(connectionId, {
      extensionId: extension.id,
      sender,
      end: (notify) => {
        connections.delete(connectionId)
        host.close()
        if (!sender.isDestroyed()) {
          sender.ipc.off(channel, receive)
          if (!isWorker(sender)) sender.off('destroyed', onDestroyed)
          task?.end()
        }
        if (notify) send(`${channel}-disconnect`)
      }
    })
    sender.ipc.on(channel, receive)
    if (!isWorker(sender)) sender.once('destroyed', onDestroyed)
  }

  // Une question, une réponse, puis le programme s'arrête. En cas d'échec, la
  // bibliothèque écrit l'erreur dans la console de l'extension, qui reçoit
  // undefined.
  function ask(call: ExtensionCall, name: unknown, message: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const host = open(call, name, {
        onMessage: (answer) => {
          host.close()
          resolve(answer)
        },
        onFailure: (error: NativeHostError) => {
          reject(new Error(`Application de bureau : ${error.failure}`))
        }
      })
      host.send(message)
    })
  }

  const handle = router.apiHandler()
  const options = { permission: 'nativeMessaging' } as const
  handle('runtime.connectNative', connect, options)
  handle(
    'runtime.disconnectNative',
    (call, connectionId) => {
      const connection = connections.get(String(connectionId))
      if (connection?.extensionId === call.extension.id) connection.end(false)
    },
    options
  )
  handle('runtime.sendNativeMessage', ask, options)

  // Extension désactivée ou supprimée, service worker arrêté : leurs
  // programmes s'arrêtent aussi.
  const endWhere = (matches: (connection: Connection) => boolean): void => {
    for (const connection of [...connections.values()]) {
      if (matches(connection)) connection.end(false)
    }
  }
  webSession.extensions.on('extension-unloaded', (_event, extension) => {
    endWhere(({ extensionId }) => extensionId === extension.id)
  })
  webSession.serviceWorkers.on('running-status-changed', ({ runningStatus, versionId }) => {
    if (runningStatus !== 'stopped') return
    endWhere(({ sender }) => isWorker(sender) && sender.versionId === versionId)
  })
}
