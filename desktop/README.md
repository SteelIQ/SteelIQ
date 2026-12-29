# SteelIQ Desktop

SteelIQ Desktop runs the application in the **real Chromium browser executable**
using Chromium app mode. It does not embed Qt WebEngine.

## Small installer

The Windows setup EXE contains only the small bootstrap components:
- SteelIQ launcher and repository/channel configuration.
- The pinned `uv` bootstrap executables.
- The small Chromium host script and its Python dependency declaration.

It does not contain the full SteelIQ repository or the Chromium browser.

## First launch

1. The launcher checks the configured public GitHub branch (`main`).
2. It downloads the full repository source archive and validates it before
   extracting it to `%LOCALAPPDATA%/SteelIQData/app`.
3. `uv` provisions Python and Playwright in the user's local cache.
4. Playwright downloads the actual Chromium browser to
   `%LOCALAPPDATA%/SteelIQData/chromium`.
5. SteelIQ opens as a dedicated Chromium app window, using a persistent
   profile at `%LOCALAPPDATA%/SteelIQData/chromium-profile`.

An internet connection is required on first launch to fetch the source and
Chromium browser. Later launches reuse the local copies.

## Updates and user data

At each launch, the bootstrapper checks the configured GitHub branch. When a
new commit is available, it downloads and validates the new source archive
before replacing the installed app. The updater keeps the previous copy if
replacement fails.

The Chromium profile, browser cache, and exported files are stored separately
from the source directory, so updating SteelIQ does not remove them.

## Build

GitHub Actions builds the small setup from
`.github/workflows/build-windows-installer.yml`. The workflow packages only
the bootstrap components and enforces a 30 MB maximum installer size.
