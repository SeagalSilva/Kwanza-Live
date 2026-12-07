// ─────────────────────────────────────────────────────────────
//  Mandatory Ad System & VIP Ad Exemption
//  - Displays mandatory AdSlab Interstitial every 10 minutes
//  - Admin can summon the interstitial anytime by pressing "P"
//  - Players can buy 1-month VIP exemption for 30 gold coins
// ─────────────────────────────────────────────────────────────
import { S, bal, isAdExempt } from "../state.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { emit, on } from "../bus.js";
import { commit, savePath } from "./db.js";
import { db, ref, update, increment } from "../firebase.js";
import { isAdmin } from "./government.js";
import {
  GAME_SIGN_MIN_INTERVAL_MS,
  showAdCountdownAndTrigger,
  scheduleNextGameSign,
  handleServerBannerBroadcast
} from "./adSign.js";
import {
  ADSLAB_INT_ID,
  ADSLAB_SDK_URL,
  AD_MIN_INTERVAL_MS,
  AD_MAX_INTERVAL_MS,
  AD_EXEMPTION_COST_GOLD
} from "../config.js";

let adTimer = null;
let sdkLoadPromise = null;
let interstitialBusy = false;

export function getRandomAdInterval() {
  if (AD_MAX_INTERVAL_MS <= AD_MIN_INTERVAL_MS) return AD_MIN_INTERVAL_MS;
  return Math.floor(Math.random() * (AD_MAX_INTERVAL_MS - AD_MIN_INTERVAL_MS + 1)) + AD_MIN_INTERVAL_MS;
}

function getInterstitialFn() {
  if (typeof window === "undefined") return null;
  if (typeof window.showint_adslab === "function") return window.showint_adslab;
  if (typeof window.adslabShowInterstitial === "function") return window.adslabShowInterstitial;
  return null;
}

function waitForInterstitialFn(timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (getInterstitialFn()) {
      resolve(true);
      return;
    }
    const deadline = Date.now() + timeoutMs;
    const iv = setInterval(() => {
      if (getInterstitialFn()) {
        clearInterval(iv);
        resolve(true);
      } else if (Date.now() >= deadline) {
        clearInterval(iv);
        resolve(false);
      }
    }, 100);
  });
}

export function ensureAdSlabSdk(uid = S.uid) {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve(false);
  }

  window.ADSLAB_INT = ADSLAB_INT_ID;
  window.ADSLAB_USER = String(uid || S.uid || "guest");

  if (getInterstitialFn()) {
    return Promise.resolve(true);
  }

  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise((resolve) => {
    const existing = document.querySelector(`script[src="${ADSLAB_SDK_URL}"]`);
    if (existing) {
      if (existing.dataset.adslabFailed === "1") {
        existing.remove();
      } else if (existing.dataset.adslabLoaded === "1") {
        waitForInterstitialFn().then((ok) => {
          if (!ok) sdkLoadPromise = null;
          resolve(ok);
        });
        return;
      } else {
        existing.addEventListener("load", () => {
          existing.dataset.adslabLoaded = "1";
          waitForInterstitialFn().then((ok) => {
            if (!ok) sdkLoadPromise = null;
            resolve(ok);
          });
        }, { once: true });
        existing.addEventListener("error", () => {
          existing.dataset.adslabFailed = "1";
          sdkLoadPromise = null;
          resolve(false);
        }, { once: true });
        return;
      }
    }

    const s = document.createElement("script");
    s.src = ADSLAB_SDK_URL;
    s.async = true;
    s.referrerPolicy = "origin-when-cross-origin";
    s.onload = () => {
      s.dataset.adslabLoaded = "1";
      waitForInterstitialFn().then((ok) => {
        if (!ok) sdkLoadPromise = null;
        resolve(ok);
      });
    };
    s.onerror = () => {
      s.dataset.adslabFailed = "1";
      sdkLoadPromise = null;
      resolve(false);
    };
    document.head.appendChild(s);
  });

  return sdkLoadPromise;
}

export function startAdScheduler() {
  stopAdScheduler();
  if (S.uid) {
    ensureAdSlabSdk(S.uid);
    verifyAdExemptionOnLogin(S.uid);
  }
  scheduleNextAd();
}

export async function verifyAdExemptionOnLogin(uid) {
  if (!uid) return;
  try {
    const clientUntil = Number(S.save?.adExemptUntil) || 0;
    const res = await fetch("/api/economy/ad-exemption/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, exemptUntil: clientUntil })
    });
    if (res.ok) {
      const data = await res.json();
      const serverUntil = Number(data.exemptUntil) || 0;
      if (serverUntil > clientUntil) {
        if (!S.save) S.save = {};
        S.save.adExemptUntil = serverUntil;
        await commit({
          [savePath(uid, "adExemptUntil")]: serverUntil
        });
        emit("save");
        emit("adExemptChanged", serverUntil);
      }
    }
  } catch (err) {
    console.warn("[ads] Exemption login check:", err);
  }
}

export function stopAdScheduler() {
  if (adTimer) {
    clearTimeout(adTimer);
    adTimer = null;
  }
}

export function scheduleNextAd(customDelayMs = null) {
  if (adTimer) {
    clearTimeout(adTimer);
    adTimer = null;
  }
  const delay = customDelayMs !== null ? customDelayMs : getRandomAdInterval();
  adTimer = setTimeout(() => {
    adTimer = null;
    triggerMandatoryAd();
  }, delay);
}

export function formatExemptionTime(untilMs) {
  if (!untilMs || untilMs <= Date.now()) return null;
  const d = new Date(untilMs);
  const pad = (n) => String(n).padStart(2, "0");
  const dateStr = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const diffDays = Math.ceil((untilMs - Date.now()) / (24 * 60 * 60 * 1000));
  return { dateStr, diffDays };
}

export async function buyAdExemption() {
  if (!S.uid) return false;
  const goldBal = bal("gold");
  if (goldBal < AD_EXEMPTION_COST_GOLD) {
    toast(t("ad.notEnoughGold"), "bad");
    return false;
  }

  try {
    const res = await fetch("/api/economy/ad-exemption/buy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, goldBalance: goldBal })
    });
    const data = await res.json();
    if (!res.ok || !data.allowed) {
      toast(t("ad.notEnoughGold"), "bad");
      return false;
    }

    const ok = await commit({
      [savePath(S.uid, "wallet/gold")]: increment(-AD_EXEMPTION_COST_GOLD),
      [savePath(S.uid, "adExemptUntil")]: data.exemptUntil
    });

    if (ok) {
      S.save.adExemptUntil = data.exemptUntil;
      if (S.save.wallet) {
        S.save.wallet.gold = Math.max(0, (S.save.wallet.gold || 0) - AD_EXEMPTION_COST_GOLD);
      }
      emit("save");
      emit("adExemptChanged", data.exemptUntil);
      toast(t("ad.exemptBought"), "good", 6000);
      return true;
    }

    // Rollback on server if Firebase commit failed
    await fetch("/api/economy/ad-exemption/rollback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, prevExemptUntil: data.prevExemptUntil || 0 })
    }).catch(() => {});
  } catch (err) {
    console.error("[buyAdExemption]", err);
    toast(t("msg.error"), "bad");
  }
  return false;
}

async function showInterstitialAd({ force = false } = {}) {
  if (!force && S._tutorialActive) return false;
  if (interstitialBusy) return false;
  interstitialBusy = true;
  try {
    const uid = S.uid || (force ? "admin" : "guest");
    const ready = await ensureAdSlabSdk(uid);
    window.ADSLAB_INT = ADSLAB_INT_ID;
    window.ADSLAB_USER = String(uid);

    const fn = ready ? getInterstitialFn() : null;
    if (typeof fn === "function") {
      window.dispatchEvent(new Event("blur"));
      await Promise.resolve(fn());
      return true;
    }

    toast(t("ad.sdkUnavailable"), "bad");
    return false;
  } catch (err) {
    console.warn("[ads] Interstitial call failed:", err);
    const reason = typeof err === "string" ? err : err?.message;
    toast(force && reason ? `${t("ad.sdkUnavailable")} (${reason})` : t("ad.sdkUnavailable"), "bad");
    return false;
  } finally {
    interstitialBusy = false;
  }
}

export async function triggerMandatoryAd() {
  if (S._tutorialActive) {
    scheduleNextAd(60000);
    return;
  }
  // Always double-check VIP exemption against server & Firebase before showing ad
  if (S.uid && !isAdExempt()) {
    await verifyAdExemptionOnLogin(S.uid);
  }
  // If player is exempt, do not display ad
  if (isAdExempt()) {
    scheduleNextAd();
    return;
  }
  // If not logged in or during sensitive roulette spin, delay briefly
  if (!S.uid || !S.profile) {
    scheduleNextAd(30000);
    return;
  }
  if (S.casino?.roulette?.lockedBet > 0) {
    scheduleNextAd(15000);
    return;
  }

  const shown = await showInterstitialAd({ force: false });
  // Mandatory: if SDK failed/blocked, retry in 60s; otherwise wait the 10-minute interval
  scheduleNextAd(shown ? null : 60000);
}

export async function triggerAdminInterstitial() {
  if (!isAdmin()) return false;
  return showInterstitialAd({ force: true });
}

export async function triggerAdminSignBanner(options = {}) {
  if (!isAdmin()) return false;

  let broadcast = null;
  try {
    const headers = { "Content-Type": "application/json" };
    if (S.user && typeof S.user.getIdToken === "function") {
      const token = await S.user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch("/api/government/admin/trigger-banner", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid: S.uid, adminEmail: S.user?.email })
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.broadcast?.id) broadcast = data.broadcast;
    }
  } catch (err) {
    console.warn("[ads] triggerAdminSignBanner server request failed:", err);
  }

  if (!broadcast) {
    const triggeredAt = Date.now();
    broadcast = {
      id: `${triggeredAt}_${Math.random().toString(36).slice(2, 7)}`,
      triggeredAt,
      countdownMs: 10000,
      labelKey: "ad.signTitle",
      byUid: S.uid || ""
    };
  }

  if (S.uid) {
    update(ref(db, "world/govState"), { signBannerBroadcast: broadcast }).catch(() => {});
  }

  return handleServerBannerBroadcast(broadcast, options);
}

export function triggerAdminSignBanner5Min(options = {}) {
  if (!isAdmin()) return false;
  const delayMs = options.delayMs !== undefined ? options.delayMs : GAME_SIGN_MIN_INTERVAL_MS;
  scheduleNextGameSign(delayMs, {
    manual: true,
    forceSchedule: true,
    countdownMs: options.countdownMs
  });
  return true;
}

export {
  getRandomSignInterval,
  scheduleNextGameSign,
  formatChronometerTime,
  hideGameAdSign,
  showGameAdSign,
  showAdCountdownAndTrigger,
  handleServerBannerBroadcast,
  resetHandledBannerBroadcast,
  initGameAdSign,
  stopGameAdSign,
  syncGameAdSignProximity
} from "./adSign.js";
