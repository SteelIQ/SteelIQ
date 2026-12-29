"""SteelIQ desktop host.

A minimal Qt WebEngine (Chromium) shell around the locally cached SteelIQ
web application. The bootstrap launcher downloads and updates the public
GitHub repository; this process never overwrites the user's browser profile.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

from PySide6.QtCore import QObject, QRunnable, QSettings, QStandardPaths, Qt, QUrl, QThreadPool, Signal
from PySide6.QtGui import QDesktopServices
from PySide6.QtWidgets import (
    QApplication,
    QFileDialog,
    QHBoxLayout,
    QLabel,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QSizePolicy,
    QVBoxLayout,
    QWidget,
)
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineProfile, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView


APP_ROOT = Path(os.environ.get("STEELIQ_APP_DIR") or Path(__file__).resolve().parents[1]).resolve()
INDEX_FILE = APP_ROOT / "index.html"
REPOSITORY = "SteelIQ/SteelIQ"
CHANNEL = os.environ.get("STEELIQ_CHANNEL", "feature/desktop-webview")
COMMIT_API = (
    f"https://api.github.com/repos/{REPOSITORY}/commits"
    f"?sha={quote(CHANNEL, safe='')}&per_page=1"
)


def data_root() -> Path:
    configured = os.environ.get("STEELIQ_DATA_DIR")
    if configured:
        root = Path(configured)
    else:
        root = Path(
            QStandardPaths.writableLocation(
                QStandardPaths.StandardLocation.AppLocalDataLocation
            )
        ) / "SteelIQData"
    root.mkdir(parents=True, exist_ok=True)
    return root


DATA_ROOT = data_root()
STATE_FILE = DATA_ROOT / "state.json"
UPDATE_FLAG = DATA_ROOT / "update.flag"


def installed_revision() -> str:
    try:
        state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        return str(state.get("sha") or "").strip().lower()
    except (OSError, ValueError, TypeError, AttributeError):
        return ""


class VersionSignals(QObject):
    completed = Signal(dict)
    failed = Signal(str)


class VersionCheckWorker(QRunnable):
    """Check the public GitHub branch without blocking Chromium's UI thread."""

    def __init__(self) -> None:
        super().__init__()
        self.signals = VersionSignals()

    def run(self) -> None:
        request = urllib.request.Request(
            COMMIT_API,
            headers={
                "Accept": "application/vnd.github+json",
                "User-Agent": "SteelIQ-Desktop",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                payload = json.loads(response.read().decode("utf-8"))

            if not isinstance(payload, list) or not payload:
                raise ValueError("GitHub did not return a latest commit.")

            latest = payload[0]
            commit = latest.get("commit") or {}
            author = commit.get("author") or {}
            sha = str(latest.get("sha") or "").strip().lower()
            date_text = str(author.get("date") or "")
            if len(sha) != 40 or not date_text:
                raise ValueError("GitHub returned incomplete version information.")

            try:
                commit_date = datetime.fromisoformat(date_text.replace("Z", "+00:00"))
                date_label = commit_date.astimezone().strftime("%d %b %Y, %I:%M %p")
            except ValueError:
                date_label = date_text

            current = installed_revision()
            self.signals.completed.emit(
                {
                    "sha": sha,
                    "short_sha": sha[:10],
                    "current": current,
                    "current_short": current[:10] if current else "unknown",
                    "update": bool(current and current != sha),
                    "installed_known": bool(current),
                    "message": str(commit.get("message") or "No commit message").splitlines()[0],
                    "date": date_label,
                    "url": str(latest.get("html_url") or ""),
                }
            )
        except urllib.error.HTTPError as exc:
            self.signals.failed.emit(f"GitHub returned HTTP {exc.code}.")
        except (urllib.error.URLError, TimeoutError) as exc:
            self.signals.failed.emit(f"Could not reach GitHub: {exc}")
        except (ValueError, json.JSONDecodeError) as exc:
            self.signals.failed.emit(f"Could not read version information: {exc}")
        except Exception as exc:
            self.signals.failed.emit(f"Version check failed: {exc}")


class SteelIQWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        if not INDEX_FILE.is_file():
            raise FileNotFoundError(f"SteelIQ web application is missing: {INDEX_FILE}")

        self.setWindowTitle("SteelIQ Desktop")
        self.resize(1480, 940)
        self.setMinimumSize(920, 640)

        self.settings = QSettings("SteelIQ", "SteelIQ Desktop")
        self.thread_pool = QThreadPool.globalInstance()
        self._version_worker: VersionCheckWorker | None = None

        self.profile = self._create_profile()
        self.web = QWebEngineView(self)
        self.page = QWebEnginePage(self.profile, self.web)
        self.web.setPage(self.page)

        self._build_ui()
        self._configure_webview()
        self._connect_signals()
        self.web.setUrl(QUrl.fromLocalFile(str(INDEX_FILE.resolve())))

    def _create_profile(self) -> QWebEngineProfile:
        """Keep localStorage, cookies and browser cache outside the replaceable app folder."""
        profile_root = DATA_ROOT / "chromium-profile"
        storage_dir = profile_root / "storage"
        cache_dir = profile_root / "cache"
        storage_dir.mkdir(parents=True, exist_ok=True)
        cache_dir.mkdir(parents=True, exist_ok=True)

        profile = QWebEngineProfile("SteelIQDesktop", self)
        profile.setPersistentStoragePath(str(storage_dir))
        profile.setCachePath(str(cache_dir))
        profile.setHttpCacheType(QWebEngineProfile.HttpCacheType.DiskHttpCache)
        profile.setPersistentCookiesPolicy(
            QWebEngineProfile.PersistentCookiesPolicy.ForcePersistentCookies
        )
        return profile

    def _build_ui(self) -> None:
        root = QWidget(self)
        layout = QVBoxLayout(root)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        top_bar = QWidget(root)
        top_bar.setObjectName("topBar")
        top_bar.setFixedHeight(46)

        bar = QHBoxLayout(top_bar)
        bar.setContentsMargins(14, 0, 12, 0)
        bar.setSpacing(7)

        brand = QLabel("SteelIQ", top_bar)
        brand.setObjectName("brand")
        bar.addWidget(brand)

        self.back_button = QPushButton("‹", top_bar)
        self.back_button.setObjectName("navButton")
        self.back_button.setToolTip("Go back")
        self.back_button.setFixedSize(30, 30)
        bar.addWidget(self.back_button)

        self.forward_button = QPushButton("›", top_bar)
        self.forward_button.setObjectName("navButton")
        self.forward_button.setToolTip("Go forward")
        self.forward_button.setFixedSize(30, 30)
        bar.addWidget(self.forward_button)

        self.reload_button = QPushButton("↻", top_bar)
        self.reload_button.setObjectName("navButton")
        self.reload_button.setToolTip("Reload SteelIQ")
        self.reload_button.setFixedSize(30, 30)
        bar.addWidget(self.reload_button)

        self.page_title = QLabel("Local engineering workspace", top_bar)
        self.page_title.setObjectName("pageTitle")
        self.page_title.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
        bar.addWidget(self.page_title, 1)

        self.status_label = QLabel("Starting…", top_bar)
        self.status_label.setObjectName("statusLabel")
        bar.addWidget(self.status_label)

        self.version_button = QPushButton("Check for updates", top_bar)
        self.version_button.setObjectName("versionButton")
        self.version_button.setToolTip("Check and install the latest SteelIQ GitHub version")
        self.version_button.setFixedHeight(30)
        bar.addWidget(self.version_button)

        layout.addWidget(top_bar)
        layout.addWidget(self.web, 1)
        self.setCentralWidget(root)

        self.setStyleSheet(
            """
            QMainWindow { background: #0d141c; }
            QWidget#topBar {
                background: #111b26;
                border-bottom: 1px solid #263544;
            }
            QLabel#brand {
                color: #f1f5f9;
                font-size: 15px;
                font-weight: 750;
                padding-right: 10px;
            }
            QLabel#pageTitle {
                color: #9aabba;
                font-size: 12px;
                padding-left: 8px;
            }
            QLabel#statusLabel {
                color: #8da0b2;
                font-size: 11px;
                padding: 0 8px;
            }
            QPushButton#navButton {
                color: #dbe5ee;
                background: transparent;
                border: 1px solid transparent;
                border-radius: 6px;
                font-size: 20px;
                padding: 0;
            }
            QPushButton#navButton:hover {
                background: #1b2a38;
                border-color: #35485a;
            }
            QPushButton#versionButton {
                color: #101820;
                background: #e3a15f;
                border: 0;
                border-radius: 6px;
                padding: 0 12px;
                font-size: 11px;
                font-weight: 700;
            }
            QPushButton#versionButton:hover { background: #efb477; }
            QPushButton#versionButton:disabled {
                color: #687583;
                background: #263544;
            }
            """
        )

    def _configure_webview(self) -> None:
        settings = self.page.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalStorageEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.FullScreenSupportEnabled, True)
        # SteelIQ's report/export libraries and typography are loaded from HTTPS CDNs.
        settings.setAttribute(
            QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, True
        )

    def _connect_signals(self) -> None:
        self.back_button.clicked.connect(self.web.back)
        self.forward_button.clicked.connect(self.web.forward)
        self.reload_button.clicked.connect(self.web.reload)
        self.version_button.clicked.connect(self.check_version)

        self.web.loadStarted.connect(lambda: self.status_label.setText("Loading workspace…"))
        self.web.loadProgress.connect(
            lambda progress: self.status_label.setText(f"Loading {progress}%")
        )
        self.web.loadFinished.connect(self._on_load_finished)
        self.page.titleChanged.connect(self._on_title_changed)
        self.page.newWindowRequested.connect(self._on_new_window_requested)
        self.profile.downloadRequested.connect(self._on_download_requested)

    def _on_load_finished(self, succeeded: bool) -> None:
        self.back_button.setEnabled(self.web.history().canGoBack())
        self.forward_button.setEnabled(self.web.history().canGoForward())
        self.status_label.setText(
            "SteelIQ ready" if succeeded else "Page load failed — check the local app files"
        )

    def _on_title_changed(self, title: str) -> None:
        clean_title = (title or "SteelIQ").strip()
        self.page_title.setText(clean_title)
        self.setWindowTitle(f"{clean_title} — SteelIQ Desktop")

    def _on_new_window_requested(self, request) -> None:
        request.openIn(self.page)

    def _on_download_requested(self, download) -> None:
        suggested_name = download.downloadFileName() or "steeliq-export"
        downloads_dir = Path(
            QStandardPaths.writableLocation(QStandardPaths.StandardLocation.DownloadLocation)
        )
        downloads_dir.mkdir(parents=True, exist_ok=True)
        target, _ = QFileDialog.getSaveFileName(
            self,
            "Save SteelIQ export",
            str(downloads_dir / suggested_name),
            "All files (*.*)",
        )
        if not target:
            download.cancel()
            return

        destination = Path(target)
        download.setDownloadDirectory(str(destination.parent))
        download.setDownloadFileName(destination.name)
        download.accept()
        self.status_label.setText(f"Saving {destination.name}…")

    def check_version(self) -> None:
        if self._version_worker is not None:
            return

        self.version_button.setEnabled(False)
        self.version_button.setText("Checking…")
        self.status_label.setText("Checking public GitHub repository…")

        worker = VersionCheckWorker()
        worker.signals.completed.connect(self._on_version_check_completed)
        worker.signals.failed.connect(self._on_version_check_failed)
        self._version_worker = worker
        self.thread_pool.start(worker)

    def _finish_version_check(self) -> None:
        self._version_worker = None
        self.version_button.setEnabled(True)
        self.version_button.setText("Check for updates")
        self.status_label.setText("SteelIQ ready")

    def _on_version_check_completed(self, info: dict) -> None:
        self._finish_version_check()

        if info["update"]:
            details = (
                "A newer SteelIQ version is available.\n\n"
                f"Installed: {info['current_short']}\n"
                f"Available: {info['short_sha']}\n"
                f"Commit: {info['message']}\n"
                f"Date: {info['date']}\n\n"
                "Install now? SteelIQ will close, download the latest public GitHub "
                "source archive, safely replace the local app files, and restart. "
                "Your saved project data and Chromium profile are stored separately."
            )
            install_label = "Install update & restart"
        else:
            details = (
                "SteelIQ is up to date.\n\n"
                f"Installed: {info['current_short']}\n"
                f"Latest: {info['short_sha']}\n"
                f"Commit: {info['message']}\n"
                f"Date: {info['date']}\n\n"
                "The desktop app checks the public SteelIQ GitHub branch."
            )
            install_label = ""

        dialog = QMessageBox(self)
        dialog.setWindowTitle("SteelIQ updates")
        dialog.setIcon(QMessageBox.Icon.Information)
        dialog.setText(details)

        install_button = None
        if info["update"]:
            install_button = dialog.addButton(
                install_label, QMessageBox.ButtonRole.AcceptRole
            )
        source_button = dialog.addButton(
            "View GitHub commit", QMessageBox.ButtonRole.ActionRole
        )
        dialog.addButton("Close", QMessageBox.ButtonRole.RejectRole)
        dialog.exec()

        clicked = dialog.clickedButton()
        if clicked is install_button:
            self._request_update()
        elif clicked is source_button and info.get("url"):
            QDesktopServices.openUrl(QUrl(info["url"]))

    def _on_version_check_failed(self, message: str) -> None:
        self._finish_version_check()
        QMessageBox.warning(
            self,
            "Could not check SteelIQ updates",
            f"{message}\n\nThe currently installed SteelIQ version remains available.",
        )

    def _request_update(self) -> None:
        DATA_ROOT.mkdir(parents=True, exist_ok=True)
        temporary = UPDATE_FLAG.with_suffix(".tmp")
        temporary.write_text("update requested from SteelIQ desktop", encoding="utf-8")
        temporary.replace(UPDATE_FLAG)
        self.status_label.setText("Restarting to install update…")
        self.close()


def main() -> int:
    QApplication.setAttribute(Qt.ApplicationAttribute.AA_ShareOpenGLContexts)
    app = QApplication(sys.argv)
    app.setOrganizationName("SteelIQ")
    app.setApplicationName("SteelIQ Desktop")

    window = SteelIQWindow()
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
