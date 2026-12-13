// Server-authoritative Missions System (Daily & Career Milestones)
import { dbState, saveDb } from "../db.js";
import { MISSION_CATALOG, getMissionById } from "../../js/data/missions.js";
import { getUtcDateKey } from "./dailyPool.js";

function ensureMissionsStore() {
  if (!dbState.missionsUsers || typeof dbState.missionsUsers !== "object") {
    dbState.missionsUsers = {};
  }
  return dbState.missionsUsers;
}

export function getOrCreateMissionUser(uid, nowMs = Date.now()) {
  const store = ensureMissionsStore();
  const key = String(uid);
  const todayUtc = getUtcDateKey(nowMs);
  let dirty = false;

  if (!store[key]) {
    store[key] = {
      uid: key,
      stats: {},
      claimedIds: {},
      dailyDate: todayUtc,
      dailyStats: {},
      dailyClaimedIds: {},
      updatedAt: nowMs
    };
    dirty = true;
  }

  const u = store[key];
  if (!u.stats || typeof u.stats !== "object") { u.stats = {}; dirty = true; }
  if (!u.claimedIds || typeof u.claimedIds !== "object") { u.claimedIds = {}; dirty = true; }
  if (!u.dailyStats || typeof u.dailyStats !== "object") { u.dailyStats = {}; dirty = true; }
  if (!u.dailyClaimedIds || typeof u.dailyClaimedIds !== "object") { u.dailyClaimedIds = {}; dirty = true; }

  if (u.dailyDate !== todayUtc) {
    u.dailyDate = todayUtc;
    u.dailyStats = {};
    u.dailyClaimedIds = {};
    u.updatedAt = nowMs;
    dirty = true;
  }

  // Sync live social & referral counters so existing friends/guild/party/referrals reflect immediately
  const soc = dbState.socialUsers?.[key];
  const ref = dbState.referrals?.users?.[key];
  if (soc) {
    const fCount = Array.isArray(soc.friends) ? soc.friends.length : 0;
    if ((u.stats.friends_count || 0) < fCount) { u.stats.friends_count = fCount; dirty = true; }
    if (soc.partyId && (u.stats.party_join || 0) < 1) { u.stats.party_join = 1; dirty = true; }
    if (soc.guildId && (u.stats.guild_join || 0) < 1) { u.stats.guild_join = 1; dirty = true; }
  }
  if (ref && Array.isArray(ref.referredList)) {
    const rCount = ref.referredList.length;
    if ((u.stats.referrals_count || 0) < rCount) { u.stats.referrals_count = rCount; dirty = true; }
  }

  if (dirty) saveDb();
  return u;
}

export function recordMissionProgress(uid, metric, delta = 1, nowMs = Date.now()) {
  if (!uid || !metric) return null;
  const amt = Math.max(0, Math.floor(Number(delta) || 0));
  if (amt <= 0) return null;

  const u = getOrCreateMissionUser(uid, nowMs);
  u.stats[metric] = (u.stats[metric] || 0) + amt;
  u.dailyStats[metric] = (u.dailyStats[metric] || 0) + amt;
  u.updatedAt = nowMs;
  saveDb();
  return u;
}

export function setMissionStatAtLeast(uid, metric, minValue, nowMs = Date.now()) {
  if (!uid || !metric) return null;
  const val = Math.max(0, Math.floor(Number(minValue) || 0));
  const u = getOrCreateMissionUser(uid, nowMs);
  if ((u.stats[metric] || 0) < val) {
    u.stats[metric] = val;
    u.updatedAt = nowMs;
    saveDb();
  }
  return u;
}

export function getMissionsState(uid, nowMs = Date.now()) {
  const u = getOrCreateMissionUser(uid, nowMs);
  let claimableCount = 0;

  const missions = MISSION_CATALOG.map((m) => {
    const isDaily = m.period === "daily";
    const rawVal = isDaily ? (u.dailyStats[m.metric] || 0) : (u.stats[m.metric] || 0);
    const progress = Math.min(m.target, Math.max(0, Math.floor(rawVal)));
    const claimed = isDaily ? Boolean(u.dailyClaimedIds[m.id]) : Boolean(u.claimedIds[m.id]);
    const completed = progress >= m.target;
    const canClaim = completed && !claimed;
    if (canClaim) claimableCount++;

    return {
      ...m,
      progress,
      completed,
      claimed,
      canClaim
    };
  });

  return {
    utcDate: u.dailyDate,
    claimableCount,
    missions,
    stats: u.stats,
    dailyStats: u.dailyStats
  };
}

export function claimMissionReward(uid, missionId, nowMs = Date.now()) {
  if (!uid || !missionId) return { ok: false, error: "Dados inválidos." };
  const mission = getMissionById(missionId);
  if (!mission) return { ok: false, error: "Missão não encontrada." };

  const u = getOrCreateMissionUser(uid, nowMs);
  const isDaily = mission.period === "daily";
  const claimedMap = isDaily ? u.dailyClaimedIds : u.claimedIds;
  const statsMap = isDaily ? u.dailyStats : u.stats;

  if (claimedMap[mission.id]) {
    return { ok: false, error: "Missão já resgatada." };
  }
  const cur = Math.max(0, Math.floor(statsMap[mission.metric] || 0));
  if (cur < mission.target) {
    return { ok: false, error: "Objetivo da missão ainda não concluído." };
  }

  claimedMap[mission.id] = nowMs;
  u.updatedAt = nowMs;
  saveDb();

  return {
    ok: true,
    missionId: mission.id,
    reward: { pp: Math.max(0, Math.floor(Number(mission.reward?.pp) || 0)) },
    state: getMissionsState(uid, nowMs)
  };
}
