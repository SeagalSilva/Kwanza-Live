// ─────────────────────────────────────────────────────────────
//  In-game Appearing Signboard Banners (AdsLab unit-n271qherh)
//  Click + 5-6 min periodic activation + 10s chronometer + slow reveal
// ─────────────────────────────────────────────────────────────
import { S, isAdExempt } from "../state.js";
import { t } from "../i18n.js";
import { on } from "../bus.js";
import { reportRewardActivity } from "./rewards.js";
import { toast } from "../ui/toast.js";

export const ADSLAB_BANNER_UNIT_ID = "unit-n271qherh";
export const ADSLAB_BANNER_CONTAINER = "adslab-banner-unit-n271qherh";
export const ADSLAB_BANNER_SCRIPT_URL = "https://serve.adslab.me/api/banner/js";
export const ZERADS_SIGN_CONTAINER = "ZerAds300";
export const ZERADS_SIGN_URL = "https://zerads.com/ad/ad.php?ref=12580&width=300";
export const ZERADS_SIGN_ADVERTISE_URL = "https://zerads.com/index.php?view=site&id=12580";
export const BITCOTASKS_SIGN_CONTAINER = "BitcoTasks300";
export const BITCOTASKS_SIGN_URL = "https://bitcotasks.com/banner.php?key=e5b14e02066f2235fad184dc&size=300x250";
export const SIGN_PROVIDERS = ["adslab", "zerads", "bitcotasks"];
export const GAME_SIGN_MIN_INTERVAL_MS = 5 * 60 * 1000;
export const GAME_SIGN_MAX_INTERVAL_MS = 6 * 60 * 1000;
export const GAME_SIGN_COUNTDOWN_MS = 10000;
export const GAME_SIGN_DURATION_MS = 26000;
export const GAME_SIGN_OSCILLATE_MS = 13000;
export const GAME_SIGN_MIN_WAIT_MS = 15000; // 15-second minimum wait before closing
export const TIMER_RING_CIRCUMFERENCE = 2 * Math.PI * 15; // r = 15 in index.html SVG

let signCycleTimer = null;
let signCycleActive = false;
let signHideTimer = null;
let signOscillateTimer = null;
let signCountdownTimer = null;
let busListenersReady = false;
let blurListenerReady = false;
let hoveringSign = false;
let lastSignInteractAt = 0;
const boundButtons = new WeakSet();
let signBannerRetryCount = 0;
let signProviderIndex = 0;
let activeSignProvider = "adslab";
let zerAds300Loaded = false;
let zerAds300Promise = null;
let currentSignLabelKey = null;
let currentSignLabel = null;
let currentTimerLabelKey = null;
let currentTimerLabel = null;
let lastHandledBroadcastId = null;
let signLockUntil = 0;
let signLockTimer = null;

function getGameSignEl() {
  return typeof document !== "undefined" ? document.getElementById("game-ad-sign") : null;
}

function getGameTimerEl() {
  return typeof document !== "undefined" ? document.getElementById("game-ad-timer") : null;
}

export function isSignLocked() {
  return Date.now() < signLockUntil;
}

export function getSignLockSecondsRemaining() {
  return Math.max(0, Math.ceil((signLockUntil - Date.now()) / 1000));
}

function updateSignCloseButton() {
  const closeBtn = typeof document !== "undefined" ? document.getElementById("game-ad-sign-close") : null;
  if (!closeBtn) return;
  const remainingMs = signLockUntil - Date.now();
  if (remainingMs > 0) {
    const sec = Math.ceil(remainingMs / 1000);
    closeBtn.classList.add("locked");
    closeBtn.textContent = `${sec}s`;
    closeBtn.title = t("ad.signWaitSeconds", { sec });
    closeBtn.setAttribute("aria-label", t("ad.signWaitSeconds", { sec }));
  } else {
    closeBtn.classList.remove("locked");
    closeBtn.textContent = "✕";
    closeBtn.title = t("ad.signDismiss");
    closeBtn.setAttribute("aria-label", t("ad.signDismiss"));
  }
}

function clearSignLock() {
  if (signLockTimer) {
    clearInterval(signLockTimer);
    signLockTimer = null;
  }
  signLockUntil = 0;
  updateSignCloseButton();
}

export function getRandomSignInterval() {
  if (GAME_SIGN_MAX_INTERVAL_MS <= GAME_SIGN_MIN_INTERVAL_MS) return GAME_SIGN_MIN_INTERVAL_MS;
  return (
    Math.floor(Math.random() * (GAME_SIGN_MAX_INTERVAL_MS - GAME_SIGN_MIN_INTERVAL_MS + 1)) +
    GAME_SIGN_MIN_INTERVAL_MS
  );
}

export function formatChronometerTime(secondsLeft) {
  const safe = Math.max(0, Math.ceil(Number(secondsLeft) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function applyTimerLabels() {
  const labelEl = typeof document !== "undefined" ? document.getElementById("game-ad-timer-label") : null;
  if (labelEl) {
    const signName = currentTimerLabelKey
      ? t(currentTimerLabelKey)
      : (currentTimerLabel || t("ad.signTitle"));
    labelEl.textContent = t("ad.timerLabel", { sign: signName });
  }
  const closeEl = typeof document !== "undefined" ? document.getElementById("game-ad-timer-close") : null;
  if (closeEl) {
    closeEl.title = t("ad.timerCancel");
    closeEl.setAttribute("aria-label", t("ad.timerCancel"));
  }
}

function updateChronometerDisplay(remainingMs, totalMs) {
  const clockEl = typeof document !== "undefined" ? document.getElementById("game-ad-timer-clock") : null;
  if (clockEl) {
    clockEl.textContent = formatChronometerTime(Math.ceil(Math.max(0, remainingMs) / 1000));
  }
  const ringEl = typeof document !== "undefined" ? document.getElementById("game-ad-timer-ring") : null;
  if (ringEl?.style) {
    const ratio = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
    const offset = TIMER_RING_CIRCUMFERENCE * (1 - ratio);
    ringEl.style.strokeDashoffset = offset.toFixed(2);
  }
}

function hideChronometerEl() {
  const timerEl = getGameTimerEl();
  if (timerEl) {
    timerEl.classList.remove("visible");
    timerEl.setAttribute("aria-hidden", "true");
  }
  currentTimerLabelKey = null;
  currentTimerLabel = null;
}

function clearSignCountdownTimer() {
  if (signCountdownTimer) {
    clearInterval(signCountdownTimer);
    signCountdownTimer = null;
  }
  hideChronometerEl();
}

function ensureGameBannerLoaded() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const container = document.getElementById(ADSLAB_BANNER_CONTAINER);
  if (!container) return;

  window.adslab_banners = window.adslab_banners || [];
  if (!window.adslab_banners.some((b) => b && b.container === ADSLAB_BANNER_CONTAINER)) {
    window.adslab_banners.push({
      id: ADSLAB_BANNER_UNIT_ID,
      container: ADSLAB_BANNER_CONTAINER
    });
  }

  // If the script ran before #screen-game became active and left the container empty, re-trigger once
  if (container.childElementCount === 0 && signBannerRetryCount < 2) {
    signBannerRetryCount += 1;
    const s = document.createElement("script");
    s.src = ADSLAB_BANNER_SCRIPT_URL;
    s.async = true;
    document.head.appendChild(s);
  }
}

function clearSignOscillateTimer() {
  if (signOscillateTimer) {
    clearInterval(signOscillateTimer);
    signOscillateTimer = null;
  }
}

function bindZerAdsFrame(iframe) {
  if (!iframe) return;
  const attach = () => {
    try {
      const doc = iframe.contentDocument;
      if (doc && typeof doc.addEventListener === "function") {
        const onHit = () => {
          if (getGameSignEl()?.classList?.contains("visible")) {
            reportRewardActivity("ad_click", { source: `ad_sign_${activeSignProvider}` }).catch(() => {});
          }
        };
        doc.addEventListener("click", onHit, { capture: true });
        doc.addEventListener("pointerdown", onHit, { capture: true });
        doc.addEventListener("touchstart", onHit, { capture: true, passive: true });
      }
    } catch (_) {}
    try {
      const win = iframe.contentWindow;
      if (win && typeof win.addEventListener === "function") {
        win.addEventListener("blur", () => {
          if (getGameSignEl()?.classList?.contains("visible") && (hoveringSign || (lastSignInteractAt > 0 && Date.now() - lastSignInteractAt < 4000))) {
            hoveringSign = false;
            lastSignInteractAt = 0;
            reportRewardActivity("ad_click", { source: `ad_sign_iframe_${activeSignProvider}` }).catch(() => {});
          }
        });
      }
    } catch (_) {}
  };
  if (typeof iframe.addEventListener === "function") {
    iframe.addEventListener("load", attach);
  }
  attach();
}

export function renderZerAds300Data(element, rawData) {
  if (!element) return false;
  const data = typeof rawData === "string" ? rawData : "";
  if (element.style) {
    element.style.display = "inline-block";
  }
  if (data.includes("*BLANK*") === false) {
    const clean = data.replace('<meta http-equiv="refresh" content="280">', "");
    element.innerHTML = "<iframe style='border:none;' width='300' height='250'></iframe>";
    const iframe = typeof element.querySelector === "function" ? element.querySelector("iframe") : null;
    if (iframe) {
      iframe.srcdoc = clean;
      bindZerAdsFrame(iframe);
    }
    element.__zerAdsIframeSrcdoc = clean;
  } else {
    element.innerHTML =
      `<a href='${ZERADS_SIGN_ADVERTISE_URL}' target='_blank' rel='noopener noreferrer'>` +
      "<div style='width: 300px; height: 250px; background-color: rgba(200, 200, 200, 0.1); position: relative;'>" +
      "<div style='position: absolute; color: #999; font-size: 30px; top: 37%; left: 17%; font-family: Arial; '><i>Advertise Here</i></div>" +
      "</div></a>";
  }
  return true;
}

function ensureZerAds300Loaded() {
  if (typeof document === "undefined" || typeof fetch !== "function") return null;
  const container = document.getElementById(ZERADS_SIGN_CONTAINER);
  if (!container) return null;
  if (zerAds300Loaded) return Promise.resolve(true);
  if (zerAds300Promise) return zerAds300Promise;

  zerAds300Promise = fetch(ZERADS_SIGN_URL)
    .then((response) => response.text())
    .then((data) => {
      const elements = typeof document.querySelectorAll === "function"
        ? document.querySelectorAll(`[id="${ZERADS_SIGN_CONTAINER}"]`)
        : [];
      const list = elements && elements.length > 0 ? elements : [container];
      for (const element of list) {
        if (!element) continue;
        zerAds300Loaded = true;
        renderZerAds300Data(element, data);
        if (activeSignProvider !== "zerads" && element.style) {
          element.style.display = "none";
        }
        break;
      }
      return true;
    })
    .catch(() => false)
    .finally(() => {
      zerAds300Promise = null;
    });
  return zerAds300Promise;
}

export function setActiveSignProvider(provider) {
  if (provider === "bitcotasks") {
    activeSignProvider = "bitcotasks";
  } else if (provider === "zerads") {
    activeSignProvider = "zerads";
  } else {
    activeSignProvider = "adslab";
  }
  if (typeof document === "undefined") return activeSignProvider;

  const adslabEl = document.getElementById(ADSLAB_BANNER_CONTAINER);
  const zeradsEl = document.getElementById(ZERADS_SIGN_CONTAINER);
  const bitcoEl = document.getElementById(BITCOTASKS_SIGN_CONTAINER);

  if (activeSignProvider === "bitcotasks") {
    if (adslabEl?.style) adslabEl.style.display = "none";
    if (zeradsEl?.style) zeradsEl.style.display = "none";
    if (bitcoEl?.style) bitcoEl.style.display = "inline-block";
  } else if (activeSignProvider === "zerads") {
    if (adslabEl?.style) adslabEl.style.display = "none";
    if (zeradsEl?.style) zeradsEl.style.display = "inline-block";
    if (bitcoEl?.style) bitcoEl.style.display = "none";
    ensureZerAds300Loaded();
  } else {
    ensureGameBannerLoaded();
    if (adslabEl?.style) adslabEl.style.display = "flex";
    if (zeradsEl?.style) zeradsEl.style.display = "none";
    if (bitcoEl?.style) bitcoEl.style.display = "none";
  }
  return activeSignProvider;
}

export function getActiveSignProvider() {
  return activeSignProvider;
}

export function resetSignOscillation() {
  clearSignOscillateTimer();
  clearSignLock();
  signProviderIndex = 0;
  activeSignProvider = "adslab";
  zerAds300Loaded = false;
  zerAds300Promise = null;
}

function applySignTitleAndClose(labelOrKey = null) {
  const titleEl = typeof document !== "undefined" ? document.getElementById("game-ad-sign-title") : null;
  if (titleEl) {
    const resolved = currentSignLabelKey
      ? t(currentSignLabelKey)
      : (labelOrKey || currentSignLabel || t("ad.signTitle"));
    titleEl.textContent = resolved;
  }
  updateSignCloseButton();
}

function hideSignBannerOnly() {
  clearSignLock();
  if (signHideTimer) {
    clearTimeout(signHideTimer);
    signHideTimer = null;
  }
  clearSignOscillateTimer();
  hoveringSign = false;
  lastSignInteractAt = 0;
  currentSignLabelKey = null;
  currentSignLabel = null;
  const el = getGameSignEl();
  if (el) {
    el.classList.remove("visible");
    el.setAttribute("aria-hidden", "true");
  }
}

export function hideGameAdSign() {
  clearSignCountdownTimer();
  hideSignBannerOnly();
}

export function showGameAdSign(label = null, { manual = false, labelKey = null, oscillateMs = GAME_SIGN_OSCILLATE_MS } = {}) {
  if (S._tutorialActive) return false;
  if (!manual && isAdExempt()) return false;
  if (!S.uid || !S.profile) return false;

  clearSignCountdownTimer();
  const el = getGameSignEl();
  if (!el) return false;

  const initialProvider = SIGN_PROVIDERS[signProviderIndex % SIGN_PROVIDERS.length];
  signProviderIndex += 1;
  setActiveSignProvider(initialProvider);

  clearSignOscillateTimer();
  const safeOscillateMs = Math.max(50, Number(oscillateMs) || GAME_SIGN_OSCILLATE_MS);
  signOscillateTimer = setInterval(() => {
    const currentEl = getGameSignEl();
    if (!currentEl || !S.uid || !S.profile) {
      clearSignOscillateTimer();
      return;
    }
    const curIdx = SIGN_PROVIDERS.indexOf(activeSignProvider);
    const nextIdx = (curIdx >= 0 ? curIdx + 1 : 0) % SIGN_PROVIDERS.length;
    setActiveSignProvider(SIGN_PROVIDERS[nextIdx]);
  }, safeOscillateMs);

  currentSignLabelKey = labelKey || null;
  currentSignLabel = label || null;

  // Initialize 15s wait lock
  signLockUntil = Date.now() + GAME_SIGN_MIN_WAIT_MS;
  applySignTitleAndClose(label);

  if (signLockTimer) clearInterval(signLockTimer);
  signLockTimer = setInterval(() => {
    updateSignCloseButton();
    if (Date.now() >= signLockUntil) {
      if (signLockTimer) {
        clearInterval(signLockTimer);
        signLockTimer = null;
      }
    }
  }, 250);

  // Reset .visible so the slow CSS reveal transition plays smoothly every time
  el.classList.remove("visible");
  if (typeof el.offsetWidth === "number") {
    void el.offsetWidth;
  }
  const reveal = () => {
    const current = getGameSignEl();
    if (current === el) {
      el.classList.add("visible");
      el.setAttribute("aria-hidden", "false");
    }
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(reveal);
  } else {
    reveal();
  }

  if (signHideTimer) clearTimeout(signHideTimer);
  signHideTimer = setTimeout(() => {
    hideGameAdSign();
  }, Math.max(GAME_SIGN_DURATION_MS, GAME_SIGN_MIN_WAIT_MS + 2000));
  return true;
}

export function showAdCountdownAndTrigger(label = null, options = {}) {
  if (S._tutorialActive) return false;
  if (!options.manual && isAdExempt()) return false;
  if (!S.uid || !S.profile) return false;

  clearSignCountdownTimer();
  hideSignBannerOnly();

  const totalMs = Math.max(100, Number(options.countdownMs) || GAME_SIGN_COUNTDOWN_MS);
  const deadlineMs = Date.now() + totalMs;

  currentTimerLabelKey = options.labelKey || null;
  currentTimerLabel = label || null;
  applyTimerLabels();
  updateChronometerDisplay(totalMs, totalMs);

  const timerEl = getGameTimerEl();
  if (timerEl) {
    timerEl.classList.add("visible");
    timerEl.setAttribute("aria-hidden", "false");
  }
  const timerCloseBtn = typeof document !== "undefined" ? document.getElementById("game-ad-timer-close") : null;
  if (timerCloseBtn) {
    timerCloseBtn.style.display = "none";
  }

  const tickMs = Math.min(100, totalMs);
  signCountdownTimer = setInterval(() => {
    if (!S.uid || !S.profile || (!options.manual && isAdExempt())) {
      clearSignCountdownTimer();
      return;
    }
    const remainingMs = Math.max(0, deadlineMs - Date.now());
    updateChronometerDisplay(remainingMs, totalMs);
    if (remainingMs <= 0) {
      clearSignCountdownTimer();
      showGameAdSign(label, options);
    }
  }, tickMs);
  return true;
}

function clearSignCycleTimer() {
  if (signCycleTimer) {
    clearTimeout(signCycleTimer);
    signCycleTimer = null;
  }
}

export function scheduleNextGameSign(customDelayMs = null, options = {}) {
  clearSignCycleTimer();
  if (!signCycleActive && !options.forceSchedule) return;
  if (options.forceSchedule) signCycleActive = true;

  const delay = customDelayMs !== null && customDelayMs !== undefined
    ? Math.max(0, Number(customDelayMs))
    : getRandomSignInterval();

  signCycleTimer = setTimeout(() => {
    signCycleTimer = null;
    if (!signCycleActive) return;

    const alreadyBusy = Boolean(signCountdownTimer) || Boolean(getGameSignEl()?.classList?.contains("visible"));
    if (!alreadyBusy && S.uid && S.profile && !S._tutorialActive) {
      showAdCountdownAndTrigger(null, {
        manual: Boolean(options.manual),
        labelKey: "ad.signTitle",
        countdownMs: options.countdownMs
      });
    }

    const nextDelay = options.repeatDelayMs !== undefined ? options.repeatDelayMs : null;
    scheduleNextGameSign(nextDelay, { countdownMs: options.countdownMs, repeatDelayMs: options.repeatDelayMs });
  }, delay);
}

export function initGameAdSign(options = {}) {
  if (typeof document !== "undefined") {
    const closeBtn = document.getElementById("game-ad-sign-close");
    if (closeBtn && !boundButtons.has(closeBtn) && typeof closeBtn.addEventListener === "function") {
      boundButtons.add(closeBtn);
      closeBtn.addEventListener("click", () => {
        if (isSignLocked()) {
          const leftSec = getSignLockSecondsRemaining();
          toast(t("ad.mustWaitNotice", { sec: leftSec }), "warn");
          return;
        }
        hideGameAdSign();
      });
    }
    const timerCloseBtn = document.getElementById("game-ad-timer-close");
    if (timerCloseBtn && !boundButtons.has(timerCloseBtn) && typeof timerCloseBtn.addEventListener === "function") {
      boundButtons.add(timerCloseBtn);
      timerCloseBtn.addEventListener("click", () => hideGameAdSign());
    }
    const signBody = document.querySelector?.("#game-ad-sign-body, .game-ad-sign-body")
      || document.getElementById(ADSLAB_BANNER_CONTAINER);
    if (signBody && !boundButtons.has(signBody) && typeof signBody.addEventListener === "function") {
      boundButtons.add(signBody);
      signBody.addEventListener("pointerenter", () => { hoveringSign = true; });
      signBody.addEventListener("pointerleave", () => { hoveringSign = false; });
      signBody.addEventListener("pointerdown", () => { lastSignInteractAt = Date.now(); });
      signBody.addEventListener("touchstart", () => { lastSignInteractAt = Date.now(); }, { passive: true });
      signBody.addEventListener("click", () => {
        lastSignInteractAt = 0;
        reportRewardActivity("ad_click", { source: `ad_sign_${activeSignProvider}` }).catch(() => {});
      });
    }
    if (!blurListenerReady && typeof window !== "undefined" && typeof window.addEventListener === "function") {
      blurListenerReady = true;
      window.addEventListener("blur", () => {
        const signEl = getGameSignEl();
        if (!signEl?.classList?.contains("visible")) return;
        const active = typeof document !== "undefined" ? document.activeElement : null;
        const focusedInsideSign = Boolean(active && typeof signEl.contains === "function" && signEl.contains(active));
        if (hoveringSign || focusedInsideSign || (lastSignInteractAt > 0 && Date.now() - lastSignInteractAt < 4000)) {
          hoveringSign = false;
          lastSignInteractAt = 0;
          reportRewardActivity("ad_click", { source: `ad_sign_iframe_${activeSignProvider}` }).catch(() => {});
        }
      });
    }
  }
  if (!busListenersReady) {
    busListenersReady = true;
    on("modal", (open) => {
      const el = getGameSignEl();
      if (el) el.classList.toggle("modal-hidden", !!open);
      const timerEl = getGameTimerEl();
      if (timerEl) timerEl.classList.toggle("modal-hidden", !!open);
    });
    on("lang", () => {
      applySignTitleAndClose();
      applyTimerLabels();
      updateSignCloseButton();
    });
    on("tutorial:activeChanged", (onTut) => {
      if (onTut) hideGameAdSign();
    });
  }
  signBannerRetryCount = 0;
  signCycleActive = true;
  scheduleNextGameSign(options.initialDelayMs ?? null, options);
}

export function stopGameAdSign() {
  signCycleActive = false;
  clearSignCycleTimer();
  clearSignCountdownTimer();
  hideSignBannerOnly();
}

export function resetHandledBannerBroadcast() {
  lastHandledBroadcastId = null;
}

export function handleServerBannerBroadcast(broadcast, options = {}) {
  if (S._tutorialActive) return false;
  if (!broadcast || typeof broadcast !== "object" || !broadcast.id) return false;
  if (!S.uid || !S.profile) return false;

  const id = String(broadcast.id);
  if (lastHandledBroadcastId === id) return false;

  const approxServerNow = Date.now() + (Number(S.offset) || 0);
  const triggeredAt = Number(broadcast.triggeredAt) || 0;
  const ageMs = approxServerNow - triggeredAt;

  // Ignore stale broadcasts from previous sessions (> 25s old)
  if (ageMs > 25000) {
    lastHandledBroadcastId = id;
    return false;
  }

  lastHandledBroadcastId = id;
  const baseCountdown = Math.max(100, Number(broadcast.countdownMs) || GAME_SIGN_COUNTDOWN_MS);
  const remainingCountdown = ageMs > 0
    ? Math.max(1000, baseCountdown - ageMs)
    : baseCountdown;

  const labelKey = typeof broadcast.labelKey === "string" && broadcast.labelKey
    ? broadcast.labelKey
    : "ad.signTitle";

  return showAdCountdownAndTrigger(t(labelKey), {
    manual: true,
    labelKey,
    countdownMs: options.countdownMs ?? remainingCountdown
  });
}

export function syncGameAdSignProximity() {
  // Intentionally disabled: billboard ads never trigger on proximity/touch.
}
