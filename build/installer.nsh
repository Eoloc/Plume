; Ajouts de Plume à l'installeur NSIS d'electron-builder (electron-builder.yml,
; section nsis, include). PLU-75 : Plume s'inscrit parmi les navigateurs de
; Windows, pour apparaître dans Paramètres > Applications > Applications par
; défaut. Installeur par utilisateur : tout va dans HKCU, sans droits
; d'administrateur.
;
; Windows 10 et 11 ne laissent aucune application se déclarer navigateur par
; défaut toute seule : ces clés ne font que proposer Plume. L'utilisateur le
; choisit pour HTTP et HTTPS dans la page de Plume des Paramètres
; (ms-settings:defaultapps?registeredAppUser=Plume, src/main/default-browser.ts).
;
; Une mise à jour lance d'abord la désinstallation de l'ancienne version, puis
; l'installation de la nouvelle : les mêmes clés sont réécrites, sans doublon.

!define PLUME_CLIENT_KEY "Software\Clients\StartMenuInternet\Plume"
!define PLUME_URL_CLASS_KEY "Software\Classes\PlumeURL"
!define PLUME_DESCRIPTION "Navigateur web personnel, minimaliste et orienté design"

; Plume ne doit jamais disparaître (PLU-139). L'installeur supprime l'ancienne
; version avant de copier la nouvelle : coupé entre les deux (PC éteint, courant
; coupé), il ne laisse aucun Plume. Juste avant de la supprimer, il s'inscrit
; donc dans RunOnce : Windows le relance à l'ouverture de session suivante, et il
; reprend l'installation depuis le début, sans rien afficher. L'entrée est
; retirée une fois la nouvelle version entière sur le disque.
;
; - « ! » devant le nom : Windows n'efface l'entrée qu'après la commande, et non
;   avant ; une reprise coupée à son tour reprend encore.
; - Pas de --force-run : Plume ne s'ouvre pas tout seul avec la session.
; - L'installeur reste où il est : electron-updater ne vide son dossier
;   (%LOCALAPPDATA%\plume-updater\pending) qu'au téléchargement suivant.
!define PLUME_RUN_ONCE_KEY "Software\Microsoft\Windows\CurrentVersion\RunOnce"
!define PLUME_RUN_ONCE_NAME "!PlumeInstallation"

; Ce que le modèle d'electron-builder n'inclut que sans customCheckAppRunning.
!include "getProcessInfo.nsh"
Var pid

; Windows garde le registre et les fichiers en mémoire quelques secondes avant
; de les écrire : une coupure de courant les perdrait.
!macro plumeFlushRegistry
  ; 0x80000001 : HKEY_CURRENT_USER.
  System::Call 'advapi32::RegFlushKey(p 0x80000001)'
!macroend

!ifndef BUILD_UNINSTALLER
  !include "LogicLib.nsh"
  !include "FileFunc.nsh"

  ; Appelée par Locate pour chaque fichier ($R9 : son chemin).
  Function plumeFlushFile
    ; GENERIC_WRITE, lecture et écriture partagées, OPEN_EXISTING.
    System::Call 'kernel32::CreateFileW(w R9, i 0x40000000, i 3, p 0, i 3, i 0, p 0) p .R0'
    ${if} $R0 != -1
      System::Call 'kernel32::FlushFileBuffers(p R0)'
      System::Call 'kernel32::CloseHandle(p R0)'
    ${endIf}
    Push ""
  FunctionEnd
!endif

; Étape qui ferme Plume, juste avant la suppression de l'ancienne version. Pas
; customInit, exécuté plus tôt : une installation arrêtée avant d'avoir touché à
; Plume n'a rien à reprendre, et fermerait Plume en pleine utilisation à
; l'ouverture de session suivante. Le désinstalleur passe aussi par ici.
!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    WriteRegStr HKCU "${PLUME_RUN_ONCE_KEY}" "${PLUME_RUN_ONCE_NAME}" '"$EXEPATH" --updated /S'
    !insertmacro plumeFlushRegistry
  !endif
!macroend

; Suite de la suppression de l'ancienne version. En échec (fichier retenu par un
; autre programme), le désinstalleur a tout remis en place : Plume est entier, il
; n'y a rien à reprendre, et il se rouvre dans la version actuelle.
!macro customUnInstallCheck
  ; Désinstalleur introuvable (reprise d'une installation coupée) : la nouvelle
  ; version se copie par-dessus ce qui reste.
  ${ifNot} ${errors}
  ${andIf} $R0 != 0
    DeleteRegValue HKCU "${PLUME_RUN_ONCE_KEY}" "${PLUME_RUN_ONCE_NAME}"
    ${if} ${isForceRun}
    ${andIf} ${FileExists} "$appExe"
      HideWindow
      ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" ""
    ${else}
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    ${endIf}
    SetErrorLevel 2
    Quit
  ${endIf}
!macroend

!macro customInstall
  ; Chemin de Plume.exe. Défini ici, et non en tête : ce fichier est lu avant
  ; les définitions d'electron-builder (APP_EXECUTABLE_FILENAME), la macro
  ; seulement à l'installation.
  !define PLUME_EXE "$INSTDIR\${APP_EXECUTABLE_FILENAME}"

  ; Plume parmi les navigateurs (StartMenuInternet), et ce qu'il sait ouvrir.
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}" "" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\DefaultIcon" "" "${PLUME_EXE},0"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\shell\open\command" "" '"${PLUME_EXE}"'
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\Capabilities" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\Capabilities" "ApplicationDescription" "${PLUME_DESCRIPTION}"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\Capabilities" "ApplicationIcon" "${PLUME_EXE},0"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\Capabilities\StartMenu" "StartMenuInternet" "Plume"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\Capabilities\URLAssociations" "http" "PlumeURL"
  WriteRegStr HKCU "${PLUME_CLIENT_KEY}\Capabilities\URLAssociations" "https" "PlumeURL"
  WriteRegStr HKCU "Software\RegisteredApplications" "Plume" "${PLUME_CLIENT_KEY}\Capabilities"

  ; Classe des liens ouverts par Plume. Le « -- » avant l'adresse : tout ce
  ; qui suit est un argument, jamais une option de Chromium ou d'Electron
  ; (src/shared/launch-urls.ts n'accepte ensuite que http et https).
  ; ApplicationName est le nom que Windows donne pour le navigateur choisi
  ; (app.getApplicationNameForProtocol) : il doit rester « Plume ».
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}" "" "Lien web Plume"
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}" "URL Protocol" ""
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}\Application" "ApplicationName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}\Application" "ApplicationDescription" "${PLUME_DESCRIPTION}"
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}\Application" "ApplicationIcon" "${PLUME_EXE},0"
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}\Application" "AppUserModelId" "${APP_ID}"
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}\DefaultIcon" "" "${PLUME_EXE},0"
  WriteRegStr HKCU "${PLUME_URL_CLASS_KEY}\shell\open\command" "" '"${PLUME_EXE}" -- "%1"'

  ; Prévient Windows (et l'Explorateur) que les associations ont changé.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  !undef PLUME_EXE

  ; Tout est en place : plus rien à reprendre (PLU-139). D'abord les fichiers,
  ; puis l'entrée de reprise.
  ${Locate} "$INSTDIR" "/L=F" "plumeFlushFile"
  DeleteRegValue HKCU "${PLUME_RUN_ONCE_KEY}" "${PLUME_RUN_ONCE_NAME}"
  !insertmacro plumeFlushRegistry
!macroend

!macro customUnInstall
  ; Pendant une mise à jour, la nouvelle version réécrit aussitôt ces clés :
  ; on les garde, pour que Windows ne retire pas Plume du navigateur par
  ; défaut entre les deux.
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "${PLUME_CLIENT_KEY}"
    DeleteRegValue HKCU "Software\RegisteredApplications" "Plume"
    DeleteRegKey HKCU "${PLUME_URL_CLASS_KEY}"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${endIf}
!macroend
