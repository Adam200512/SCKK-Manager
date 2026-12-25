# Az SCKK Manager telepítőjének egyedi felülete.
# A képek az art mappában vannak, forrásuk: design/art.html (újragenerálás: npx electron installer/design/render.cjs)

!include LogicLib.nsh
!include nsDialogs.nsh

!define SCKK_DIR "${PROJECT_DIR}\installer"

!ifdef BUILD_UNINSTALLER
  !define UN "un."
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.SckkGuiInit
!else
  !define UN ""
  !define MUI_CUSTOMFUNCTION_GUIINIT SckkGuiInit
!endif

!macro customHeader
  ManifestDPIAware true
  AutoCloseWindow true
!macroend

# A felhasználó saját fiókjába telepít; a gépszintű régi telepítést a helyén frissíti.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${if} $hasPerMachineInstallation == "1"
    ${andIf} $hasPerUserInstallation == "0"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endIf}
  !else
    ${if} $hasPerMachineInstallation == "1"
    ${andIf} $hasPerUserInstallation == "1"
    ${andIfNot} ${isForAllUsers}
    ${andIfNot} ${isForCurrentUser}
      MessageBox MB_YESNO|MB_ICONQUESTION "Az app két helyen is telepítve van ezen a gépen.$\r$\n$\r$\nIgen: csak a saját fiókodból távolítjuk el.$\r$\nNem: a minden felhasználónak telepített példányt távolítjuk el." IDYES sckkCurrentUser
      StrCpy $isForceMachineInstall "1"
      Goto sckkModeDone
      sckkCurrentUser:
      StrCpy $isForceCurrentInstall "1"
      sckkModeDone:
    ${endIf}
  !endif
!macroend

!macro customWelcomePage
  !include "${SCKK_DIR}\ui.nsh"
!macroend

!macro customPageAfterChangeDir
  Page custom SckkStartPage SckkStartLeave
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW SckkProgressShow
!macroend

!macro customFinishPage
  Page custom SckkDonePage SckkDoneLeave
!macroend

!macro customUnWelcomePage
  !include "${SCKK_DIR}\ui.nsh"
  UninstPage custom un.SckkStartPage
!macroend

!macro customUninstallPage
  UninstPage custom un.SckkDonePage un.SckkDoneLeave
!macroend

# Az electron-builder a parancsikonokhoz az .exe ikonját használná, ami az Electron alapikonja.
!macro customInstall
  ${if} ${isUpdated}
    ${if} ${FileExists} "$newDesktopLink"
      !insertmacro SckkShortcut "$newDesktopLink"
    ${endIf}
    ${if} ${FileExists} "$newStartMenuLink"
      !insertmacro SckkShortcut "$newStartMenuLink"
    ${endIf}
  ${else}
    !insertmacro SckkShortcut "$newStartMenuLink"
    ${if} $sckkDesktopShortcut == "1"
    ${andIfNot} ${isNoDesktopShortcut}
      !insertmacro SckkShortcut "$newDesktopLink"
    ${elseIf} ${FileExists} "$newDesktopLink"
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${endIf}
    StrCpy $launchLink "$newStartMenuLink"
  ${endIf}
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, p 0, p 0)'
!macroend

!macro SckkShortcut LINK
  CreateShortCut "${LINK}" "$appExe" "" "$INSTDIR\uninstallerIcon.ico" 0 "" "" "${APP_DESCRIPTION}"
  ClearErrors
  WinShell::SetLnkAUMI "${LINK}" "${APP_ID}"
!macroend
