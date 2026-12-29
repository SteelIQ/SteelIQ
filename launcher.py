"""Small SteelIQ bootstrap launcher.

The Windows setup ships only this launcher and the uv runtime. On first run,
it downloads the public SteelIQ repository archive, verifies it, installs it
with rollback protection, then resolves the Chromium/WebEngine runtime using
uv. Subsequent launches check GitHub for updates before starting the app.
"""

from __future__ import annotations

import ctypes
import io
import json
import os
import re
import shutil
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOCAL_APP_DATA = Path(
    os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")
)
ROOT = LOCAL_APP_DATA / "SteelIQData"
APP = ROOT / "app"
NEW = ROOT / "new"
OLD = ROOT / "old"
STATE = ROOT / "state.json"
FLAG = ROOT / "update.flag"

REPO_FILE = HERE / "repo.txt"
CHANNEL_FILE = HERE / "channel.txt"
REQUIRED_APP_FILES = (
    "index.html",
    "main.js",
    "css/variables.css",
    "vendor/jspdf.umd.min.js",
    "vendor/jspdf.plugin.autotable.min.js",
    "vendor/xlsx.full.min.js",
    "vendor/three.min.js",
    "vendor/OrbitControls.js",
)
PYTHON = HERE / "runtime" / "venv" / "Scripts" / "python.exe"
BUNDLED_ARCHIVE = HERE / "payload.zip"
BUNDLED_REVISION_FILE = HERE / "bundled_revision.txt"


def message(text: str, ask: bool = False) -> bool:
    """Show a native Windows message without opening a console window."""
    flags = (0x24 if ask else 0x30) | 0x40000
    return ctypes.windll.user32.MessageBoxW(0, text, "SteelIQ", flags) == 6


def get(url: str, timeout: int = 60) -> bytes:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "SteelIQ-Desktop-Setup",
            "Accept": "application/vnd.github+json, application/zip, application/atom+xml",
        },
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def clean_repo(value: str) -> str | None:
    value = str(value or "").strip().rstrip("/").removesuffix(".git")
    value = re.sub(r"^https?://github\.com/", "", value)
    return value if re.fullmatch(r"[\w.-]+/[\w.-]+", value) else None


def configuration() -> tuple[str, str]:
    try:
        repo = clean_repo(REPO_FILE.read_text(encoding="utf-8"))
    except OSError:
        repo = None
    try:
        branch = CHANNEL_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        branch = ""

    if not repo:
        raise RuntimeError("The installed setup is missing a valid repo.txt file.")
    if not branch or not re.fullmatch(r"[\w./-]+", branch) or ".." in branch:
        raise RuntimeError("The installed setup is missing a valid channel.txt file.")
    return repo, branch


def missing_app_files(folder: Path) -> list[str]:
    folder = Path(folder)
    if not folder.is_dir():
        return list(REQUIRED_APP_FILES)
    return [name for name in REQUIRED_APP_FILES if not (folder / name).is_file()]


def is_valid_app(folder: Path) -> bool:
    return not missing_app_files(folder)


def load_state() -> dict:
    try:
        value = json.loads(STATE.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, json.JSONDecodeError, TypeError):
        return {}


def save_state(repo: str, branch: str, sha: str) -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    temporary = STATE.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(
            {"repo": repo, "branch": branch, "sha": sha},
            indent=2,
        ),
        encoding="utf-8",
    )
    temporary.replace(STATE)


def latest_commit(repo: str, branch: str) -> tuple[str, str]:
    branch_query = urllib.parse.quote(branch, safe="")
    url = (
        f"https://api.github.com/repos/{repo}/commits"
        f"?sha={branch_query}&per_page=1"
    )
    payload = json.loads(get(url, timeout=8).decode("utf-8"))
    if not isinstance(payload, list) or not payload:
        raise RuntimeError("GitHub did not return a latest SteelIQ commit.")

    commit = payload[0]
    sha = str(commit.get("sha") or "").strip().lower()
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise RuntimeError("GitHub returned an invalid SteelIQ commit identifier.")
    message_text = str((commit.get("commit") or {}).get("message") or "")
    return sha, (message_text.splitlines()[0] if message_text else "SteelIQ update")


def _filesystem_path(path: Path) -> str:
    """Return an extended-length path on Windows when needed."""
    value = os.path.abspath(os.fspath(path))
    if os.name == "nt" and not value.startswith("\\\\?\\"):
        if value.startswith("\\\\"):
            return "\\\\?\\UNC\\" + value.lstrip("\\")
        return "\\\\?\\" + value
    return value


def safe_extract(archive: zipfile.ZipFile, destination: Path) -> None:
    """Extract the complete repository while dropping GitHub's ZIP wrapper.

    GitHub source archives add a top-level repo-SHA directory. Removing that
    one synthetic component preserves every repository file but avoids
    needlessly long Windows paths, especially under the historical versions
    tree. Files are streamed manually so extended-length paths work on Windows.
    """
    root = Path(destination).absolute()
    root.mkdir(parents=True, exist_ok=True)
    root_text = os.path.normcase(os.path.abspath(os.fspath(root)))

    members: list[tuple[zipfile.ZipInfo, tuple[str, ...]]] = []
    top_levels: set[str] = set()

    for member in archive.infolist():
        raw_name = member.filename.replace("\\", "/")
        if raw_name.startswith("/") or re.match(r"^[A-Za-z]:", raw_name):
            raise RuntimeError("The GitHub archive contains an absolute file path.")

        parts = tuple(part for part in raw_name.split("/") if part not in ("", "."))
        if not parts or any(part == ".." for part in parts):
            raise RuntimeError("The GitHub archive contains an unsafe file path.")

        # Refuse Windows-invalid path segments rather than silently rewriting
        # names from the public repository.
        if any(any(char in part for char in '<>:"|?*') for part in parts):
            raise RuntimeError("The GitHub archive contains a Windows-invalid file name.")

        unix_mode = (member.external_attr >> 16) & 0xFFFF
        if (unix_mode & 0o170000) == 0o120000:
            raise RuntimeError("The GitHub archive contains an unexpected symbolic link.")

        members.append((member, parts))
        top_levels.add(parts[0])

    # Official GitHub ZIPs have exactly one synthetic top-level folder.
    # Strip it to keep the full checkout comfortably inside MAX_PATH.
    wrapper = next(iter(top_levels)) if len(top_levels) == 1 else None

    for member, parts in members:
        relative_parts = parts[1:] if wrapper is not None else parts
        if not relative_parts:
            continue

        target = root.joinpath(*relative_parts)
        target_text = os.path.normcase(os.path.abspath(os.fspath(target)))
        try:
            if os.path.commonpath((root_text, target_text)) != root_text:
                raise RuntimeError("The GitHub archive contains an unsafe file path.")
        except ValueError as error:
            raise RuntimeError("The GitHub archive contains an unsafe file path.") from error

        target_fs = _filesystem_path(target)
        if member.is_dir():
            os.makedirs(target_fs, exist_ok=True)
            continue

        os.makedirs(_filesystem_path(target.parent), exist_ok=True)
        with archive.open(member, "r") as source, open(target_fs, "wb") as output:
            shutil.copyfileobj(source, output, length=1024 * 1024)


def find_app_root(extraction_root: Path) -> Path:
    extraction_root = Path(extraction_root).resolve()
    candidates = {
        index_file.parent.resolve()
        for index_file in extraction_root.rglob("index.html")
        if all((index_file.parent / required).is_file() for required in REQUIRED_APP_FILES[1:])
    }
    if not candidates:
        raise RuntimeError(
            "The downloaded GitHub ZIP does not contain index.html, "
            "desktop/steeliq.py and desktop/requirements.txt."
        )

    shallowest = min(
        len(path.relative_to(extraction_root).parts) for path in candidates
    )
    roots = [
        path for path in candidates
        if len(path.relative_to(extraction_root).parts) == shallowest
    ]
    if len(roots) != 1:
        raise RuntimeError("The downloaded ZIP contains multiple possible SteelIQ app roots.")
    return roots[0]


def install(repo: str, branch: str, sha: str) -> None:
    """Download, validate, then replace the app with automatic rollback."""
    archive_url = f"https://github.com/{repo}/archive/{sha}.zip"
    archive_bytes = get(archive_url, timeout=120)

    shutil.rmtree(NEW, ignore_errors=True)
    NEW.mkdir(parents=True, exist_ok=True)
    moved_old = False

    try:
        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as zipped:
            damaged_member = zipped.testzip()
            if damaged_member:
                raise RuntimeError(
                    f"The downloaded GitHub ZIP is damaged at {damaged_member}."
                )
            safe_extract(zipped, NEW)

        project_root = find_app_root(NEW)

        if OLD.exists():
            shutil.rmtree(OLD)
        if APP.exists():
            APP.rename(OLD)
            moved_old = True

        try:
            project_root.rename(APP)
            missing = missing_app_files(APP)
            if missing:
                raise RuntimeError(
                    "The new SteelIQ app is incomplete. Missing: "
                    + ", ".join(missing)
                )
        except Exception:
            if APP.exists():
                shutil.rmtree(APP, ignore_errors=True)
            if moved_old and OLD.exists():
                OLD.rename(APP)
                moved_old = False
            raise

        if OLD.exists():
            shutil.rmtree(OLD, ignore_errors=True)
        save_state(repo, branch, sha)
    finally:
        shutil.rmtree(NEW, ignore_errors=True)


def seed_bundled_app() -> bool:
    """Install the full app checkout embedded in the offline setup."""
    if is_valid_app(APP):
        return True
    if not BUNDLED_ARCHIVE.is_file():
        return False

    repo, branch = configuration()
    try:
        sha = BUNDLED_REVISION_FILE.read_text(encoding="utf-8").strip().lower()
    except OSError:
        sha = ""
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise RuntimeError("The offline setup is missing a valid bundled revision.")

    shutil.rmtree(NEW, ignore_errors=True)
    NEW.mkdir(parents=True, exist_ok=True)
    moved_old = False
    try:
        with zipfile.ZipFile(BUNDLED_ARCHIVE, "r") as zipped:
            damaged_member = zipped.testzip()
            if damaged_member:
                raise RuntimeError(
                    f"The bundled SteelIQ files are damaged at {damaged_member}."
                )
            safe_extract(zipped, NEW)

        project_root = find_app_root(NEW)
        if OLD.exists():
            shutil.rmtree(OLD)
        if APP.exists():
            APP.rename(OLD)
            moved_old = True

        try:
            project_root.rename(APP)
            missing = missing_app_files(APP)
            if missing:
                raise RuntimeError(
                    "The offline SteelIQ bundle is incomplete. Missing: "
                    + ", ".join(missing)
                )
        except Exception:
            if APP.exists():
                shutil.rmtree(APP, ignore_errors=True)
            if moved_old and OLD.exists():
                OLD.rename(APP)
                moved_old = False
            raise

        if OLD.exists():
            shutil.rmtree(OLD, ignore_errors=True)
        save_state(repo, branch, sha)
        return True
    finally:
        shutil.rmtree(NEW, ignore_errors=True)


def log_update_error(error: Exception) -> None:
    """Record update failures without preventing the locally installed app from opening."""
    ROOT.mkdir(parents=True, exist_ok=True)
    try:
        with (ROOT / "update.log").open("a", encoding="utf-8") as log:
            log.write(f"{__import__('datetime').datetime.now().isoformat()}  {error}\n")
    except OSError:
        pass


def update(approved: bool = False) -> bool:
    """Install first copy or offer an update; keep the current app on failures."""
    state = load_state()
    try:
        repo, branch = configuration()
        latest_sha, latest_message = latest_commit(repo, branch)

        app_valid = is_valid_app(APP)
        same_install = (
            app_valid
            and state.get("repo") == repo
            and state.get("branch") == branch
            and state.get("sha") == latest_sha
        )
        if same_install:
            return True

        if not app_valid:
            missing = ", ".join(missing_app_files(APP))
            question = (
                "SteelIQ has not been downloaded to this computer yet.\n\n"
                f"Source: {repo} ({branch})\n"
                f"Missing: {missing}\n\n"
                "Download the public GitHub application files now?"
            )
        elif state.get("repo") == repo and state.get("branch") == branch:
            question = (
                "A new SteelIQ version is available.\n\n"
                f"Latest commit: {latest_sha[:10]}\n"
                f"Changes: {latest_message}\n\n"
                "Download and install the update now?"
            )
        else:
            question = (
                f"Download SteelIQ from the public repository {repo} "
                f"({branch})?"
            )

        if not approved and not message(question, ask=True):
            return app_valid

        install(repo, branch, latest_sha)
        if not is_valid_app(APP):
            raise RuntimeError("SteelIQ still appears incomplete after installation.")
        return True

    except Exception as error:
        if is_valid_app(APP):
            log_update_error(error)
            return True
        message(
            "SteelIQ could not download its application files.\n"
            "Check your internet connection and confirm that the GitHub "
            "repository is public.\n\n"
            f"{error}"
        )
        return False


def run_app() -> None:
    if not is_valid_app(APP):
        missing = ", ".join(missing_app_files(APP))
        raise RuntimeError(f"SteelIQ app files are incomplete: {missing}")
    if not PYTHON.is_file():
        raise RuntimeError(
            "The offline Python/Chromium runtime is missing. "
            f"Expected: {PYTHON}"
        )

    ROOT.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["STEELIQ_DATA_DIR"] = str(ROOT)
    env["STEELIQ_CHANNEL"] = configuration()[1]
    env["STEELIQ_APP_DIR"] = str(APP)
    # Keep the bundled base Python DLLs discoverable by the venv and Qt processes.
    python_home = HERE / "runtime" / "python"
    env["PATH"] = str(python_home) + os.pathsep + env.get("PATH", "")

    command = [
        str(PYTHON),
        str(HERE / "desktop" / "steeliq.py"),
    ]

    log_path = ROOT / "launcher.log"
    with log_path.open("w", encoding="utf-8") as log:
        try:
            result = subprocess.run(
                command,
                cwd=APP,
                env=env,
                stdout=log,
                stderr=log,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                check=False,
            )
        except OSError as error:
            raise RuntimeError(
                f"SteelIQ could not start its Chromium desktop runtime.\n\n"
                f"{error}\n\nSee: {log_path}"
            ) from error

    if result.returncode:
        raise RuntimeError(
            "SteelIQ stopped with an error. The diagnostic log is:\n"
            f"{log_path}"
        )


def main() -> int:
    ROOT.mkdir(parents=True, exist_ok=True)

    # The installer carries a full repository snapshot, so first launch does
    # not need GitHub to obtain the application. After seeding, updates are
    # attempted automatically; any network failure leaves the local app usable.
    if not is_valid_app(APP):
        try:
            seed_bundled_app()
        except Exception as error:
            log_update_error(error)

    while True:
        FLAG.unlink(missing_ok=True)

        # Automatic update check. Offline or failed checks never block startup.
        if not update(approved=True):
            return 1

        if not is_valid_app(APP):
            return 1

        try:
            run_app()
        except Exception as error:
            message(str(error))
            return 1

        if not FLAG.exists():
            return 0

        FLAG.unlink(missing_ok=True)
        # The desktop host asked for an update; install it without another prompt.


if __name__ == "__main__":
    raise SystemExit(main())
