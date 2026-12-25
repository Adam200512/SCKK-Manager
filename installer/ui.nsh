# A telepítő és az eltávolító közös ablaka és oldalai (a színek a tailwind.config.js palettájából).
!define COLOR_GROUND 1b1d1e
!define COLOR_INK    151617
!define COLOR_FG     f3f3f1
!define COLOR_MUTED  9ba1a4
!define COLOR_BAD    ff8078

Var sckkScale
Var sckkDialog
Var sckkFont
Var sckkHot
Var sckkControl
Var sckkX
Var sckkY
Var sckkW
Var sckkH
!ifndef BUILD_UNINSTALLER
  Var sckkDesktopShortcut
  Var sckkPathLabel
  Var sckkErrorLabel
!endif

# ── Segédmakrók ──────────────────────────────────────────────────────────────

!macro SckkRect X Y W H
  IntOp $sckkX ${X} * $sckkScale
  IntOp $sckkX $sckkX / 100
  IntOp $sckkY ${Y} * $sckkScale
  IntOp $sckkY $sckkY / 100
  IntOp $sckkW ${W} * $sckkScale
  IntOp $sckkW $sckkW / 100
  IntOp $sckkH ${H} * $sckkScale
  IntOp $sckkH $sckkH / 100
!macroend

!macro SckkSetImage HWND NAME
  System::Call 'user32::LoadImage(p 0, t "$PLUGINSDIR\${NAME}.bmp", i 0, i 0, i 0, i 0x10) p .r0'
  SendMessage ${HWND} 0x0172 0 $0 $0 # STM_SETIMAGE, a korábbi képet adja vissza
  ${if} $0 P<> 0
    System::Call 'gdi32::DeleteObject(p r0)'
  ${endIf}
!macroend

# Kép elhelyezése; a kattintást és az ablak húzását az SckkClick kezeli.
!macro SckkImage NAME X Y W H
  !insertmacro SckkRect ${X} ${Y} ${W} ${H}
  ${NSD_CreateBitmap} $sckkX $sckkY $sckkW $sckkH ""
  Pop $sckkControl
  !insertmacro SckkSetImage $sckkControl "${NAME}"
  ${NSD_OnClick} $sckkControl ${UN}SckkClick
!macroend

!macro SckkButton NAME X Y W H
  !insertmacro SckkImage "${NAME}" ${X} ${Y} ${W} ${H}
  nsDialogs::SetUserData $sckkControl "${NAME}"
!macroend

!macro SckkLabel TEXT COLOR BACKGROUND X Y W H
  !insertmacro SckkRect ${X} ${Y} ${W} ${H}
  ${NSD_CreateLabel} $sckkX $sckkY $sckkW $sckkH "${TEXT}"
  Pop $sckkControl
  SetCtlColors $sckkControl ${COLOR} ${BACKGROUND}
  SendMessage $sckkControl ${WM_SETFONT} $sckkFont 1
!macroend

# ── Ablak ────────────────────────────────────────────────────────────────────

Function ${UN}SckkGuiInit
  # A kijelző nagyításához legközelebbi, még kiférő képkészlet
  System::Call 'user32::GetDC(p 0) p .r1'
  System::Call 'gdi32::GetDeviceCaps(p r1, i 88) i .r0'
  System::Call 'user32::ReleaseDC(p 0, p r1)'

  InitPluginsDir
  SetOutPath $PLUGINSDIR
  ${if} $0 >= 192
    StrCpy $sckkScale 200
    File "${SCKK_DIR}\art\200\*.bmp"
  ${elseIf} $0 >= 144
    StrCpy $sckkScale 150
    File "${SCKK_DIR}\art\150\*.bmp"
  ${elseIf} $0 >= 120
    StrCpy $sckkScale 125
    File "${SCKK_DIR}\art\125\*.bmp"
  ${else}
    StrCpy $sckkScale 100
    File "${SCKK_DIR}\art\100\*.bmp"
  ${endIf}
  File "${SCKK_DIR}\Barlow-Regular.ttf"
  SetOutPath $TEMP

  System::Call 'gdi32::AddFontResourceEx(t "$PLUGINSDIR\Barlow-Regular.ttf", i 0x10, p 0)'
  IntOp $0 -14 * $sckkScale
  IntOp $0 $0 / 100
  System::Call 'gdi32::CreateFont(i r0, i 0, i 0, i 0, i 400, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, t "Barlow") p .s'
  Pop $sckkFont

  # Keret és rendszergombok nélküli ablak, a tálcán látható marad
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i 0x820A0000)'
  System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -20, i 0x00050000)'
  System::Call 'user32::GetClassLong(p $HWNDPARENT, i -26) i .r0'
  IntOp $0 $0 | 0x20000 # CS_DROPSHADOW
  System::Call 'user32::SetClassLong(p $HWNDPARENT, i -26, i r0)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)' # Windows 11: lekerekített sarok

  System::Call '*(i 0, i 0, i 0, i 0) p .r5'
  System::Call 'user32::SystemParametersInfo(i 0x30, i 0, p r5, i 0)'
  System::Call '*$5(i .r1, i .r2, i .r3, i .r4)'
  System::Free $5
  !insertmacro SckkRect 0 0 760 480
  IntOp $1 $1 + $3
  IntOp $1 $1 - $sckkW
  IntOp $1 $1 / 2
  IntOp $2 $2 + $4
  IntOp $2 $2 - $sckkH
  IntOp $2 $2 / 2
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r1, i r2, i $sckkW, i $sckkH, i 0x34)'
  SetCtlColors $HWNDPARENT "" ${COLOR_GROUND}

  # A gyári elemek eltűnnek. Az 1-es és 2-es gomb az ablakon kívül megmarad az Enter és az Esc miatt.
  StrCpy $1 0
  ${do}
    FindWindow $1 "" "" $HWNDPARENT $1
    ${if} $1 P= 0
      ${exitDo}
    ${endIf}
    ShowWindow $1 ${SW_HIDE}
    System::Call 'user32::SetWindowPos(p r1, p 0, i -400, i -400, i 1, i 1, i 0x14)'
  ${loop}
  GetDlgItem $1 $HWNDPARENT 1018 # ebbe a területbe kerülnek az oldalak
  System::Call 'user32::SetWindowPos(p r1, p 0, i 0, i 0, i $sckkW, i $sckkH, i 0x14)'
FunctionEnd

# ── Események ────────────────────────────────────────────────────────────────

Function ${UN}SckkHover
  System::Call '*(i 0, i 0) p .r1'
  System::Call 'user32::GetCursorPos(p r1)'
  System::Call '*$1(l .r2)'
  System::Free $1
  System::Call 'user32::WindowFromPoint(l r2) p .r1'
  ${if} $1 P= $sckkHot
    Return
  ${endIf}

  ${if} $sckkHot P<> 0
    nsDialogs::GetUserData $sckkHot
    Pop $2
    !insertmacro SckkSetImage $sckkHot "$2"
  ${endIf}

  StrCpy $sckkHot 0
  System::Call 'user32::GetParent(p r1) p .r2'
  ${if} $2 P= $sckkDialog
    nsDialogs::GetUserData $1
    Pop $2
    ${if} $2 != ""
      StrCpy $sckkHot $1
      !insertmacro SckkSetImage $1 "$2-h"
    ${endIf}
  ${endIf}
FunctionEnd

Function ${UN}SckkClick
  Pop $1
  nsDialogs::GetUserData $1
  Pop $2
  ${select} $2
    ${case} ""
      System::Call 'user32::ReleaseCapture()'
      SendMessage $HWNDPARENT 0x00A1 2 0 # WM_NCLBUTTONDOWN + HTCAPTION: ablak húzása
    ${case} "win-min"
      ShowWindow $HWNDPARENT ${SW_MINIMIZE}
    ${case4} "win-close" "btn-close" "btn-close-wide" "btn-cancel"
      System::Call 'user32::PostMessage(p $HWNDPARENT, i ${WM_CLOSE}, p 0, p 0)'
    !ifndef BUILD_UNINSTALLER
      ${case} "btn-browse"
        Call SckkBrowse
      ${case2} "check-on" "check-off"
        ${if} $sckkDesktopShortcut == "1"
          StrCpy $sckkDesktopShortcut "0"
          StrCpy $2 "check-off"
        ${else}
          StrCpy $sckkDesktopShortcut "1"
          StrCpy $2 "check-on"
        ${endIf}
        nsDialogs::SetUserData $1 $2
        !insertmacro SckkSetImage $1 "$2-h"
    !endif
    ${caseElse}
      System::Call 'user32::PostMessage(p $HWNDPARENT, i 0x408, p 1, p 0)' # tovább a következő oldalra
  ${endSelect}
FunctionEnd

# ── Oldalak ──────────────────────────────────────────────────────────────────

!macro SckkPageBegin TEXT
  nsDialogs::Create 1018
  Pop $sckkDialog
  SetCtlColors $sckkDialog "" ${COLOR_GROUND}
  StrCpy $sckkHot 0
  !insertmacro SckkImage "road" 0 0 300 480
  !insertmacro SckkButton "win-min" 672 0 44 40
  !insertmacro SckkButton "win-close" 716 0 44 40
  !insertmacro SckkLabel "${VERSION} verzió" ${COLOR_MUTED} ${COLOR_GROUND} 340 12 328 20
  ${NSD_AddStyle} $sckkControl ${SS_NOTIFY}
  ${NSD_OnClick} $sckkControl ${UN}SckkClick
  !insertmacro SckkImage "brand" 340 56 380 72
  !insertmacro SckkImage "${TEXT}" 340 168 380 88
!macroend

!macro SckkPageShow
  GetDlgItem $0 $HWNDPARENT 2 # másolás után az NSIS letiltja a Mégse gombot, és vele a bezárást is
  EnableWindow $0 1
  ${NSD_CreateTimer} ${UN}SckkHover 30
  nsDialogs::Show
!macroend

# A fájlmásolás oldala: a gyári oldalból csak a folyamatjelző marad, átszínezve.
!macro SckkNativeImage NAME X Y W H
  !insertmacro SckkRect ${X} ${Y} ${W} ${H}
  System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x5400000E, i $sckkX, i $sckkY, i $sckkW, i $sckkH, p $sckkDialog, p 0, p 0, p 0) p .s'
  Pop $sckkControl
  !insertmacro SckkSetImage $sckkControl "${NAME}"
!macroend

!macro SckkProgress TEXT
  FindWindow $sckkDialog "#32770" "" $HWNDPARENT
  !insertmacro SckkRect 0 0 760 480
  System::Call 'user32::SetWindowPos(p $sckkDialog, p 0, i 0, i 0, i $sckkW, i $sckkH, i 0x14)'
  SetCtlColors $sckkDialog "" ${COLOR_GROUND}

  StrCpy $1 0
  ${do}
    FindWindow $1 "" "" $sckkDialog $1
    ${if} $1 P= 0
      ${exitDo}
    ${endIf}
    ShowWindow $1 ${SW_HIDE}
  ${loop}

  GetDlgItem $1 $sckkDialog 1004
  System::Call 'uxtheme::SetWindowTheme(p r1, w " ", w " ")'
  System::Call 'user32::SetWindowLong(p r1, i -20, i 0)'
  System::Call 'user32::SetWindowLong(p r1, i -16, i 0x54000001)' # keret nélkül, folytonos sáv
  SendMessage $1 0x0409 0 0x1B13D8 # PBM_SETBARCOLOR, BGR sorrend
  SendMessage $1 0x2001 0 0x3B3936 # PBM_SETBKCOLOR
  !insertmacro SckkRect 340 288 380 8
  System::Call 'user32::SetWindowPos(p r1, p 0, i $sckkX, i $sckkY, i $sckkW, i $sckkH, i 0x74)'

  !insertmacro SckkNativeImage "road" 0 0 300 480
  !insertmacro SckkNativeImage "brand" 340 56 380 72
  !insertmacro SckkNativeImage "${TEXT}" 340 168 380 88
!macroend

!ifndef BUILD_UNINSTALLER

  # Új helyen mindig saját almappába települ, mert az eltávolító a teljes mappát törli.
  Function SckkOwnFolder
    ${if} $INSTDIR == $perUserInstallationFolder
    ${orIf} $INSTDIR == $perMachineInstallationFolder
      Return
    ${endIf}
    ${GetFileName} "$INSTDIR" $0
    ${if} $0 != "${APP_FILENAME}"
      StrCpy $0 $INSTDIR 1 -1
      ${if} $0 == "\"
        StrCpy $INSTDIR $INSTDIR -1
      ${endIf}
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
    ${endIf}
  FunctionEnd

  Function SckkStartPage
    ${if} ${isUpdated}
      Abort
    ${endIf}
    Call SckkOwnFolder
    StrCpy $sckkDesktopShortcut "1"

    !insertmacro SckkPageBegin "text-start"
    !insertmacro SckkImage "label-path" 340 268 380 20
    !insertmacro SckkLabel "$INSTDIR" ${COLOR_FG} ${COLOR_INK} 352 302 244 20
    StrCpy $sckkPathLabel $sckkControl
    ${NSD_AddStyle} $sckkPathLabel 0x8080 # SS_PATHELLIPSIS, SS_NOPREFIX
    !insertmacro SckkImage "field" 340 292 268 40
    !insertmacro SckkButton "btn-browse" 616 292 104 40
    !insertmacro SckkLabel "" ${COLOR_BAD} ${COLOR_GROUND} 340 336 380 20
    StrCpy $sckkErrorLabel $sckkControl
    !insertmacro SckkButton "check-on" 340 360 380 24
    !insertmacro SckkButton "btn-install" 340 400 380 48
    !insertmacro SckkPageShow
  FunctionEnd

  Function SckkBrowse
    nsDialogs::SelectFolderDialog "Hová települjön az SCKK Manager?" "$INSTDIR"
    Pop $3
    ${if} $3 == "error"
      Return
    ${endIf}
    StrCpy $INSTDIR $3
    Call SckkOwnFolder
    ${NSD_SetText} $sckkPathLabel "$INSTDIR"
    ${NSD_SetText} $sckkErrorLabel ""
  FunctionEnd

  Function SckkStartLeave
    ClearErrors
    CreateDirectory "$INSTDIR"
    GetTempFileName $3 "$INSTDIR"
    ${if} ${Errors}
      ${NSD_SetText} $sckkErrorLabel "Ide nem lehet telepíteni. Válassz másik mappát."
      Abort
    ${endIf}
    Delete "$3"

    System::Call 'kernel32::GetDiskFreeSpaceEx(t "$INSTDIR", *l .r3, p 0, p 0) i .r4'
    RMDir "$INSTDIR" # csak akkor törlődik, ha üres
    System::Int64Op $3 / 1024
    Pop $3
    System::Int64Op $3 < ${APP_64_UNPACKED_SIZE}
    Pop $3
    ${if} $4 <> 0
    ${andIf} $3 = 1
      IntOp $3 ${APP_64_UNPACKED_SIZE} / 1024
      ${NSD_SetText} $sckkErrorLabel "Kevés a szabad hely. Legalább $3 MB kell ezen a meghajtón."
      Abort
    ${endIf}
  FunctionEnd

  Function SckkProgressShow
    !insertmacro SckkProgress "text-progress"
  FunctionEnd

  Function SckkLaunch
    ${if} ${isUpdated}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${else}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
    ${endIf}
  FunctionEnd

  Function SckkDonePage
    # Az appból indított frissítés után nincs mit kérdezni, az app újraindul.
    ${if} ${isUpdated}
      Call SckkLaunch
      Quit
    ${endIf}
    !insertmacro SckkPageBegin "text-done"
    !insertmacro SckkButton "btn-launch" 340 400 244 48
    !insertmacro SckkButton "btn-close" 596 400 124 48
    !insertmacro SckkPageShow
  FunctionEnd

  Function SckkDoneLeave
    HideWindow
    Call SckkLaunch
  FunctionEnd

  Function .onInstFailed
    MessageBox MB_OK|MB_ICONSTOP "A telepítés nem sikerült. Zárd be az appot, ha fut, és próbáld újra." /SD IDOK
    Quit
  FunctionEnd

!else

  Function un.SckkStartPage
    !insertmacro SckkPageBegin "text-un-start"
    !insertmacro SckkButton "btn-uninstall" 340 400 244 48
    !insertmacro SckkButton "btn-cancel" 596 400 124 48
    !insertmacro SckkPageShow
  FunctionEnd

  Function un.SckkProgressShow
    !insertmacro SckkProgress "text-un-progress"
  FunctionEnd

  # A sablon nem ad helyet saját megjelenítő függvénynek, ezért az oldal makróját cseréljük.
  !macroundef MUI_UNPAGE_INSTFILES
  !macro MUI_UNPAGE_INSTFILES
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.SckkProgressShow
    !insertmacro MUI_UNPAGE_INIT
    !insertmacro MUI_PAGEDECLARATION_INSTFILES
  !macroend

  Function un.SckkDonePage
    !insertmacro SckkPageBegin "text-un-done"
    !insertmacro SckkButton "btn-close-wide" 340 400 380 48
    !insertmacro SckkPageShow
  FunctionEnd

  Function un.SckkDoneLeave
    Quit
  FunctionEnd

!endif
