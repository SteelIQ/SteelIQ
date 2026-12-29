# SteelIQ Desktop

SteelIQ Desktop is a small Windows bootstrapper plus a local Qt WebEngine (Chromium) host for the SteelIQ web application.

## Installation model

- The offline `SteelIQ-Setup.exe` contains only `launcher.py`, `repo.txt`, `channel.txt`, and the pinned `uv` Windows runtime.
- On first launch, the bootstrapper reads the public repository and update channel, downloads the matching GitHub source ZIP, validates the ZIP, and installs the application under `%LOCALAPPDATA%/SteelIQData/app`.
- `uv` obtains the managed Python runtime and the `PySide6`/Qt WebEngine dependency on first launch. These runtime packages are downloaded from the Python package index, not embedded in the setup file.
- The desktop host opens the downloaded local `index.html` in Chromium. It does not merely navigate to the hosted GitHub Pages URL.
- On later launches, the bootstrapper checks the configured public GitHub branch. Updates are downloaded and staged, then swapped into place with rollback if validation fails.
- A manual **Check for updates** action is available in the desktop title bar. Project/browser storage is outside the replaceable app directory and survives updates.

## Run from source

Install Python 3.10+ and the desktop dependency:

```bash
python -m pip install -r desktop/requirements.txt
python desktop/steeliq.py
```

## Build the Windows setup

The GitHub Actions workflow `.github/workflows/build-windows-installer.yml` compiles `packaging/windows/SteelIQ.nsi` with NSIS and publishes a `SteelIQ-Setup` artifact.

The installer itself can be launched without network access. An internet connection is required on first launch to fetch the public repository, Python, and Qt WebEngine runtime.
