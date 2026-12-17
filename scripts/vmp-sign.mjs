// Signature VMP (Verified Media Path) de Plume, PLU-94 : crochets
// d'electron-builder (afterPack et afterSign, electron-builder.yml).
//
// Netflix, Disney+ et Prime Video ne donnent la clé d'une vidéo qu'à un
// navigateur dont la signature VMP prouve qu'il n'a pas été modifié pour
// copier les vidéos. L'Electron de castlabs (ECS) n'est signé que pour le
// développement : chaque version de Plume est signée pour la production par
// EVS, le service gratuit de castlabs (client Python castlabs-evs, compte
// d'Alexandre ; voir « Vidéos protégées » dans le README).
//
// La signature porte sur l'exécutable tel qu'il sera livré : elle se fait
// après tout ce qui le modifie (nom, icône, fuses, intégrité de app.asar).
// - Windows : après la signature de code (Plume n'a pas encore de certificat,
//   mais electron-builder modifie quand même l'exécutable à cette étape :
//   icône, version). C'est le crochet afterSign, appelé ensuite dans tous les
//   cas ; la signature Plume.exe.sig rejoint Plume.exe dans l'installeur.
// - macOS : avant la signature de code (ad hoc), et sur l'application
//   universelle, une fois les deux architectures fusionnées. La signature de
//   développement d'ECS est d'abord retirée de chaque architecture (afterPack
//   de x64 et d'arm64) : @electron/universal ne saurait pas les fusionner.
//   Puis, sur l'application fusionnée (afterPack universel), electron-builder
//   n'a pas encore posé les fuses : ce crochet les pose lui-même (mêmes
//   réglages, electron-builder les réécrit ensuite à l'identique, sans rien
//   changer au fichier), puis signe.
//
// EVS ne signe que les exécutables d'ECS non modifiés, à part un jeu de fuses
// fixe : exactement ceux d'electron-builder.yml (FAQ de castlabs, « Can I use
// @electron/fuses with the free version of ECS and EVS? »).
//
// Sans compte EVS (npm run build sur un PC de développement), la signature
// est sautée avec un avertissement : Plume fonctionne, seules ces plateformes
// refusent leurs vidéos. Dans la publication (release.yml, mac.yml),
// PLUME_VMP_OBLIGATOIRE=1 : une signature manquante ou invalide arrête la
// construction, et la release reste en brouillon.
//
// Variables d'environnement : EVS_ACCOUNT_NAME et EVS_PASSWD (secrets GitHub,
// lus directement par le client EVS) ; EVS_PYTHON pour un autre interpréteur
// Python que python (Windows) ou python3 (macOS).

import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { Arch } from 'electron-builder'

const python = process.env.EVS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const isRequired = process.env.PLUME_VMP_OBLIGATOIRE === '1'

// Signature VMP de développement d'ECS, dans Plume.app.
function frameworkSignature(appOutDir, productFilename) {
  return join(
    appOutDir,
    `${productFilename}.app`,
    'Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/Electron Framework.sig'
  )
}

// Client EVS, sans jamais poser de question (identifiants manquants ou jeton
// expiré : erreur), son journal à la suite de celui d'electron-builder.
function evs(...args) {
  return spawnSync(python, ['-m', 'castlabs_evs.vmp', '--no-ask', ...args], {
    stdio: 'inherit'
  })
}

function skip(reason) {
  if (isRequired) {
    throw new Error(
      `Signature VMP impossible : ${reason}. Voir « Vidéos protégées » dans le README.`
    )
  }
  console.warn(
    [
      '',
      `  ⚠ Signature VMP sautée : ${reason}.`,
      '    Plume fonctionne, mais Netflix, Disney+ et Prime Video refuseront ses vidéos.',
      '    Pour signer : « Vidéos protégées » dans le README.',
      ''
    ].join('\n')
  )
}

// Signe (ou garde une signature encore valide) puis vérifie le dossier qui
// contient Plume.exe ou Plume.app.
function vmpSign(appOutDir) {
  const client = spawnSync(python, ['-m', 'castlabs_evs.vmp', '--version'], { encoding: 'utf8' })
  if (client.error || client.status !== 0) {
    skip(`client EVS introuvable (${python} -m pip install --upgrade castlabs-evs)`)
    return
  }
  if (evs('sign-pkg', appOutDir).status !== 0) {
    skip(
      'EVS a refusé la signature (pas de compte, jeton expiré : ' +
        `${python} -m castlabs_evs.account reauth)`
    )
    return
  }
  if (evs('verify-pkg', appOutDir).status !== 0) {
    skip('la signature obtenue n’est pas valide')
    return
  }
  console.log(`  • Signature VMP valide : ${appOutDir}`)
}

export async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  const { appOutDir, arch, packager } = context
  if (arch !== Arch.universal) {
    rmSync(frameworkSignature(appOutDir, packager.appInfo.productFilename), { force: true })
    return
  }
  await packager.addElectronFuses(
    context,
    await packager.generateFuseConfig(packager.config.electronFuses)
  )
  vmpSign(appOutDir)
}

export async function afterSign(context) {
  if (context.electronPlatformName !== 'win32') return
  vmpSign(context.appOutDir)
}
