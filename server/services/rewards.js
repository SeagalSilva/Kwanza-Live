// Server-authoritative Daily Rewards, Weekly Boost & Monthly Boost service.
// Persists per-user progress in server/db.js and commits currency rewards atomically.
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

const inFlightClaims = new Set();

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

  if (!rec.weekly || rec.weekly.weekKey !== weekKey) {
    rec.weekly = createEmptyWeekly(weekKey);
    dirty = true;
  }
  if (!Array.isArray(rec.weekly.claimedTiers)) rec.weekly.claimedTiers = [];

  if (!rec.monthly || rec.monthly.monthKey !== monthKey) {
    rec.monthly = createEmptyMonthly(monthKey);
    dirty = true;
  }
  if (!Array.isArray(rec.monthly.claimedTiers)) rec.monthly.claimedTiers = [];
  if (!Array.isArray(rec.monthly.activeDays)) rec.monthly.activeDays = [];

  if (dirty) saveDb();
  return rec;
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
  const nextStreakDay = daily.streakClaimedToday
    ? effectiveStreakDay
    : ((effectiveStreakDay % 7) + 1);

  const missions = DAILY_MISSIONS.map((m) => {
    const progress = Math.min(m.target, getMissionProgress(daily, m.metric));
    const claimed = daily.claimedMissions.includes(m.id);
    return {
      ...m,
      progress,
      claimed,
      claimable: !claimed && progress >= m.target
    };
  });

  const weeklyTiers = WEEKLY_BOOST_TIERS.map((t) => {
    const claimed = weekly.claimedTiers.includes(t.id);
    const unlocked = weekly.boostPts >= t.ptsRequired;
    return {
      ...t,
      unlocked,
      claimed,
      claimable: unlocked && !claimed
    };
  });

  const monthlyTiers = MONTHLY_BOOST_TIERS.map((t) => {
    const claimed = monthly.claimedTiers.includes(t.id);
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

  const claimableDailyCount = (daily.streakClaimedToday ? 0 : 1) + missions.filter((m) => m.claimable).length;
  const claimableWeeklyCount = weeklyTiers.filter((t) => t.claimable).length;
  const claimableMonthlyCount = monthlyTiers.filter((t) => t.claimable).length;
  const claimableCount = claimableDailyCount + claimableWeeklyCount + claimableMonthlyCount;

  return {
    dayKey: daily.dayKey,
    weekKey: weekly.weekKey,
    monthKey: monthly.monthKey,
    streakDay: effectiveStreakDay,
    nextStreakDay,
    streakClaimedToday: !!daily.streakClaimedToday,
    streakRewards: DAILY_STREAK_REWARDS.map((r) => ({
      ...r,
      claimed: daily.streakClaimedToday ? r.day <= effectiveStreakDay : r.day <= (effectiveStreakDay >= 7 ? 0 : effectiveStreakDay),
      current: !daily.streakClaimedToday && r.day === nextStreakDay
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

async function applyRewardCurrencies(uid, idToken, rewardSpec, adjustWallet) {
  const currencies = ["bronze", "silver", "gold"];
  const applied = [];
  for (const cur of currencies) {
    const amt = Math.floor(Number(rewardSpec?.[cur]) || 0);
    if (amt <= 0) continue;
    const res = await adjustWallet(uid, idToken, cur, amt);
    if (!res?.ok) {
      // Best-effort rollback of previously applied currencies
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
    granted: {
      bronze: Math.floor(Number(rewardSpec?.bronze) || 0),
      silver: Math.floor(Number(rewardSpec?.silver) || 0),
      gold: Math.floor(Number(rewardSpec?.gold) || 0),
      boostPts: Math.floor(Number(rewardSpec?.boostPts) || 0)
    }
  };
}

export async function claimReward(
  uid,
  { kind, id = "", idToken = "", adjustWallet = atomicAdjustUserCurrency } = {},
  nowMs = Date.now()
) {
  const cleanUid = String(uid || "").trim();
  const cleanKind = String(kind || "").trim();
  const cleanId = String(id || "").trim();
  if (!cleanUid || !cleanKind) {
    return { ok: false, status: 400, error: "Invalid claim parameters" };
  }

  const lockKey = `${cleanUid}:${cleanKind}:${cleanId}`;
  if (inFlightClaims.has(lockKey)) {
    return { ok: false, status: 409, error: "Claim already in progress" };
  }
  inFlightClaims.add(lockKey);

  try {
    const rec = ensureUserRewards(cleanUid, nowMs);
    let rewardSpec = null;

    if (cleanKind === "daily_streak") {
      if (rec.daily.streakClaimedToday) {
        return { ok: false, status: 409, error: "Daily reward already claimed today" };
      }
      const nextDay = ((Number(rec.streakDay) || 0) % 7) + 1;
      rewardSpec = DAILY_STREAK_REWARDS.find((r) => r.day === nextDay);
      if (!rewardSpec) return { ok: false, status: 400, error: "Invalid streak day" };
    } else if (cleanKind === "daily_mission") {
      rewardSpec = DAILY_MISSIONS.find((m) => m.id === cleanId);
      if (!rewardSpec) return { ok: false, status: 404, error: "Mission not found" };
      if (rec.daily.claimedMissions.includes(cleanId)) {
        return { ok: false, status: 409, error: "Mission already claimed" };
      }
      const progress = getMissionProgress(rec.daily, rewardSpec.metric);
      if (progress < rewardSpec.target) {
        return { ok: false, status: 400, error: "Mission requirements not met" };
      }
    } else if (cleanKind === "weekly_tier") {
      rewardSpec = WEEKLY_BOOST_TIERS.find((t) => t.id === cleanId);
      if (!rewardSpec) return { ok: false, status: 404, error: "Weekly tier not found" };
      if (rec.weekly.claimedTiers.includes(cleanId)) {
        return { ok: false, status: 409, error: "Weekly tier already claimed" };
      }
      if ((rec.weekly.boostPts || 0) < rewardSpec.ptsRequired) {
        return { ok: false, status: 400, error: "Insufficient weekly boost points" };
      }
    } else if (cleanKind === "monthly_tier") {
      rewardSpec = MONTHLY_BOOST_TIERS.find((t) => t.id === cleanId);
      if (!rewardSpec) return { ok: false, status: 404, error: "Monthly tier not found" };
      if (rec.monthly.claimedTiers.includes(cleanId)) {
        return { ok: false, status: 409, error: "Monthly tier already claimed" };
      }
      if ((rec.monthly.boostPts || 0) < rewardSpec.ptsRequired) {
        return { ok: false, status: 400, error: "Insufficient monthly boost points" };
      }
    } else {
      return { ok: false, status: 400, error: "Unsupported claim kind" };
    }

    const payout = await applyRewardCurrencies(cleanUid, idToken, rewardSpec, adjustWallet);
    if (!payout.ok) {
      return { ok: false, status: 502, error: payout.error || "Failed to credit wallet" };
    }

    // Re-read / apply completion only AFTER atomic wallet credit succeeded
    const freshRec = ensureUserRewards(cleanUid, nowMs);
    if (cleanKind === "daily_streak") {
      freshRec.streakDay = ((Number(freshRec.streakDay) || 0) % 7) + 1;
      freshRec.streakLastClaimDayKey = freshRec.daily.dayKey;
      freshRec.daily.streakClaimedToday = true;
    } else if (cleanKind === "daily_mission") {
      if (!freshRec.daily.claimedMissions.includes(cleanId)) {
        freshRec.daily.claimedMissions.push(cleanId);
      }
    } else if (cleanKind === "weekly_tier") {
      if (!freshRec.weekly.claimedTiers.includes(cleanId)) {
        freshRec.weekly.claimedTiers.push(cleanId);
      }
    } else if (cleanKind === "monthly_tier") {
      if (!freshRec.monthly.claimedTiers.includes(cleanId)) {
        freshRec.monthly.claimedTiers.push(cleanId);
      }
    }

    if (payout.granted.boostPts > 0) {
      freshRec.weekly.boostPts = (freshRec.weekly.boostPts || 0) + payout.granted.boostPts;
      freshRec.monthly.boostPts = (freshRec.monthly.boostPts || 0) + payout.granted.boostPts;
    }
    if (!freshRec.monthly.activeDays.includes(freshRec.daily.dayKey)) {
      freshRec.monthly.activeDays.push(freshRec.daily.dayKey);
    }

    saveDb();
    return {
      ok: true,
      granted: payout.granted,
      snapshot: buildRewardsSnapshot(cleanUid, nowMs)
    };
  } finally {
    inFlightClaims.delete(lockKey);
  }
}
