// Compile le module natif qui vérifie l'identité avant de montrer un mot de
// passe (PLU-120), en native/user-verification/build/plume_user_verification.node :
// Windows Hello sous Windows (windows.cpp), présence d'un mot de passe de
// session sous macOS (macos.m). Le main le charge à la première utilisation
// (src/main/user-verification.ts). Compilation : scripts/native-module.mjs.
//
// Lancé par « npm install » (postinstall), « npm run build » et « npm run
// build:mac ». Sans les outils C++, « npm install » continue avec un
// avertissement : en développement, Plume montre alors les mots de passe sans
// rien demander. La construction de l'application passe --required et
// s'arrête : une version installée sans ce module refuserait de les montrer.

import { buildNativeModule } from './native-module.mjs'

buildNativeModule({
  folder: 'user-verification',
  name: 'plume_user_verification',
  label: "Vérification de l'identité",
  without: 'Plume marche, sans demander Windows Hello ni Touch ID.',
  libraries: ['runtimeobject.lib'],
  frameworks: ['Foundation', 'LocalAuthentication']
})
