// Network Guard: measures real internet connectivity & RTT against /api/ping.
// If the player is offline or has very slow internet (RTT > 2500ms or sustained timeout),
// disconnects them cleanly and displays the full-screen Connection Required screen.
import { t } from "../i18n.js";

export const SLOW_RTT_MS = 2500;
export const PROBE_TIMEOUT_MS = 4500;

let guardActive = false;
let disconnected = false;
let disconnectReason = "offline";
let disconnectRtt = Infinity;
let consecutiveSlowOrFail = 0;
let rtdbConnected = true;
let pollTimer = null;
let reconnectTimer = null;
let listenersBound = false;
let checkInFlight = null;

let config = {
  onDisconnect: null,
  onReconnect: null,
  pollMs: 4500,
  reconnectPollMs: 4000,
  maxConsecutiveSlow: 2,
  slowThresholdMs: SLOW_RTT_MS,
  timeoutMs: PROBE_TIMEOUT_MS,
  fetchImpl: null
};

export function isNetworkDisconnected() {
  return disconnected;
}

export function getLastDisconnectInfo() {
  return { disconnected, reason: disconnectReason, rtt: disconnectRtt };
}

/** Measure actual HTTP round-trip time against /api/ping. */
export async function measureConnectionSpeed({
  fetchImpl = config.fetchImpl || (typeof fetch !== "undefined" ? fetch : null),
  timeoutMs = config.timeoutMs,
  slowThresholdMs = config.slowThresholdMs,
  onLine = typeof navigator !== "undefined" ? navigator.onLine : true
} = {}) {
  if (onLine === false) {
    return { ok: false, reason: "offline", rtt: Infinity };
  }
  if (!fetchImpl) {
    return { ok: true, reason: "ok", rtt: 0 };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  let timerId = null;
  if (controller) {
    timerId = setTimeout(() => {
      try { controller.abort(); } catch (_) {}
    }, timeoutMs);
  }

  const startMs = typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

  try {
    const res = await fetchImpl(`/api/ping?_t=${Date.now()}`, {
      cache: "no-store",
      signal: controller ? controller.signal : undefined
    });
    const endMs = typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
    const rtt = Math.max(0, Math.round(endMs - startMs));

    if (!res || !res.ok) {
      return { ok: false, reason: "offline", rtt };
    }
    if (rtt > slowThresholdMs) {
      return { ok: false, reason: "slow", rtt };
    }
    return { ok: true, reason: "ok", rtt };
  } catch (err) {
    const endMs = typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
    const rtt = Math.max(0, Math.round(endMs - startMs));
    const isAbort = err?.name === "AbortError";
    return { ok: false, reason: isAbort ? "slow" : "offline", rtt: isAbort ? Math.max(rtt, timeoutMs) : Infinity };
  } finally {
    if (timerId) clearTimeout(timerId);
  }
}

export function renderConnectionScreen({ reason = disconnectReason, rtt = disconnectRtt, statusKey = "" } = {}) {
  if (typeof document === "undefined") return;
  const titleEl = document.getElementById("connection-title");
  const descEl = document.getElementById("connection-reason");
  const statusEl = document.getElementById("connection-status");
  const btnEl = document.getElementById("btn-reconnect-net");

  if (titleEl) {
    titleEl.textContent = reason === "slow" ? t("net.slowTitle") : t("net.offlineTitle");
  }
  if (descEl) {
    descEl.textContent = reason === "slow"
      ? t("net.slowDesc", { rtt: Number.isFinite(rtt) ? Math.round(rtt) : ">2500" })
      : t("net.offlineDesc");
  }
  if (statusEl) {
    statusEl.textContent = statusKey ? t(statusKey) : "";
    statusEl.className = `status ${statusKey === "net.stillSlow" ? "bad" : ""}`;
  }
  if (btnEl && !btnEl.disabled) {
    btnEl.textContent = t("net.reconnectBtn");
  }
}

function triggerDisconnect(reason, rtt) {
  if (!guardActive || disconnected) return;
  disconnected = true;
  disconnectReason = reason || "offline";
  disconnectRtt = rtt;
  consecutiveSlowOrFail = 0;
  stopPollingOnly();

  renderConnectionScreen({ reason: disconnectReason, rtt: disconnectRtt });

  if (typeof config.onDisconnect === "function") {
    try { config.onDisconnect({ reason: disconnectReason, rtt: disconnectRtt }); } catch (_) {}
  }

  scheduleReconnectLoop();
}

export async function runNetworkCheckOnce() {
  if (!guardActive || disconnected) return { ok: !disconnected };
  if (checkInFlight) return checkInFlight;

  checkInFlight = (async () => {
    const res = await measureConnectionSpeed();
    if (!guardActive || disconnected) return res;

    if (res.ok) {
      consecutiveSlowOrFail = 0;
      return res;
    }

    if (res.reason === "offline" && (typeof navigator !== "undefined" && navigator.onLine === false)) {
      triggerDisconnect("offline", Infinity);
      return res;
    }

    consecutiveSlowOrFail += 1;
    // Also disconnect immediately if RTDB is already offline AND /api/ping failed
    if (!rtdbConnected || consecutiveSlowOrFail >= (config.maxConsecutiveSlow || 2)) {
      triggerDisconnect(res.reason, res.rtt);
    }
    return res;
  })().finally(() => {
    checkInFlight = null;
  });

  return checkInFlight;
}

export async function attemptManualReconnect({ manual = true } = {}) {
  if (!guardActive) return false;
  const btn = typeof document !== "undefined" ? document.getElementById("btn-reconnect-net") : null;
  if (btn && manual) {
    btn.disabled = true;
    btn.textContent = t("net.reconnectingBtn");
  }
  if (manual) renderConnectionScreen({ statusKey: "net.checking" });

  const res = await measureConnectionSpeed();
  if (btn && manual) {
    btn.disabled = false;
    btn.textContent = t("net.reconnectBtn");
  }

  if (res.ok) {
    disconnected = false;
    consecutiveSlowOrFail = 0;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (typeof config.onReconnect === "function") {
      try { await config.onReconnect(res); } catch (_) {}
    }
    schedulePollLoop();
    return true;
  }

  disconnectReason = res.reason;
  disconnectRtt = res.rtt;
  renderConnectionScreen({
    reason: res.reason,
    rtt: res.rtt,
    statusKey: manual ? "net.stillSlow" : ""
  });
  return false;
}

function schedulePollLoop() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  if (!guardActive || disconnected || typeof window === "undefined") return;
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    if (!guardActive || disconnected) return;
    await runNetworkCheckOnce();
    schedulePollLoop();
  }, config.pollMs || 4500);
}

function scheduleReconnectLoop() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (!guardActive || !disconnected || typeof window === "undefined") return;
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (!guardActive || !disconnected) return;
    const recovered = await attemptManualReconnect({ manual: false });
    if (!recovered && guardActive && disconnected) {
      scheduleReconnectLoop();
    }
  }, config.reconnectPollMs || 4000);
}

function stopPollingOnly() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
}

const onBrowserOffline = () => {
  if (!guardActive) return;
  triggerDisconnect("offline", Infinity);
};

const onBrowserOnline = () => {
  if (!guardActive) return;
  if (disconnected) {
    attemptManualReconnect({ manual: false }).catch(() => {});
  } else {
    runNetworkCheckOnce().catch(() => {});
  }
};

function bindDomAndWindow() {
  if (listenersBound || typeof window === "undefined") return;
  listenersBound = true;
  window.addEventListener("offline", onBrowserOffline);
  window.addEventListener("online", onBrowserOnline);
  if (typeof document !== "undefined") {
    const btn = document.getElementById("btn-reconnect-net");
    if (btn) {
      btn.onclick = () => { attemptManualReconnect({ manual: true }).catch(() => {}); };
    }
  }
}

function unbindDomAndWindow() {
  if (!listenersBound || typeof window === "undefined") return;
  listenersBound = false;
  window.removeEventListener("offline", onBrowserOffline);
  window.removeEventListener("online", onBrowserOnline);
}

export function reportRtdbConnected(connected) {
  rtdbConnected = Boolean(connected);
  if (guardActive && !disconnected && !rtdbConnected) {
    runNetworkCheckOnce().catch(() => {});
  }
}

export function startNetworkGuard(opts = {}) {
  config = { ...config, ...opts };
  guardActive = true;
  disconnected = false;
  consecutiveSlowOrFail = 0;
  rtdbConnected = true;

  bindDomAndWindow();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    triggerDisconnect("offline", Infinity);
    return;
  }
  schedulePollLoop();
}

export function stopNetworkGuard() {
  guardActive = false;
  disconnected = false;
  consecutiveSlowOrFail = 0;
  stopPollingOnly();
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  unbindDomAndWindow();
}
