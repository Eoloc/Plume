// Fichiers son importés par l'interface (src/renderer/sounds/) : Vite les
// copie avec l'application et l'import donne leur adresse.

declare module '*.wav' {
  const url: string
  export default url
}
