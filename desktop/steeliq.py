"""Minimal SteelIQ desktop launcher.

Runs the live SteelIQ web application in Qt WebEngine (Chromium). The
engineering UI and its features remain on the website; this file only
provides a small desktop window, persistent browser storage, downloads,
and a source-version check.
"""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

from PySide6.QtCore import QObject, QRunnable, QSettings, QStandardPaths, Qt, QUrl, Signal, QThreadPool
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


STEELIQ_URL = "https://steeliq.github.io/SteelIQ/"
GITHUB_COMMIT_API = "https://api.github.com/repos/SteelIQ/SteelIQ/commits/main"
APP_VERSION = "1.0.0"


class VersionSignals(QObject):
    completed = Signal(dict)
    failed = Signal(str)


class VersionCheckWorker(QRunnable):
    """Fetch the latest public repository commit without blocking the UI."""

    def __init__(self) -> None:
        super().__init__()
        self.signals = VersionSignals()

    def run(self) -> None:
        request = urllib.request.Request(
            GITHUB_COMMIT_API,
            headers={
                "Accept": "application/vnd.github+json",
                "User-Agent": f"SteelIQ-Desktop/{APP_VERSION}",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )

        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                payload = json.loads(response.read().decode("utf-8"))

            commit = payload.get("commit") or {}
            metadata = commit.get("author") or {}
            sha = str(payload.get("sha") or "").strip()
            message = str(commit.get("message") or "SteelIQ source update").splitlines()[0]
            date_text = str(metadata.get("date") or "")
            commit_url = str(payload.get("html_url") or "")

            if not sha or not date_text:
                raise ValueError("GitHub returned incomplete commit information.")

            try:
                commit_date = datetime.fromisoformat(date_text.replace("Z", "+00:00"))
                local_date = commit_date.astimezone().strftime("%d %b %Y, %I:%M %p")
            except ValueError:
                local_date = date_text

            self.signals.completed.emit(
                {
                    "sha": sha,
                    "short_sha": sha[:10],
                    "message": message,
                    "date": local_date,
                    "url": commit_url,
                }
            )
        except urllib.error.HTTPError as exc:
            if exc.code == 403:
                self.signals.failed.emit(
                    "GitHub temporarily refused the version check (rate limit or access restriction)."
                )
            else:
                self.signals.failed.emit(f"GitHub returned HTTP {exc.code}.")
        except (urllib.error.URLError, TimeoutError) as exc:
            self.signals.failed.emit(f"Could not reach GitHub: {exc}")
        except (ValueError, json.JSONDecodeError) as exc:
            self.signals.failed.emit(f"Could not read version information: {exc}")
        except Exception as exc:  # Keep unexpected network/JSON errors visible and contained.
            self.signals.failed.emit(f"Version check failed: {exc}")


class SteelIQWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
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
        self.web.setUrl(QUrl(STEELIQ_URL))

    def _create_profile(self) -> QWebEngineProfile:
        """Use a named, persistent Chromium profile so browser storage survives restarts."""
        app_data = Path(
            QStandardPaths.writableLocation(QStandardPaths.StandardLocation.AppDataLocation)
        )
        storage_dir = app_data / "chromium-profile"
        cache_dir = app_data / "chromium-cache"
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

        self.page_title = QLabel("Live engineering workspace", top_bar)
        self.page_title.setObjectName("pageTitle")
        self.page_title.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
        bar.addWidget(self.page_title, 1)

        self.status_label = QLabel("Connecting…", top_bar)
        self.status_label.setObjectName("statusLabel")
        bar.addWidget(self.status_label)

        self.version_button = QPushButton("Check version", top_bar)
        self.version_button.setObjectName("versionButton")
        self.version_button.setToolTip("Check the latest SteelIQ source revision on GitHub")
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
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanOpenWindows, True)

    def _connect_signals(self) -> None:
        self.back_button.clicked.connect(self.web.back)
        self.forward_button.clicked.connect(self.web.forward)
        self.reload_button.clicked.connect(self.web.reload)
        self.version_button.clicked.connect(self.check_version)

        self.web.loadStarted.connect(lambda: self.status_label.setText("Loading…"))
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
        if succeeded:
            self.status_label.setText("SteelIQ ready")
        else:
            self.status_label.setText("Page load failed — check your connection")

    def _on_title_changed(self, title: str) -> None:
        clean_title = (title or "SteelIQ").strip()
        self.page_title.setText(clean_title)
        self.setWindowTitle(f"{clean_title} — SteelIQ Desktop")

    def _on_new_window_requested(self, request) -> None:
        # Keep links and pop-up pages inside this one-window webview.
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
        self.status_label.setText("Checking GitHub…")

        worker = VersionCheckWorker()
        worker.signals.completed.connect(self._on_version_check_completed)
        worker.signals.failed.connect(self._on_version_check_failed)
        self._version_worker = worker
        self.thread_pool.start(worker)

    def _finish_version_check(self) -> None:
        self._version_worker = None
        self.version_button.setEnabled(True)
        self.version_button.setText("Check version")
        if self.web.url().isValid():
            self.status_label.setText("SteelIQ ready")

    def _on_version_check_completed(self, info: dict) -> None:
        previous_sha = str(self.settings.value("last_checked_source_sha", "") or "")
        current_sha = info["sha"]

        if previous_sha and previous_sha != current_sha:
            headline = "A newer SteelIQ source revision was found since your previous check."
        elif previous_sha:
            headline = "No newer source revision has appeared since your previous check."
        else:
            headline = "Latest SteelIQ source revision retrieved."

        self.settings.setValue("last_checked_source_sha", current_sha)
        self._finish_version_check()

        details = (
            f"{headline}\n\n"
            f"Latest source: {info['short_sha']}\n"
            f"Commit: {info['message']}\n"
            f"Date: {info['date']}\n\n"
            "This check reports the latest GitHub source commit. It does not confirm "
            "that the GitHub Pages deployment has finished. SteelIQ itself is loaded "
            "from the live website; reload the page to fetch the currently published build."
        )

        dialog = QMessageBox(self)
        dialog.setWindowTitle("SteelIQ version check")
        dialog.setIcon(QMessageBox.Icon.Information)
        dialog.setText(details)
        reload_button = dialog.addButton(
            "Reload website", QMessageBox.ButtonRole.AcceptRole
        )
        source_button = dialog.addButton(
            "View source commit", QMessageBox.ButtonRole.ActionRole
        )
        dialog.addButton("Close", QMessageBox.ButtonRole.RejectRole)
        dialog.exec()

        clicked = dialog.clickedButton()
        if clicked is reload_button:
            self.web.reload()
        elif clicked is source_button and info.get("url"):
            QDesktopServices.openUrl(QUrl(info["url"]))

    def _on_version_check_failed(self, message: str) -> None:
        self._finish_version_check()
        self.status_label.setText("Version check unavailable")
        QMessageBox.warning(
            self,
            "Could not check SteelIQ version",
            f"{message}\n\nThe web application remains available; this only affects "
            "the GitHub source-version check.",
        )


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
