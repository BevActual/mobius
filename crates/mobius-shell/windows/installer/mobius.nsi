; Mobius's Windows installer: for this person only, into %LOCALAPPDATA%\Mobius, with an entry under Installed apps.
; scripts/installer.mjs writes made.nsh (the version, the files, how to sign) and runs makensis on this.
;
; It began as the script Tauri's bundler made for Mobius up to 0.1.55 (tauri-cli 2.12.3). Everyone's update goes through
; it: what it understands (/S, /P, /UPDATE, /R, /ARGS, /NS), the folder, the registry keys and the shortcuts stay as they are.
;
; Copyright 2019-2024 Tauri Programme within The Commons Conservancy. MIT or Apache-2.0.
Unicode true
ManifestDPIAware true
; Sharp on a screen of any scale. In NSIS's sources, not yet in its handbook: Docs/src/attributes.but.
ManifestDPIAwareness PerMonitorV2
SetCompressor /SOLID "lzma"

; Defines VERSION, VERSIONWITHBUILD, ESTIMATEDSIZE, INSTALLERDIR, SHELLPROGRAM, PLUGINS, OUTFILE and, when it is signed,
; SIGN; and the macros MOBIUS_PUT_FILES and MOBIUS_REMOVE_FILES.
!include "made.nsh"
; Before the includes, so that the copies there (signed, in a release) are used, not NSIS's own beside makensis.
!addplugindir "${PLUGINS}"

!include MUI2.nsh
!include FileFunc.nsh
!include x64.nsh
; Paths with \ alone: on Windows an !include with a / in it looks in the folder before the / and finds nothing.
!include "${INSTALLERDIR}\utils.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"

!include "${INSTALLERDIR}\hooks.nsh"

!define MANUFACTURER "Mobius"
!define PRODUCTNAME "Mobius"
!define MAINBINARYNAME "mobius-shell"
; The data folder's name, and the one the taskbar and notices know Mobius by.
!define BUNDLEID "app.mobius.shell"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCTNAME}"
!define MANUKEY "Software\${MANUFACTURER}"
!define MANUPRODUCTKEY "${MANUKEY}\${PRODUCTNAME}"

Var PassiveMode
Var UpdateMode
Var NoShortcutMode
; The version there now, empty when there is none, and how this one compares: 1 newer, 0 the same, -1 older.
Var Before
Var Compared
Var Title
Var Text

Name "${PRODUCTNAME}"
; A space, or NSIS puts its own name there.
BrandingText " "
OutFile "${OUTFILE}"

; We don't actually use this value as default install path,
; it's just for nsis to append the product name folder in the directory selector
; https://nsis.sourceforge.io/Reference/InstallDir
!define PLACEHOLDER_INSTALL_DIR "placeholder\${PRODUCTNAME}"
InstallDir "${PLACEHOLDER_INSTALL_DIR}"

VIProductVersion "${VERSIONWITHBUILD}"
VIAddVersionKey "ProductName" "${PRODUCTNAME}"
VIAddVersionKey "FileDescription" "${PRODUCTNAME}"
VIAddVersionKey "LegalCopyright" ""
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

; The uninstaller is made while this compiles and packed at once, so it is signed in between.
!ifdef SIGN
  !uninstfinalize '${SIGN}'
!endif

RequestExecutionLevel user

!define MUI_ICON "${INSTALLERDIR}\..\..\icons\icon.ico"
!define MUI_UNICON "${INSTALLERDIR}\..\..\icons\icon.ico"
; The picture beside the first and last page, drawn for each scale of the screen: NSIS makes one fit without smoothing it.
!define MUI_WELCOMEFINISHPAGE_BITMAP "${INSTALLERDIR}\side-100.bmp"

; The pages: what this is, where it goes (only the first time), the copying, and Open Mobius.
!define MUI_WELCOMEPAGE_TITLE "$Title"
!define MUI_WELCOMEPAGE_TEXT "$Text"
!define MUI_PAGE_CUSTOMFUNCTION_PRE Welcome
!define MUI_PAGE_CUSTOMFUNCTION_SHOW WelcomeShown
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE WelcomeLeft
!insertmacro MUI_PAGE_WELCOME

Function Welcome
  ${If} $PassiveMode = 1
    Abort
  ${EndIf}
  System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .r0"
  ${If} $0 >= 168
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${INSTALLERDIR}\side-200.bmp"
  ${ElseIf} $0 >= 132
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${INSTALLERDIR}\side-150.bmp"
  ${ElseIf} $0 >= 108
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${INSTALLERDIR}\side-125.bmp"
  ${EndIf}

  ${If} $Before == ""
    StrCpy $Title "Welcome to Mobius"
    StrCpy $Text "Every app. One agent.$\r$\n$\r$\nMobius goes into your own account on this computer. It needs no administrator, and what you make is kept there."
  ${ElseIf} $Compared = 1
    StrCpy $Title "Update Mobius"
    StrCpy $Text "Mobius $Before is on this computer. This brings it to ${VERSION}.$\r$\n$\r$\nYour work and your settings stay as they are. If Mobius is open, it saves what you have and closes first."
  ${ElseIf} $Compared = 0
    StrCpy $Title "Install Mobius again"
    StrCpy $Text "Mobius ${VERSION} is already on this computer. This puts its files back as they should be.$\r$\n$\r$\nYour work and your settings stay as they are. If Mobius is open, it saves what you have and closes first."
  ${Else}
    StrCpy $Title "Go back to an older Mobius"
    StrCpy $Text "Mobius $Before is on this computer, and this is ${VERSION}, which is older.$\r$\n$\r$\nAn older version may not open everything a newer one saved."
  ${EndIf}
FunctionEnd

Function WelcomeShown
  ${If} $Before != ""
    GetDlgItem $0 $HWNDPARENT 1
    ${If} $Compared = 1
      SendMessage $0 ${WM_SETTEXT} 0 "STR:&Update"
    ${Else}
      SendMessage $0 ${WM_SETTEXT} 0 "STR:&Install"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function WelcomeLeft
  ${If} $Before != ""
  ${AndIf} $Compared = -1
    MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "Put the older Mobius ${VERSION} in place of $Before?" IDYES +2
    Abort
  ${EndIf}
FunctionEnd

; Over a Mobius that is there it goes where that one is.
!define MUI_DIRECTORYPAGE_TEXT_TOP "It is best left as it is, unless this disk is short of room."
!define MUI_PAGE_HEADER_TEXT "Where Mobius goes"
!define MUI_PAGE_HEADER_SUBTEXT "The folder for the program itself, not for your work."
!define MUI_PAGE_CUSTOMFUNCTION_PRE WhereIsAsked
!insertmacro MUI_PAGE_DIRECTORY

Function WhereIsAsked
  ${If} $PassiveMode = 1
  ${OrIf} $Before != ""
    Abort
  ${EndIf}
FunctionEnd

!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "Mobius is ready"
!define MUI_FINISHPAGE_TEXT "It updates itself from here on."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Open Mobius"
!define MUI_FINISHPAGE_RUN_FUNCTION OpenMobius
; NSIS has two boxes on this page: the one it calls the readme is the desktop shortcut.
!define MUI_FINISHPAGE_SHOWREADME
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Put Mobius on the desktop"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION DesktopShortcut
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive
!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishShown
!insertmacro MUI_PAGE_FINISH

; Over a Mobius that was there, its shortcuts are as the person left them.
Function FinishShown
  ${If} $Before != ""
    ${NSD_Uncheck} $mui.FinishPage.ShowReadme
    ShowWindow $mui.FinishPage.ShowReadme ${SW_HIDE}
  ${EndIf}
FunctionEnd

; As the person, not with rights the installer may have been started with.
Function OpenMobius
  nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" ""
FunctionEnd

; Uninstalling: one page with a box for the person's own work, then the removing.
!define MUI_UNCONFIRMPAGE_TEXT_TOP "This takes Mobius off this computer. What you made with it stays, so it is there if you install Mobius again."
Var DeleteWorkBox
Var DeleteWork
!define /ifndef WS_EX_LAYOUTRTL         0x00400000
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ConfirmShow
Function un.ConfirmShow
  ; $1 inner dialog HWND
  ; $2 window DPI
  ; $3 style
  ; $4 x
  ; $5 y
  ; $6 width
  ; $7 height
  FindWindow $1 "#32770" "" $HWNDPARENT ; Find inner dialog
  System::Call "user32::GetDpiForWindow(p r1) i .r2"
  ${If} $(^RTL) = 1
    StrCpy $3 "${__NSD_CheckBox_EXSTYLE} | ${WS_EX_LAYOUTRTL}"
    IntOp $4 50 * $2
  ${Else}
    StrCpy $3 "${__NSD_CheckBox_EXSTYLE}"
    IntOp $4 0 * $2
  ${EndIf}
  IntOp $5 100 * $2
  IntOp $6 400 * $2
  IntOp $7 25 * $2
  IntOp $4 $4 / 96
  IntOp $5 $5 / 96
  IntOp $6 $6 / 96
  IntOp $7 $7 / 96
  System::Call 'user32::CreateWindowEx(i r3, w "${__NSD_CheckBox_CLASS}", w "Also delete everything I made in Mobius, and my settings", i ${__NSD_CheckBox_STYLE}, i r4, i r5, i r6, i r7, p r1, i0, i0, i0) i .s'
  Pop $DeleteWorkBox
  SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $1
  SendMessage $DeleteWorkBox ${WM_SETFONT} $1 1
FunctionEnd
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE un.ConfirmLeave
Function un.ConfirmLeave
  SendMessage $DeleteWorkBox ${BM_GETCHECK} 0 0 $DeleteWork
  ${If} $DeleteWork = 1
    MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "Delete everything you made in Mobius: documents, notes, pictures, music, conversations and settings? They do not go to the Recycle Bin and cannot be brought back." IDYES +2
    Abort
  ${EndIf}
FunctionEnd
!define MUI_PAGE_CUSTOMFUNCTION_PRE un.SkipIfPassive
!insertmacro MUI_UNPAGE_CONFIRM

!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/NS" $NoShortcutMode
  ${IfNot} ${Errors}
    StrCpy $NoShortcutMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}

  !insertmacro SetContext

  ${If} $INSTDIR == "${PLACEHOLDER_INSTALL_DIR}"
    StrCpy $INSTDIR "$LOCALAPPDATA\${PRODUCTNAME}"

    Call RestorePreviousInstallLocation
  ${EndIf}

  ReadRegStr $Before SHCTX "${UNINSTKEY}" "DisplayVersion"
  ${If} $Before != ""
    nsis_tauri_utils::SemverCompare "${VERSION}" $Before
    Pop $Compared
  ${EndIf}
FunctionEnd

Section Install
  SetOutPath $INSTDIR

  !insertmacro MOBIUS_CLOSE
  File "/oname=${MAINBINARYNAME}.exe" "${SHELLPROGRAM}"

  !insertmacro MOBIUS_PUT_FILES

  ; Create uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"

  ; Save $INSTDIR in registry for future installations
  WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $INSTDIR

  ; Up to 0.1.55 this said which program an installer had to look for; one of those run over this one reads it.
  WriteRegStr SHCTX "${UNINSTKEY}" "MainBinaryName" "${MAINBINARYNAME}.exe"

  ; Registry information for add/remove programs
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayIcon" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr SHCTX "${UNINSTKEY}" "Publisher" "${MANUFACTURER}"
  WriteRegStr SHCTX "${UNINSTKEY}" "InstallLocation" "$\"$INSTDIR$\""
  WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoModify" "1"
  WriteRegDWORD SHCTX "${UNINSTKEY}" "NoRepair" "1"

  ${GetSize} "$INSTDIR" "/M=uninstall.exe /S=0K /G=0" $0 $1 $2
  IntOp $0 $0 + ${ESTIMATEDSIZE}
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$0"

  Call StartMenuShortcut
  ; Only the finish page asks about the desktop, and here nobody sees it.
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    Call DesktopShortcut
  ${EndIf}

  !insertmacro MOBIUS_CHECK_COPY

  ; Auto close this page for passive mode
  ${If} $PassiveMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

Function .onInstSuccess
  ; Check for `/R` flag only in silent and passive installers because
  ; GUI installer has a toggle for the user to (re)start the app
  ${If} $PassiveMode = 1
  ${OrIf} ${Silent}
    ${GetOptions} $CMDLINE "/R" $R0
    ${IfNot} ${Errors}
      ${GetOptions} $CMDLINE "/ARGS" $R0
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MAINBINARYNAME}.exe" "$R0"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function un.onInit
  !insertmacro SetContext

  ${GetOptions} $CMDLINE "/P" $PassiveMode
  ${IfNot} ${Errors}
    StrCpy $PassiveMode 1
  ${EndIf}

  ${GetOptions} $CMDLINE "/UPDATE" $UpdateMode
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
  ${EndIf}
FunctionEnd

Section Uninstall
  !insertmacro MOBIUS_CLOSE

  Delete "$INSTDIR\${MAINBINARYNAME}.exe"

  !insertmacro MOBIUS_REMOVE_FILES
  RMDir "$INSTDIR"

  ; Remove shortcuts if not updating
  ${If} $UpdateMode <> 1
    !insertmacro DeleteAppUserModelId

    !insertmacro IsShortcutTarget "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}

    !insertmacro IsShortcutTarget "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$DESKTOP\${PRODUCTNAME}.lnk"
      Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}

  DeleteRegKey HKCU "${UNINSTKEY}"

  ; Starting with Windows, if the person had that on.
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
  ${EndIf}

  ${If} $DeleteWork = 1
  ${AndIf} $UpdateMode <> 1
    DeleteRegKey SHCTX "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty SHCTX "${MANUKEY}"
    SetShellVarContext current
    RmDir /r "$APPDATA\${BUNDLEID}"
    RmDir /r "$LOCALAPPDATA\${BUNDLEID}"
  ${EndIf}

  ; Auto close if passive mode or updating
  ${If} $PassiveMode = 1
  ${OrIf} $UpdateMode = 1
    SetAutoClose true
  ${EndIf}
SectionEnd

Function RestorePreviousInstallLocation
  ReadRegStr $4 SHCTX "${MANUPRODUCTKEY}" ""
  StrCmp $4 "" +2 0
    StrCpy $INSTDIR $4
FunctionEnd

Function SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd
Function un.SkipIfPassive
  ${IfThen} $PassiveMode = 1  ${|} Abort ${|}
FunctionEnd

Function StartMenuShortcut
  ; An update leaves the shortcuts as the person has them.
  ${If} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}
  CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
FunctionEnd

Function DesktopShortcut
  ${If} $UpdateMode = 1
  ${OrIf} $NoShortcutMode = 1
    Return
  ${EndIf}
  CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
FunctionEnd
