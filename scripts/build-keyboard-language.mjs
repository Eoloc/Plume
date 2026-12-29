// Compile le module natif qui donne la langue du clavier actif (PLU-144), en
// native/keyboard-language/build/plume_keyboard_language.node : le correcteur de
// Plume la suit (src/main/spelling.ts). Sous macOS, il règle aussi la langue du
// correcteur, qu'Electron ne permet pas de choisir. Compilation :
// scripts/native-module.mjs.
//
// Lancé par « npm install » (postinstall), « npm run build » et « npm run
// build:mac ». Sans les outils C++, « npm install » continue avec un
// avertissement ; la construction de l'application passe --required et s'arrête.

import { buildNativeModule } from './native-module.mjs'

buildNativeModule({
  folder: 'keyboard-language',
  name: 'plume_keyboard_language',
  label: 'Langue du clavier',
  without: 'Plume marche, le correcteur garde la langue du système.',
  libraries: ['user32.lib'],
  frameworks: ['AppKit', 'Carbon']
})
