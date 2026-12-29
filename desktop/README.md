# SteelIQ Desktop

SteelIQ Desktop is a small native desktop shell around the unchanged SteelIQ
web application. It uses **Qt WebEngine, powered by Chromium**, rather than
launching Chrome for Testing or displaying the Chrome for Testing warning.

## Small installer

The Windows setup EXE contains only the bootstrap components:
- SteelIQ launcher and repository/channel configuration.
- The pinned `uv` bootstrap executables.
- The desktop shell and its Python dependency declaration.

It does not contain the full SteelIQ repository or the Chromium engine runtime.

## First launch

1. The launcher checks the configured public GitHub branch (`main`).
2. It downloads the full repository source archive and validates it before
   extracting it to `%LOCALAPPDATA%/SteelIQData/app`.
3. `uv` provisions Python and PySide6/Qt WebEngine in the user's local cache.
4. SteelIQ opens in a native desktop window with the Chromium-powered web view.

An internet connection is required on first launch to fetch the source and
desktop runtime. Later launches reuse the local copies.

## Desktop update strip

A compact strip is provided by the desktop shell above the web application.
It displays the installed revision and has a **Check for updates** button.
This UI is outside the SteelIQ website and does not modify the app's HTML/CSS.

When clicked, the shell asks the launcher to check the configured GitHub
branch. It reports whether the app is current or has been updated.

## Updates and user data

At each launch, the bootstrapper checks the configured GitHub branch. When a
new commit is available, it downloads and validates the new source archive
before replacing the installed app. The updater keeps the previous copy if
replacement fails.

User data remains under `%LOCALAPPDATA%/SteelIQData`, separately from the
replaceable source directory.

## Build

GitHub Actions builds the small setup from
`.github/workflows/build-windows-installer.yml`. The workflow packages only
the bootstrap components and enforces a 30 MB maximum installer size.
