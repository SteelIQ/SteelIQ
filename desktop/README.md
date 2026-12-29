# SteelIQ Desktop

SteelIQ Desktop is a small Windows bootstrapper plus a local Qt WebEngine (Chromium) host for the SteelIQ web application.

## Installation model

- The offline `SteelIQ-Setup.exe` contains the small launcher, the Chromium host script, its requirements, the pinned `uv` Windows runtime, and repository/channel settings.
- On first launch, the bootstrapper downloads the current public `SteelIQ/SteelIQ` **main** branch ZIP, validates it, and installs the web application under `%LOCALAPPDATA%/SteelIQData/app`.
- The launcher keeps tracking `main`, so website commits pushed to the normal SteelIQ branch are picked up by the desktop updater without rebuilding the setup.
- `uv` obtains the managed Python runtime and the `PySide6`/Qt WebEngine dependency on first launch. Those runtime packages are downloaded from the Python package index, not embedded in the setup file.
- The desktop host opens the downloaded local `index.html` in Chromium. It does not merely navigate to the hosted GitHub Pages URL.
- Updates are staged and validated before replacing the local web app. If a replacement fails, the previous app folder is restored.
- Project/browser storage is outside the replaceable app directory and survives application updates.
- A manual **Check for updates** action is available in the desktop title bar.

## Run from source

Install Python 3.10+ and the desktop dependency:

```bash
python -m pip install -r desktop/requirements.txt
python desktop/steeliq.py
```

## Build the Windows setup

The GitHub Actions workflow `.github/workflows/build-windows-installer.yml` compiles `packaging/windows/SteelIQ.nsi` with NSIS and publishes a `SteelIQ-Setup` artifact.

The installer itself can be installed without network access. An internet connection is required on first launch to fetch the public GitHub app, Python, and Qt WebEngine runtime.
