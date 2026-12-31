(() => {
  const HOST_ID = "yt-sub-div-panel-host";
  const BTN_ID = "yt-sub-panel-btn";
  const PREF_LANG_KEY = "yt_sub_preferred_lang";

  let lastVideoId = null;
  let currentTracks = [];
  let selectedTrackIndex = -1;
  let currentLines = [];
  let currentMetaLabel = "";
  let searchQuery = "";

  let syncTimer = null;
  let activeLineIndex = -1;
  let autoFollow = true;
  let programScrollUntil = 0;

  function getVideoId() {
    const url = new URL(window.location.href);
    if (url.pathname.startsWith("/shorts/")) {
      return url.pathname.split("/shorts/")[1]?.split("/")[0] || null;
    }
    return url.searchParams.get("v");
  }

  function formatTime(ms) {
    const totalSec = Math.floor(ms / 1000);
    const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const s = String(totalSec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function formatSrtTime(ms) {
    const safe = Math.max(0, Math.floor(ms));
    const h = String(Math.floor(safe / 3600000)).padStart(2, "0");
    const m = String(Math.floor((safe % 3600000) / 60000)).padStart(2, "0");
    const s = String(Math.floor((safe % 60000) / 1000)).padStart(2, "0");
    const msPart = String(safe % 1000).padStart(3, "0");
    return `${h}:${m}:${s},${msPart}`;
  }

  function sanitizeFilename(name) {
    return (name || "transcript")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 80);
  }

  function escapeHtml(text) {
    return text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlightText(text, query) {
    const safeText = escapeHtml(text);
    const q = (query || "").trim();
    if (!q) return safeText;
    const regex = new RegExp(`(${escapeRegExp(q)})`, "gi");
    return safeText.replace(regex, `<mark class="hit">$1</mark>`);
  }

  function getFilteredLines() {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return currentLines.map((line, index) => ({ line, index }));
    }
    return currentLines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => line.text.toLowerCase().includes(q));
  }

  function buildPlainText(lines) {
    return lines.map((l) => `[${formatTime(l.startMs)}] ${l.text}`).join("\n");
  }

  function buildSrtText(lines) {
    return lines
      .map((l, idx) => {
        const start = l.startMs || 0;
        const nextStart = lines[idx + 1]?.startMs;
        const end =
          typeof nextStart === "number" && nextStart > start
            ? Math.min(start + 6000, nextStart - 80)
            : start + 3500;
        const safeEnd = Math.max(start + 1000, end);
        return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(safeEnd)}\n${l.text}\n`;
      })
      .join("\n");
  }

  function triggerDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyTranscriptToClipboard(shadow) {
    const copyBtn = shadow.getElementById("copyBtn");
    const targetLines = getFilteredLines().map((x) => x.line);
    if (!targetLines.length) return;

    const text = buildPlainText(targetLines);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }

    if (copyBtn) {
      const prev = copyBtn.textContent;
      copyBtn.textContent = "Kopyalandı";
      setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1400);
    }
  }

  function setExportButtonsEnabled(shadow, enabled) {
    for (const id of ["copyBtn", "txtBtn", "srtBtn"]) {
      const el = shadow.getElementById(id);
      if (el) el.disabled = !enabled;
    }
  }

  function getPreferredLang() {
    try {
      return localStorage.getItem(PREF_LANG_KEY) || "";
    } catch {
      return "";
    }
  }

  function setPreferredLang(code) {
    try {
      if (code) localStorage.setItem(PREF_LANG_KEY, code);
    } catch {}
  }

  function requestCaptionTracks() {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random()}`;
      function onMessage(event) {
        if (event.source !== window) return;
        const d = event.data;
        if (d?.type === "YT_SUB_TRACKS_RESPONSE" && d.requestId === requestId) {
          window.removeEventListener("message", onMessage);
          resolve(d.tracks || []);
        }
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ type: "YT_SUB_REQUEST_TRACKS", requestId }, "*");
      setTimeout(() => {
        window.removeEventListener("message", onMessage);
        resolve([]);
      }, 2500);
    });
  }

  function pickDefaultTrackIndex(tracks) {
    if (!tracks.length) return -1;
    const pref = getPreferredLang();
    if (pref) {
      const prefManual = tracks.findIndex((t) => t.languageCode === pref && t.kind !== "asr");
      if (prefManual !== -1) return prefManual;
      const prefAny = tracks.findIndex((t) => t.languageCode === pref);
      if (prefAny !== -1) return prefAny;
    }
    const trIdx = tracks.findIndex((t) => t.languageCode === "tr");
    if (trIdx !== -1) return trIdx;
    const enIdx = tracks.findIndex((t) => t.languageCode === "en");
    if (enIdx !== -1) return enIdx;
    return 0;
  }

  function formatTrackLabel(track, idx) {
    const autoTag = track.kind === "asr" ? " (otomatik)" : "";
    const langTag = track.languageCode ? ` [${track.languageCode}]` : "";
    return `${track.name || `Dil ${idx + 1}`}${langTag}${autoTag}`;
  }

  function findActiveLineIndex(timeMs) {
    if (!currentLines.length) return -1;
    let lo = 0, hi = currentLines.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (currentLines[mid].startMs <= timeMs) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  function updateFollowButton(shadow) {
    const btn = shadow?.getElementById("followBtn");
    if (!btn) return;
    btn.classList.toggle("active", autoFollow);
    btn.textContent = autoFollow ? "Takip: Açık" : "Takip: Kapalı";
  }

  function scrollRowIntoViewIfNeeded(list, row) {
    if (!list || !row || !autoFollow) return;
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const margin = 24;
    if (rowRect.top < listRect.top + margin || rowRect.bottom > listRect.bottom - margin) {
      const targetTop = row.offsetTop - list.clientHeight * 0.35 + row.clientHeight * 0.5;
      programScrollUntil = Date.now() + 450;
      list.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    }
  }

  function applyActiveHighlight(shadow, forceScroll = false) {
    const list = shadow?.getElementById("list");
    if (!list) return;
    const rows = list.querySelectorAll(".line[data-index]");
    let matchedRow = null;
    rows.forEach((row) => {
      const idx = Number(row.dataset.index);
      const isActive = idx === activeLineIndex;
      row.classList.toggle("active", isActive);
      if (isActive) matchedRow = row;
    });
    if (matchedRow && (autoFollow || forceScroll)) {
      scrollRowIntoViewIfNeeded(list, matchedRow);
    }
  }

  function syncWithVideo() {
    const host = document.getElementById(HOST_ID);
    const shadow = host?.shadowRoot;
    const panel = shadow?.getElementById("panel");
    if (!panel?.classList.contains("open") || !currentLines.length) return;
    const video = document.querySelector("video");
    if (!video) return;
    const nextIdx = findActiveLineIndex(video.currentTime * 1000);
    if (nextIdx !== activeLineIndex) {
      activeLineIndex = nextIdx;
      applyActiveHighlight(shadow, false);
    }
  }

  function startSyncLoop() {
    if (syncTimer) return;
    syncTimer = setInterval(syncWithVideo, 250);
  }

  function stopSyncLoop() {
    if (!syncTimer) return;
    clearInterval(syncTimer);
    syncTimer = null;
  }

  function renderLinesList(shadow) {
    const list = shadow.getElementById("list");
    const countEl = shadow.getElementById("searchCount");
    const clearBtn = shadow.getElementById("clearSearchBtn");
    const q = searchQuery.trim();
    if (clearBtn) clearBtn.style.display = q ? "inline-flex" : "none";
    if (!currentLines.length) {
      if (countEl) countEl.textContent = "";
      return;
    }
    const filtered = getFilteredLines();
    if (countEl) {
      countEl.textContent = q ? `${filtered.length}/${currentLines.length}` : `${currentLines.length}`;
    }
    list.innerHTML = "";
    if (!filtered.length) {
      list.innerHTML = `<div class="line empty">"${escapeHtml(q)}" için eşleşen satır yok.</div>`;
      return;
    }
    for (const { line, index } of filtered) {
      const row = document.createElement("div");
      row.className = "line";
      row.dataset.index = String(index);
      row.dataset.startMs = String(line.startMs);
      row.innerHTML = `<span class="ts">${formatTime(line.startMs)}</span>${highlightText(line.text, q)}`;
      row.addEventListener("click", () => {
        const video = document.querySelector("video");
        if (video) {
          video.currentTime = line.startMs / 1000;
          activeLineIndex = index;
          autoFollow = true;
          updateFollowButton(shadow);
          applyActiveHighlight(shadow, true);
        }
      });
      list.appendChild(row);
    }
    applyActiveHighlight(shadow, false);
  }

  function ensurePanel() {
    let host = document.getElementById(HOST_ID);
    if (host) return host;
    host = document.createElement("div");
    host.id = HOST_ID;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .panel{position:fixed;top:56px;right:12px;width:370px;max-width:calc(100vw - 24px);height:calc(100vh - 72px);background:#141414;color:#f1f1f1;border:1px solid #303030;border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.55);display:none;flex-direction:column;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
        .panel.open{display:flex}
        .header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;background:#1e1e1e;border-bottom:1px solid #2e2e2e}
        .title{font-size:12px;color:#d8d8d8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .close-btn{background:transparent;color:#f1f1f1;border:1px solid #444;border-radius:6px;width:26px;height:26px;cursor:pointer;font-size:14px;line-height:1;flex-shrink:0}
        .toolbar,.search-row,.actions{display:flex;align-items:center;gap:6px;padding:8px 12px;background:#181818;border-bottom:1px solid #282828}
        .toolbar label{font-size:11px;color:#aaa;flex-shrink:0}
        .lang-select{flex:1;min-width:0;background:#222;color:#f1f1f1;border:1px solid #3f3f3f;border-radius:6px;padding:5px 8px;font-size:12px}
        .follow-btn{background:#222;color:#ccc;border:1px solid #3f3f3f;border-radius:6px;padding:5px 8px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0}
        .follow-btn.active{background:rgba(62,166,255,.16);border-color:#3ea6ff;color:#7cc4ff}
        .search-wrap{position:relative;flex:1;display:flex;align-items:center}
        .search-input{width:100%;background:#222;color:#f1f1f1;border:1px solid #3f3f3f;border-radius:6px;padding:5px 26px 5px 8px;font-size:12px}
        .clear-search-btn{position:absolute;right:4px;display:none;align-items:center;justify-content:center;width:20px;height:20px;background:transparent;color:#bbb;border:none;border-radius:4px;cursor:pointer}
        .search-count{font-size:11px;color:#9e9e9e;font-variant-numeric:tabular-nums;min-width:34px;text-align:right}
        .action-btn{flex:1;background:#242424;color:#f1f1f1;border:1px solid #3f3f3f;border-radius:6px;padding:5px 6px;font-size:11px;font-weight:600;cursor:pointer}
        .action-btn:disabled{opacity:.45;cursor:not-allowed}
        .list{flex:1;overflow-y:auto;padding:8px 12px}
        .line{padding:6px 8px;margin:0 -8px;border-bottom:1px solid #242424;border-radius:6px;font-size:13px;line-height:1.45;cursor:pointer}
        .line.empty{color:#9e9e9e;cursor:default}
        .line.active{background:rgba(62,166,255,.16);border-left:3px solid #3ea6ff;padding-left:9px}
        .ts{color:#3ea6ff;margin-right:8px;font-variant-numeric:tabular-nums;font-weight:600}
        mark.hit{background:rgba(255,212,59,.28);color:#fff3bf;border-radius:2px;padding:0 1px}
      </style>
      <div class="panel" id="panel">
        <div class="header"><div class="title" id="meta">Hazır</div><button class="close-btn" id="closeBtn" title="Kapat">×</button></div>
        <div class="toolbar"><label for="langSelect">Dil:</label><select class="lang-select" id="langSelect" disabled><option value="">Altyazı bekleniyor...</option></select><button class="follow-btn active" id="followBtn" type="button">Takip: Açık</button></div>
        <div class="search-row"><div class="search-wrap"><input class="search-input" id="searchInput" type="text" placeholder="Transkriptte ara..." autocomplete="off" /><button class="clear-search-btn" id="clearSearchBtn" type="button">×</button></div><span class="search-count" id="searchCount"></span></div>
        <div class="actions"><button class="action-btn" id="copyBtn" type="button" disabled>Kopyala</button><button class="action-btn" id="txtBtn" type="button" disabled>.TXT</button><button class="action-btn" id="srtBtn" type="button" disabled>.SRT</button></div>
        <div class="list" id="list"></div>
      </div>
    `;
    const panel = shadow.getElementById("panel");
    const langSelect = shadow.getElementById("langSelect");
    const searchInput = shadow.getElementById("searchInput");
    const list = shadow.getElementById("list");
    const followBtn = shadow.getElementById("followBtn");
    shadow.getElementById("closeBtn").addEventListener("click", () => { panel.classList.remove("open"); panel.style.display = "none"; stopSyncLoop(); });
    followBtn.addEventListener("click", () => { autoFollow = !autoFollow; updateFollowButton(shadow); if (autoFollow) { syncWithVideo(); applyActiveHighlight(shadow, true); } });
    list.addEventListener("wheel", () => { if (Date.now() > programScrollUntil && autoFollow) { autoFollow = false; updateFollowButton(shadow); } }, { passive: true });
    langSelect.addEventListener("change", () => { const idx = Number(langSelect.value); if (Number.isNaN(idx) || !currentTracks[idx]) return; selectedTrackIndex = idx; setPreferredLang(currentTracks[idx].languageCode || ""); renderTrackTranscript(currentTracks[idx]); });
    searchInput.addEventListener("input", () => { searchQuery = searchInput.value || ""; renderLinesList(shadow); });
    searchInput.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { searchInput.value = ""; searchQuery = ""; renderLinesList(shadow); } });
    shadow.getElementById("clearSearchBtn").addEventListener("click", () => { searchInput.value = ""; searchQuery = ""; renderLinesList(shadow); searchInput.focus(); });
    shadow.getElementById("copyBtn").addEventListener("click", () => copyTranscriptToClipboard(shadow));
    shadow.getElementById("txtBtn").addEventListener("click", () => { const t = getFilteredLines().map((x) => x.line); if (!t.length) return; triggerDownload(buildPlainText(t), `${sanitizeFilename(currentMetaLabel)}${searchQuery.trim() ? "_filtered" : ""}.txt`, "text/plain;charset=utf-8"); });
    shadow.getElementById("srtBtn").addEventListener("click", () => { const t = getFilteredLines().map((x) => x.line); if (!t.length) return; triggerDownload(buildSrtText(t), `${sanitizeFilename(currentMetaLabel)}${searchQuery.trim() ? "_filtered" : ""}.srt`, "application/x-subrip;charset=utf-8"); });
    (document.body || document.documentElement).appendChild(host);
    return host;
  }

  function populateLanguageSelect(shadow, tracks, activeIdx) {
    const langSelect = shadow.getElementById("langSelect");
    if (!tracks.length) { langSelect.innerHTML = `<option value="">Altyazı yok</option>`; langSelect.disabled = true; return; }
    langSelect.innerHTML = tracks.map((t, i) => `<option value="${i}">${formatTrackLabel(t, i)}</option>`).join("");
    langSelect.value = String(activeIdx);
    langSelect.disabled = false;
  }

  async function renderTrackTranscript(track) {
    const host = ensurePanel();
    const shadow = host.shadowRoot;
    const meta = shadow.getElementById("meta");
    const list = shadow.getElementById("list");
    const videoTitle = document.title.replace(/\s*-\s*YouTube$/, "");
    currentLines = []; activeLineIndex = -1; setExportButtonsEnabled(shadow, false);
    if (!track?.baseUrl) { meta.textContent = videoTitle; list.innerHTML = `<div class="line empty">Bu dil için altyazı URL'si bulunamadı.</div>`; return; }
    const trackLabel = formatTrackLabel(track, selectedTrackIndex);
    meta.textContent = `${videoTitle} — ${trackLabel} yükleniyor...`;
    list.innerHTML = "";
    try {
      const url = new URL(track.baseUrl);
      url.searchParams.set("fmt", "json3");
      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const lines = (data.events || []).filter((ev) => Array.isArray(ev.segs)).map((ev) => ({ startMs: ev.tStartMs || 0, text: ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim() })).filter((x) => x.text.length > 0);
      if (!lines.length) { meta.textContent = videoTitle; list.innerHTML = `<div class="line empty">Altyazı satırları boş döndü.</div>`; return; }
      currentLines = lines;
      currentMetaLabel = `${videoTitle} (${track.languageCode || "sub"})`;
      meta.textContent = `${videoTitle} (${trackLabel})`;
      setExportButtonsEnabled(shadow, true);
      renderLinesList(shadow);
      syncWithVideo();
    } catch (err) {
      meta.textContent = videoTitle;
      list.innerHTML = `<div class="line empty">Altyazı okunamadı: ${err?.message || "hata"}</div>`;
    }
  }

  async function loadTranscriptIntoPanel(force = false) {
    const videoId = getVideoId();
    const host = ensurePanel();
    const shadow = host.shadowRoot;
    const meta = shadow.getElementById("meta");
    const list = shadow.getElementById("list");
    if (!videoId) { currentLines = []; activeLineIndex = -1; setExportButtonsEnabled(shadow, false); meta.textContent = "Video bulunamadı."; list.innerHTML = ""; populateLanguageSelect(shadow, [], -1); return; }
    if (!force && lastVideoId === videoId && currentTracks.length > 0 && list.children.length > 0) { syncWithVideo(); return; }
    lastVideoId = videoId; currentLines = []; activeLineIndex = -1; setExportButtonsEnabled(shadow, false);
    const videoTitle = document.title.replace(/\s*-\s*YouTube$/, "");
    meta.textContent = `${videoTitle} — diller alınıyor...`;
    list.innerHTML = ""; populateLanguageSelect(shadow, [], -1);
    const tracks = await requestCaptionTracks();
    currentTracks = tracks;
    if (!tracks.length) { meta.textContent = videoTitle; list.innerHTML = `<div class="line empty">Bu videoda altyazı bulunamadı.</div>`; return; }
    selectedTrackIndex = pickDefaultTrackIndex(tracks);
    populateLanguageSelect(shadow, tracks, selectedTrackIndex);
    await renderTrackTranscript(tracks[selectedTrackIndex]);
  }

  function togglePanel() {
    const host = ensurePanel();
    const panel = host.shadowRoot.getElementById("panel");
    const willOpen = !panel.classList.contains("open");
    panel.classList.toggle("open", willOpen);
    panel.style.display = willOpen ? "flex" : "none";
    if (willOpen) { autoFollow = true; updateFollowButton(host.shadowRoot); startSyncLoop(); loadTranscriptIntoPanel(false); }
    else { stopSyncLoop(); }
  }

  function ensurePlayerButton() {
    const rightControls = document.querySelector("#movie_player .ytp-right-controls");
    if (!rightControls || rightControls.querySelector(`#${BTN_ID}`)) return;
    const settingsBtn = rightControls.querySelector(".ytp-settings-button");
    const btn = document.createElement("button");
    btn.id = BTN_ID; btn.type = "button"; btn.className = "ytp-button"; btn.title = "Altyazı Paneli";
    btn.style.cssText = "display:inline-flex;align-items:center;justify-content:center;";
    btn.innerHTML = `<span style="font-size:11px;font-weight:700;padding:1px 4px;border:1.5px solid currentColor;border-radius:3px;line-height:1.1;">SUB</span>`;
    btn.addEventListener("click", (e) => { e.stopPropagation(); togglePanel(); });
    if (settingsBtn && settingsBtn.parentElement === rightControls) rightControls.insertBefore(btn, settingsBtn);
    else rightControls.appendChild(btn);
  }

  document.addEventListener("yt-navigate-finish", () => {
    ensurePlayerButton();
    const host = document.getElementById(HOST_ID);
    const panel = host?.shadowRoot?.getElementById("panel");
    if (panel?.classList.contains("open")) { autoFollow = true; updateFollowButton(host.shadowRoot); loadTranscriptIntoPanel(true); }
  });

  const observerTarget = document.querySelector("#movie_player") || document.documentElement;
  new MutationObserver(ensurePlayerButton).observe(observerTarget, { childList: true, subtree: true });
  ensurePlayerButton();
})();
