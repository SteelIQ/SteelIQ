Unicode True
!include "MUI2.nsh"

!ifndef ROOT_DIR
  !define ROOT_DIR "..\\.."
!endif
!ifndef PAYLOAD_DIR
  !define PAYLOAD_DIR "${ROOT_DIR}\\dist"
!endif
!ifndef OUTPUT_FILE
  !define OUTPUT_FILE "${ROOT_DIR}\\dist\\SteelIQ-Setup.exe"
!endif

Name "SteelIQ"
Caption "SteelIQ Setup"
OutFile "${OUTPUT_FILE}"
InstallDir "$LOCALAPPDATA\\Programs\\SteelIQ"
InstallDirRegKey HKCU "Software\\SteelIQ" "InstallLocation"
RequestExecutionLevel user
SetCompress off
ShowInstDetails show
ShowUnInstDetails show

VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "SteelIQ"
VIAddVersionKey "FileDescription" "SteelIQ Offline Windows Installer"
VIAddVersionKey "FileVersion" "1.0.0.0"
VIAddVersionKey "CompanyName" "SteelIQ"

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "SteelIQ Setup includes the complete application, Chromium desktop runtime and local libraries. It can be installed and launched without an internet connection. When online, it checks GitHub and automatically installs updates."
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

  File /oname=launcher.py "${ROOT_DIR}\\launcher.py"
  File /oname=repo.txt "${ROOT_DIR}\\repo.txt"
  File /oname=channel.txt "${ROOT_DIR}\\channel.txt"
  File /oname=payload.zip "${PAYLOAD_DIR}\\payload.zip"
  File /oname=bundled_revision.txt "${PAYLOAD_DIR}\\bundled_revision.txt"
  File /oname=runtime.zip "${PAYLOAD_DIR}\\runtime.zip"
  File /oname=install-runtime.ps1 "${ROOT_DIR}\\packaging\\windows\\install-runtime.ps1"
  CreateDirectory "$INSTDIR\\desktop"
  SetOutPath "$INSTDIR\\desktop"
  File /oname=steeliq.py "${ROOT_DIR}\\desktop\\steeliq.py"
  File /oname=requirements.txt "${ROOT_DIR}\\desktop\\requirements.txt"
  SetOutPath "$INSTDIR"

  ; Unpack the already-compressed portable Python + Qt WebEngine runtime.
  CreateDirectory "$INSTDIR\\runtime"
  ExecWait '"$SYSDIR\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$INSTDIR\\install-runtime.ps1" -Archive "$INSTDIR\\runtime.zip" -Destination "$INSTDIR\\runtime"' $0
  IntCmp $0 0 runtime_ok runtime_failed runtime_failed
runtime_failed:
  MessageBox MB_ICONSTOP|MB_OK "SteelIQ could not unpack its offline Chromium runtime. Error code: $0"
  Abort
runtime_ok:
  Delete "$INSTDIR\\runtime.zip"
  Delete "$INSTDIR\\install-runtime.ps1"

  CreateDirectory "$SMPROGRAMS\\SteelIQ"
  CreateShortcut "$SMPROGRAMS\\SteelIQ\\SteelIQ.lnk" "$INSTDIR\\runtime\\venv\\Scripts\\python.exe" '"$INSTDIR\\launcher.py"' "$INSTDIR\\runtime\\venv\\Scripts\\python.exe" 0 SW_SHOWNORMAL "" "Launch SteelIQ"
  CreateShortcut "$DESKTOP\\SteelIQ.lnk" "$INSTDIR\\runtime\\venv\\Scripts\\python.exe" '"$INSTDIR\\launcher.py"' "$INSTDIR\\runtime\\venv\\Scripts\\python.exe" 0 SW_SHOWNORMAL "" "Launch SteelIQ"

  WriteUninstaller "$INSTDIR\\uninstall.exe"
  WriteRegStr HKCU "Software\\SteelIQ" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SteelIQ" "DisplayName" "SteelIQ"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SteelIQ" "DisplayVersion" "1.0.0"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SteelIQ" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SteelIQ" "UninstallString" '"$INSTDIR\\uninstall.exe"'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\\SteelIQ.lnk"
  Delete "$SMPROGRAMS\\SteelIQ\\SteelIQ.lnk"
  RMDir "$SMPROGRAMS\\SteelIQ"

  Delete "$INSTDIR\\launcher.py"
  Delete "$INSTDIR\\repo.txt"
  Delete "$INSTDIR\\channel.txt"
  Delete "$INSTDIR\\payload.zip"
  Delete "$INSTDIR\\bundled_revision.txt"
  Delete "$INSTDIR\\desktop\\steeliq.py"
  Delete "$INSTDIR\\desktop\\requirements.txt"
  RMDir "$INSTDIR\\desktop"
  RMDir /r "$INSTDIR\\runtime"
  Delete "$INSTDIR\\uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SteelIQ"
  DeleteRegKey HKCU "Software\\SteelIQ"

  ; User data in %LOCALAPPDATA%\\SteelIQData is intentionally preserved.
SectionEnd
