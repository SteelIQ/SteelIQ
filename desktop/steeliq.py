"""Launch SteelIQ in the real Chromium browser executable.

Playwright manages the Chromium download and resolves the installed executable.
The SteelIQ UI itself runs in Chromium app mode, not Qt WebEngine.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

APP_ROOT = Path(
    os.environ.get("STEELIQ_APP_DIR") or Path(__file__).resolve().parents[1]
).resolve()
INDEX_FILE = APP_ROOT / "index.html"

DATA_ROOT = Path(
    os.environ.get("STEELIQ_DATA_DIR")
    or Path.home() / "AppData" / "Local" / "SteelIQData"
).resolve()
BROWSER_CACHE = DATA_ROOT / "chromium"
BROWSER_PROFILE = DATA_ROOT / "chromium-profile"
DOWNLOADS = DATA_ROOT / "Downloads"

# Set this before importing Playwright so its browser registry uses this cache.
os.environ["PLAYWRIGHT_BROWSERS_PATH"] = str(BROWSER_CACHE)
os.environ["PLAYWRIGHT_SKIP_BROWSER_GC"] = "1"

from playwright.sync_api import sync_playwright  # noqa: E402


def chromium_executable() -> Path:
    """Find real Chromium and download it on the first launch."""
    if not INDEX_FILE.is_file():
        raise FileNotFoundError(f"SteelIQ application is missing: {INDEX_FILE}")

    with sync_playwright() as playwright:
        executable = Path(playwright.chromium.executable_path)

    if executable.is_file():
        return executable

    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["PLAYWRIGHT_BROWSERS_PATH"] = str(BROWSER_CACHE)
    env["PLAYWRIGHT_SKIP_BROWSER_GC"] = "1"

    command = [
        sys.executable,
        "-m",
        "playwright",
        "install",
        "chromium",
    ]
    result = subprocess.run(command, env=env, check=False)
    if result.returncode != 0:
        raise RuntimeError(
            "SteelIQ could not install the Chromium browser. "
            "Check your internet connection and launch SteelIQ again."
        )

    with sync_playwright() as playwright:
        executable = Path(playwright.chromium.executable_path)

    if not executable.is_file():
        raise RuntimeError(
            "Playwright completed the Chromium install, but chrome.exe was not found."
        )
    return executable


def configure_downloads() -> None:
    """Use a persistent exports folder for files downloaded by Chromium."""
    preferences = BROWSER_PROFILE / "Default" / "Preferences"
    preferences.parent.mkdir(parents=True, exist_ok=True)

    try:
        value = json.loads(preferences.read_text(encoding="utf-8"))
        if not isinstance(value, dict):
            value = {}
    except (OSError, json.JSONDecodeError):
        value = {}

    download = value.setdefault("download", {})
    if not isinstance(download, dict):
        download = {}
        value["download"] = download

    download["default_directory"] = str(DOWNLOADS)
    download["prompt_for_download"] = False
    download["directory_upgrade"] = True

    temporary = preferences.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
    temporary.replace(preferences)


def main() -> int:
    if not INDEX_FILE.is_file():
        raise FileNotFoundError(f"SteelIQ application is missing: {INDEX_FILE}")

    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    BROWSER_PROFILE.mkdir(parents=True, exist_ok=True)
    DOWNLOADS.mkdir(parents=True, exist_ok=True)

    executable = chromium_executable()
    configure_downloads()

    command = [
        str(executable),
        f"--app={INDEX_FILE.as_uri()}",
        f"--user-data-dir={BROWSER_PROFILE}",
        "--no-first-run",
        "--no-default-browser-check",
        "--start-maximized",
        "--new-window",
    ]

    # This is the standalone Chromium browser process, not an embedded view.
    process = subprocess.Popen(
        command,
        cwd=str(APP_ROOT),
        env=os.environ.copy(),
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    return process.wait()


if __name__ == "__main__":
    raise SystemExit(main())
