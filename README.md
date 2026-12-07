# TossMe

<img width="1482" height="824" alt="image" src="https://github.com/user-attachments/assets/84754e0e-80e4-45e3-aa08-abc911705733" />


**Lightweight local LAN quick-send utility for Windows PCs** — share messages, pasted screenshots (`Ctrl+V`), links, and files up to 500 MB across your home network with zero client installation on other PCs, iPhones, or Android devices.

My offspring and I often want to quickly pass a URL, screenshot or small file between us when at home.  Google Messages for Web constantly drops my phone in Chrome, so I chose to create a lightweight browser based chat app so that we can keep a tab open to do this any time.  It's strictly home LAN for no security concerns (fork away if you want to add that) and includes a pop out URL and QR code to quickly connect in from other computer browsers including a phone or tablet on your LAN.  On a phone, it hides some of the settings behind a gear icon to preserve screen space for the chat.  Light, dark and sepia tone modes, optional notifications/sound, enter a name and color and chat away, nothing grandiose, just simple, intuitive and quick communication in the household!

It's named TossMe for ease of use in conversation: "toss me that URL", "I'll toss you the screenshot"...

One page manual at bottom has a screenshot and callouts to make you an expert in 2 minutes.  Enjoy!

---

## What TossMe Does

- **Zero-Install Clients:** Host on one Windows PC and open `http://<HOST-LAN-IP>:8765` in Chrome, Edge, or Safari on any other PC, iPhone, or Android phone on your Wi-Fi / LAN.
- **Auto LAN IP & QR Connect:** Automatically detects the host PC's active LAN IPv4 address(es) and generates a scannable QR code inside the **Connect Devices** panel.
- **Instant Screenshot Paste (`Ctrl+V`):** Paste clipboard screenshots anywhere in the window to upload an inline thumbnail with a full-resolution lightbox and one-click Download.
- **Drag-and-Drop & Mobile File Picker (up to 500 MB):** Stream files directly from Windows Explorer or mobile browsers with live upload progress bars, file-type icons, and size badges.
- **Smart URL Link Cards:** Detects `http://` and `https://` links, opens them cleanly in a new tab, and provides one-click **Copy Link** buttons.
- **Pinned-Tab Alerting:** Features a custom bean-bag icon, dynamic SVG favicon, and flashing tab title (`● NEW MESSAGE — TossMe`) when new items arrive while the tab is unfocused, plus optional desktop notifications and chime audio.
- **3 Built-In Color Themes:** Switch per device between **Daylight Colorful**, **Dark Mode** (`#12151c`), and **Warm Sepia (Night)** (`#1e1914`), saved in `localStorage`.
- **Phone-Friendly Single-Row Header:** Automatically detects Android and narrow (`<= 760px`) screens, tucking theme, alerts, profile, and Connect Devices behind a clean **Settings gear** pop-out while keeping **TossMe**, live status, and **Clear** on one top row.
- **Ephemeral Boot Session:** Stores messages and uploads in local `session_data/` and clears automatically on host restart/reboot (or anytime via the **Clear** button).

---

## System Requirements

### Host PC
- **OS:** Windows 10 or Windows 11 (64-bit)
- **Using the `.msi` Installer:** No Python or extra runtime required (bundled standalone)
- **Running from Source:** Python 3.12+ (`uv` or `pip`)
- **Network:** Private home/office Wi-Fi or Ethernet LAN (TCP port `8765` by default, configurable)

### Client Devices (No Install Required)
- Any modern browser on **Windows / macOS / Linux** (Chrome, Edge, Firefox) or **mobile** (Chrome on Android, Safari on iOS)

---

## Installation & Quick Start

### Option 1: Windows `.msi` Installer (Recommended)

1. Download **`TossMe-1.0.0-win64.msi`** (and the 1-page **`TossMe_Manual.pdf`**) from the [Latest Release](../../releases/latest).
2. Double-click **`TossMe-1.0.0-win64.msi`** and complete the Windows Installer wizard.
   - Installs to `C:\Program Files\TossMe\` and creates **TossMe** shortcuts on your Desktop and Start Menu.
   - Includes the 1-page visual quick-start guide (**Start Menu → TossMe → TossMe Quick-Start Manual** or [`docs/TossMe_Manual.pdf`](docs/TossMe_Manual.pdf)).
3. Launch **TossMe** from the Desktop or Start Menu. It starts the server silently in the background and opens `http://localhost:8765`.
4. *(Optional — Run on Windows Startup + Allow LAN Traffic)* Run **Setup Windows Autostart & Firewall** from the Start Menu (or right-click `setup_windows_autostart.bat` → **Run as administrator**) to:
   - Add an inbound Windows Firewall rule (`TossMe (TCP 8765)`) for **Private** networks.
   - Register a Task Scheduler startup job (`TossMe-Server`) that launches `TossMeServer.exe` silently when Windows starts.

### Option 2: Run from Source

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python.exe server.py --port 8765
```

To rebuild the `.msi` installer from source:

```powershell
powershell -ExecutionPolicy Bypass -File build_msi.ps1
```

---

## Documentation

See the illustrated 1-page quick-start guide in [`docs/TossMe_Manual.pdf`](docs/TossMe_Manual.pdf) for annotated UI callouts, keyboard shortcuts (`Enter`, `Shift+Enter`, `Ctrl+V`), and phone connection steps.
