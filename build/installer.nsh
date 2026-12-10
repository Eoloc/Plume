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
