# SteelIQ Desktop

A small Windows desktop shell for the live SteelIQ web application.

- Opens the live SteelIQ site in Qt WebEngine (Chromium).
- Keeps browser storage in a persistent SteelIQ desktop profile.
- Supports website-triggered file downloads.
- Includes a GitHub source-version check and a reload action.
- Does not duplicate or replace the web application's engineering modules.

## Run from source

Install Python 3.10+ and PySide6:

```bash
python -m pip install PySide6
python desktop/steeliq.py
```

## Windows executable

The GitHub Actions workflow at .github/workflows/build-desktop.yml builds a Windows x64 onedir package. Download the SteelIQ-Windows-x64 artifact from the workflow run, extract the ZIP, and run SteelIQ.exe.

Keep the _internal directory beside SteelIQ.exe. The desktop app needs an internet connection because the structural application is loaded from the live website.
