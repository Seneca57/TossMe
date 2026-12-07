from __future__ import annotations

import argparse
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
import io
import ipaddress
import json
import logging
import mimetypes
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import urllib.parse
import uuid
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
import qrcode
import qrcode.image.svg
import uvicorn


if getattr(sys, "frozen", False):
    BASE_DIR = Path(sys.executable).resolve().parent
    DATA_DIR = Path(
        os.environ.get("LAN_DROP_DATA_DIR")
        or (Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "TossMe")
    )
else:
    BASE_DIR = Path(__file__).resolve().parent
    DATA_DIR = Path(os.environ.get("LAN_DROP_DATA_DIR") or BASE_DIR)

STATIC_DIR = BASE_DIR / "static"
SESSION_DIR = DATA_DIR / "session_data"
FILES_DIR = SESSION_DIR / "files"
MESSAGES_FILE = SESSION_DIR / "messages.json"
LOGS_DIR = DATA_DIR / "logs"

DEFAULT_PORT = 8765
MAX_FILE_SIZE = 500 * 1024 * 1024  # 500 MB
UPLOAD_CHUNK_SIZE = 1024 * 1024     # 1 MB
URL_REGEX = re.compile(r"https?://[^\s<>\"'`)\]]+", re.IGNORECASE)

IMAGE_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".ico", ".avif"
}


def setup_logging_for_windowless() -> None:
    """Ensure stdout/stderr exist when launched via pythonw.exe on Windows."""
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    log_path = LOGS_DIR / "server.log"
    if sys.stdout is None:
        sys.stdout = open(log_path, "a", encoding="utf-8", buffering=1)
    if sys.stderr is None:
        sys.stderr = open(log_path, "a", encoding="utf-8", buffering=1)


def is_virtual_interface(alias: str) -> bool:
    """Heuristic check for virtual/container/tunnel adapters on Windows."""
    lowered = alias.lower()
    keywords = (
        "vethernet",
        "wsl",
        "hyper-v",
        "docker",
        "vmware",
        "virtualbox",
        "vbox",
        "tailscale",
        "zerotier",
        "wireguard",
        "vpn",
        "loopback",
        "isatap",
        "teredo",
    )
    return any(k in lowered for k in keywords)


def detect_primary_route_ip() -> str | None:
    """Find the outbound interface IPv4 address using a non-sending UDP socket."""
    for target in ("192.168.1.1", "10.0.0.1", "8.8.8.8"):
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            sock.connect((target, 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
                return ip
        except OSError:
            pass
        finally:
            sock.close()
    return None


def detect_lan_addresses(port: int) -> list[dict[str, Any]]:
    """Detect active LAN IPv4 addresses on the host machine."""
    found: dict[str, dict[str, Any]] = {}
    primary_ip = detect_primary_route_ip()

    # Windows PowerShell Get-NetIPAddress gives clean interface aliases.
    if os.name == "nt":
        try:
            cmd = [
                "powershell",
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                (
                    "Get-NetIPAddress -AddressFamily IPv4 | "
                    "Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | "
                    "Select-Object IPAddress, InterfaceAlias, PrefixOrigin | ConvertTo-Json -Compress"
                ),
            ]
            res = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=4,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if res.returncode == 0 and res.stdout.strip():
                parsed = json.loads(res.stdout.strip())
                items = parsed if isinstance(parsed, list) else [parsed]
                for item in items:
                    ip = str(item.get("IPAddress", "")).strip()
                    alias = str(item.get("InterfaceAlias", "Network")).strip() or "Network"
                    if not ip:
                        continue
                    try:
                        addr = ipaddress.ip_address(ip)
                        if addr.is_loopback or addr.is_link_local:
                            continue
                    except ValueError:
                        continue
                    virtual = is_virtual_interface(alias)
                    found[ip] = {
                        "ip": ip,
                        "interface": alias,
                        "url": f"http://{ip}:{port}",
                        "is_virtual": virtual,
                        "is_primary": ip == primary_ip,
                    }
        except Exception:
            pass

    # Fallback / supplement via socket.getaddrinfo
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            try:
                addr = ipaddress.ip_address(ip)
                if addr.is_loopback or addr.is_link_local:
                    continue
            except ValueError:
                continue
            if ip not in found:
                found[ip] = {
                    "ip": ip,
                    "interface": "LAN",
                    "url": f"http://{ip}:{port}",
                    "is_virtual": False,
                    "is_primary": ip == primary_ip,
                }
    except Exception:
        pass

    if primary_ip and primary_ip not in found:
        found[primary_ip] = {
            "ip": primary_ip,
            "interface": "Primary Route",
            "url": f"http://{primary_ip}:{port}",
            "is_virtual": False,
            "is_primary": True,
        }

    addresses = list(found.values())
    addresses.sort(
        key=lambda a: (
            not a["is_primary"],
            a["is_virtual"],
            not a["ip"].startswith("192.168."),
            not a["ip"].startswith("10."),
            a["ip"],
        )
    )
    if addresses and not any(a["is_primary"] for a in addresses):
        addresses[0]["is_primary"] = True
    return addresses


def extract_urls(text: str) -> list[str]:
    """Extract unique http/https URLs from message text, preserving order."""
    if not text:
        return []
    seen: set[str] = set()
    urls: list[str] = []
    for match in URL_REGEX.findall(text):
        cleaned = match.rstrip(".,;:!?")
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            urls.append(cleaned)
    return urls


def sanitize_filename(filename: str) -> str:
    """Keep filename safe for local disk storage while preserving extension."""
    name = Path(filename or "file").name.strip()
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name)
    return name or "file"


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


class SessionStore:
    """Manages session_data/ messages and uploaded files for the active boot session."""

    def __init__(self, clear_on_init: bool = True) -> None:
        self._lock = asyncio.Lock()
        self.session_started_at = now_iso()
        self.messages: list[dict[str, Any]] = []
        if clear_on_init:
            self.reset_sync()
        else:
            self._ensure_dirs()
            self._load_sync()

    def _ensure_dirs(self) -> None:
        SESSION_DIR.mkdir(parents=True, exist_ok=True)
        FILES_DIR.mkdir(parents=True, exist_ok=True)

    def reset_sync(self) -> None:
        if SESSION_DIR.exists():
            shutil.rmtree(SESSION_DIR, ignore_errors=True)
        self._ensure_dirs()
        self.messages = []
        self.session_started_at = now_iso()
        self._save_sync()

    def _load_sync(self) -> None:
        if MESSAGES_FILE.exists():
            try:
                data = json.loads(MESSAGES_FILE.read_text(encoding="utf-8"))
                self.messages = data.get("messages", [])
                self.session_started_at = data.get("session_started_at", now_iso())
            except Exception:
                self.messages = []
        else:
            self._save_sync()

    def _save_sync(self) -> None:
        self._ensure_dirs()
        payload = {
            "session_started_at": self.session_started_at,
            "messages": self.messages,
        }
        tmp = MESSAGES_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, MESSAGES_FILE)

    async def add_message(self, message: dict[str, Any]) -> dict[str, Any]:
        async with self._lock:
            self.messages.append(message)
            self._save_sync()
            return message

    async def get_snapshot(self) -> dict[str, Any]:
        async with self._lock:
            return {
                "session_started_at": self.session_started_at,
                "messages": list(self.messages),
            }

    async def clear(self) -> str:
        async with self._lock:
            self.reset_sync()
            return self.session_started_at


class ConnectionManager:
    """Tracks connected WebSocket browsers and broadcasts messages & presence."""

    def __init__(self) -> None:
        self._clients: dict[WebSocket, dict[str, Any]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._clients[ws] = {
                "client_id": str(uuid.uuid4()),
                "sender_name": "Guest",
                "sender_color": "#6366f1",
                "connected_at": now_iso(),
            }

    async def update_client(self, ws: WebSocket, info: dict[str, Any]) -> None:
        async with self._lock:
            if ws in self._clients:
                if info.get("client_id"):
                    self._clients[ws]["client_id"] = str(info["client_id"])[:64]
                if info.get("sender_name"):
                    self._clients[ws]["sender_name"] = str(info["sender_name"]).strip()[:40] or "Guest"
                if info.get("sender_color"):
                    self._clients[ws]["sender_color"] = str(info["sender_color"]).strip()[:20]

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            self._clients.pop(ws, None)

    async def list_presence(self) -> list[dict[str, Any]]:
        async with self._lock:
            # Deduplicate multiple tabs from the same client_id while preserving count
            by_id: dict[str, dict[str, Any]] = {}
            for meta in self._clients.values():
                cid = meta["client_id"]
                by_id[cid] = {
                    "client_id": cid,
                    "sender_name": meta["sender_name"],
                    "sender_color": meta["sender_color"],
                }
            return list(by_id.values())

    async def broadcast(self, payload: dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._clients.keys())
        dead: list[WebSocket] = []
        text = json.dumps(payload, ensure_ascii=False)
        for ws in targets:
            try:
                await ws.send_text(text)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._clients.pop(ws, None)


def create_app(port: int = DEFAULT_PORT, keep_session: bool = False) -> FastAPI:
    store = SessionStore(clear_on_init=not keep_session)
    manager = ConnectionManager()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield

    app = FastAPI(title="TossMe", lifespan=lifespan)
    app.state.port = port
    app.state.store = store
    app.state.manager = manager

    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/", response_class=HTMLResponse)
    async def index() -> Response:
        index_path = STATIC_DIR / "index.html"
        return FileResponse(
            index_path,
            headers={"Cache-Control": "no-store, must-revalidate"},
        )

    @app.get("/favicon.ico")
    async def favicon() -> Response:
        svg = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
            '<defs>'
            '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0%" stop-color="#4f46e5"/>'
            '<stop offset="55%" stop-color="#7c3aed"/>'
            '<stop offset="100%" stop-color="#06b6d4"/>'
            '</linearGradient>'
            '<linearGradient id="bag" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0%" stop-color="#ff4d6d"/>'
            '<stop offset="55%" stop-color="#ff8533"/>'
            '<stop offset="100%" stop-color="#ffd166"/>'
            '</linearGradient>'
            '</defs>'
            '<rect x="3" y="3" width="58" height="58" rx="16" fill="url(#bg)"/>'
            '<path d="M5 55 Q15 44 27 37" fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round"/>'
            '<path d="M5 40 Q13 33 22 28" fill="none" stroke="#bae6fd" stroke-width="3.6" stroke-linecap="round"/>'
            '<path d="M18 57 Q27 49 37 42" fill="none" stroke="#fef08a" stroke-width="3.6" stroke-linecap="round"/>'
            '<path d="M28 10 Q43 6 55 11 Q60 25 54 38 Q39 42 26 36 Q22 22 28 10 Z" fill="url(#bag)" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>'
            '<path d="M31 14 Q42 11 51 15 Q54 25 50 34 Q39 37 30 33 Q27 23 31 14 Z" fill="none" stroke="#fff7ed" stroke-width="1.8" stroke-dasharray="4 3" stroke-linecap="round" opacity="0.9"/>'
            "</svg>"
        )
        return Response(content=svg, media_type="image/svg+xml")

    @app.get("/api/health")
    async def health() -> dict[str, Any]:
        snap = await store.get_snapshot()
        return {
            "status": "ok",
            "port": app.state.port,
            "session_started_at": snap["session_started_at"],
            "message_count": len(snap["messages"]),
        }

    @app.get("/api/network-info")
    async def network_info() -> dict[str, Any]:
        addresses = detect_lan_addresses(app.state.port)
        primary_url = (
            addresses[0]["url"]
            if addresses
            else f"http://localhost:{app.state.port}"
        )
        return {
            "port": app.state.port,
            "hostname": socket.gethostname(),
            "primary_url": primary_url,
            "addresses": addresses,
            "session_started_at": store.session_started_at,
        }

    @app.get("/api/qr")
    async def qr_code(url: str = Query(..., min_length=1, max_length=512)) -> Response:
        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=8,
            border=2,
        )
        qr.add_data(url)
        qr.make(fit=True)
        img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
        buf = io.BytesIO()
        img.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="image/svg+xml",
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/api/messages")
    async def get_messages() -> dict[str, Any]:
        snap = await store.get_snapshot()
        snap["online_clients"] = await manager.list_presence()
        return snap

    @app.post("/api/messages")
    async def post_message(payload: dict[str, Any]) -> JSONResponse:
        text = str(payload.get("text", "")).strip()
        if not text:
            raise HTTPException(status_code=400, detail="Message text cannot be empty.")
        message = build_text_message(
            text=text,
            sender_id=str(payload.get("sender_id") or uuid.uuid4()),
            sender_name=str(payload.get("sender_name") or "Guest"),
            sender_color=str(payload.get("sender_color") or "#6366f1"),
        )
        await store.add_message(message)
        await manager.broadcast({"type": "new_message", "message": message})
        return JSONResponse({"message": message}, status_code=201)

    @app.post("/api/upload")
    async def upload_file(
        file: UploadFile = File(...),
        sender_id: str = Form("anonymous"),
        sender_name: str = Form("Guest"),
        sender_color: str = Form("#6366f1"),
        caption: str = Form(""),
        kind: str = Form("auto"),
    ) -> JSONResponse:
        safe_name = sanitize_filename(file.filename or "upload.bin")
        file_id = str(uuid.uuid4())[:12]
        stored_name = f"{file_id}_{safe_name}"
        dest_path = FILES_DIR / stored_name

        total_bytes = 0
        try:
            with open(dest_path, "wb") as out:
                while True:
                    chunk = await file.read(UPLOAD_CHUNK_SIZE)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if total_bytes > MAX_FILE_SIZE:
                        out.close()
                        dest_path.unlink(missing_ok=True)
                        raise HTTPException(
                            status_code=413,
                            detail="File exceeds the 500 MB upload limit.",
                        )
                    out.write(chunk)
        except HTTPException:
            raise
        except Exception as exc:
            dest_path.unlink(missing_ok=True)
            raise HTTPException(status_code=500, detail=f"Upload failed: {exc}") from exc
        finally:
            await file.close()

        if total_bytes == 0:
            dest_path.unlink(missing_ok=True)
            raise HTTPException(status_code=400, detail="Cannot upload an empty file.")

        guessed_mime, _ = mimetypes.guess_type(safe_name)
        mime = (file.content_type or guessed_mime or "application/octet-stream").split(";")[0].strip()
        ext = Path(safe_name).suffix.lower()
        is_image = mime.startswith("image/") or ext in IMAGE_EXTENSIONS
        msg_type = "image" if (kind == "image" or is_image) else "file"

        clean_caption = caption.strip()
        message = {
            "id": str(uuid.uuid4()),
            "type": msg_type,
            "sender_id": str(sender_id)[:64],
            "sender_name": str(sender_name).strip()[:40] or "Guest",
            "sender_color": str(sender_color).strip()[:20] or "#6366f1",
            "text": clean_caption,
            "urls": extract_urls(clean_caption),
            "file": {
                "id": file_id,
                "name": safe_name,
                "stored_name": stored_name,
                "size": total_bytes,
                "mime": mime,
                "is_image": is_image,
                "url": f"/api/files/{urllib.parse.quote(stored_name)}",
            },
            "created_at": now_iso(),
        }
        await store.add_message(message)
        await manager.broadcast({"type": "new_message", "message": message})
        return JSONResponse({"message": message}, status_code=201)

    @app.get("/api/files/{stored_name}")
    async def get_file(
        stored_name: str,
        download: bool = Query(False),
    ) -> Response:
        safe_stored = Path(stored_name).name
        target = (FILES_DIR / safe_stored).resolve()
        if not target.is_file() or target.parent != FILES_DIR.resolve():
            raise HTTPException(status_code=404, detail="File not found.")

        # Strip "<id>_" prefix to recover original filename
        original_name = safe_stored.split("_", 1)[1] if "_" in safe_stored else safe_stored
        mime, _ = mimetypes.guess_type(original_name)
        media_type = mime or "application/octet-stream"
        encoded_name = urllib.parse.quote(original_name)
        disposition_type = "attachment" if download else "inline"
        headers = {
            "Content-Disposition": f"{disposition_type}; filename*=UTF-8''{encoded_name}",
            "X-Content-Type-Options": "nosniff",
        }
        return FileResponse(target, media_type=media_type, headers=headers)

    @app.delete("/api/session")
    async def clear_session() -> dict[str, Any]:
        new_started_at = await store.clear()
        await manager.broadcast({
            "type": "session_cleared",
            "session_started_at": new_started_at,
        })
        return {"status": "cleared", "session_started_at": new_started_at}

    @app.websocket("/ws")
    async def websocket_endpoint(ws: WebSocket) -> None:
        await manager.connect(ws)
        try:
            while True:
                raw = await ws.receive_text()
                try:
                    data = json.loads(raw)
                except json.JSONDecodeError:
                    continue

                msg_type = data.get("type")
                if msg_type == "ping":
                    await ws.send_text('{"type":"pong"}')
                elif msg_type == "hello":
                    await manager.update_client(ws, data)
                    clients = await manager.list_presence()
                    await manager.broadcast({"type": "presence", "clients": clients})
                elif msg_type == "message":
                    text = str(data.get("text", "")).strip()
                    if not text:
                        continue
                    await manager.update_client(ws, data)
                    message = build_text_message(
                        text=text,
                        sender_id=str(data.get("sender_id") or uuid.uuid4()),
                        sender_name=str(data.get("sender_name") or "Guest"),
                        sender_color=str(data.get("sender_color") or "#6366f1"),
                    )
                    await store.add_message(message)
                    await manager.broadcast({"type": "new_message", "message": message})
        except WebSocketDisconnect:
            pass
        finally:
            await manager.disconnect(ws)
            clients = await manager.list_presence()
            await manager.broadcast({"type": "presence", "clients": clients})

    return app


def build_text_message(
    text: str,
    sender_id: str,
    sender_name: str,
    sender_color: str,
) -> dict[str, Any]:
    return {
        "id": str(uuid.uuid4()),
        "type": "text",
        "sender_id": str(sender_id)[:64],
        "sender_name": str(sender_name).strip()[:40] or "Guest",
        "sender_color": str(sender_color).strip()[:20] or "#6366f1",
        "text": text,
        "urls": extract_urls(text),
        "file": None,
        "created_at": now_iso(),
    }


def print_startup_banner(port: int, addresses: list[dict[str, Any]]) -> None:
    line = "=" * 62
    print(f"\n{line}")
    print("  TossMe Server is running!")
    print(f"  This PC:         http://localhost:{port}")
    if addresses:
        for idx, addr in enumerate(addresses):
            tag = " [PRIMARY]" if addr.get("is_primary") else (" [virtual]" if addr.get("is_virtual") else "")
            prefix = "  Other Devices:   " if idx == 0 else "                   "
            print(f"{prefix}{addr['url']}  ({addr['interface']}{tag})")
    else:
        print("  Other Devices:   No active LAN IPv4 address detected.")
    print(f"  Session Folder:  {SESSION_DIR}")
    print(f"{line}\n", flush=True)


def parse_args() -> argparse.Namespace:
    default_port = int(os.environ.get("LAN_DROP_PORT") or os.environ.get("PORT") or DEFAULT_PORT)
    parser = argparse.ArgumentParser(description="LAN Drop — Self-hosted LAN messaging, screenshot, and file-drop server")
    parser.add_argument("--host", default="0.0.0.0", help="Host interface to bind (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=default_port, help=f"Port to listen on (default: {default_port})")
    parser.add_argument("--keep-session", action="store_true", help="Do not wipe session_data/ on startup")
    return parser.parse_args()


def main() -> None:
    setup_logging_for_windowless()
    args = parse_args()
    addresses = detect_lan_addresses(args.port)
    print_startup_banner(args.port, addresses)

    app = create_app(port=args.port, keep_session=args.keep_session)
    uvicorn.run(
        app,
        host=args.host,
        port=args.port,
        log_level="info",
        use_colors=False,
        ws_ping_interval=25,
        ws_ping_timeout=25,
    )


if __name__ == "__main__":
    main()
