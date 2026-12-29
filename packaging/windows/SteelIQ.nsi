Unicode True
!include "MUI2.nsh"

!ifndef ROOT_DIR
  !define ROOT_DIR "..\.."
!endif
!ifndef OUTPUT_FILE
  !define OUTPUT_FILE "${ROOT_DIR}\dist\SteelIQ-Setup.exe"
!endif

!ifndef RUNTIME_DIR
  !define RUNTIME_DIR "${ROOT_DIR}\vendor\python-runtime"
!endif
!ifndef PAYLOAD_DIR
  !define PAYLOAD_DIR "${ROOT_DIR}\dist"
!endif
Name "SteelIQ"
Caption "SteelIQ Setup"
OutFile "${OUTPUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\SteelIQ"
InstallDirRegKey HKCU "Software\SteelIQ" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUnInstDetails show

VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "SteelIQ"
VIAddVersionKey "FileDescription" "SteelIQ Windows Bootstrap Installer"
VIAddVersionKey "FileVersion" "1.0.0.0"
VIAddVersionKey "CompanyName" "SteelIQ"

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "SteelIQ Setup installs a local copy of the complete SteelIQ repository. The application can open without GitHub; when internet is available, it checks for updates and installs them automatically. The Chromium desktop runtime may need to be provisioned the first time."
!define MUI_FINISHPAGE_RUN "$INSTDIR\runtime\venv\Scripts\python.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS '"$INSTDIR\launcher.py"'
!define MUI_FINISHPAGE_RUN_TEXT "Launch SteelIQ"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "SteelIQ" SecSteelIQ
  SectionIn RO
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR\runtime"
  SetOutPath "$INSTDIR\runtime"
  File /r "${RUNTIME_DIR}\\*.*"
  SetOutPath "$INSTDIR"

  ; Make the bundled virtual environment portable after installation.
  FileOpen $0 "$INSTDIR\runtime\venv\pyvenv.cfg" "w"
  FileWrite $0 "home = $INSTDIR\runtime\python$\r$\n"
  FileWrite $0 "include-system-site-packages = false$\r$\n"
  FileClose $0

  File /oname=launcher.py "${ROOT_DIR}\launcher.py"
  File /oname=repo.txt "${ROOT_DIR}\repo.txt"
  File /oname=channel.txt "${ROOT_DIR}\channel.txt"
  File /oname=payload.zip "${PAYLOAD_DIR}\payload.zip"
  File /oname=bundled_revision.txt "${PAYLOAD_DIR}\bundled_revision.txt"

  CreateDirectory "$INSTDIR\desktop"
  SetOutPath "$INSTDIR\desktop"
  File /oname=steeliq.py "${ROOT_DIR}\desktop\steeliq.py"
  File /oname=requirements.txt "${ROOT_DIR}\desktop\requirements.txt"
  SetOutPath "$INSTDIR"

  CreateDirectory "$SMPROGRAMS\SteelIQ"
  CreateShortcut "$SMPROGRAMS\SteelIQ\SteelIQ.lnk" "$INSTDIR\runtime\venv\Scripts\python.exe" '"$INSTDIR\launcher.py"' "$INSTDIR\runtime\venv\Scripts\python.exe" 0 SW_SHOWNORMAL "" "Launch SteelIQ"
  CreateShortcut "$DESKTOP\SteelIQ.lnk" "$INSTDIR\runtime\venv\Scripts\python.exe" '"$INSTDIR\launcher.py"' "$INSTDIR\runtime\venv\Scripts\python.exe" 0 SW_SHOWNORMAL "" "Launch SteelIQ"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\SteelIQ" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SteelIQ" "DisplayName" "SteelIQ"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SteelIQ" "DisplayVersion" "1.0.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SteelIQ" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SteelIQ" "UninstallString" '"$INSTDIR\uninstall.exe"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\SteelIQ.lnk"
  Delete "$SMPROGRAMS\SteelIQ\SteelIQ.lnk"
  RMDir "$SMPROGRAMS\SteelIQ"

  Delete "$INSTDIR\launcher.py"
  Delete "$INSTDIR\repo.txt"
  Delete "$INSTDIR\channel.txt"
  Delete "$INSTDIR\payload.zip"
  Delete "$INSTDIR\bundled_revision.txt"
  Delete "$INSTDIR\desktop\steeliq.py"
  Delete "$INSTDIR\desktop\requirements.txt"
  RMDir "$INSTDIR\desktop"
  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\SteelIQ"
  DeleteRegKey HKCU "Software\SteelIQ"

  ; User data and project storage in %LOCALAPPDATA%\SteelIQData are intentionally preserved.
SectionEnd
