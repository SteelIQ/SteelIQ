# SteelIQ Desktop

SteelIQ Desktop is a local Windows application. Its Qt WebEngine host runs the complete SteelIQ repository snapshot from disk; it does not require GitHub Pages or a first-launch application download.

## Offline installation

The Windows setup is built with three bundled components:

- A complete ZIP snapshot of the public `SteelIQ/SteelIQ` repository's `main` branch, including root-level files and nested folders such as `versions/`.
- A portable Python 3.12 runtime with PySide6 and Qt WebEngine (Chromium), installed into the setup so first launch does not need Python or PyPI downloads.
- The launcher and desktop host, kept outside the replaceable application directory.

The installer extracts the repository snapshot into `%LOCALAPPDATA%/SteelIQData/app`. User data and the Chromium profile are stored separately under `%LOCALAPPDATA%/SteelIQData`, so updating the application does not replace user data.

## Updates

At startup, the launcher checks the configured public GitHub branch (`main`). If a newer commit is available and the network is reachable, it downloads the repository archive, validates it, and stages the update before replacing the local app. If GitHub is unavailable, the last installed copy remains usable offline. The desktop toolbar also provides a **Check for updates** action.

The initial install and normal application launch are offline-capable. Only update checks and downloading newer revisions require an internet connection.

## Build

The GitHub Actions workflow `.github/workflows/build-windows-installer.yml` creates the portable runtime, archives the complete `main` repository snapshot, compiles the NSIS installer, and publishes a `SteelIQ-Setup` artifact.
