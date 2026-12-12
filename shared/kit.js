/**
 * MiniGames shared kit — lobby, invites, join, loading, warnings, leave.
 * Game HTML files should only keep rules, board, and theme.
 *
 * <link rel="stylesheet" href="shared/boot.css">
 * <link rel="stylesheet" href="shared/shell.css">
 * <script src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"></script>
 * <script src="shared/kit.js"></script>
 */
(function (global) {
  const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const WIFI_HINT =
    "Same Wi‑Fi is easiest. Two different home Wi‑Fi on the same ISP (two routers, even a few km apart) often cannot connect. Put one phone on mobile data, or join the same Wi‑Fi. Different ISPs, or one person on mobile data, usually work at any distance.";
  const STUN = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
    { urls: "stun:global.stun.twilio.com:3478" },
  ];

  const $ = (id) => document.getElementById(id);
  let toastTimer = 0;
  let cfg = { hubHref: "index.html", nameKey: "minigame-name", maxPlayers: 8 };

  function init(options) {
    cfg = Object.assign({}, cfg, options || {});
    ensureChrome();
    ensureInviteLeaveBtn();
    ensureModeChooser();
    const saved = localStorage.getItem(cfg.nameKey);
    if (saved && $("name")) $("name").value = saved;
    const roomParam = (new URLSearchParams(location.search).get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    if ($("join-code") && roomParam.length === 4) $("join-code").value = roomParam;
    document.body.setAttribute("data-phase", "home");
    // Invite link / QR: hide Create + Solo before any game script runs
    setInviteHome(roomParam.length === 4 ? roomParam : "");
    watchPhase();
    if (hasCrazySdk()) {
      // keep the boot splash up while the SDK decides where to land (max 4s)
      const t = setTimeout(ready, 4000);
      cgBoot(roomParam).finally(() => { clearTimeout(t); ready(); });
    } else {
      ready();
    }
    return { roomParam };
  }

  function ready() {
    document.documentElement.classList.remove("booting");
  }

  /**
   * Home step 1: "Solo play" or "Multiplayer". Step 2 shows only the controls
   * for that mode. Games opt in by tagging home panel elements with
   * data-mode="solo" or data-mode="multi"; untagged elements (name, errors,
   * how-to) show in both modes.
   */
  let homeMode = "choose";
  let modeFromInvite = false;

  function ensureModeChooser() {
    const home = $("screen-home");
    const panel = home && home.querySelector(".panel");
    if (!panel || $("home-mode") || !panel.querySelector("[data-mode]")) return;
    const m = cfg.modes || {};
    const box = document.createElement("div");
    box.id = "home-mode";
    box.className = "home-mode";
    box.innerHTML =
      '<p class="home-mode-title">How do you want to play?</p>' +
      '<button type="button" class="btn mode-pick" id="btn-mode-solo"><span class="mode-ico" aria-hidden="true">' + icon("bot") + '</span>' +
      '<span class="mode-txt"><b></b><small></small></span></button>' +
      '<button type="button" class="btn teal mode-pick" id="btn-mode-multi"><span class="mode-ico" aria-hidden="true">' + icon("users") + '</span>' +
      '<span class="mode-txt"><b></b><small></small></span></button>';
    box.querySelector("#btn-mode-solo b").textContent = m.soloTitle || "Solo play";
    box.querySelector("#btn-mode-solo small").textContent = m.soloSub || "Practice against bots";
    box.querySelector("#btn-mode-multi b").textContent = m.multiTitle || "Multiplayer";
    box.querySelector("#btn-mode-multi small").textContent = m.multiSub || "Create or join a room with friends";
    const back = document.createElement("button");
    back.type = "button";
    back.id = "btn-mode-back";
    back.className = "mode-back";
    back.textContent = "← Back";
    panel.insertBefore(back, panel.firstChild);
    panel.insertBefore(box, panel.firstChild);
    if ($("net-warn") && !$("net-warn").hasAttribute("data-mode")) $("net-warn").setAttribute("data-mode", "multi");
    $("btn-mode-solo").onclick = () => setHomeMode("solo");
    $("btn-mode-multi").onclick = () => setHomeMode("multi");
    back.onclick = () => setHomeMode("choose");
    setHomeMode("choose");
  }

  function setHomeMode(mode) {
    if (!$("home-mode")) return;
    homeMode = mode === "solo" || mode === "multi" ? mode : "choose";
    modeFromInvite = false;
    document.body.setAttribute("data-home-mode", homeMode);
    showError("home-error", "");
    const label = $("btn-mode-back");
    if (label) label.textContent = homeMode === "solo" ? "← Back · Solo play" : "← Back · Multiplayer";
    if (homeMode !== "choose" && $("name") && !$("name").value.trim() && $("screen-home").classList.contains("active")) {
      try { $("name").focus({ preventScroll: true }); } catch (e) {}
    }
  }

  function getHomeMode() {
    return homeMode;
  }

  /** Required home controls when ?room=ABCD (link / QR join). */
  function ensureInviteLeaveBtn() {
    if ($("btn-invite-leave")) return;
    const home = $("screen-home");
    const panel = home && home.querySelector(".panel");
    if (!panel) return;
    const btn = document.createElement("button");
    btn.id = "btn-invite-leave";
    btn.type = "button";
    btn.className = "btn ghost";
    btn.style.display = "none";
    btn.style.marginTop = "10px";
    btn.textContent = "Leave this invite";
    const err = $("home-error");
    if (err && err.parentNode === panel) panel.insertBefore(btn, err);
    else panel.appendChild(btn);
  }

  function captureHomeDefaults() {
    const joinBtn = $("btn-join");
    if (joinBtn && joinBtn.dataset.defaultLabel == null) {
      joinBtn.dataset.defaultLabel = joinBtn.textContent || "Join friends";
    }
    const hint = $("home-hint");
    if (hint && hint.dataset.defaultHint == null) {
      hint.dataset.defaultHint = hint.textContent || "";
    }
  }

  /**
   * Invite join UI (common for all games).
   * When code is a 4-char room: hide Create / Solo / pack choosers; show Join room + Leave invite.
   * Call with "" when returning to a normal home screen.
   */
  function setInviteHome(code, opts) {
    opts = opts || {};
    captureHomeDefaults();
    const invite = !!(code && String(code).length === 4);
    const codeU = invite ? String(code).toUpperCase() : "";

    document.body.classList.toggle("invite-join", invite);
    // Invite link / QR goes straight to the multiplayer step
    if (invite) {
      setHomeMode("multi");
      modeFromInvite = true;
    } else if (modeFromInvite) {
      setHomeMode("choose");
    }

    ["btn-create", "btn-solo", "solo-home-row", "home-pack"].forEach((id) => {
      if ($(id)) $(id).style.display = invite ? "none" : "";
    });

    if ($("join-code-label")) $("join-code-label").style.display = invite ? "none" : "";
    if ($("join-code")) {
      $("join-code").style.display = invite ? "none" : "";
      const wrap = $("join-code").closest(".row") || $("join-code").parentElement;
      if (wrap && wrap !== $("screen-home") && !(wrap.classList && wrap.classList.contains("panel"))) {
        // Hide a dedicated join-code row wrapper (Dobble / Cubestacc), not the whole panel
        if (wrap.querySelector && wrap.querySelector("#join-code") && !wrap.querySelector("#name")) {
          wrap.style.display = invite ? "none" : "";
        }
      }
    }

    if ($("btn-invite-leave")) $("btn-invite-leave").style.display = invite ? "" : "none";

    const joinBtn = $("btn-join");
    if (joinBtn) {
      joinBtn.textContent = invite
        ? (opts.joinLabel || ("Join room " + codeU))
        : (opts.defaultJoinLabel || joinBtn.dataset.defaultLabel || "Join friends");
    }

    const hint = $("home-hint");
    if (hint) {
      hint.textContent = invite
        ? (opts.inviteHint
          || "You're joining a friend's room. Enter your name, then tap Join. If the host is gone, tap Leave this invite.")
        : (opts.defaultHint || hint.dataset.defaultHint || "");
    }

    return invite;
  }

  function clearInviteHome() {
    stripRoomFromUrl();
    if ($("join-code")) $("join-code").value = "";
    setInviteHome("");
    setHomeMode("choose");
    setJoinStatus("", "");
    showError("home-error", "");
  }

  function screens() {
    return {
      home: $("screen-home"),
      lobby: $("screen-lobby"),
      game: $("screen-game"),
      end: $("screen-end"),
    };
  }

  function showScreen(name) {
    Object.values(screens()).forEach((el) => {
      if (el) el.classList.remove("active");
    });
    const el = screens()[name];
    if (el) el.classList.add("active");
    document.body.setAttribute("data-phase", name || "home");
  }

  function toast(msg) {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
  }

  function showError(id, msg) {
    const el = $(id);
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("show", !!msg);
  }

  function requireName() {
    const input = $("name");
    const name = (input && input.value || "").trim();
    if (!name) {
      showError("home-error", "Enter your name first.");
      if (input) {
        input.classList.add("bad");
        input.focus();
      }
      return "";
    }
    input.classList.remove("bad");
    showError("home-error", "");
    return name.slice(0, 16);
  }

  function rememberName(name) {
    if (name) localStorage.setItem(cfg.nameKey, name);
  }

  function setBusy(on) {
    if (typeof cfg.setBusy === "function") cfg.setBusy(!!on);
  }

  function isBusy() {
    return typeof cfg.isBusy === "function" ? !!cfg.isBusy() : false;
  }

  function showWarmup(title, text) {
    ensureChrome();
    setBusy(true);
    if ($("warmup-title") && title) $("warmup-title").textContent = title;
    if ($("warmup-text") && text) $("warmup-text").textContent = text;
    $("warmup").classList.add("show");
  }

  function hideWarmup() {
    setBusy(false);
    const box = $("warmup");
    if (box) box.classList.remove("show");
    ["btn-create", "btn-join", "btn-solo"].forEach((id) => {
      if ($(id)) $(id).disabled = false;
    });
  }

  function setJoinStatus(kind, text, busy) {
    const box = $("join-status");
    if (!box) return;
    box.className = "join-status" + (kind ? " show " + kind : "");
    if ($("join-status-text")) $("join-status-text").textContent = text || "";
    const pending = kind === "connecting" || kind === "joining";
    if (busy == null) busy = isBusy();
    ["btn-join", "btn-create", "btn-solo"].forEach((id) => {
      if ($(id)) $(id).disabled = pending || !!busy;
    });
    if (kind === "fail") hideWarmup();
  }

  function waitForPeer(ok, fail) {
    if (typeof Peer !== "undefined") {
      ok();
      return;
    }
    showWarmup("Waking up multiplayer…", "The connection service may be asleep. Wait here — don’t tap again.");
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      if (typeof Peer !== "undefined") {
        clearInterval(t);
        ok();
      } else if (n >= 50) {
        clearInterval(t);
        fail();
      }
    }, 250);
  }

  function randomCode() {
    let s = "";
    for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    return s;
  }

  function inviteUrl(room) {
    const u = new URL(location.href);
    u.search = "";
    u.hash = "";
    if (room) u.searchParams.set("room", room);
    return u.toString();
  }

  function setQr(url) {
    const room = roomFromUrl(url);
    if (CG.on && room) {
      // on CrazyGames: share the platform invite link and tell the SDK which room we're in
      cgRoom(room, document.body.getAttribute("data-phase") === "lobby");
      url = cgInviteLink(room) || url;
    }
    const img = $("qr");
    if (img) img.src = "https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=" + encodeURIComponent(url);
  }

  async function copyInvite(url) {
    const room = roomFromUrl(url);
    if (CG.on && room) url = cgInviteLink(room) || url;
    try {
      await navigator.clipboard.writeText(url);
      toast("Invite link copied");
    } catch (e) {
      toast(url || "Could not copy");
    }
  }

  function peerOptions(extraIce) {
    return {
      debug: 0,
      secure: location.protocol === "https:",
      config: {
        iceCandidatePoolSize: 8,
        iceServers: STUN.concat(extraIce || []),
      },
    };
  }

  function wifiHint() {
    return WIFI_HINT;
  }

  function stripRoomFromUrl() {
    const u = new URL(location.href);
    if (!u.searchParams.has("room")) return;
    u.searchParams.delete("room");
    const q = u.searchParams.toString();
    history.replaceState({}, "", u.pathname + (q ? "?" + q : "") + u.hash);
  }

  function renderPlayerList(players, myId, statusOf) {
    const list = $("lobby-players");
    if (!list) return;
    list.replaceChildren();
    for (const p of players) {
      const seat = document.createElement("div");
      seat.className = "seat" + (p.id === myId ? " you" : "");
      const dot = document.createElement("div");
      dot.className = "dot";
      dot.style.background = p.color || "#888";
      dot.textContent = String(p.name || "?").slice(0, 1).toUpperCase();
      const meta = document.createElement("div");
      meta.className = "meta";
      const b = document.createElement("b");
      b.textContent = p.name + (p.id === "host" ? " (host)" : "");
      const s = document.createElement("span");
      s.textContent = statusOf ? statusOf(p) : (p.connected ? "connected" : "offline");
      meta.append(b, s);
      seat.append(dot, meta);
      list.append(seat);
    }
  }

  function ensureChrome() {
    if (!$("warmup")) {
      const wrap = document.createElement("div");
      wrap.id = "warmup";
      wrap.className = "warmup";
      wrap.setAttribute("aria-live", "polite");
      wrap.innerHTML =
        '<div class="warmup-card"><div class="warmup-spin" aria-hidden="true"></div>' +
        '<b id="warmup-title">Waking up…</b>' +
        '<p id="warmup-text">The site may be asleep. Wait here — don’t tap again.</p></div>';
      document.body.insertBefore(wrap, document.body.firstChild);
    }
    if (!$("toast")) {
      const t = document.createElement("div");
      t.className = "toast";
      t.id = "toast";
      document.body.appendChild(t);
    }
    const home = $("screen-home");
    const hub = cfg.hubHref || "index.html";
    function addAllGamesLink(parent) {
      if (!parent || parent.querySelector(".all-games")) return;
      const p = document.createElement("p");
      p.className = "all-games";
      p.innerHTML = '<a href="' + hub + '">← All games</a>';
      parent.insertBefore(p, parent.firstChild);
    }
    addAllGamesLink(home);
    addAllGamesLink($("screen-lobby"));
    const panel = home && home.querySelector(".panel");
    if (panel && !$("net-warn")) {
      const warn = document.createElement("div");
      warn.className = "net-warn";
      warn.id = "net-warn";
      warn.innerHTML = "<b>Wi‑Fi tip</b> " + WIFI_HINT;
      panel.appendChild(warn);
    }
    if (!$("zoom-bar")) {
      const bar = document.createElement("div");
      bar.className = "zoom-bar";
      bar.id = "zoom-bar";
      bar.innerHTML =
        '<button type="button" id="btn-zoom-in" title="Zoom in" aria-label="Zoom in">+</button>' +
        '<span id="zoom-label">100%</span>' +
        '<button type="button" id="btn-zoom-out" title="Zoom out" aria-label="Zoom out">−</button>';
      document.body.appendChild(bar);
    }
    bindZoom();
  }

  const ZOOM_KEY = "minigames-zoom";
  const ZOOM_MIN = 0.8;
  const ZOOM_MAX = 1.6;
  const ZOOM_STEP = 0.1;
  let zoomLevel = 1;

  function bindZoom() {
    try {
      const saved = parseFloat(localStorage.getItem(ZOOM_KEY));
      if (saved && saved >= ZOOM_MIN && saved <= ZOOM_MAX) zoomLevel = saved;
    } catch (e) {}
    applyZoom();
    if ($("btn-zoom-in")) $("btn-zoom-in").onclick = () => setZoom(zoomLevel + ZOOM_STEP);
    if ($("btn-zoom-out")) $("btn-zoom-out").onclick = () => setZoom(zoomLevel - ZOOM_STEP);
  }

  function setZoom(next) {
    zoomLevel = Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) * 10) / 10;
    applyZoom();
    try { localStorage.setItem(ZOOM_KEY, String(zoomLevel)); } catch (e) {}
  }

  function applyZoom() {
    document.documentElement.style.setProperty("--mg-zoom", String(zoomLevel));
    if ($("zoom-label")) $("zoom-label").textContent = Math.round(zoomLevel * 100) + "%";
    if ($("btn-zoom-out")) $("btn-zoom-out").disabled = zoomLevel <= ZOOM_MIN;
    if ($("btn-zoom-in")) $("btn-zoom-in").disabled = zoomLevel >= ZOOM_MAX;
  }

  function bindHome(handlers) {
    const h = handlers || {};
    homeHandlers = h;
    if ($("btn-create")) $("btn-create").onclick = () => h.onCreate && h.onCreate();
    if ($("btn-join")) {
      $("btn-join").onclick = () => {
        const code = ($("join-code") && $("join-code").value)
          || (new URLSearchParams(location.search).get("room") || "");
        if (h.onJoin) h.onJoin(code);
      };
    }
    if ($("join-code")) {
      $("join-code").addEventListener("keydown", (e) => {
        if (e.key === "Enter" && h.onJoin) h.onJoin($("join-code").value);
      });
    }
    if ($("btn-solo") && h.onSolo) $("btn-solo").onclick = h.onSolo;
    if ($("name")) {
      $("name").addEventListener("input", () => {
        if ($("name").value.trim()) $("name").classList.remove("bad");
      });
    }
    if ($("btn-copy")) {
      $("btn-copy").onclick = () => copyInvite(h.inviteUrl ? h.inviteUrl() : inviteUrl());
    }
    if ($("btn-invite-leave")) {
      $("btn-invite-leave").onclick = () => {
        if (h.onInviteLeave) h.onInviteLeave();
        else clearInviteHome();
      };
    }
    ["btn-lobby-leave", "btn-game-leave", "btn-reconnect-leave"].forEach((id) => {
      if ($(id) && h.onLeave) $(id).onclick = h.onLeave;
    });
    if ($("btn-home") && h.onHome) $("btn-home").onclick = h.onHome;
    if ($("btn-again") && h.onAgain) $("btn-again").onclick = h.onAgain;
    if ($("btn-start") && h.onStart) $("btn-start").onclick = h.onStart;
  }

  /* =====================================================================
     CrazyGames integration (active only when the CrazyGames SDK v3 script is on the page;
     scripts/build-crazygames.sh adds it to each game's upload). Everywhere else this is inert.
     - Data Module: settings/names are mirrored into SDK.data (one JSON blob), restored on load
     - User: CrazyGames username fills the name box; guests get "PlayerNNN" so nobody has to type
     - Audio: settings.muteAudio suspends every AudioContext + media element and wins over in-game toggles
     - Chat: settings.disableChat → body.chat-off + MiniGames.onChatChange (voice chat obeys it)
     - Gameplay events: gameplayStart/Stop follow body[data-phase]; loadingStart/Stop around boot
     - Multiplayer: updateRoom/leftRoom, invite links, invite params, join-room listener,
       instant multiplayer (straight into a new private room)
     - First visit: lands in a solo game immediately; a one-time coach bubble shows what to tap
     ===================================================================== */
  const CG = {
    on: false, sdk: null, muted: false, chatOff: false, user: null, chatListeners: [],
    room: null, joinable: null, playing: false,
  };
  let homeHandlers = {};
  const hasCrazySdk = () => !!(global.CrazyGames && global.CrazyGames.SDK);
  function roomFromUrl(url) {
    try { const r = new URL(url, location.href).searchParams.get("room"); return r && r.length === 4 ? r.toUpperCase() : null; } catch (e) { return null; }
  }
  function keyPrefix() { const k = cfg.nameKey || "minigame-name"; return k.slice(0, k.lastIndexOf("-") + 1) || "minigame-"; }

  /* ---- audio mute that no in-game toggle can undo ---- */
  const audioCtxs = [];
  (function patchAudio() {
    ["AudioContext", "webkitAudioContext"].forEach((name) => {
      const Orig = global[name];
      if (!Orig || Orig.__mgPatched) return;
      const Wrapped = function () {
        const c = new (Function.prototype.bind.apply(Orig, [null].concat([].slice.call(arguments))))();
        audioCtxs.push(c);
        if (CG.muted) { try { c.suspend(); } catch (e) {} }
        return c;
      };
      Wrapped.prototype = Orig.prototype;
      Wrapped.__mgPatched = true;
      const origResume = Orig.prototype.resume;
      if (origResume) Orig.prototype.resume = function () { return CG.muted ? Promise.resolve() : origResume.apply(this, arguments); };
      global[name] = Wrapped;
    });
    if (global.HTMLMediaElement) {
      const media = new Set();
      const origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        media.add(this);
        if (CG.muted) this.muted = true;
        return origPlay.apply(this, arguments);
      };
      CG._media = media;
    }
  })();
  function applyMute(on) {
    CG.muted = !!on;
    document.body.classList.toggle("cg-muted", CG.muted);
    audioCtxs.forEach((c) => { try { CG.muted ? c.suspend() : (c.state === "suspended" && c.resume()); } catch (e) {} });
    document.querySelectorAll("audio, video").forEach((m) => { CG._media && CG._media.add(m); });
    if (CG._media) CG._media.forEach((m) => { if (CG.muted) { m.dataset.mgWasMuted = m.muted ? "1" : "0"; m.muted = true; } else if (m.dataset.mgWasMuted === "0") m.muted = false; });
  }
  // the in-game sound button can't turn sound back on while CrazyGames has it muted
  document.addEventListener("click", (e) => {
    if (!CG.muted) return;
    const b = e.target.closest && e.target.closest("#btn-mute");
    if (!b) return;
    e.stopImmediatePropagation(); e.preventDefault();
    toast("Sound is muted in the CrazyGames settings");
  }, true);
  function applyChat(off) {
    const was = CG.chatOff;
    CG.chatOff = !!off;
    document.body.classList.toggle("chat-off", CG.chatOff);
    if (was !== CG.chatOff) CG.chatListeners.forEach((fn) => { try { fn(CG.chatOff); } catch (e) {} });
  }
  function applySettings(st) {
    if (!st) return;
    applyMute(!!st.muteAudio);
    applyChat(!!st.disableChat);
  }

  /* ---- Data Module: mirror this game's settings into one SDK.data blob ---- */
  const SAVE_KEY = "mg-save";
  const SKIP_KEY = /(seat-token|-session$|-token$|turn-|netlog|-marks-)/;
  const tracked = (k) => !!k && (k.indexOf(keyPrefix()) === 0 || k === "minigames-zoom") && !SKIP_KEY.test(k);
  const lsSet = Storage.prototype.setItem, lsRemove = Storage.prototype.removeItem;
  let saveTimer = 0;
  function snapshot() {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (tracked(k)) out[k] = localStorage.getItem(k); }
    return out;
  }
  function scheduleSave() {
    if (!CG.on) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { CG.sdk.data.setItem(SAVE_KEY, JSON.stringify(snapshot())); } catch (e) {}
    }, 600);
  }
  Storage.prototype.setItem = function (k, v) {
    lsSet.call(this, k, v);
    if (this === global.localStorage && tracked(k)) scheduleSave();
  };
  Storage.prototype.removeItem = function (k) {
    lsRemove.call(this, k);
    if (this === global.localStorage && tracked(k)) scheduleSave();
  };
  /** Returns true if the cloud save changed local settings (the page then reloads once to apply them). */
  async function hydrate() {
    let blob = null;
    try { blob = await Promise.resolve(CG.sdk.data.getItem(SAVE_KEY)); } catch (e) { return false; }
    if (!blob) { scheduleSave(); return false; }
    let data = {};
    try { data = JSON.parse(blob) || {}; } catch (e) { return false; }
    let changed = false;
    Object.keys(data).forEach((k) => {
      if (!tracked(k)) return;
      if (localStorage.getItem(k) !== data[k]) { lsSet.call(localStorage, k, data[k]); changed = true; }
    });
    return changed;
  }

  /* ---- rooms ---- */
  function cgRoom(room, joinable) {
    if (!CG.on) return;
    if (room === CG.room && joinable === CG.joinable) return;
    CG.room = room; CG.joinable = joinable;
    try { CG.sdk.game.updateRoom({ roomId: keyPrefix() + room, isJoinable: !!joinable, inviteParams: { room } }); } catch (e) {}
  }
  function cgLeft() {
    if (!CG.on || !CG.room) return;
    CG.room = null; CG.joinable = null;
    try { CG.sdk.game.leftRoom(); } catch (e) {}
  }
  function cgInviteLink(room) {
    try { const l = CG.sdk.game.inviteLink({ room }); return typeof l === "string" ? l : null; } catch (e) { return null; }
  }
  /** Join a room from a CrazyGames invite: reload with ?room= so the game's own tested link-join flow runs. */
  function joinFromInvite(room) {
    room = String(room || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    if (room.length !== 4) return;
    ensureName();
    const u = new URL(location.href);
    u.searchParams.set("room", room);
    location.replace(u.toString());
  }

  /* ---- gameplay events follow the screen phase ---- */
  function onPhase(phase) {
    if (CG.on) {
      const playing = phase === "game";
      if (playing !== CG.playing) {
        CG.playing = playing;
        try { playing ? CG.sdk.game.gameplayStart() : CG.sdk.game.gameplayStop(); } catch (e) {}
      }
      if (phase === "home") cgLeft();
      else if (CG.room) cgRoom(CG.room, phase === "lobby");
    }
    if (phase === "game") {
      try { lsSet.call(localStorage, keyPrefix() + "played", "1"); scheduleSave(); } catch (e) {}
    }
    // coach steps default to the game screen; a step can name another phase (e.g. Bullet's loadout)
    const steps = (cfg.coach || []).filter((st) => (st.phase || "game") === phase);
    if (steps.length) setTimeout(() => showCoach(steps, phase), 700);
  }
  function watchPhase() {
    if (watchPhase.done) return;
    watchPhase.done = true;
    let last = document.body.getAttribute("data-phase");
    new MutationObserver(() => {
      const ph = document.body.getAttribute("data-phase");
      if (ph !== last) { last = ph; onPhase(ph); }
    }).observe(document.body, { attributes: true, attributeFilter: ["data-phase"] });
  }

  function ensureName() {
    const input = $("name");
    let name = (input && input.value.trim()) || localStorage.getItem(cfg.nameKey) || "";
    if (!name) name = CG.user ? CG.user.username : "Player" + (100 + Math.floor(Math.random() * 900));
    name = String(name).slice(0, 16);
    if (input) input.value = name;
    try { localStorage.setItem(cfg.nameKey, name); } catch (e) {}
    return name;
  }
  function useCrazyUser(user) {
    if (!user || !user.username) return;
    CG.user = user;
    const name = String(user.username).slice(0, 16);
    if ($("name")) $("name").value = name;
    try { localStorage.setItem(cfg.nameKey, name); } catch (e) {}
  }

  async function cgBoot(roomParam) {
    const SDK = global.CrazyGames.SDK;
    try { await SDK.init(); } catch (e) { return; }
    if (SDK.environment === "disabled") return;
    CG.on = true; CG.sdk = SDK;
    document.documentElement.classList.add("on-crazygames");
    try { SDK.game.loadingStart(); } catch (e) {}
    try { applySettings(SDK.game.settings); SDK.game.addSettingsChangeListener(applySettings); } catch (e) {}
    // cloud save first; if it changed settings, reload once so the game starts with them
    if (await hydrate()) {
      if (!sessionStorage.getItem("mg-hydrated")) { sessionStorage.setItem("mg-hydrated", "1"); location.reload(); return new Promise(() => {}); }
    }
    try {
      if (SDK.user.isUserAccountAvailable) {
        useCrazyUser(await SDK.user.getUser());
        SDK.user.addAuthListener((u) => useCrazyUser(u));
      }
    } catch (e) {}
    ensureName();
    try { SDK.game.loadingStop(); } catch (e) {}
    try {
      SDK.game.addJoinRoomListener((params) => {
        const room = params && params.room;
        if (!room) return;
        const ph = document.body.getAttribute("data-phase");
        if (ph === "game" && !confirm("Join your friend's room? You will leave this game.")) return;
        joinFromInvite(room);
      });
    } catch (e) {}
    const h = homeHandlers;
    const invite = SDK.game.inviteParams && SDK.game.inviteParams.room;
    if (roomParam && roomParam.length === 4) return; // the game's own ?room= link-join is already running
    if (invite) { joinFromInvite(invite); return new Promise(() => {}); }
    if (SDK.game.isInstantMultiplayer && h.onCreate) {
      // instant multiplayer: straight into a new private room with default settings
      setHomeMode("multi");
      h.onCreate();
      return;
    }
    // first visit: land in a solo game right away (no menus, no typing)
    if (!localStorage.getItem(keyPrefix() + "played") && h.onSolo) {
      setHomeMode("solo");
      h.onSolo();
    }
  }

  /* ---- coach bubble: one short line pointing at what to tap, shown once per game ---- */
  function showCoach(steps, phase) {
    phase = phase || "game";
    const doneKey = keyPrefix() + "coached" + (phase === "game" ? "" : "-" + phase);
    if (!steps || !steps.length || localStorage.getItem(doneKey) || $("mg-coach")) return;
    let i = 0, raf = 0;
    const ring = document.createElement("div");
    ring.className = "mg-coach-ring";
    const tip = document.createElement("div");
    tip.id = "mg-coach";
    tip.className = "mg-coach";
    tip.setAttribute("role", "status");
    document.body.append(ring, tip);
    const finish = () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onTap, true);
      ring.remove(); tip.remove();
      try { localStorage.setItem(doneKey, "1"); } catch (e) {}
    };
    const next = () => { i += 1; if (i >= steps.length) finish(); else draw(); };
    function onTap(e) {
      const st = steps[i];
      if (tip.contains(e.target)) return;
      if (st && e.target.closest && e.target.closest(st.el)) setTimeout(next, 350);
    }
    function draw() {
      const st = steps[i];
      tip.innerHTML = '<span class="mg-coach-txt"></span><button type="button" class="mg-coach-ok">' + (i === steps.length - 1 ? "Got it" : "Next") + "</button>" +
        (steps.length > 1 ? '<span class="mg-coach-dots">' + steps.map((_, k) => "<i" + (k === i ? ' class="on"' : "") + "></i>").join("") + "</span>" : "");
      tip.querySelector(".mg-coach-txt").textContent = st.text;
      tip.querySelector(".mg-coach-ok").onclick = next;
    }
    function place() {
      const st = steps[i];
      const el = st && document.querySelector(st.el);
      if (!el || document.body.getAttribute("data-phase") !== phase) { ring.style.display = tip.style.display = "none"; raf = requestAnimationFrame(place); return; }
      const r = el.getBoundingClientRect();
      ring.style.display = tip.style.display = "";
      ring.style.left = r.left - 6 + "px"; ring.style.top = r.top - 6 + "px";
      ring.style.width = r.width + 12 + "px"; ring.style.height = r.height + 12 + "px";
      const tw = tip.offsetWidth, th = tip.offsetHeight, vw = innerWidth, vh = innerHeight;
      const below = r.bottom + 14 + th < vh || r.top - 14 - th < 0;
      let top = below ? r.bottom + 14 : r.top - 14 - th;
      top = Math.max(8, Math.min(vh - th - 8, top));
      const left = Math.max(8, Math.min(vw - tw - 8, r.left + r.width / 2 - tw / 2));
      tip.style.left = left + "px"; tip.style.top = top + "px";
      tip.classList.toggle("up", !below);
      raf = requestAnimationFrame(place);
    }
    document.addEventListener("click", onTap, true);
    draw(); place();
  }


  // ---- Flat SVG icon set (stroke = currentColor, sized 1em) ----
  const ICONS = {
    skip: '<circle cx="12" cy="12" r="9"/><path d="M5.6 18.4 18.4 5.6"/>',
    reverse: '<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>',
    skipAll: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>',
    discardAll: '<rect x="4" y="6" width="9" height="13" rx="1.6" transform="rotate(-14 8.5 12.5)"/><rect x="11" y="6" width="9" height="13" rx="1.6" transform="rotate(14 15.5 12.5)"/><path d="M12 2v6"/><path d="m9.5 5.5 2.5 2.5 2.5-2.5"/>',
    roulette: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.4"/><path d="M12 3v6.6M12 14.4V21M3 12h6.6M14.4 12H21"/>',
    palette: '<path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7h2A4.6 4.6 0 0 0 21 10.6C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.3" fill="currentColor"/><circle cx="10" cy="7" r="1.3" fill="currentColor"/><circle cx="15" cy="7.2" r="1.3" fill="currentColor"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" fill="currentColor"/>',
    sun: '<circle cx="12" cy="12" r="4.2" fill="currentColor"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5"/><path d="M12 14v4M8 21h8M9.5 18h5"/>',
    star: '<path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill="currentColor"/>',
    cards: '<rect x="3" y="6" width="11" height="15" rx="2"/><path d="M8 3.5 9 3a2 2 0 0 1 2.5 1L20 16a2 2 0 0 1-.8 2.6l-2.2 1"/>',
    bug: '<rect x="7" y="7" width="10" height="13" rx="5"/><path d="M12 11v9M9 4l1.5 2M15 4l-1.5 2M3 13h4M17 13h4M4 19l3-2M20 19l-3-2M4 8l3 2M20 8l-3 2"/>',
    cw: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    ccw: '<path d="M3 12a9 9 0 1 0 2.64-6.36"/><path d="M3 3v6h6"/>',
    bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="12" cy="3" r="1" fill="currentColor"/><circle cx="9" cy="14" r="1.4" fill="currentColor"/><circle cx="15" cy="14" r="1.4" fill="currentColor"/><path d="M2 13v3M22 13v3"/>',
    stack: '<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    swap: '<rect x="7" y="4" width="10" height="16" rx="2"/><path d="m3 9 3-3 3 3"/><path d="M6 6v8"/><path d="m21 15-3 3-3-3"/><path d="M18 18v-8"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/>',
    trade: '<rect x="2.5" y="6" width="8" height="12" rx="1.6"/><rect x="13.5" y="6" width="8" height="12" rx="1.6"/><path d="M8 3h8l-2-2M16 21H8l2 2"/>',
    speed: '<path d="M3 5v14l8-7z" fill="currentColor"/><path d="M12 5v14l8-7z" fill="currentColor"/>',
    gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v8h14v-8"/><path d="M12 8v13"/><path d="M12 8C10 4 6 4 7 7c.5 1.2 5 1 5 1s4.5.2 5-1c1-3-3-3-5 1"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/>',
    shield: '<path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    mirror: '<path d="M12 3v18" stroke-dasharray="2 2.2"/><path d="M9 7 4 12l5 5z" fill="currentColor"/><path d="m15 7 5 5-5 5"/>',
    catchUp: '<path d="M4 20h16"/><path d="M7 16V11"/><path d="M12 16V7"/><path d="M17 16V4"/><path d="m14 7 3-3 3 3"/>',
    scale: '<path d="M12 3v18"/><path d="M7 21h10"/><path d="M4 7h16"/><path d="m4 7-3 7a3.5 3.5 0 0 0 6 0z"/><path d="m20 7-3 7a3.5 3.5 0 0 0 6 0z"/>',
    flame: '<path d="M12 2c1 3.5 5 5.5 5 11a5 5 0 0 1-10 0c0-2.6 1.3-4.2 2.5-5.5.3 1.8 1 2.8 2 3.3C11 8.6 11 5 12 2z"/>',
    hourglass: '<path d="M6 2h12M6 22h12"/><path d="M7 2c0 5 5 6.5 5 10S7 17 7 22"/><path d="M17 2c0 5-5 6.5-5 10s5 5 5 10"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M9 10h.01M12 10h.01M15 10h.01" stroke-width="3"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z" fill="currentColor"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18.5 14.2A6.5 6.5 0 0 1 21.5 20"/>',
  };

  function icon(name, cls) {
    const body = ICONS[name];
    if (!body) return "";
    return '<svg class="ico' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" width="1em" height="1em" fill="none"'
      + ' stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + body + "</svg>";
  }

  /** Put an icon (and optional text label) into an element. */
  function setIcon(el, name, label) {
    if (!el) return;
    el.innerHTML = icon(name) + (label ? "<span>" + String(label).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]) + "</span>" : "");
  }

  function hydrateIcons(root) {
    (root || document).querySelectorAll("[data-ico]").forEach((el) => {
      setIcon(el, el.getAttribute("data-ico"), el.getAttribute("data-ico-label") || "");
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => hydrateIcons());
  else hydrateIcons();

  global.MiniGames = {
    $,
    init,
    ready,
    showScreen,
    toast,
    showError,
    requireName,
    rememberName,
    showWarmup,
    hideWarmup,
    setJoinStatus,
    waitForPeer,
    randomCode,
    inviteUrl,
    setQr,
    copyInvite,
    peerOptions,
    wifiHint,
    stripRoomFromUrl,
    setInviteHome,
    clearInviteHome,
    setHomeMode,
    getHomeMode,
    coach: showCoach,
    chatDisabled: () => CG.chatOff,
    onChatChange: (fn) => { CG.chatListeners.push(fn); },
    audioMuted: () => CG.muted,
    crazy: CG,
    renderPlayerList,
    bindHome,
    setZoom,
    icon,
    setIcon,
    hydrateIcons,
  };
})(window);
