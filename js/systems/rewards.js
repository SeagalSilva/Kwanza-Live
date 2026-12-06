// Client state & server sync for Daily Rewards, Weekly Boost, and Monthly Boost.
import { S } from "../state.js";
import { emit } from "../bus.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { playCoin } from "./audio.js";

const PENDING_AD_CLICKS_KEY = "kwanza_pending_ad_clicks_v1";
const CLIENT_COOLDOWNS = {
  ad_click: 6000,
  play: 180000
};

let currentSnapshot = null;
let snapshotEpoch = 0;
let playTimer = null;
let pollTimer = null;
let loginFlushTimer = null;
let syncInFlight = null;
const claimInFlight = new Set();
const lastSentAt = Object.create(null);

export const getRewardsState = () => currentSnapshot;

export const getClaimableRewardsCount = () =>
  Number(currentSnapshot?.claimableCount) || 0;

function updateSnapshot(snap, { bumpEpoch = true } = {}) {
  if (!snap || typeof snap !== "object") return;
  if (bumpEpoch) snapshotEpoch += 1;
  currentSnapshot = snap;
  emit("rewardsUpdated", snap);
}

export function applyRewardsSnapshot(snap) {
  updateSnapshot(snap, { bumpEpoch: true });
}

function formatGrantedSummary(granted) {
  if (!granted || typeof granted !== "object") return "";
  const parts = [];
  if (granted.bronze > 0) parts.push(`+${Number(granted.bronze).toLocaleString()} 🥉`);
  if (granted.silver > 0) parts.push(`+${Number(granted.silver).toLocaleString()} 🥈`);
  if (granted.gold > 0) parts.push(`+${Number(granted.gold).toLocaleString()} 🥇`);
  if (granted.boostPts > 0) parts.push(`+${Number(granted.boostPts).toLocaleString()} Boost`);
  return parts.join(" · ");
}

export async function syncRewardsState({ force = false } = {}) {
  if (!S.uid) return null;
  if (syncInFlight && !force) return syncInFlight;
  const startedEpoch = snapshotEpoch;
  const uid = S.uid;
  const reqPromise = (async () => {
    try {
      const res = await fetch(`/api/rewards/state?uid=${encodeURIComponent(uid)}`);
      if (!res.ok) return currentSnapshot;
      const data = await res.json().catch(() => null);
      // Do not overwrite newer state produced by a claim/event while this GET was in flight.
      if (data?.ok && data.snapshot && S.uid === uid && snapshotEpoch === startedEpoch) {
        updateSnapshot(data.snapshot, { bumpEpoch: false });
      }
      return currentSnapshot;
    } catch (_) {
      return currentSnapshot;
    } finally {
      if (syncInFlight === reqPromise) {
        syncInFlight = null;
      }
    }
  })();
  syncInFlight = reqPromise;
  return reqPromise;
}

export async function reportRewardActivity(type, meta = {}) {
  if (!S.uid || !type) return null;
  const cooldown = CLIENT_COOLDOWNS[type] || 0;
  const nowMs = Date.now();
  if (cooldown > 0 && lastSentAt[type] && nowMs - lastSentAt[type] < cooldown) {
    return null;
  }

  try {
    const res = await fetch("/api/rewards/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, type, meta })
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.recorded) {
      lastSentAt[type] = Date.now();
    }
    if (data?.snapshot) {
      updateSnapshot(data.snapshot);
    }
    return data;
  } catch (_) {
    return null;
  }
}

export async function claimReward(kind, id = "") {
  if (!S.uid || !kind) return null;
  const lockKey = `${kind}:${id || ""}`;
  if (claimInFlight.has(lockKey)) return null;
  claimInFlight.add(lockKey);

  try {
    const res = await fetch("/api/rewards/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, kind, id })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      if (data?.snapshot) {
        updateSnapshot(data.snapshot);
      } else {
        await syncRewardsState({ force: true });
      }
      const errMsg = res.status === 502 || /wallet/i.test(String(data?.error || ""))
        ? t("rew.claimWalletError")
        : t("rew.claimUnavailable");
      toast(errMsg, "bad");
      return null;
    }
    if (data.snapshot) {
      updateSnapshot(data.snapshot);
    }
    playCoin();
    const summary = formatGrantedSummary(data.granted);
    toast(t("rew.claimSuccess", { reward: summary || "✓" }), "good", 4200);
    return data;
  } catch (err) {
    console.error("[rewards claim]", err);
    toast(t("msg.error"), "bad");
    return null;
  } finally {
    claimInFlight.delete(lockKey);
  }
}

export function queuePendingLoginAdClick(provider = "login") {
  try {
    const nowMs = Date.now();
    const raw = localStorage.getItem(PENDING_AD_CLICKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed)
      ? parsed.filter((entry) => entry && nowMs - Number(entry.at || 0) < 30 * 60 * 1000)
      : [];
    const last = list[list.length - 1];
    if (last && nowMs - Number(last.at || 0) < CLIENT_COOLDOWNS.ad_click) return false;
    list.push({ provider: String(provider || "login").slice(0, 40), at: nowMs });
    while (list.length > 3) list.shift();
    localStorage.setItem(PENDING_AD_CLICKS_KEY, JSON.stringify(list));
    return true;
  } catch (_) {
    return false;
  }
}

export async function flushPendingLoginAdClicks() {
  if (!S.uid) return;
  if (loginFlushTimer) {
    clearTimeout(loginFlushTimer);
    loginFlushTimer = null;
  }
  let list = [];
  try {
    const raw = localStorage.getItem(PENDING_AD_CLICKS_KEY);
    if (!raw) return;
    localStorage.removeItem(PENDING_AD_CLICKS_KEY);
    const parsed = JSON.parse(raw);
    const nowMs = Date.now();
    if (Array.isArray(parsed)) {
      list = parsed
        .filter((entry) => entry && nowMs - Number(entry.at || 0) < 30 * 60 * 1000)
        .slice(0, 2);
    }
  } catch (_) {
    list = [];
  }
  if (list.length === 0) return;

  const sendQueued = async (item, idx) => {
    if (!S.uid) return;
    lastSentAt.ad_click = 0;
    await reportRewardActivity("ad_click", {
      source: `login_${item.provider || "ad"}`,
      eventId: `login_ad:${item.at}:${idx}`
    });
  };

  await sendQueued(list[0], 0);
  if (list.length > 1 && S.uid) {
    const second = list[1];
    const uidAtSchedule = S.uid;
    loginFlushTimer = setTimeout(() => {
      loginFlushTimer = null;
      if (S.uid === uidAtSchedule) {
        sendQueued(second, 1).catch(() => {});
      }
    }, CLIENT_COOLDOWNS.ad_click + 200);
  }
}

export function stopRewardsSync() {
  if (playTimer) {
    clearInterval(playTimer);
    playTimer = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (loginFlushTimer) {
    clearTimeout(loginFlushTimer);
    loginFlushTimer = null;
  }
  for (const key of Object.keys(lastSentAt)) {
    delete lastSentAt[key];
  }
  snapshotEpoch += 1;
  currentSnapshot = null;
  syncInFlight = null;
  claimInFlight.clear();
  emit("rewardsUpdated", null);
}

export function startRewardsSync() {
  stopRewardsSync();
  if (!S.uid) return;
  const uidAtStart = S.uid;

  syncRewardsState({ force: true }).then(() => {
    if (S.uid !== uidAtStart) return;
    reportRewardActivity("play", { source: "session_start" });
    flushPendingLoginAdClicks();
  });

  playTimer = setInterval(() => {
    if (!S.uid) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    reportRewardActivity("play", { source: "heartbeat" });
  }, 190_000);

  pollTimer = setInterval(() => {
    if (!S.uid) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    syncRewardsState();
  }, 60_000);
}
