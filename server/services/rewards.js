// Server-authoritative Daily Rewards, Weekly Boost & Monthly Boost service.
// Persists per-user progress in server/db.js AND Firebase RTDB (with ETag locking)
// so rewards survive restarts/cold-starts and can never be claimed twice.
import { dbState, saveDb } from "../db.js";
import { atomicAdjustUserCurrency } from "./firebaseWallet.js";
import {
  REWARD_ACTIVITY_WEIGHTS,
  DAILY_STREAK_REWARDS,
  DAILY_MISSIONS,
  WEEKLY_BOOST_TIERS,
  MONTHLY_BOOST_TIERS,
  getUtcDayKey,
  getPreviousUtcDayKey,
  getUtcWeekKey,
  getUtcMonthKey
} from "../../js/data/rewards.js";

const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");

const userLocks = new Map();

function withUserRewardsLock(uid, fn) {
  const key = String(uid || "").trim() || "_anon";
  const prev = userLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.catch(() => {});
  userLocks.set(key, tail);
  tail.finally(() => {
    if (userLocks.get(key) === tail) userLocks.delete(key);
  });
  return next;
}

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function ensureRewardsMap() {
  if (!dbState.rewardsUsers || typeof dbState.rewardsUsers !== "object") {
    dbState.rewardsUsers = {};
  }
  return dbState.rewardsUsers;
}

function createEmptyDaily(dayKey) {
  return {
    dayKey,
    streakClaimedToday: false,
    ptcCount: 0,
    adClickCount: 0,
    bazaarSellCount: 0,
    bazaarBuyCount: 0,
    playCount: 0,
    claimedMissions: [],
    lastAdClickAt: 0,
    lastPlayAt: 0,
    seenEventIds: {}
  };
}

function createEmptyWeekly(weekKey) {
  return {
    weekKey,
    boostPts: 0,
    ptcCount: 0,
    adClickCount: 0,
    bazaarCount: 0,
    playCount: 0,
    claimedTiers: []
  };
}

function createEmptyMonthly(monthKey) {
  return {
    monthKey,
    boostPts: 0,
    ptcCount: 0,
    adClickCount: 0,
    bazaarCount: 0,
    playCount: 0,
    activeDays: [],
    claimedTiers: []
  };
}

function streakPeriodKey(dayKey) {
  return `streak:${dayKey}`;
}

function missionPeriodKey(dayKey, missionId) {
  return `mission:${dayKey}:${missionId}`;
}

function weeklyPeriodKey(weekKey, tierId) {
  return `weekly:${weekKey}:${tierId}`;
}

function monthlyPeriodKey(monthKey, tierId) {
  return `monthly:${monthKey}:${tierId}`;
}

function pruneClaimedPeriodKeys(map, dayKey, weekKey, monthKey) {
  if (!map || typeof map !== "object") return {};
  const entries = Object.entries(map);
  if (entries.length <= 120) return map;
  const activePrefixes = [
    `streak:${dayKey}`,
    `mission:${dayKey}:`,
    `weekly:${weekKey}:`,
    `monthly:${monthKey}:`
  ];
  const active = entries.filter(([k]) => activePrefixes.some((p) => k.startsWith(p)));
  const inactive = entries
    .filter(([k]) => !activePrefixes.some((p) => k.startsWith(p)))
    .sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))
    .slice(0, Math.max(0, 120 - active.length));
  return Object.fromEntries([...active, ...inactive]);
}

export function ensureUserRewards(uid, nowMs = Date.now()) {
  const cleanUid = String(uid || "").trim();
  const map = ensureRewardsMap();
  const dayKey = getUtcDayKey(nowMs);
  const weekKey = getUtcWeekKey(nowMs);
  const monthKey = getUtcMonthKey(nowMs);
  let dirty = false;

  if (!map[cleanUid] || typeof map[cleanUid] !== "object") {
    map[cleanUid] = {
      streakDay: 0,
      streakLastClaimDayKey: "",
      claimedPeriodKeys: {},
      daily: createEmptyDaily(dayKey),
      weekly: createEmptyWeekly(weekKey),
      monthly: createEmptyMonthly(monthKey),
      totals: { ptc: 0, adClick: 0, bazaar: 0, play: 0 }
    };
    dirty = true;
  }

  const rec = map[cleanUid];
  if (!rec.totals || typeof rec.totals !== "object") {
    rec.totals = { ptc: 0, adClick: 0, bazaar: 0, play: 0 };
    dirty = true;
  }
  if (!rec.claimedPeriodKeys || typeof rec.claimedPeriodKeys !== "object") {
    rec.claimedPeriodKeys = {};
    dirty = true;
  }

  if (!rec.daily || rec.daily.dayKey !== dayKey) {
    rec.daily = createEmptyDaily(dayKey);
    dirty = true;
  }
  if (!rec.daily.seenEventIds || typeof rec.daily.seenEventIds !== "object") {
    rec.daily.seenEventIds = {};
  }
  if (!Array.isArray(rec.daily.claimedMissions)) {
    rec.daily.claimedMissions = [];
  }

  // Validate streak continuity (resets back to 0 if player missed yesterday and hasn't claimed today)
  const yesterdayKey = getPreviousUtcDayKey(nowMs);
  const lastClaim = String(rec.streakLastClaimDayKey || "");
  if (lastClaim && lastClaim !== dayKey && lastClaim !== yesterdayKey && (rec.streakDay || 0) !== 0) {
    rec.streakDay = 0;
    dirty = true;
  }

  // Cross-sync daily streak claimed state with streakLastClaimDayKey & claimedPeriodKeys
  const todayStreakKey = streakPeriodKey(dayKey);
  if (rec.daily.streakClaimedToday || rec.streakLastClaimDayKey === dayKey || rec.claimedPeriodKeys[todayStreakKey]) {
    if (!rec.daily.streakClaimedToday) { rec.daily.streakClaimedToday = true; dirty = true; }
    if (rec.streakLastClaimDayKey !== dayKey) { rec.streakLastClaimDayKey = dayKey; dirty = true; }
    if (!rec.claimedPeriodKeys[todayStreakKey]) { rec.claimedPeriodKeys[todayStreakKey] = nowMs; dirty = true; }
    if ((Number(rec.streakDay) || 0) < 1) { rec.streakDay = 1; dirty = true; }
  }

  // Cross-sync daily missions
  for (const m of DAILY_MISSIONS) {
    const pKey = missionPeriodKey(dayKey, m.id);
    if (rec.daily.claimedMissions.includes(m.id) && !rec.claimedPeriodKeys[pKey]) {
      rec.claimedPeriodKeys[pKey] = nowMs;
      dirty = true;
    } else if (rec.claimedPeriodKeys[pKey] && !rec.daily.claimedMissions.includes(m.id)) {
      rec.daily.claimedMissions.push(m.id);
      dirty = true;
    }
  }

  if (!rec.weekly || rec.weekly.weekKey !== weekKey) {
    rec.weekly = createEmptyWeekly(weekKey);
    dirty = true;
  }
  if (!Array.isArray(rec.weekly.claimedTiers)) rec.weekly.claimedTiers = [];
  for (const t of WEEKLY_BOOST_TIERS) {
    const pKey = weeklyPeriodKey(weekKey, t.id);
    if (rec.weekly.claimedTiers.includes(t.id) && !rec.claimedPeriodKeys[pKey]) {
      rec.claimedPeriodKeys[pKey] = nowMs;
      dirty = true;
    } else if (rec.claimedPeriodKeys[pKey] && !rec.weekly.claimedTiers.includes(t.id)) {
      rec.weekly.claimedTiers.push(t.id);
      dirty = true;
    }
  }

  if (!rec.monthly || rec.monthly.monthKey !== monthKey) {
    rec.monthly = createEmptyMonthly(monthKey);
    dirty = true;
  }
  if (!Array.isArray(rec.monthly.claimedTiers)) rec.monthly.claimedTiers = [];
  if (!Array.isArray(rec.monthly.activeDays)) rec.monthly.activeDays = [];
  for (const t of MONTHLY_BOOST_TIERS) {
    const pKey = monthlyPeriodKey(monthKey, t.id);
    if (rec.monthly.claimedTiers.includes(t.id) && !rec.claimedPeriodKeys[pKey]) {
      rec.claimedPeriodKeys[pKey] = nowMs;
      dirty = true;
    } else if (rec.claimedPeriodKeys[pKey] && !rec.monthly.claimedTiers.includes(t.id)) {
      rec.monthly.claimedTiers.push(t.id);
      dirty = true;
    }
  }

  rec.claimedPeriodKeys = pruneClaimedPeriodKeys(rec.claimedPeriodKeys, dayKey, weekKey, monthKey);
  if (dirty) saveDb();
  return rec;
}

function mergeRemoteIntoLocal(uid, remote, nowMs = Date.now()) {
  const rec = ensureUserRewards(uid, nowMs);
  if (!remote || typeof remote !== "object") return rec;

  const dayKey = getUtcDayKey(nowMs);
  const yesterdayKey = getPreviousUtcDayKey(nowMs);
  const weekKey = getUtcWeekKey(nowMs);
  const monthKey = getUtcMonthKey(nowMs);

  // 1) Monotonic union of claimedPeriodKeys
  if (remote.claimedPeriodKeys && typeof remote.claimedPeriodKeys === "object") {
    for (const [k, ts] of Object.entries(remote.claimedPeriodKeys)) {
      if (k && ts && !rec.claimedPeriodKeys[k]) {
        rec.claimedPeriodKeys[k] = Number(ts) || nowMs;
      }
    }
  }

  // 2) Merge streak state monotonically across active/adjacent days
  const remoteLast = String(remote.streakLastClaimDayKey || "");
  const localLast = String(rec.streakLastClaimDayKey || "");
  const remoteStreak = Math.max(0, Math.floor(Number(remote.streakDay) || 0));
  if (remoteLast === dayKey) {
    if (localLast !== dayKey) {
      rec.streakDay = Math.max(rec.streakDay || 0, remoteStreak || 1);
      rec.streakLastClaimDayKey = dayKey;
      rec.daily.streakClaimedToday = true;
    } else {
      rec.streakDay = Math.max(rec.streakDay || 0, remoteStreak);
    }
  } else if (remoteLast === yesterdayKey && localLast !== dayKey && localLast !== yesterdayKey) {
    rec.streakDay = remoteStreak;
    rec.streakLastClaimDayKey = yesterdayKey;
  }

  // 3) Merge daily counters & missions for current UTC day
  if (remote.daily && typeof remote.daily === "object" && remote.daily.dayKey === dayKey) {
    if (remote.daily.streakClaimedToday) rec.daily.streakClaimedToday = true;
    rec.daily.ptcCount = Math.max(rec.daily.ptcCount || 0, Number(remote.daily.ptcCount) || 0);
    rec.daily.adClickCount = Math.max(rec.daily.adClickCount || 0, Number(remote.daily.adClickCount) || 0);
    rec.daily.bazaarSellCount = Math.max(rec.daily.bazaarSellCount || 0, Number(remote.daily.bazaarSellCount) || 0);
    rec.daily.bazaarBuyCount = Math.max(rec.daily.bazaarBuyCount || 0, Number(remote.daily.bazaarBuyCount) || 0);
    rec.daily.playCount = Math.max(rec.daily.playCount || 0, Number(remote.daily.playCount) || 0);
    rec.daily.lastAdClickAt = Math.max(rec.daily.lastAdClickAt || 0, Number(remote.daily.lastAdClickAt) || 0);
    rec.daily.lastPlayAt = Math.max(rec.daily.lastPlayAt || 0, Number(remote.daily.lastPlayAt) || 0);
    if (Array.isArray(remote.daily.claimedMissions)) {
      for (const mId of remote.daily.claimedMissions) {
        if (mId && !rec.daily.claimedMissions.includes(mId)) {
          rec.daily.claimedMissions.push(mId);
        }
      }
    }
    if (remote.daily.seenEventIds && typeof remote.daily.seenEventIds === "object") {
      for (const [evId, evVal] of Object.entries(remote.daily.seenEventIds)) {
        if (evId && evVal && !rec.daily.seenEventIds[evId]) {
          rec.daily.seenEventIds[evId] = evVal;
        }
      }
    }
  }

  // 4) Merge weekly state for current UTC week
  if (remote.weekly && typeof remote.weekly === "object" && remote.weekly.weekKey === weekKey) {
    rec.weekly.boostPts = Math.max(rec.weekly.boostPts || 0, Number(remote.weekly.boostPts) || 0);
    rec.weekly.ptcCount = Math.max(rec.weekly.ptcCount || 0, Number(remote.weekly.ptcCount) || 0);
    rec.weekly.adClickCount = Math.max(rec.weekly.adClickCount || 0, Number(remote.weekly.adClickCount) || 0);
    rec.weekly.bazaarCount = Math.max(rec.weekly.bazaarCount || 0, Number(remote.weekly.bazaarCount) || 0);
    rec.weekly.playCount = Math.max(rec.weekly.playCount || 0, Number(remote.weekly.playCount) || 0);
    if (Array.isArray(remote.weekly.claimedTiers)) {
      for (const tId of remote.weekly.claimedTiers) {
        if (tId && !rec.weekly.claimedTiers.includes(tId)) {
          rec.weekly.claimedTiers.push(tId);
        }
      }
    }
  }

  // 5) Merge monthly state for current UTC month
  if (remote.monthly && typeof remote.monthly === "object" && remote.monthly.monthKey === monthKey) {
    rec.monthly.boostPts = Math.max(rec.monthly.boostPts || 0, Number(remote.monthly.boostPts) || 0);
    rec.monthly.ptcCount = Math.max(rec.monthly.ptcCount || 0, Number(remote.monthly.ptcCount) || 0);
    rec.monthly.adClickCount = Math.max(rec.monthly.adClickCount || 0, Number(remote.monthly.adClickCount) || 0);
    rec.monthly.bazaarCount = Math.max(rec.monthly.bazaarCount || 0, Number(remote.monthly.bazaarCount) || 0);
    rec.monthly.playCount = Math.max(rec.monthly.playCount || 0, Number(remote.monthly.playCount) || 0);
    if (Array.isArray(remote.monthly.activeDays)) {
      for (const d of remote.monthly.activeDays) {
        if (d && !rec.monthly.activeDays.includes(d)) {
          rec.monthly.activeDays.push(d);
        }
      }
    }
    if (Array.isArray(remote.monthly.claimedTiers)) {
      for (const tId of remote.monthly.claimedTiers) {
        if (tId && !rec.monthly.claimedTiers.includes(tId)) {
          rec.monthly.claimedTiers.push(tId);
        }
      }
    }
  }

  // 6) Merge lifetime totals
  if (remote.totals && typeof remote.totals === "object") {
    rec.totals.ptc = Math.max(rec.totals.ptc || 0, Number(remote.totals.ptc) || 0);
    rec.totals.adClick = Math.max(rec.totals.adClick || 0, Number(remote.totals.adClick) || 0);
    rec.totals.bazaar = Math.max(rec.totals.bazaar || 0, Number(remote.totals.bazaar) || 0);
    rec.totals.play = Math.max(rec.totals.play || 0, Number(remote.totals.play) || 0);
  }

  ensureUserRewards(uid, nowMs);
  saveDb();
  return rec;
}

async function fetchRewardsFromRtdb(uid, idToken, { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}) {
  if (!uid || !idToken || typeof fetchImpl !== "function") {
    return { ok: false, data: null, etag: "" };
  }
  try {
    const url = `${dbUrl}/users/${encodeURIComponent(uid)}/save/rewards.json?auth=${encodeURIComponent(idToken)}`;
    const res = await fetchImpl(url, {
      method: "GET",
      headers: { "X-Firebase-ETag": "true" },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return { ok: false, data: null, etag: "" };
    const etag = res.headers?.get?.("etag") || res.headers?.get?.("ETag") || "";
    const data = await res.json().catch(() => null);
    return { ok: true, data, etag };
  } catch (_) {
    return { ok: false, data: null, etag: "" };
  }
}

async function putRewardsToRtdb(uid, idToken, payload, etag = "", { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}) {
  if (!uid || !idToken || typeof fetchImpl !== "function") {
    return { ok: false, status: 0 };
  }
  try {
    const url = `${dbUrl}/users/${encodeURIComponent(uid)}/save/rewards.json?auth=${encodeURIComponent(idToken)}`;
    const headers = { "Content-Type": "application/json" };
    if (etag) headers["If-Match"] = etag;
    const res = await fetchImpl(url, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000)
    });
    return { ok: res.ok, status: res.status };
  } catch (_) {
    return { ok: false, status: 0 };
  }
}

export async function hydrateUserRewardsFromRtdb(
  uid,
  { idToken = "", fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {},
  nowMs = Date.now()
) {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return null;
  return withUserRewardsLock(cleanUid, async () => {
    if (idToken) {
      const remote = await fetchRewardsFromRtdb(cleanUid, idToken, { fetchImpl, dbUrl });
      if (remote.ok && remote.data) {
        return mergeRemoteIntoLocal(cleanUid, remote.data, nowMs);
      }
    }
    return ensureUserRewards(cleanUid, nowMs);
  });
}

async function syncProgressRecordToRtdb(cleanUid, idToken, nowMs, { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}) {
  if (!cleanUid || !idToken || typeof fetchImpl !== "function") return;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remote = await fetchRewardsFromRtdb(cleanUid, idToken, { fetchImpl, dbUrl });
    if (!remote.ok) return;
    const merged = remote.data
      ? mergeRemoteIntoLocal(cleanUid, remote.data, nowMs)
      : ensureUserRewards(cleanUid, nowMs);
    const putRes = await putRewardsToRtdb(cleanUid, idToken, merged, remote.etag, { fetchImpl, dbUrl });
    if (putRes.ok) return;
    if (putRes.status !== 412) return;
  }
}

function getMissionProgress(daily, metric) {
  if (metric === "ptc") return Number(daily.ptcCount) || 0;
  if (metric === "ad_click") return Number(daily.adClickCount) || 0;
  if (metric === "bazaar_any") return (Number(daily.bazaarSellCount) || 0) + (Number(daily.bazaarBuyCount) || 0);
  if (metric === "play") return Number(daily.playCount) || 0;
  return 0;
}

function getActiveBuffTier(boostPts, tiers) {
  let active = null;
  for (const tier of tiers) {
    if (boostPts >= tier.ptsRequired) active = tier;
  }
  return active;
}

export function buildRewardsSnapshot(uid, nowMs = Date.now()) {
  const rec = ensureUserRewards(uid, nowMs);
  const { daily, weekly, monthly } = rec;

  const effectiveStreakDay = Number(rec.streakDay) || 0;
  const streakAlreadyClaimed = Boolean(
    daily.streakClaimedToday ||
    rec.streakLastClaimDayKey === daily.dayKey ||
    rec.claimedPeriodKeys?.[streakPeriodKey(daily.dayKey)]
  );
  const nextStreakDay = streakAlreadyClaimed
    ? effectiveStreakDay
    : ((effectiveStreakDay % 7) + 1);

  const missions = DAILY_MISSIONS.map((m) => {
    const progress = Math.min(m.target, getMissionProgress(daily, m.metric));
    const claimed = Boolean(
      daily.claimedMissions.includes(m.id) ||
      rec.claimedPeriodKeys?.[missionPeriodKey(daily.dayKey, m.id)]
    );
    return {
      ...m,
      progress,
      claimed,
      claimable: !claimed && progress >= m.target
    };
  });

  const weeklyTiers = WEEKLY_BOOST_TIERS.map((t) => {
    const claimed = Boolean(
      weekly.claimedTiers.includes(t.id) ||
      rec.claimedPeriodKeys?.[weeklyPeriodKey(weekly.weekKey, t.id)]
    );
    const unlocked = weekly.boostPts >= t.ptsRequired;
    return {
      ...t,
      unlocked,
      claimed,
      claimable: unlocked && !claimed
    };
  });

  const monthlyTiers = MONTHLY_BOOST_TIERS.map((t) => {
    const claimed = Boolean(
      monthly.claimedTiers.includes(t.id) ||
      rec.claimedPeriodKeys?.[monthlyPeriodKey(monthly.monthKey, t.id)]
    );
    const unlocked = monthly.boostPts >= t.ptsRequired;
    return {
      ...t,
      unlocked,
      claimed,
      claimable: unlocked && !claimed
    };
  });

  const activeWeeklyBuff = getActiveBuffTier(weekly.boostPts, WEEKLY_BOOST_TIERS);
  const activeMonthlyBuff = getActiveBuffTier(monthly.boostPts, MONTHLY_BOOST_TIERS);

  const claimableDailyCount = (streakAlreadyClaimed ? 0 : 1) + missions.filter((m) => m.claimable).length;
  const claimableWeeklyCount = weeklyTiers.filter((t) => t.claimable).length;
  const claimableMonthlyCount = monthlyTiers.filter((t) => t.claimable).length;
  const claimableCount = claimableDailyCount + claimableWeeklyCount + claimableMonthlyCount;

  return {
    dayKey: daily.dayKey,
    weekKey: weekly.weekKey,
    monthKey: monthly.monthKey,
    streakDay: effectiveStreakDay,
    nextStreakDay,
    streakClaimedToday: streakAlreadyClaimed,
    streakRewards: DAILY_STREAK_REWARDS.map((r) => ({
      ...r,
      claimed: streakAlreadyClaimed ? r.day <= effectiveStreakDay : r.day <= (effectiveStreakDay >= 7 ? 0 : effectiveStreakDay),
      current: !streakAlreadyClaimed && r.day === nextStreakDay
    })),
    daily: {
      ptcCount: daily.ptcCount || 0,
      adClickCount: daily.adClickCount || 0,
      bazaarSellCount: daily.bazaarSellCount || 0,
      bazaarBuyCount: daily.bazaarBuyCount || 0,
      playCount: daily.playCount || 0
    },
    missions,
    weekly: {
      boostPts: weekly.boostPts || 0,
      ptcCount: weekly.ptcCount || 0,
      adClickCount: weekly.adClickCount || 0,
      bazaarCount: weekly.bazaarCount || 0,
      playCount: weekly.playCount || 0,
      maxPts: WEEKLY_BOOST_TIERS[WEEKLY_BOOST_TIERS.length - 1].ptsRequired,
      activeBuffPct: activeWeeklyBuff ? activeWeeklyBuff.buffPct : 0,
      activeBuffLabelKey: activeWeeklyBuff ? activeWeeklyBuff.buffLabelKey : null,
      tiers: weeklyTiers
    },
    monthly: {
      boostPts: monthly.boostPts || 0,
      ptcCount: monthly.ptcCount || 0,
      adClickCount: monthly.adClickCount || 0,
      bazaarCount: monthly.bazaarCount || 0,
      playCount: monthly.playCount || 0,
      activeDaysCount: Array.isArray(monthly.activeDays) ? monthly.activeDays.length : 0,
      maxPts: MONTHLY_BOOST_TIERS[MONTHLY_BOOST_TIERS.length - 1].ptsRequired,
      activeBuffPct: activeMonthlyBuff ? activeMonthlyBuff.buffPct : 0,
      activeBuffLabelKey: activeMonthlyBuff ? activeMonthlyBuff.buffLabelKey : null,
      tiers: monthlyTiers
    },
    weights: REWARD_ACTIVITY_WEIGHTS,
    totals: rec.totals,
    claimableDailyCount,
    claimableWeeklyCount,
    claimableMonthlyCount,
    claimableCount
  };
}

export function recordRewardEvent(uid, type, meta = {}, nowMs = Date.now()) {
  const cleanUid = String(uid || "").trim();
  const spec = REWARD_ACTIVITY_WEIGHTS[type];
  if (!cleanUid || !spec) {
    return { recorded: false, reason: "INVALID_TYPE" };
  }

  const rec = ensureUserRewards(cleanUid, nowMs);
  const { daily, weekly, monthly, totals } = rec;
  const eventId = typeof meta?.eventId === "string" ? meta.eventId.trim().slice(0, 120) : "";

  if (eventId && daily.seenEventIds[eventId]) {
    return { recorded: false, duplicate: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
  }

  if (type === "ptc") {
    if ((daily.ptcCount || 0) >= spec.dailyCap) {
      return { recorded: false, capped: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
    }
    daily.ptcCount = (daily.ptcCount || 0) + 1;
    weekly.ptcCount = (weekly.ptcCount || 0) + 1;
    monthly.ptcCount = (monthly.ptcCount || 0) + 1;
    totals.ptc = (totals.ptc || 0) + 1;
  } else if (type === "ad_click") {
    if ((daily.adClickCount || 0) >= spec.dailyCap) {
      return { recorded: false, capped: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
    }
    if (daily.lastAdClickAt && nowMs - daily.lastAdClickAt < spec.cooldownMs) {
      return { recorded: false, rateLimited: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
    }
    daily.lastAdClickAt = nowMs;
    daily.adClickCount = (daily.adClickCount || 0) + 1;
    weekly.adClickCount = (weekly.adClickCount || 0) + 1;
    monthly.adClickCount = (monthly.adClickCount || 0) + 1;
    totals.adClick = (totals.adClick || 0) + 1;
  } else if (type === "bazaar_sell" || type === "bazaar_buy") {
    const totalBazaarToday = (daily.bazaarSellCount || 0) + (daily.bazaarBuyCount || 0);
    if (totalBazaarToday >= spec.dailyCap) {
      return { recorded: false, capped: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
    }
    if (type === "bazaar_sell") daily.bazaarSellCount = (daily.bazaarSellCount || 0) + 1;
    else daily.bazaarBuyCount = (daily.bazaarBuyCount || 0) + 1;
    weekly.bazaarCount = (weekly.bazaarCount || 0) + 1;
    monthly.bazaarCount = (monthly.bazaarCount || 0) + 1;
    totals.bazaar = (totals.bazaar || 0) + 1;
  } else if (type === "play") {
    if ((daily.playCount || 0) >= spec.dailyCap) {
      return { recorded: false, capped: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
    }
    if (daily.lastPlayAt && nowMs - daily.lastPlayAt < spec.cooldownMs) {
      return { recorded: false, rateLimited: true, snapshot: buildRewardsSnapshot(cleanUid, nowMs) };
    }
    daily.lastPlayAt = nowMs;
    daily.playCount = (daily.playCount || 0) + 1;
    weekly.playCount = (weekly.playCount || 0) + 1;
    monthly.playCount = (monthly.playCount || 0) + 1;
    totals.play = (totals.play || 0) + 1;
  }

  if (!monthly.activeDays.includes(daily.dayKey)) {
    monthly.activeDays.push(daily.dayKey);
  }

  const pts = spec.boostPts;
  weekly.boostPts = (weekly.boostPts || 0) + pts;
  monthly.boostPts = (monthly.boostPts || 0) + pts;

  if (eventId) {
    daily.seenEventIds[eventId] = { type, pts, at: nowMs };
    const keys = Object.keys(daily.seenEventIds);
    if (keys.length > 80) {
      for (const oldKey of keys.slice(0, keys.length - 80)) {
        delete daily.seenEventIds[oldKey];
      }
    }
  }

  saveDb();
  return {
    recorded: true,
    type,
    ptsAdded: pts,
    snapshot: buildRewardsSnapshot(cleanUid, nowMs)
  };
}

export async function recordRewardEventWithSync(
  uid,
  type,
  meta = {},
  nowMs = Date.now(),
  { idToken = "", fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  const cleanUid = String(uid || "").trim();
  if (!cleanUid) return { recorded: false, reason: "INVALID_TYPE" };

  return withUserRewardsLock(cleanUid, async () => {
    if (idToken && typeof fetchImpl === "function") {
      const remote = await fetchRewardsFromRtdb(cleanUid, idToken, { fetchImpl, dbUrl });
      if (remote.ok && remote.data) {
        mergeRemoteIntoLocal(cleanUid, remote.data, nowMs);
      }
    }
    const res = recordRewardEvent(cleanUid, type, meta, nowMs);
    if (res.recorded && idToken) {
      await syncProgressRecordToRtdb(cleanUid, idToken, nowMs, { fetchImpl, dbUrl });
    }
    return res;
  });
}

export function undoRewardEvent(uid, eventId, nowMs = Date.now()) {
  const cleanUid = String(uid || "").trim();
  const cleanEventId = String(eventId || "").trim();
  if (!cleanUid || !cleanEventId) return false;
  const rec = ensureUserRewards(cleanUid, nowMs);
  const entry = rec.daily?.seenEventIds?.[cleanEventId];
  if (!entry) return false;

  if (entry.type === "ptc") {
    rec.daily.ptcCount = Math.max(0, (rec.daily.ptcCount || 1) - 1);
    rec.weekly.ptcCount = Math.max(0, (rec.weekly.ptcCount || 1) - 1);
    rec.monthly.ptcCount = Math.max(0, (rec.monthly.ptcCount || 1) - 1);
    rec.totals.ptc = Math.max(0, (rec.totals.ptc || 1) - 1);
  }
  rec.weekly.boostPts = Math.max(0, (rec.weekly.boostPts || entry.pts) - entry.pts);
  rec.monthly.boostPts = Math.max(0, (rec.monthly.boostPts || entry.pts) - entry.pts);
  delete rec.daily.seenEventIds[cleanEventId];
  saveDb();
  return true;
}

export async function undoRewardEventWithSync(
  uid,
  eventId,
  nowMs = Date.now(),
  { idToken = "", fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  const cleanUid = String(uid || "").trim();
  const cleanEventId = String(eventId || "").trim();
  if (!cleanUid || !cleanEventId) return false;

  return withUserRewardsLock(cleanUid, async () => {
    if (idToken && typeof fetchImpl === "function") {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const remote = await fetchRewardsFromRtdb(cleanUid, idToken, { fetchImpl, dbUrl });
        if (remote.ok && remote.data) {
          mergeRemoteIntoLocal(cleanUid, remote.data, nowMs);
        }
        const undone = undoRewardEvent(cleanUid, cleanEventId, nowMs);
        if (!undone) return false;
        if (!remote.ok) return true;
        const rec = ensureUserRewards(cleanUid, nowMs);
        const putRes = await putRewardsToRtdb(cleanUid, idToken, rec, remote.etag, { fetchImpl, dbUrl });
        if (putRes.ok || putRes.status !== 412) return true;
      }
      return true;
    }
    return undoRewardEvent(cleanUid, cleanEventId, nowMs);
  });
}

async function applyRewardCurrencies(uid, idToken, rewardSpec, adjustWallet) {
  const safeSpec = {
    bronze: Math.max(0, Math.floor(Number(rewardSpec?.bronze) || 0)),
    silver: 0,
    gold: 0,
    boostPts: Math.max(0, Math.floor(Number(rewardSpec?.boostPts) || 0))
  };
  const currencies = ["bronze"];
  const applied = [];
  for (const cur of currencies) {
    const amt = safeSpec[cur];
    if (amt <= 0) continue;
    const res = await adjustWallet(uid, idToken, cur, amt);
    if (!res?.ok) {
      for (const prev of applied) {
        try {
          await adjustWallet(uid, idToken, prev.cur, -prev.amt);
        } catch (_) {}
      }
      return { ok: false, error: res?.error || "Wallet update failed" };
    }
    applied.push({ cur, amt });
  }
  return {
    ok: true,
    granted: safeSpec
  };
}

function validateAndApplyClaimToRecord(rec, cleanKind, cleanId, nowMs) {
  let rewardSpec = null;
  let periodKey = "";

  if (cleanKind === "daily_streak") {
    periodKey = streakPeriodKey(rec.daily.dayKey);
    if (
      rec.daily.streakClaimedToday ||
      rec.streakLastClaimDayKey === rec.daily.dayKey ||
      rec.claimedPeriodKeys?.[periodKey]
    ) {
      return { ok: false, status: 409, error: "Daily reward already claimed today" };
    }
    const nextDay = ((Number(rec.streakDay) || 0) % 7) + 1;
    rewardSpec = DAILY_STREAK_REWARDS.find((r) => r.day === nextDay);
    if (!rewardSpec) return { ok: false, status: 400, error: "Invalid streak day" };
  } else if (cleanKind === "daily_mission") {
    rewardSpec = DAILY_MISSIONS.find((m) => m.id === cleanId);
    if (!rewardSpec) return { ok: false, status: 404, error: "Mission not found" };
    periodKey = missionPeriodKey(rec.daily.dayKey, cleanId);
    if (rec.daily.claimedMissions.includes(cleanId) || rec.claimedPeriodKeys?.[periodKey]) {
      return { ok: false, status: 409, error: "Mission already claimed" };
    }
    const progress = getMissionProgress(rec.daily, rewardSpec.metric);
    if (progress < rewardSpec.target) {
      return { ok: false, status: 400, error: "Mission requirements not met" };
    }
  } else if (cleanKind === "weekly_tier") {
    rewardSpec = WEEKLY_BOOST_TIERS.find((t) => t.id === cleanId);
    if (!rewardSpec) return { ok: false, status: 404, error: "Weekly tier not found" };
    periodKey = weeklyPeriodKey(rec.weekly.weekKey, cleanId);
    if (rec.weekly.claimedTiers.includes(cleanId) || rec.claimedPeriodKeys?.[periodKey]) {
      return { ok: false, status: 409, error: "Weekly tier already claimed" };
    }
    if ((rec.weekly.boostPts || 0) < rewardSpec.ptsRequired) {
      return { ok: false, status: 400, error: "Insufficient weekly boost points" };
    }
  } else if (cleanKind === "monthly_tier") {
    rewardSpec = MONTHLY_BOOST_TIERS.find((t) => t.id === cleanId);
    if (!rewardSpec) return { ok: false, status: 404, error: "Monthly tier not found" };
    periodKey = monthlyPeriodKey(rec.monthly.monthKey, cleanId);
    if (rec.monthly.claimedTiers.includes(cleanId) || rec.claimedPeriodKeys?.[periodKey]) {
      return { ok: false, status: 409, error: "Monthly tier already claimed" };
    }
    if ((rec.monthly.boostPts || 0) < rewardSpec.ptsRequired) {
      return { ok: false, status: 400, error: "Insufficient monthly boost points" };
    }
  } else {
    return { ok: false, status: 400, error: "Unsupported claim kind" };
  }

  // Apply completion onto record
  rec.claimedPeriodKeys = rec.claimedPeriodKeys || {};
  rec.claimedPeriodKeys[periodKey] = nowMs;

  if (cleanKind === "daily_streak") {
    rec.streakDay = ((Number(rec.streakDay) || 0) % 7) + 1;
    rec.streakLastClaimDayKey = rec.daily.dayKey;
    rec.daily.streakClaimedToday = true;
  } else if (cleanKind === "daily_mission") {
    if (!rec.daily.claimedMissions.includes(cleanId)) {
      rec.daily.claimedMissions.push(cleanId);
    }
  } else if (cleanKind === "weekly_tier") {
    if (!rec.weekly.claimedTiers.includes(cleanId)) {
      rec.weekly.claimedTiers.push(cleanId);
    }
  } else if (cleanKind === "monthly_tier") {
    if (!rec.monthly.claimedTiers.includes(cleanId)) {
      rec.monthly.claimedTiers.push(cleanId);
    }
  }

  const boostPts = Math.floor(Number(rewardSpec?.boostPts) || 0);
  if (boostPts > 0) {
    rec.weekly.boostPts = (rec.weekly.boostPts || 0) + boostPts;
    rec.monthly.boostPts = (rec.monthly.boostPts || 0) + boostPts;
  }
  if (!rec.monthly.activeDays.includes(rec.daily.dayKey)) {
    rec.monthly.activeDays.push(rec.daily.dayKey);
  }

  return { ok: true, rewardSpec };
}

export async function claimReward(
  uid,
  {
    kind,
    id = "",
    idToken = "",
    adjustWallet = atomicAdjustUserCurrency,
    fetchImpl = globalThis.fetch,
    dbUrl = FIREBASE_DB_URL
  } = {},
  nowMs = Date.now()
) {
  const cleanUid = String(uid || "").trim();
  const cleanKind = String(kind || "").trim();
  const cleanId = String(id || "").trim();
  if (!cleanUid || !cleanKind) {
    return { ok: false, status: 400, error: "Invalid claim parameters" };
  }

  return withUserRewardsLock(cleanUid, async () => {
    const map = ensureRewardsMap();
    let reservedSpec = null;
    let backupSnapshot = null;

    if (idToken && typeof fetchImpl === "function") {
      // Atomic RTDB ETag reservation loop prevents concurrent or post-restart duplicate claims.
      let reserved = false;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const remote = await fetchRewardsFromRtdb(cleanUid, idToken, { fetchImpl, dbUrl });
        if (!remote.ok) {
          return {
            ok: false,
            status: 502,
            error: "Wallet rewards persistence unavailable",
            snapshot: buildRewardsSnapshot(cleanUid, nowMs)
          };
        }
        const rec = remote.data
          ? mergeRemoteIntoLocal(cleanUid, remote.data, nowMs)
          : ensureUserRewards(cleanUid, nowMs);
        backupSnapshot = cloneJson(rec);

        const candidate = cloneJson(rec);
        const check = validateAndApplyClaimToRecord(candidate, cleanKind, cleanId, nowMs);
        if (!check.ok) {
          return {
            ok: false,
            status: check.status,
            error: check.error,
            snapshot: buildRewardsSnapshot(cleanUid, nowMs)
          };
        }

        const putRes = await putRewardsToRtdb(cleanUid, idToken, candidate, remote.etag, { fetchImpl, dbUrl });
        if (putRes.status === 412) {
          continue;
        }
        if (!putRes.ok) {
          return {
            ok: false,
            status: 502,
            error: "Failed to persist reward claim",
            snapshot: buildRewardsSnapshot(cleanUid, nowMs)
          };
        }

        map[cleanUid] = candidate;
        saveDb();
        reservedSpec = check.rewardSpec;
        reserved = true;
        break;
      }

      if (!reserved) {
        return {
          ok: false,
          status: 409,
          error: "Concurrent reward claim conflict, try again",
          snapshot: buildRewardsSnapshot(cleanUid, nowMs)
        };
      }
    } else {
      const rec = ensureUserRewards(cleanUid, nowMs);
      backupSnapshot = cloneJson(rec);
      const check = validateAndApplyClaimToRecord(rec, cleanKind, cleanId, nowMs);
      if (!check.ok) {
        return {
          ok: false,
          status: check.status,
          error: check.error,
          snapshot: buildRewardsSnapshot(cleanUid, nowMs)
        };
      }
      saveDb();
      reservedSpec = check.rewardSpec;
    }

    // Credit player wallet only AFTER claim reservation succeeded
    const payout = await applyRewardCurrencies(cleanUid, idToken, reservedSpec, adjustWallet);
    if (!payout.ok) {
      // Roll back reservation locally and in RTDB so the player can cleanly retry
      if (backupSnapshot) {
        map[cleanUid] = backupSnapshot;
        saveDb();
        if (idToken && typeof fetchImpl === "function") {
          try {
            const curRemote = await fetchRewardsFromRtdb(cleanUid, idToken, { fetchImpl, dbUrl });
            await putRewardsToRtdb(cleanUid, idToken, backupSnapshot, curRemote.etag || "", { fetchImpl, dbUrl });
          } catch (_) {}
        }
      }
      return {
        ok: false,
        status: 502,
        error: payout.error || "Failed to credit wallet",
        snapshot: buildRewardsSnapshot(cleanUid, nowMs)
      };
    }

    return {
      ok: true,
      granted: payout.granted,
      snapshot: buildRewardsSnapshot(cleanUid, nowMs)
    };
  });
}
