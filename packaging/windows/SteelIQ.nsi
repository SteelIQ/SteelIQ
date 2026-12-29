Unicode True
!include "MUI2.nsh"

!ifndef ROOT_DIR
  !define ROOT_DIR "..\\.."
!endif
!ifndef UV_DIR
  !define UV_DIR "${ROOT_DIR}\\vendor"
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
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUnInstDetails show

VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "SteelIQ"
VIAddVersionKey "FileDescription" "SteelIQ Windows Bootstrap Installer"
VIAddVersionKey "FileVersion" "1.0.0.0"
VIAddVersionKey "CompanyName" "SteelIQ"

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "SteelIQ Setup installs a small launcher. On first launch, SteelIQ downloads the complete application from the public SteelIQ GitHub repository and installs the Chromium desktop runtime. An internet connection is required for first setup and future updates."
!define MUI_FINISHPAGE_RUN "$INSTDIR\\uvw.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS 'run --no-project --python 3.12 "$INSTDIR\launcher.py"'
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

  ; Keep the installer small: include only the uv runner and bootstrap files.
  File /oname=uv.exe "${UV_DIR}\\uv.exe"
  File /oname=uvw.exe "${UV_DIR}\\uvw.exe"
  File /oname=launcher.py "${ROOT_DIR}\\launcher.py"
  File /oname=repo.txt "${ROOT_DIR}\\repo.txt"
  File /oname=channel.txt "${ROOT_DIR}\\channel.txt"

  CreateDirectory "$INSTDIR\\desktop"
  SetOutPath "$INSTDIR\\desktop"
  File /oname=steeliq.py "${ROOT_DIR}\\desktop\\steeliq.py"
  File /oname=requirements.txt "${ROOT_DIR}\\desktop\\requirements.txt"
  SetOutPath "$INSTDIR"

  CreateDirectory "$SMPROGRAMS\\SteelIQ"
  CreateShortcut "$SMPROGRAMS\\SteelIQ\\SteelIQ.lnk" "$INSTDIR\\uvw.exe" 'run --no-project --python 3.12 "$INSTDIR\launcher.py"' "$INSTDIR\\uv.exe" 0 SW_SHOWNORMAL "" "Launch SteelIQ"
  CreateShortcut "$DESKTOP\\SteelIQ.lnk" "$INSTDIR\\uvw.exe" 'run --no-project --python 3.12 "$INSTDIR\launcher.py"' "$INSTDIR\\uv.exe" 0 SW_SHOWNORMAL "" "Launch SteelIQ"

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
  Delete "$INSTDIR\\desktop\\steeliq.py"
  Delete "$INSTDIR\\desktop\\requirements.txt"
  RMDir "$INSTDIR\\desktop"
  Delete "$INSTDIR\\uv.exe"
  Delete "$INSTDIR\\uvw.exe"
  Delete "$INSTDIR\\uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SteelIQ"
  DeleteRegKey HKCU "Software\\SteelIQ"

  ; User data and downloaded app files in %LOCALAPPDATA%\\SteelIQData are preserved.
SectionEnd
