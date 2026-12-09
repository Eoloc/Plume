// Tests de ce qui protège des messages piégés (src/shared/mail-safety.ts,
// PLU-66), lancés par npm test. Les en-têtes reprennent ceux qu'écrit
// vraiment Gmail à la réception.

import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  emailDomain,
  fileExtension,
  hasRiskyEntry,
  isRiskyFilename,
  isUnverifiedByMicrosoft,
  isUnverifiedSender,
  isZipAttachment,
  misleadingLink,
  misleadingName,
  parseAuthenticationResults,
  visibleFilename,
  zipEntryNames
} from '../../shared/mail-safety.ts'

describe('pièces jointes à risque', () => {
  test('les programmes, scripts, raccourcis et pages web sont à risque', () => {
    for (const name of [
      'setup.exe',
      'facture.html',
      'facture.htm',
      'logo.svg',
      'script.js',
      'macro.vbs',
      'job.wsf',
      'appli.hta',
      'raccourci.lnk',
      'disque.iso',
      'disque.img',
      'disque.vhd',
      'installer.msi',
      'lancer.bat',
      'lancer.cmd',
      'script.ps1',
      'ecran.scr',
      'appli.jar'
    ]) {
      assert.equal(isRiskyFilename(name), true, name)
    }
  })

  test('les documents Office à macros sont à risque, pas les autres', () => {
    assert.equal(isRiskyFilename('budget.xlsm'), true)
    assert.equal(isRiskyFilename('lettre.docm'), true)
    assert.equal(isRiskyFilename('slides.pptm'), true)
    assert.equal(isRiskyFilename('budget.xlsx'), false)
    assert.equal(isRiskyFilename('lettre.docx'), false)
    assert.equal(isRiskyFilename('facture.pdf'), false)
    assert.equal(isRiskyFilename('photo.JPG'), false)
  })

  test('une double extension trompeuse est reconnue comme exécutable', () => {
    assert.equal(fileExtension('facture.pdf.exe'), 'exe')
    assert.equal(isRiskyFilename('facture.pdf.exe'), true)
    // Points et espaces de la fin : Windows les ignore.
    assert.equal(isRiskyFilename('facture.pdf.exe. . '), true)
    // Majuscules.
    assert.equal(isRiskyFilename('FACTURE.PDF.EXE'), true)
  })

  test("un caractère d'inversion du texte ne cache pas l'extension", () => {
    // S'affiche « factureexe.pdf ».
    const name = 'facture‮fdp.exe'
    assert.equal(isRiskyFilename(name), true)
    assert.equal(visibleFilename(name), 'facturefdp.exe')
  })

  test('sans extension, ou un fichier caché', () => {
    assert.equal(fileExtension('README'), '')
    assert.equal(fileExtension('.bashrc'), 'bashrc')
    assert.equal(isRiskyFilename('README'), false)
  })

  test('archive zip : par son extension ou son type', () => {
    assert.equal(isZipAttachment('photos.zip', 'application/octet-stream'), true)
    assert.equal(isZipAttachment('photos', 'application/zip'), true)
    assert.equal(isZipAttachment('photos', 'application/x-zip-compressed'), true)
    assert.equal(isZipAttachment('photos.7z', 'application/x-7z-compressed'), false)
  })
})

// Archive zip minimale : un en-tête par fichier dans le répertoire central,
// puis la fin du répertoire (les données des fichiers ne sont pas lues).
function zip(names: readonly string[]): Uint8Array {
  const encoder = new TextEncoder()
  const prefix = new Uint8Array(10)
  const entries = names.map((name) => {
    const bytes = encoder.encode(name)
    const entry = new Uint8Array(46 + bytes.length)
    const view = new DataView(entry.buffer)
    view.setUint32(0, 0x02014b50, true)
    view.setUint16(28, bytes.length, true)
    entry.set(bytes, 46)
    return entry
  })
  const directorySize = entries.reduce((sum, entry) => sum + entry.length, 0)
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(8, names.length, true)
  endView.setUint16(10, names.length, true)
  endView.setUint32(12, directorySize, true)
  endView.setUint32(16, prefix.length, true)
  const result = new Uint8Array(prefix.length + directorySize + end.length)
  result.set(prefix, 0)
  let offset = prefix.length
  for (const entry of entries) {
    result.set(entry, offset)
    offset += entry.length
  }
  result.set(end, offset)
  return result
}

describe('archives zip', () => {
  test('liste les fichiers du répertoire central', () => {
    assert.deepEqual(zipEntryNames(zip(['a.txt', 'dossier/b.pdf'])), ['a.txt', 'dossier/b.pdf'])
  })

  test("un fichier qui n'est pas un zip donne null", () => {
    assert.equal(zipEntryNames(new TextEncoder().encode('pas une archive')), null)
  })

  test('une archive qui contient un programme est à risque', () => {
    const names = zipEntryNames(zip(['facture.pdf', 'dossier/facture.pdf.exe'])) ?? []
    assert.equal(hasRiskyEntry(names), true)
    assert.equal(hasRiskyEntry(['photos/a.jpg', 'photos/b.png']), false)
  })
})

describe('expéditeur non vérifié (Authentication-Results)', () => {
  const pass =
    'mx.google.com;\r\n       dkim=pass header.i=@exemple.fr header.s=s1 header.b=AbCd;\r\n' +
    '       spf=pass (google.com: domain of jean@exemple.fr designates 203.0.113.5 as ' +
    'permitted sender) smtp.mailfrom=jean@exemple.fr;\r\n' +
    '       dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=exemple.fr'

  test('lit le serveur et le verdict de chaque méthode, sans les commentaires', () => {
    assert.deepEqual(parseAuthenticationResults(pass), {
      server: 'mx.google.com',
      spf: 'pass',
      dkim: 'pass',
      dmarc: 'pass'
    })
  })

  test('un message authentifié est vérifié', () => {
    assert.equal(isUnverifiedSender([pass]), false)
  })

  test('DMARC en échec : non vérifié', () => {
    const header =
      'mx.google.com; dkim=pass header.i=@autre.fr; spf=pass smtp.mailfrom=x@autre.fr; ' +
      'dmarc=fail (p=REJECT sp=REJECT dis=QUARANTINE) header.from=gmail.com'
    assert.equal(isUnverifiedSender([header]), true)
  })

  test('ni SPF ni DKIM valides : non vérifié', () => {
    const header =
      'mx.google.com; spf=softfail (google.com: domain of transitioning x@exemple.fr does ' +
      'not designate 198.51.100.7 as permitted sender) smtp.mailfrom=x@exemple.fr'
    assert.equal(isUnverifiedSender([header]), true)
    assert.equal(isUnverifiedSender(['mx.google.com; spf=fail; dkim=none']), true)
  })

  test('SPF ou DKIM valide suffit (sans DMARC en échec)', () => {
    assert.equal(isUnverifiedSender(['mx.google.com; spf=fail; dkim=pass']), false)
    assert.equal(isUnverifiedSender(['mx.google.com; spf=pass; dkim=none']), false)
  })

  test('une signature DKIM valide parmi plusieurs suffit', () => {
    const header = 'mx.google.com; dkim=pass header.i=@exemple.fr; dkim=fail header.i=@x.fr'
    assert.equal(parseAuthenticationResults(header)?.dkim, 'pass')
    assert.equal(parseAuthenticationResults('mx.google.com; dkim=fail; dkim=pass')?.dkim, 'pass')
  })

  test("seul le premier en-tête compte : un faux en-tête de l'expéditeur, plus bas, est ignoré", () => {
    const google =
      'mx.google.com; spf=fail smtp.mailfrom=x@pirate.fr; dmarc=fail header.from=banque.fr'
    const forged = 'mx.google.com; spf=pass; dkim=pass; dmarc=pass'
    assert.equal(isUnverifiedSender([google, forged]), true)
  })

  test("un en-tête qui ne vient pas de Google n'est pas cru", () => {
    assert.equal(isUnverifiedSender(['mail.pirate.fr; spf=fail; dkim=fail; dmarc=fail']), false)
  })

  test('sans en-tête (message importé, envoyé par le compte) : rien à signaler', () => {
    assert.equal(isUnverifiedSender([]), false)
    assert.equal(isUnverifiedSender(['mx.google.com; arc=none']), false)
  })

  test('domaine de l’expéditeur', () => {
    assert.equal(emailDomain('jean@Exemple.fr'), 'exemple.fr')
    assert.equal(emailDomain('sans-arobase'), '')
  })
})

describe('nom affiché trompeur', () => {
  test('un nom qui est une autre adresse donne la vraie adresse', () => {
    assert.equal(misleadingName('support@paypal.com', 'x@autre.fr'), 'x@autre.fr')
    assert.equal(misleadingName('Service client (support@paypal.com)', 'X@Autre.fr'), 'x@autre.fr')
  })

  test('un nom ordinaire, ou la même adresse, ne donne rien', () => {
    assert.equal(misleadingName('Jean Dupont', 'jean@exemple.fr'), null)
    assert.equal(misleadingName('jean@exemple.fr', 'jean@exemple.fr'), null)
    assert.equal(misleadingName('Jean@Exemple.fr', 'jean@exemple.fr'), null)
  })
})

describe('lien trompeur', () => {
  test("un texte qui affiche l'adresse d'un autre site donne le vrai site", () => {
    assert.equal(
      misleadingLink('https://www.banque.fr', 'https://autre-site.fr/login'),
      'autre-site.fr'
    )
    assert.equal(misleadingLink('www.banque.fr', 'http://www.pirate.com/'), 'pirate.com')
    assert.equal(
      misleadingLink('banque.fr/compte', 'https://banque.fr.pirate.com/'),
      'banque.fr.pirate.com'
    )
  })

  test('le même site, ou un de ses sous-domaines, ne donne rien', () => {
    assert.equal(misleadingLink('https://www.banque.fr', 'https://banque.fr/accueil'), null)
    assert.equal(misleadingLink('banque.fr', 'https://secure.banque.fr/compte'), null)
    assert.equal(misleadingLink('https://secure.banque.fr', 'https://www.banque.fr/'), null)
  })

  test("un texte qui n'est pas une adresse ne donne rien", () => {
    assert.equal(misleadingLink('Voir mon compte', 'https://autre-site.fr/'), null)
    assert.equal(misleadingLink('Cliquez sur www.banque.fr ici', 'https://autre-site.fr/'), null)
  })

  test('un lien qui ne mène pas sur le web ne donne rien', () => {
    assert.equal(misleadingLink('https://www.banque.fr', 'mailto:jean@banque.fr'), null)
  })
})

describe('expéditeur vérifié par Microsoft (Outlook, PLU-49)', () => {
  test('un message authentifié est vérifié', () => {
    const header =
      'spf=pass (sender IP is 203.0.113.5) smtp.mailfrom=exemple.fr; dkim=pass (signature ' +
      'was verified) header.d=exemple.fr;dmarc=pass action=none header.from=exemple.fr;' +
      'compauth=pass reason=100'
    assert.equal(isUnverifiedByMicrosoft([header]), false)
  })

  test('DMARC en échec : non vérifié', () => {
    const header =
      'spf=fail (sender IP is 203.0.113.5) smtp.mailfrom=paypal.com; dkim=none (message not ' +
      'signed) header.d=none;dmarc=fail action=quarantine header.from=paypal.com;' +
      'compauth=fail reason=000'
    assert.equal(isUnverifiedByMicrosoft([header]), true)
  })

  test('un en-tête d’un autre format est ignoré', () => {
    assert.equal(isUnverifiedByMicrosoft(['mx.exemple.fr; dmarc=fail']), false)
    assert.equal(isUnverifiedByMicrosoft([]), false)
  })
})
