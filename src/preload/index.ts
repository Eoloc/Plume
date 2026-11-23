// Preload : seul pont entre le renderer (l'interface) et le main.
// Il s'exécute isolé (contextIsolation) et sandboxé, et n'exposera via
// contextBridge que le strict nécessaire. Rien n'est exposé pour l'instant.

export {}
