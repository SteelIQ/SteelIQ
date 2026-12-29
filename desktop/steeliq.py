"""SteelIQ desktop shell.

The application UI is loaded unchanged inside Qt WebEngine (Chromium). The
small version/update strip belongs to this desktop shell, not the SteelIQ
website or its source files.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from PySide6.QtCore import QUrl, Qt
from PySide6.QtGui import QFont
from PySide6.QtWidgets import (
    QApplication, QHBoxLayout, QLabel, QMainWindow, QPushButton,
    QVBoxLayout, QWidget,
)
from PySide6.QtWebEngineWidgets import QWebEngineView

APP_ROOT = Path(os.environ.get("STEELIQ_APP_DIR") or Path(__file__).resolve().parents[1]).resolve()
DATA_ROOT = Path(os.environ.get("STEELIQ_DATA_DIR") or Path.home() / "AppData" / "Local" / "SteelIQData").resolve()
INDEX_FILE = APP_ROOT / "index.html"
STATE_FILE = DATA_ROOT / "state.json"
UPDATE_FLAG = DATA_ROOT / "update.flag"


def installed_version() -> str:
    try:
        state = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        sha = str(state.get("sha", ""))
        return sha[:10] if sha else "unknown"
    except (OSError, ValueError, AttributeError):
        return "unknown"


class SteelIQWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("SteelIQ")
        self.resize(1440, 900)
        self.setMinimumSize(900, 600)

        root = QWidget()
        layout = QVBoxLayout(root)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)

        strip = QWidget()
        strip.setFixedHeight(42)
        strip.setStyleSheet("QWidget { background:#20242c; border-bottom:1px solid #343a46; }")
        strip_layout = QHBoxLayout(strip)
        strip_layout.setContentsMargins(16, 0, 14, 0)
        strip_layout.setSpacing(10)

        brand = QLabel("SteelIQ")
        brand.setStyleSheet("color:#f2f4f8;font-size:13px;font-weight:700;")
        version = QLabel(f"Version {installed_version()}")
        version.setStyleSheet("color:#9aa4b2;font-size:11px;")
        strip_layout.addWidget(brand)
        strip_layout.addWidget(version)
        strip_layout.addStretch(1)

        self.update_button = QPushButton("Check for updates")
        self.update_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.update_button.setStyleSheet(
            "QPushButton { background:#303846;color:#e8edf5;border:1px solid #4b5668;"
            "border-radius:5px;padding:6px 12px;font-size:11px;font-weight:600; }"
            "QPushButton:hover { background:#3b4657;border-color:#77869d; }"
        )
        self.update_button.clicked.connect(self.request_update)
        strip_layout.addWidget(self.update_button)

        self.browser = QWebEngineView()
        self.browser.setUrl(QUrl.fromLocalFile(str(INDEX_FILE)))

        layout.addWidget(strip)
        layout.addWidget(self.browser, 1)
        self.setCentralWidget(root)

    def request_update(self) -> None:
        DATA_ROOT.mkdir(parents=True, exist_ok=True)
        UPDATE_FLAG.write_text("check", encoding="utf-8")
        self.update_button.setText("Checking…")
        self.update_button.setEnabled(False)
        QApplication.quit()


def main() -> int:
    if not INDEX_FILE.is_file():
        raise FileNotFoundError(f"SteelIQ application is missing: {INDEX_FILE}")
    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    app = QApplication(sys.argv)
    app.setApplicationName("SteelIQ")
    app.setOrganizationName("SteelIQ")
    window = SteelIQWindow()
    window.show()
    return app.exec()


if __name__ == "__main__":
    raise SystemExit(main())
