(() => {
  "use strict";

  const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500 MB
  const URL_PATTERN = /https?:\/\/[^\s<>"'`)\]]+/gi;
  const BASE_TITLE = "TossMe";
  const ALERT_TITLE = "● NEW MESSAGE — TossMe";

  const ACCENT_PALETTE = [
    "#6366f1", // Indigo
    "#ec4899", // Pink
    "#10b981", // Emerald
    "#f59e0b", // Amber
    "#0ea5e9", // Sky
    "#8b5cf6", // Violet
    "#ef4444", // Coral Red
    "#14b8a6", // Teal
    "#f97316", // Orange
    "#84cc16", // Lime
  ];

  const STORAGE_KEYS = {
    theme: "landrop_theme",
    profile: "landrop_profile",
    notify: "landrop_notify",
    sound: "landrop_sound",
  };

  // DOM Elements
  const faviconEl = document.getElementById("dynamic-favicon");
  const wsDotEl = document.getElementById("ws-status-dot");
  const wsLabelEl = document.getElementById("ws-status-label");
  const onlineCountEl = document.getElementById("online-count-badge");
  const themeButtons = document.querySelectorAll(".theme-btn");
  const notifyToggleBtn = document.getElementById("notify-toggle-btn");
  const soundToggleBtn = document.getElementById("sound-toggle-btn");
  const soundOnIcon = document.getElementById("sound-on-icon");
  const soundOffIcon = document.getElementById("sound-off-icon");
  const profileBtn = document.getElementById("profile-btn");
  const profileColorDot = document.getElementById("profile-color-dot");
  const profileNameLabel = document.getElementById("profile-name-label");
  const connectDevicesBtn = document.getElementById("connect-devices-btn");
  const connectPanel = document.getElementById("connect-panel");
  const closeConnectBtn = document.getElementById("close-connect-btn");
  const lanAddressList = document.getElementById("lan-address-list");
  const onlineDevicesStrip = document.getElementById("online-devices-strip");
  const qrImage = document.getElementById("qr-image");
  const qrCaption = document.getElementById("qr-caption");
  const clearSessionBtn = document.getElementById("clear-session-btn");
  const settingsGearBtn = document.getElementById("settings-gear-btn");
  const collapsibleSettings = document.getElementById("collapsible-settings");
  const sessionDateLabel = document.getElementById("session-date-label");
  const messagesContainer = document.getElementById("messages-container");
  const emptyState = document.getElementById("empty-state");
  const jumpLatestBtn = document.getElementById("jump-latest-btn");
  const jumpUnreadBadge = document.getElementById("jump-unread-badge");
  const uploadQueueEl = document.getElementById("upload-queue");
  const fileInput = document.getElementById("file-input");
  const attachBtn = document.getElementById("attach-btn");
  const messageInput = document.getElementById("message-input");
  const sendBtn = document.getElementById("send-btn");
  const dropOverlay = document.getElementById("drop-overlay");
  const profileModal = document.getElementById("profile-modal");
  const closeProfileModalBtn = document.getElementById("close-profile-modal");
  const profileForm = document.getElementById("profile-form");
  const displayNameInput = document.getElementById("display-name-input");
  const colorSwatchesEl = document.getElementById("color-swatches");
  const clearModal = document.getElementById("clear-modal");
  const cancelClearBtn = document.getElementById("cancel-clear-btn");
  const confirmClearBtn = document.getElementById("confirm-clear-btn");
  const lightboxModal = document.getElementById("lightbox-modal");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxFilename = document.getElementById("lightbox-filename");
  const lightboxFilesize = document.getElementById("lightbox-filesize");
  const lightboxDownload = document.getElementById("lightbox-download");
  const lightboxCloseBtn = document.getElementById("lightbox-close");
  const toastContainer = document.getElementById("toast-container");

  // Application State
  let profile = loadProfile();
  let selectedColorDraft = profile ? profile.accentColor : ACCENT_PALETTE[0];
  let currentTheme = loadTheme();
  let notifyEnabled = localStorage.getItem(STORAGE_KEYS.notify) === "true";
  let soundEnabled = localStorage.getItem(STORAGE_KEYS.sound) !== "false";

  let ws = null;
  let wsReconnectDelay = 600;
  let wsPingTimer = null;
  let renderedMessageIds = new Set();
  let unreadWhileScrolled = 0;
  let flashTimer = null;
  let flashTick = false;
  let audioCtx = null;
  let dragDepth = 0;
  let selectedLanUrl = "";
  let networkInfoCache = null;

  // ---------- Initialization ----------
  function init() {
    applyTheme(currentTheme);
    renderFavicon(false);
    renderSoundState();
    renderNotifyState();
    renderColorSwatches();
    updateProfileHeader();

    if (!profile) {
      openProfileModal(false);
    }

    bindEvents();
    loadInitialMessages();
    loadNetworkInfo();
    connectWebSocket();
  }

  // ---------- Profile & Preferences ----------
  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "id-" + Math.random().toString(36).slice(2, 10) + "-" + Date.now().toString(36);
  }

  function loadProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.profile);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.displayName) {
        return {
          clientId: parsed.clientId || generateId(),
          displayName: String(parsed.displayName).slice(0, 40),
          accentColor: parsed.accentColor || ACCENT_PALETTE[0],
        };
      }
    } catch (_) {
      // ignore
    }
    return null;
  }

  function saveProfile(nextProfile) {
    profile = nextProfile;
    localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
    updateProfileHeader();
    sendWsHello();
  }

  function updateProfileHeader() {
    const active = profile || { displayName: "Set Name", accentColor: ACCENT_PALETTE[0] };
    profileNameLabel.textContent = active.displayName;
    profileColorDot.style.background = active.accentColor;
  }

  function loadTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    return ["colorful", "dark", "sepia"].includes(saved) ? saved : "colorful";
  }

  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem(STORAGE_KEYS.theme, theme);
    themeButtons.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.themeChoice === theme);
    });
    if (!flashTimer) {
      renderFavicon(false);
    }
  }

  function renderColorSwatches() {
    colorSwatchesEl.innerHTML = "";
    ACCENT_PALETTE.forEach((color) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "color-swatch" + (color === selectedColorDraft ? " selected" : "");
      btn.style.background = color;
      btn.setAttribute("aria-label", `Select color ${color}`);
      btn.addEventListener("click", () => {
        selectedColorDraft = color;
        colorSwatchesEl.querySelectorAll(".color-swatch").forEach((el) => {
          el.classList.toggle("selected", el === btn);
        });
      });
      colorSwatchesEl.appendChild(btn);
    });
  }

  function openProfileModal(allowClose) {
    selectedColorDraft = (profile && profile.accentColor) || ACCENT_PALETTE[Math.floor(Math.random() * ACCENT_PALETTE.length)];
    displayNameInput.value = profile ? profile.displayName : "";
    renderColorSwatches();
    closeProfileModalBtn.classList.toggle("hidden", !allowClose);
    profileModal.classList.remove("hidden");
    setTimeout(() => displayNameInput.focus(), 40);
  }

  function closeProfileModal() {
    if (!profile) return;
    profileModal.classList.add("hidden");
  }

  // ---------- Dynamic SVG Favicon & Tab Alerting ----------
  function buildFaviconSvg(alertMode) {
    const bgDefs = alertMode
      ? `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#e11d48"/><stop offset="100%" stop-color="#f97316"/></linearGradient>`
      : `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4f46e5"/><stop offset="55%" stop-color="#7c3aed"/><stop offset="100%" stop-color="#06b6d4"/></linearGradient>`;
    const badgeDot = alertMode
      ? `<circle cx="52" cy="12" r="9" fill="#fde047" stroke="#ffffff" stroke-width="3"/>`
      : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        ${bgDefs}
        <linearGradient id="bag" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#ff4d6d"/>
          <stop offset="55%" stop-color="#ff8533"/>
          <stop offset="100%" stop-color="#ffd166"/>
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="16" fill="url(#bg)"/>
      <path d="M5 55 Q15 44 27 37" fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round"/>
      <path d="M5 40 Q13 33 22 28" fill="none" stroke="#bae6fd" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M18 57 Q27 49 37 42" fill="none" stroke="#fef08a" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M28 10 Q43 6 55 11 Q60 25 54 38 Q39 42 26 36 Q22 22 28 10 Z" fill="url(#bag)" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
      <path d="M31 14 Q42 11 51 15 Q54 25 50 34 Q39 37 30 33 Q27 23 31 14 Z" fill="none" stroke="#fff7ed" stroke-width="1.8" stroke-dasharray="4 3" stroke-linecap="round" opacity="0.9"/>
      ${badgeDot}
    </svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  function renderFavicon(alertMode) {
    faviconEl.href = buildFaviconSvg(alertMode);
  }

  function isTabUnfocused() {
    return document.hidden || !document.hasFocus();
  }

  function startTabAlert() {
    if (flashTimer) return;
    flashTick = true;
    document.title = ALERT_TITLE;
    renderFavicon(true);
    flashTimer = setInterval(() => {
      flashTick = !flashTick;
      document.title = flashTick ? ALERT_TITLE : BASE_TITLE;
      renderFavicon(flashTick);
    }, 850);
  }

  function clearTabAlert() {
    if (flashTimer) {
      clearInterval(flashTimer);
      flashTimer = null;
    }
    flashTick = false;
    if (document.title !== BASE_TITLE) {
      document.title = BASE_TITLE;
    }
    renderFavicon(false);
  }

  // ---------- Audio Chime & Desktop Notifications ----------
  function unlockAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) {
        audioCtx = new Ctx();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
    } catch (_) {
      // ignore
    }
  }

  function playGentleChime() {
    if (!soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      const now = audioCtx.currentTime;
      const notes = [587.33, 880.0]; // D5 -> A5 gentle fifth
      notes.forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(0.055, now + idx * 0.09 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.34);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.36);
      });
    } catch (_) {
      // ignore audio restrictions
    }
  }

  function renderSoundState() {
    soundToggleBtn.setAttribute("aria-pressed", String(soundEnabled));
    soundToggleBtn.classList.toggle("muted", !soundEnabled);
    soundToggleBtn.classList.toggle("active", soundEnabled);
    soundOnIcon.classList.toggle("hidden", !soundEnabled);
    soundOffIcon.classList.toggle("hidden", soundEnabled);
  }

  function renderNotifyState() {
    notifyToggleBtn.setAttribute("aria-pressed", String(notifyEnabled));
    notifyToggleBtn.classList.toggle("active", notifyEnabled);
  }

  async function toggleDesktopNotifications() {
    if (!("Notification" in window)) {
      showToast("Desktop notifications are not supported in this browser.");
      return;
    }
    if (!notifyEnabled) {
      if (Notification.permission === "default") {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") {
          showToast("Notification permission was not granted.");
          notifyEnabled = false;
          localStorage.setItem(STORAGE_KEYS.notify, "false");
          renderNotifyState();
          return;
        }
      } else if (Notification.permission === "denied") {
        showToast("Notifications are blocked in your browser site settings.");
        return;
      }
      notifyEnabled = true;
      showToast("Desktop notifications enabled.");
    } else {
      notifyEnabled = false;
      showToast("Desktop notifications paused.");
    }
    localStorage.setItem(STORAGE_KEYS.notify, String(notifyEnabled));
    renderNotifyState();
  }

  function maybeFireDesktopNotification(message) {
    if (!notifyEnabled || !isTabUnfocused()) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    let body = message.text || "";
    if (!body && message.file) {
      body = message.type === "image" ? `Shared screenshot: ${message.file.name}` : `Shared file: ${message.file.name}`;
    }
    try {
      const notif = new Notification(`${message.sender_name} · TossMe`, {
        body: body.slice(0, 140),
        tag: "lan-drop-msg",
      });
      notif.onclick = () => {
        window.focus();
        notif.close();
      };
    } catch (_) {
      // ignore
    }
  }

  // ---------- Networking & WebSocket ----------
  function setWsStatus(state, text) {
    wsDotEl.className = "ws-dot " + state;
    wsLabelEl.textContent = text;
  }

  function connectWebSocket() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}/ws`;
    setWsStatus("connecting", "Connecting…");

    try {
      ws = new WebSocket(wsUrl);
    } catch (_) {
      scheduleReconnect();
      return;
    }

    ws.addEventListener("open", () => {
      setWsStatus("connected", "Live");
      wsReconnectDelay = 600;
      sendWsHello();
      if (wsPingTimer) clearInterval(wsPingTimer);
      wsPingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send('{"type":"ping"}');
        }
      }, 20000);
    });

    ws.addEventListener("message", (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      if (data.type === "new_message" && data.message) {
        handleIncomingMessage(data.message);
      } else if (data.type === "presence" && Array.isArray(data.clients)) {
        renderPresence(data.clients);
      } else if (data.type === "session_cleared") {
        resetTimeline(data.session_started_at);
        showToast("Session cleared across all devices.");
      }
    });

    ws.addEventListener("close", () => {
      setWsStatus("disconnected", "Reconnecting…");
      if (wsPingTimer) {
        clearInterval(wsPingTimer);
        wsPingTimer = null;
      }
      scheduleReconnect();
    });

    ws.addEventListener("error", () => {
      if (ws) ws.close();
    });
  }

  function scheduleReconnect() {
    setTimeout(() => {
      loadInitialMessages();
      connectWebSocket();
    }, wsReconnectDelay);
    wsReconnectDelay = Math.min(wsReconnectDelay * 1.6, 5000);
  }

  function sendWsHello() {
    if (!ws || ws.readyState !== WebSocket.OPEN || !profile) return;
    ws.send(
      JSON.stringify({
        type: "hello",
        client_id: profile.clientId,
        sender_name: profile.displayName,
        sender_color: profile.accentColor,
      })
    );
  }

  async function loadInitialMessages() {
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      updateSessionHeader(data.session_started_at);
      if (Array.isArray(data.online_clients)) {
        renderPresence(data.online_clients);
      }
      if (Array.isArray(data.messages)) {
        const wasEmpty = renderedMessageIds.size === 0;
        data.messages.forEach((msg) => appendMessageIfNew(msg, false));
        if (wasEmpty && data.messages.length > 0) {
          scrollToBottom(false);
        }
      }
    } catch (_) {
      // ignore transient error
    }
  }

  async function loadNetworkInfo() {
    try {
      const res = await fetch("/api/network-info", { cache: "no-store" });
      if (!res.ok) return;
      networkInfoCache = await res.json();
      renderNetworkInfo(networkInfoCache);
    } catch (_) {
      // ignore
    }
  }

  function renderNetworkInfo(info) {
    lanAddressList.innerHTML = "";
    const addrs = info.addresses && info.addresses.length
      ? info.addresses
      : [{ ip: window.location.hostname, interface: "Current Host", url: info.primary_url, is_primary: true }];

    if (!selectedLanUrl || !addrs.some((a) => a.url === selectedLanUrl)) {
      selectedLanUrl = addrs[0].url;
    }

    addrs.forEach((addr) => {
      const row = document.createElement("div");
      row.className = "lan-address-row" + (addr.url === selectedLanUrl ? " selected" : "");
      row.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        selectedLanUrl = addr.url;
        renderNetworkInfo(info);
      });

      const left = document.createElement("div");
      left.className = "lan-addr-left";
      const urlSpan = document.createElement("span");
      urlSpan.className = "lan-addr-url";
      urlSpan.textContent = addr.url;

      const metaSpan = document.createElement("span");
      metaSpan.className = "lan-addr-meta";
      const tags = [addr.interface];
      if (addr.is_primary) tags.push("Primary LAN");
      if (addr.is_virtual) tags.push("Virtual Adapter");
      metaSpan.textContent = tags.join(" · ");

      left.append(urlSpan, metaSpan);

      const actions = document.createElement("div");
      actions.className = "lan-addr-actions";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "mini-btn";
      copyBtn.textContent = "Copy URL";
      copyBtn.addEventListener("click", () => copyWithButtonFeedback(addr.url, copyBtn, "Copied!"));
      actions.appendChild(copyBtn);

      row.append(left, actions);
      lanAddressList.appendChild(row);
    });

    qrImage.src = `/api/qr?url=${encodeURIComponent(selectedLanUrl)}`;
    qrCaption.textContent = `Scan to open ${selectedLanUrl}`;
  }

  function renderPresence(clients) {
    const count = Math.max(clients.length, 1);
    onlineCountEl.textContent = `${count} online`;

    onlineDevicesStrip.innerHTML = "";
    clients.forEach((client) => {
      const chip = document.createElement("span");
      chip.className = "device-chip";
      const dot = document.createElement("span");
      dot.className = "device-chip-dot";
      dot.style.background = client.sender_color || "#6366f1";
      const label = document.createElement("span");
      label.textContent = client.sender_name || "Guest";
      chip.append(dot, label);
      onlineDevicesStrip.appendChild(chip);
    });
  }

  function updateSessionHeader(iso) {
    if (!iso) return;
    try {
      const d = new Date(iso);
      const formatted = d.toLocaleString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
      sessionDateLabel.textContent = `Session started ${formatted}`;
    } catch (_) {
      sessionDateLabel.textContent = "Current Boot Session";
    }
  }

  // ---------- Messages & Rendering ----------
  function isNearBottom() {
    const gap = messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight;
    return gap < 120;
  }

  function scrollToBottom(smooth = true) {
    messagesContainer.scrollTo({
      top: messagesContainer.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    });
    unreadWhileScrolled = 0;
    updateJumpButton();
  }

  function updateJumpButton() {
    const nearBottom = isNearBottom();
    jumpLatestBtn.classList.toggle("hidden", nearBottom);
    if (nearBottom) {
      unreadWhileScrolled = 0;
    }
    jumpUnreadBadge.classList.toggle("hidden", unreadWhileScrolled === 0);
    jumpUnreadBadge.textContent = String(unreadWhileScrolled);
  }

  function handleIncomingMessage(message) {
    const wasNew = appendMessageIfNew(message, true);
    if (!wasNew) return;

    const isMine = profile && message.sender_id === profile.clientId;
    if (isTabUnfocused()) {
      startTabAlert();
      if (!isMine) {
        playGentleChime();
        maybeFireDesktopNotification(message);
      }
    } else if (!isMine) {
      playGentleChime();
    }
  }

  function appendMessageIfNew(message, fromLiveEvent) {
    if (!message || !message.id || renderedMessageIds.has(message.id)) {
      return false;
    }
    const shouldStickToBottom =
      !fromLiveEvent || isNearBottom() || (profile && message.sender_id === profile.clientId);

    renderedMessageIds.add(message.id);
    emptyState.classList.add("hidden");

    const card = buildMessageCard(message);
    messagesContainer.appendChild(card);

    if (shouldStickToBottom) {
      scrollToBottom(fromLiveEvent);
    } else {
      unreadWhileScrolled += 1;
      updateJumpButton();
    }
    return true;
  }

  function resetTimeline(newStartedAt) {
    renderedMessageIds.clear();
    messagesContainer.querySelectorAll(".message-card").forEach((el) => el.remove());
    emptyState.classList.remove("hidden");
    unreadWhileScrolled = 0;
    updateJumpButton();
    updateSessionHeader(newStartedAt);
    clearTabAlert();
  }

  function buildMessageCard(msg) {
    const card = document.createElement("article");
    card.className = "message-card";
    card.dataset.messageId = msg.id;
    const senderColor = msg.sender_color || "#6366f1";
    card.style.setProperty("--sender-color", senderColor);

    const isMine = profile && msg.sender_id === profile.clientId;

    // Header
    const header = document.createElement("div");
    header.className = "message-header";

    const senderInfo = document.createElement("div");
    senderInfo.className = "sender-info";

    const avatar = document.createElement("div");
    avatar.className = "sender-avatar";
    avatar.textContent = (msg.sender_name || "G").trim().charAt(0).toUpperCase();

    const badge = document.createElement("span");
    badge.className = "sender-badge";
    badge.textContent = msg.sender_name || "Guest";

    senderInfo.append(avatar, badge);
    if (isMine) {
      const you = document.createElement("span");
      you.className = "you-tag";
      you.textContent = "(You)";
      senderInfo.appendChild(you);
    }

    const metaActions = document.createElement("div");
    metaActions.className = "message-meta-actions";

    const timeEl = document.createElement("time");
    timeEl.className = "msg-time";
    timeEl.textContent = formatTime(msg.created_at);
    metaActions.appendChild(timeEl);

    const copyTextTarget = msg.text || (msg.file ? `${window.location.origin}${msg.file.url}` : "");
    if (copyTextTarget) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "msg-copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.title = "Copy message text";
      copyBtn.addEventListener("click", () => copyWithButtonFeedback(copyTextTarget, copyBtn, "Copied!"));
      metaActions.appendChild(copyBtn);
    }

    header.append(senderInfo, metaActions);
    card.appendChild(header);

    // Message Text (with clickable URLs)
    if (msg.text) {
      const body = document.createElement("div");
      body.className = "message-body";
      renderRichText(body, msg.text);
      card.appendChild(body);
    }

    // Smart URL Link Cards
    const urls = Array.isArray(msg.urls) ? msg.urls : [];
    if (urls.length > 0) {
      const linksWrap = document.createElement("div");
      linksWrap.className = "link-cards-list";
      urls.forEach((rawUrl) => {
        linksWrap.appendChild(buildLinkCard(rawUrl));
      });
      card.appendChild(linksWrap);
    }

    // File / Screenshot Attachment
    if (msg.file) {
      if (msg.file.is_image) {
        card.appendChild(buildImageAttachment(msg.file));
      } else {
        card.appendChild(buildFileAttachment(msg.file));
      }
    }

    return card;
  }

  function renderRichText(container, text) {
    URL_PATTERN.lastIndex = 0;
    let lastIndex = 0;
    let match;
    while ((match = URL_PATTERN.exec(text)) !== null) {
      const fullMatch = match[0];
      const cleaned = fullMatch.replace(/[.,;:!?]+$/, "");
      const trailing = fullMatch.slice(cleaned.length);

      if (match.index > lastIndex) {
        container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }

      const anchor = document.createElement("a");
      anchor.href = cleaned;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = cleaned;
      container.appendChild(anchor);

      if (trailing) {
        container.appendChild(document.createTextNode(trailing));
      }
      lastIndex = match.index + fullMatch.length;
    }

    if (lastIndex < text.length) {
      container.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
  }

  function buildLinkCard(rawUrl) {
    const card = document.createElement("div");
    card.className = "link-card";

    let host = rawUrl;
    try {
      host = new URL(rawUrl).host;
    } catch (_) {
      // keep rawUrl
    }

    const mainLink = document.createElement("a");
    mainLink.className = "link-card-main";
    mainLink.href = rawUrl;
    mainLink.target = "_blank";
    mainLink.rel = "noopener noreferrer";

    const globe = document.createElement("div");
    globe.className = "link-globe";
    globe.textContent = host.replace(/^www\./, "").charAt(0).toUpperCase() || "↗";

    const textCol = document.createElement("div");
    textCol.className = "link-card-text";
    const hostEl = document.createElement("span");
    hostEl.className = "link-card-host";
    hostEl.textContent = host;
    const urlEl = document.createElement("span");
    urlEl.className = "link-card-url";
    urlEl.textContent = rawUrl;
    textCol.append(hostEl, urlEl);

    mainLink.append(globe, textCol);

    const actions = document.createElement("div");
    actions.className = "link-card-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "mini-btn";
    copyBtn.textContent = "Copy Link";
    copyBtn.addEventListener("click", () => copyWithButtonFeedback(rawUrl, copyBtn, "Copied!"));

    const openLink = document.createElement("a");
    openLink.className = "mini-btn";
    openLink.href = rawUrl;
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    openLink.style.textDecoration = "none";
    openLink.textContent = "Open ↗";

    actions.append(copyBtn, openLink);
    card.append(mainLink, actions);
    return card;
  }

  function buildImageAttachment(file) {
    const wrap = document.createElement("div");
    wrap.className = "image-attachment";

    const thumbBtn = document.createElement("button");
    thumbBtn.type = "button";
    thumbBtn.className = "image-thumb-btn";
    thumbBtn.title = "Click to view full resolution";

    const img = document.createElement("img");
    img.src = file.url;
    img.alt = file.name;
    img.loading = "lazy";
    thumbBtn.appendChild(img);
    thumbBtn.addEventListener("click", () => openLightbox(file));

    const metaRow = document.createElement("div");
    metaRow.className = "attachment-meta-row";

    const nameSpan = document.createElement("span");
    nameSpan.textContent = file.name;

    const sizeBadge = document.createElement("span");
    sizeBadge.className = "file-size-badge";
    sizeBadge.textContent = formatBytes(file.size);

    const dlLink = document.createElement("a");
    dlLink.className = "mini-btn";
    dlLink.href = `${file.url}?download=1`;
    dlLink.download = file.name;
    dlLink.style.textDecoration = "none";
    dlLink.textContent = "Download";

    metaRow.append(nameSpan, sizeBadge, dlLink);
    wrap.append(thumbBtn, metaRow);
    return wrap;
  }

  function buildFileAttachment(file) {
    const wrap = document.createElement("div");
    wrap.className = "file-attachment";

    const card = document.createElement("div");
    card.className = "file-card";

    const left = document.createElement("div");
    left.className = "file-card-left";

    const iconBadge = document.createElement("div");
    iconBadge.className = "file-type-badge";
    iconBadge.textContent = getFileEmoji(file.name, file.mime);

    const details = document.createElement("div");
    details.className = "file-details";

    const nameEl = document.createElement("div");
    nameEl.className = "file-name";
    nameEl.title = file.name;
    nameEl.textContent = file.name;

    const sizeBadge = document.createElement("span");
    sizeBadge.className = "file-size-badge";
    sizeBadge.textContent = formatBytes(file.size);

    details.append(nameEl, sizeBadge);
    left.append(iconBadge, details);

    const dlBtn = document.createElement("a");
    dlBtn.className = "download-btn";
    dlBtn.href = `${file.url}?download=1`;
    dlBtn.download = file.name;
    dlBtn.textContent = "Download";

    card.append(left, dlBtn);
    wrap.appendChild(card);
    return wrap;
  }

  // ---------- Sending Messages & Uploading Files ----------
  async function sendTextMessage() {
    if (!profile) {
      openProfileModal(false);
      return;
    }
    const text = messageInput.value.trim();
    if (!text) return;

    messageInput.value = "";
    autoResizeTextarea();

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "message",
          text,
          sender_id: profile.clientId,
          sender_name: profile.displayName,
          sender_color: profile.accentColor,
        })
      );
    } else {
      try {
        const res = await fetch("/api/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            sender_id: profile.clientId,
            sender_name: profile.displayName,
            sender_color: profile.accentColor,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.message) handleIncomingMessage(data.message);
        }
      } catch (_) {
        showToast("Failed to send message. Reconnecting…");
      }
    }
  }

  function uploadFiles(fileList, kind = "auto") {
    if (!profile) {
      openProfileModal(false);
      return;
    }
    const files = Array.from(fileList || []);
    files.forEach((file) => {
      if (file.size === 0) {
        showToast(`"${file.name}" is empty (0 bytes).`);
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        showToast(`"${file.name}" exceeds the 500 MB limit.`);
        return;
      }
      uploadSingleFile(file, kind);
    });
  }

  function uploadSingleFile(file, kind = "auto") {
    const itemEl = document.createElement("div");
    itemEl.className = "upload-item";

    const rowEl = document.createElement("div");
    rowEl.className = "upload-item-row";
    const nameEl = document.createElement("span");
    nameEl.textContent = `Uploading ${file.name} (${formatBytes(file.size)})`;
    const pctEl = document.createElement("span");
    pctEl.textContent = "0%";
    rowEl.append(nameEl, pctEl);

    const track = document.createElement("div");
    track.className = "upload-progress-track";
    const fill = document.createElement("div");
    fill.className = "upload-progress-fill";
    track.appendChild(fill);

    itemEl.append(rowEl, track);
    uploadQueueEl.appendChild(itemEl);
    uploadQueueEl.classList.remove("hidden");

    const formData = new FormData();
    formData.append("file", file, file.name);
    formData.append("sender_id", profile.clientId);
    formData.append("sender_name", profile.displayName);
    formData.append("sender_color", profile.accentColor);
    formData.append("kind", kind);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload", true);

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable) {
        const pct = Math.min(100, Math.round((e.loaded / e.total) * 100));
        fill.style.width = pct + "%";
        pctEl.textContent = `${pct}% · ${formatBytes(e.loaded)} / ${formatBytes(e.total)}`;
      }
    });

    xhr.addEventListener("load", () => {
      cleanupQueueItem(itemEl);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          if (data.message) handleIncomingMessage(data.message);
        } catch (_) {
          // WebSocket will deliver it
        }
      } else {
        let msg = "Upload failed.";
        try {
          msg = JSON.parse(xhr.responseText).detail || msg;
        } catch (_) {
          // ignore
        }
        showToast(msg);
      }
    });

    xhr.addEventListener("error", () => {
      cleanupQueueItem(itemEl);
      showToast(`Network error while uploading ${file.name}`);
    });

    xhr.send(formData);
  }

  function cleanupQueueItem(itemEl) {
    itemEl.remove();
    if (uploadQueueEl.children.length === 0) {
      uploadQueueEl.classList.add("hidden");
    }
  }

  // ---------- Lightbox ----------
  function openLightbox(file) {
    lightboxImg.src = file.url;
    lightboxFilename.textContent = file.name;
    lightboxFilesize.textContent = formatBytes(file.size);
    lightboxDownload.href = `${file.url}?download=1`;
    lightboxDownload.download = file.name;
    lightboxModal.classList.remove("hidden");
  }

  function closeLightbox() {
    lightboxModal.classList.add("hidden");
    lightboxImg.src = "";
  }

  // ---------- Utilities ----------
  function formatTime(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    } catch (_) {
      return "";
    }
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    const units = ["KB", "MB", "GB"];
    let val = bytes / 1024;
    let idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
      val /= 1024;
      idx += 1;
    }
    return `${val.toFixed(val >= 10 ? 1 : 2)} ${units[idx]}`;
  }

  function getFileEmoji(name, mime = "") {
    const ext = (name.split(".").pop() || "").toLowerCase();
    if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "🖼️";
    if (mime.startsWith("video/") || ["mp4", "mkv", "mov", "webm", "avi"].includes(ext)) return "🎬";
    if (mime.startsWith("audio/") || ["mp3", "wav", "flac", "ogg", "m4a"].includes(ext)) return "🎵";
    if (ext === "pdf") return "📕";
    if (["zip", "rar", "7z", "tar", "gz", "bz2"].includes(ext)) return "📦";
    if (["exe", "msi", "apk", "dmg", "deb"].includes(ext)) return "⚙️";
    if (["doc", "docx", "txt", "md", "rtf"].includes(ext)) return "📝";
    if (["xls", "xlsx", "csv"].includes(ext)) return "📊";
    if (["py", "js", "ts", "html", "css", "json", "yaml", "yml", "sh", "bat", "ps1"].includes(ext)) return "💻";
    return "📄";
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // fallback below
      }
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  async function copyWithButtonFeedback(text, btn, successLabel) {
    const ok = await copyTextToClipboard(text);
    if (!ok) {
      showToast("Could not copy to clipboard.");
      return;
    }
    const prev = btn.textContent;
    btn.textContent = successLabel;
    btn.classList.add("copied");
    setTimeout(() => {
      btn.textContent = prev;
      btn.classList.remove("copied");
    }, 1500);
  }

  function showToast(message) {
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  }

  function autoResizeTextarea() {
    messageInput.style.height = "auto";
    messageInput.style.height = Math.min(messageInput.scrollHeight, 150) + "px";
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    // Unlock audio & clear alerts on user activity
    ["pointerdown", "keydown"].forEach((evt) => {
      window.addEventListener(evt, () => {
        unlockAudio();
        clearTabAlert();
      }, { passive: true });
    });

    window.addEventListener("focus", clearTabAlert);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) clearTabAlert();
    });

    // Theme switching
    themeButtons.forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice));
    });

    // Sound & Desktop Notifications
    soundToggleBtn.addEventListener("click", () => {
      unlockAudio();
      soundEnabled = !soundEnabled;
      localStorage.setItem(STORAGE_KEYS.sound, String(soundEnabled));
      renderSoundState();
      if (soundEnabled) playGentleChime();
    });

    notifyToggleBtn.addEventListener("click", toggleDesktopNotifications);

    // Mobile / Android Settings Gear Pop-out
    function closeSettingsTray() {
      if (!collapsibleSettings || !settingsGearBtn) return;
      collapsibleSettings.classList.remove("open");
      settingsGearBtn.classList.remove("active");
      settingsGearBtn.setAttribute("aria-expanded", "false");
    }

    if (settingsGearBtn && collapsibleSettings) {
      settingsGearBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const isOpen = collapsibleSettings.classList.toggle("open");
        settingsGearBtn.classList.toggle("active", isOpen);
        settingsGearBtn.setAttribute("aria-expanded", String(isOpen));
      });

      document.addEventListener("click", (e) => {
        if (
          collapsibleSettings.classList.contains("open") &&
          !collapsibleSettings.contains(e.target) &&
          !settingsGearBtn.contains(e.target)
        ) {
          closeSettingsTray();
        }
      });
    }

    // Profile Modal
    profileBtn.addEventListener("click", () => {
      closeSettingsTray();
      openProfileModal(true);
    });
    closeProfileModalBtn.addEventListener("click", closeProfileModal);
    profileForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = displayNameInput.value.trim();
      if (!name) return;
      saveProfile({
        clientId: (profile && profile.clientId) || generateId(),
        displayName: name.slice(0, 40),
        accentColor: selectedColorDraft || ACCENT_PALETTE[0],
      });
      profileModal.classList.add("hidden");
      showToast(`Joined as ${name}`);
    });

    // Connect Devices Drawer
    connectDevicesBtn.addEventListener("click", () => {
      closeSettingsTray();
      const opening = connectPanel.classList.contains("hidden");
      connectPanel.classList.toggle("hidden", !opening);
      connectDevicesBtn.classList.toggle("active", opening);
      if (opening) loadNetworkInfo();
    });
    closeConnectBtn.addEventListener("click", () => {
      connectPanel.classList.add("hidden");
      connectDevicesBtn.classList.remove("active");
    });

    // Clear Session Modal
    clearSessionBtn.addEventListener("click", () => clearModal.classList.remove("hidden"));
    cancelClearBtn.addEventListener("click", () => clearModal.classList.add("hidden"));
    clearModal.addEventListener("click", (e) => {
      if (e.target === clearModal) clearModal.classList.add("hidden");
    });
    confirmClearBtn.addEventListener("click", async () => {
      clearModal.classList.add("hidden");
      try {
        const res = await fetch("/api/session", { method: "DELETE" });
        if (res.ok) {
          const data = await res.json();
          resetTimeline(data.session_started_at);
        }
      } catch (_) {
        showToast("Could not clear session.");
      }
    });

    // Composer & Keyboard Ergonomics
    messageInput.addEventListener("input", autoResizeTextarea);
    messageInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendTextMessage();
      }
    });
    sendBtn.addEventListener("click", sendTextMessage);

    // File Picker
    attachBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      if (fileInput.files && fileInput.files.length > 0) {
        uploadFiles(fileInput.files, "auto");
        fileInput.value = "";
      }
    });

    // Scroll & Jump to Latest
    messagesContainer.addEventListener("scroll", updateJumpButton, { passive: true });
    jumpLatestBtn.addEventListener("click", () => scrollToBottom(true));

    // Global Ctrl+V Screenshot Paste
    window.addEventListener("paste", (e) => {
      const clipboard = e.clipboardData;
      if (!clipboard) return;

      const imageFiles = [];
      if (clipboard.items) {
        for (const item of clipboard.items) {
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const blob = item.getAsFile();
            if (blob) imageFiles.push(blob);
          }
        }
      }
      if (imageFiles.length === 0 && clipboard.files) {
        for (const f of clipboard.files) {
          if (f.type && f.type.startsWith("image/")) {
            imageFiles.push(f);
          }
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault();
        const stampedFiles = imageFiles.map((blob, i) => {
          const ext = (blob.type.split("/")[1] || "png").replace("jpeg", "jpg");
          const rawName = blob.name && blob.name !== "image.png"
            ? blob.name
            : `screenshot-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}${i > 0 ? "-" + i : ""}.${ext}`;
          return new File([blob], rawName, { type: blob.type || "image/png" });
        });
        uploadFiles(stampedFiles, "image");
      }
    });

    // Global Drag & Drop
    window.addEventListener("dragenter", (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
        e.preventDefault();
        dragDepth += 1;
        dropOverlay.classList.remove("hidden");
      }
    });

    window.addEventListener("dragover", (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }
    });

    window.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        dropOverlay.classList.add("hidden");
      }
    });

    window.addEventListener("drop", (e) => {
      e.preventDefault();
      dragDepth = 0;
      dropOverlay.classList.add("hidden");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        uploadFiles(e.dataTransfer.files, "auto");
      }
    });

    // Lightbox Close
    lightboxCloseBtn.addEventListener("click", closeLightbox);
    lightboxModal.addEventListener("click", (e) => {
      if (e.target === lightboxModal || e.target.id === "lightbox-stage") {
        closeLightbox();
      }
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeSettingsTray();
        if (!lightboxModal.classList.contains("hidden")) closeLightbox();
        if (!clearModal.classList.contains("hidden")) clearModal.classList.add("hidden");
      }
    });
  }

  init();
})();
