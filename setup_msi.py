from __future__ import annotations

from pathlib import Path
from cx_Freeze import Executable, setup


BASE_DIR = Path(__file__).resolve().parent
ICON_PATH = str(BASE_DIR / "assets" / "tossme.ico")

build_exe_options = {
    "packages": [
        "anyio",
        "asyncio",
        "email",
        "fastapi",
        "h11",
        "httptools",
        "json",
        "logging",
        "mimetypes",
        "multipart",
        "pydantic",
        "pydantic_core",
        "python_multipart",
        "qrcode",
        "starlette",
        "uvicorn",
        "websockets",
    ],
    "includes": [
        "uvicorn.lifespan.off",
        "uvicorn.lifespan.on",
        "uvicorn.logging",
        "uvicorn.loops.asyncio",
        "uvicorn.loops.auto",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.http.h11_impl",
        "uvicorn.protocols.http.httptools_impl",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.protocols.websockets.websockets_impl",
    ],
    "excludes": [
        "PIL",
        "cx_Freeze",
        "setuptools",
        "tkinter",
        "unittest",
    ],
    "include_files": [
        (str(BASE_DIR / "static"), "static"),
        (str(BASE_DIR / "setup_windows_autostart.bat"), "setup_windows_autostart.bat"),
        (str(BASE_DIR / "README.md"), "README.md"),
        (str(BASE_DIR / "docs" / "TossMe_Manual.pdf"), "docs/TossMe_Manual.pdf"),
        (str(BASE_DIR / "docs" / "TossMe_Manual.html"), "docs/TossMe_Manual.html"),
        (str(BASE_DIR / "docs" / "assets"), "docs/assets"),
    ],
    "optimize": 1,
}

shortcut_table = [
    (
        "DesktopShortcut",
        "DesktopFolder",
        "TossMe",
        "TARGETDIR",
        "[TARGETDIR]TossMe.exe",
        None,
        "Launch TossMe local-network messaging and file drop",
        None,
        None,
        None,
        None,
        "TARGETDIR",
    ),
    (
        "StartMenuLaunch",
        "StartMenuFolder",
        "TossMe",
        "TARGETDIR",
        "[TARGETDIR]TossMe.exe",
        None,
        "Start TossMe silently and open web UI",
        None,
        None,
        None,
        None,
        "TARGETDIR",
    ),
    (
        "StartMenuConsole",
        "StartMenuFolder",
        "TossMe Server Console",
        "TARGETDIR",
        "[TARGETDIR]TossMeConsole.exe",
        None,
        "Run TossMe server in a console window",
        None,
        None,
        None,
        None,
        "TARGETDIR",
    ),
    (
        "StartMenuAutostart",
        "StartMenuFolder",
        "Setup Windows Autostart & Firewall",
        "TARGETDIR",
        "[TARGETDIR]setup_windows_autostart.bat",
        None,
        "Configure Windows Startup Task and Private Firewall rule",
        None,
        None,
        None,
        None,
        "TARGETDIR",
    ),
    (
        "StartMenuManual",
        "StartMenuFolder",
        "TossMe Quick-Start Manual",
        "TARGETDIR",
        "[TARGETDIR]docs\\TossMe_Manual.pdf",
        None,
        "Open the 1-page TossMe Quick-Start Manual",
        None,
        None,
        None,
        None,
        "TARGETDIR",
    ),
]

msi_data = {
    "Shortcut": shortcut_table,
}

bdist_msi_options = {
    "upgrade_code": "{B7E5F1A3-4C9E-4F3B-8C8D-2F3A4B5C6D7E}",
    "add_to_path": False,
    "all_users": True,
    "initial_target_dir": r"[ProgramFiles64Folder]\TossMe",
    "install_icon": ICON_PATH,
    "data": msi_data,
    "summary_data": {
        "author": "TossMe",
        "comments": "Self-hosted local-network messaging, screenshot paste, and 500 MB file drop",
        "keywords": "TossMe, LAN, messaging, file drop, screenshot, FastAPI",
    },
}

executables = [
    Executable(
        script=str(BASE_DIR / "launcher.py"),
        base="gui",
        target_name="TossMe.exe",
        icon=ICON_PATH,
    ),
    Executable(
        script=str(BASE_DIR / "server.py"),
        base="gui",
        target_name="TossMeServer.exe",
        icon=ICON_PATH,
    ),
    Executable(
        script=str(BASE_DIR / "server.py"),
        base="console",
        target_name="TossMeConsole.exe",
        icon=ICON_PATH,
    ),
]

setup(
    name="TossMe",
    version="1.0.0",
    description="Self-hosted LAN messaging, screenshot paste, and file-drop web app",
    author="TossMe",
    options={
        "build_exe": build_exe_options,
        "bdist_msi": bdist_msi_options,
    },
    executables=executables,
)
