from __future__ import annotations

import ctypes
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser


DEFAULT_PORT = int(os.environ.get("LAN_DROP_PORT") or os.environ.get("PORT") or 8765)


def is_server_running(port: int) -> bool:
    url = f"http://127.0.0.1:{port}/api/health"
    try:
        with urllib.request.urlopen(url, timeout=0.8) as resp:
            return resp.status == 200
    except Exception:
        return False


def show_error(title: str, message: str) -> None:
    if os.name == "nt":
        ctypes.windll.user32.MessageBoxW(0, message, title, 0x10)
    else:
        print(f"{title}: {message}", file=sys.stderr)


def main() -> None:
    port = DEFAULT_PORT
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        port = int(sys.argv[1])

    if not is_server_running(port):
        base_dir = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent
        server_exe = base_dir / "TossMeServer.exe"
        if server_exe.is_file():
            cmd = [str(server_exe), "--port", str(port)]
        else:
            pythonw = base_dir / ".venv" / "Scripts" / "pythonw.exe"
            exe = pythonw if pythonw.is_file() else Path(sys.executable)
            cmd = [str(exe), str(base_dir / "server.py"), "--port", str(port)]

        creationflags = (
            getattr(subprocess, "DETACHED_PROCESS", 0)
            | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
            | getattr(subprocess, "CREATE_NO_WINDOW", 0)
        )
        subprocess.Popen(
            cmd,
            cwd=str(base_dir),
            creationflags=creationflags,
            close_fds=True,
        )

        deadline = time.monotonic() + 10.0
        while time.monotonic() < deadline:
            if is_server_running(port):
                break
            time.sleep(0.25)
        else:
            log_dir = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "TossMe" / "logs"
            show_error(
                "TossMe",
                f"TossMe Server did not respond on port {port}.\nCheck logs in:\n{log_dir}",
            )
            return

    webbrowser.open(f"http://localhost:{port}")


if __name__ == "__main__":
    main()
