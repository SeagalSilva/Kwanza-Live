// Server-authoritative Referral System & 10% Automatic Pool Bonus Engine
import crypto from "crypto";
import { dbState, saveDb } from "../db.js";

export const REFERRAL_POOL_RATE = 0.10; // 10% of referred player's 30-min shift & daily pool additions

export const REFERRAL_MILESTONES = [
  { id: "ref_1", count: 1, bronze: 50, pp: 60 },
  { id: "ref_3", count: 3, bronze: 150, pp: 180 },
  { id: "ref_5", count: 5, bronze: 320, pp: 400 }
];

function ensureReferralsStore() {
  if (!dbState.referrals || typeof dbState.referrals !== "object") {
    dbState.referrals = { codeToUid: {}, users: {} };
  }
  if (!dbState.referrals.codeToUid || typeof dbState.referrals.codeToUid !== "object") {
    dbState.referrals.codeToUid = {};
  }
  if (!dbState.referrals.users || typeof dbState.referrals.users !== "object") {
    dbState.referrals.users = {};
  }
  return dbState.referrals;
}

function generateUniqueCode(uid, name, codeToUid) {
  const cleanPrefix = String(name || "KW")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 4) || "KW";
  const hash = crypto.createHash("sha1").update(String(uid)).digest("hex").toUpperCase();
  for (let i = 0; i < 6; i++) {
    const suffix = i === 0 ? hash.slice(0, 4) : crypto.randomBytes(2).toString("hex").toUpperCase();
    const candidate = `${cleanPrefix}${suffix}`;
    if (!codeToUid[candidate] || codeToUid[candidate] === String(uid)) {
      return candidate;
    }
  }
  return `KW${hash.slice(0, 6)}`;
}

export function ensureReferralProfile(uid, name = null) {
  if (!uid) return null;
  const key = String(uid);
  const store = ensureReferralsStore();
  let dirty = false;

  if (!store.users[key]) {
    const code = generateUniqueCode(key, name, store.codeToUid);
    store.codeToUid[code] = key;
    store.users[key] = {
      uid: key,
      name: String(name || "Jogador").slice(0, 32),
      code,
      referrerUid: null,
      referrerName: null,
      referredAt: 0,
      referredList: [],
      welcomeBonusClaimed: false,
      milestoneClaimed: {},
      bonusShiftPP: 0,
      bonusDailyPP: 0,
      pendingShiftRem: 0,
      pendingDailyRem: 0,
      earningsLog: [],
      updatedAt: Date.now()
    };
    dirty = true;
  }

  const u = store.users[key];
  if (!u.code) {
    u.code = generateUniqueCode(key, name || u.name, store.codeToUid);
    dirty = true;
  }
  if (store.codeToUid[u.code] !== key) {
    store.codeToUid[u.code] = key;
    dirty = true;
  }
  if (!Array.isArray(u.referredList)) { u.referredList = []; dirty = true; }
  if (!u.milestoneClaimed || typeof u.milestoneClaimed !== "object") { u.milestoneClaimed = {}; dirty = true; }
  if (!Array.isArray(u.earningsLog)) { u.earningsLog = []; dirty = true; }
  if (typeof u.bonusShiftPP !== "number") { u.bonusShiftPP = 0; dirty = true; }
  if (typeof u.bonusDailyPP !== "number") { u.bonusDailyPP = 0; dirty = true; }
  if (typeof u.pendingShiftRem !== "number") { u.pendingShiftRem = 0; dirty = true; }
  if (typeof u.pendingDailyRem !== "number") { u.pendingDailyRem = 0; dirty = true; }

  const cleanName = typeof name === "string" && name.trim() ? name.trim().slice(0, 32) : null;
  if (cleanName && cleanName !== "Jogador" && u.name !== cleanName) {
    u.name = cleanName;
    dirty = true;
    // Update display name in referrer's list too
    if (u.referrerUid && store.users[u.referrerUid]) {
      const entry = (store.users[u.referrerUid].referredList || []).find((r) => r && r.uid === key);
      if (entry && entry.name !== cleanName) entry.name = cleanName;
    }
  }

  if (dirty) saveDb();
  return u;
}

export function resolveReferrerUid(codeOrUid) {
  const raw = String(codeOrUid || "").trim();
  if (!raw) return null;
  const store = ensureReferralsStore();
  const upper = raw.toUpperCase();
  if (store.codeToUid[upper]) return store.codeToUid[upper];
  if (store.users[raw]) return raw;
  // Also match known UIDs in workstationUsers / socialUsers / dungeonUsers
  if (dbState.workstationUsers?.[raw] || dbState.socialUsers?.[raw] || dbState.dungeonUsers?.[raw]) {
    return raw;
  }
  return null;
}

function hasCircularAncestor(startUid, candidateReferrerUid) {
  const store = ensureReferralsStore();
  const visited = new Set([String(startUid)]);
  let cur = String(candidateReferrerUid);
  let hops = 0;
  while (cur && hops < 25) {
    if (visited.has(cur)) return true;
    visited.add(cur);
    cur = store.users[cur]?.referrerUid || null;
    hops++;
  }
  return false;
}

export function bindReferrer(uid, name, rawCodeOrUid, nowMs = Date.now()) {
  if (!uid) return { ok: false, error: "UID obrigatório." };
  const key = String(uid);
  const user = ensureReferralProfile(key, name);

  if (user.referrerUid) {
    return { ok: false, alreadyBound: true, error: "Você já vinculou um código de convite.", referrerUid: user.referrerUid };
  }

  const refUid = resolveReferrerUid(rawCodeOrUid);
  if (!refUid) {
    return { ok: false, error: "Código de convite inválido ou não encontrado." };
  }
  if (refUid === key) {
    return { ok: false, error: "Você não pode usar o seu próprio código de convite." };
  }
  if (hasCircularAncestor(key, refUid)) {
    return { ok: false, error: "Vínculo de convite circular não permitido." };
  }

  const refProfile = ensureReferralProfile(
    refUid,
    dbState.workstationUsers?.[refUid]?.name || dbState.socialUsers?.[refUid]?.name || "Jogador"
  );

  user.referrerUid = refUid;
  user.referrerName = refProfile.name || "Jogador";
  user.referredAt = nowMs;
  user.updatedAt = nowMs;

  if (!refProfile.referredList.some((r) => r && r.uid === key)) {
    refProfile.referredList.unshift({
      uid: key,
      name: user.name || "Jogador",
      joinedAt: nowMs,
      bonusShiftPP: 0,
      bonusDailyPP: 0
    });
  }
  refProfile.updatedAt = nowMs;

  saveDb();
  return {
    ok: true,
    referrerUid: refUid,
    referrerName: refProfile.name,
    referredCount: refProfile.referredList.length
  };
}

/**
 * Credits 10% (with sub-1 PP fractional remainder accumulator) toward the referrer's
 * 30-min Shift Pool or Daily Pool whenever the referred user adds PP to that pool.
 * Returns { referrerUid, referrerName, integerBonus, exactAmount } or null.
 */
export function consumeReferralPoolBonus(sourceUid, poolType, sourceAmount, nowMs = Date.now(), sourceLabel = "deposit") {
  const amt = Math.floor(Number(sourceAmount) || 0);
  if (!sourceUid || amt <= 0) return null;
  const store = ensureReferralsStore();
  const srcKey = String(sourceUid);
  const srcUser = store.users[srcKey];
  if (!srcUser || !srcUser.referrerUid) return null;

  const refUid = String(srcUser.referrerUid);
  if (refUid === srcKey) return null;

  const refProfile = ensureReferralProfile(
    refUid,
    dbState.workstationUsers?.[refUid]?.name || dbState.socialUsers?.[refUid]?.name || "Jogador"
  );

  const exactShare = amt * REFERRAL_POOL_RATE;
  const isShift = poolType === "shift";
  const remKey = isShift ? "pendingShiftRem" : "pendingDailyRem";
  const totalWithRem = (Number(refProfile[remKey]) || 0) + exactShare;
  const integerBonus = Math.floor(totalWithRem + 1e-9);
  refProfile[remKey] = Math.max(0, Number((totalWithRem - integerBonus).toFixed(4)));

  if (integerBonus <= 0) {
    refProfile.updatedAt = nowMs;
    saveDb();
    return { referrerUid: refUid, referrerName: refProfile.name || "Jogador", integerBonus: 0, pendingRemainder: refProfile[remKey] };
  }

  if (isShift) {
    refProfile.bonusShiftPP = (refProfile.bonusShiftPP || 0) + integerBonus;
  } else {
    refProfile.bonusDailyPP = (refProfile.bonusDailyPP || 0) + integerBonus;
  }

  const refEntry = (refProfile.referredList || []).find((r) => r && r.uid === srcKey);
  if (refEntry) {
    if (isShift) refEntry.bonusShiftPP = (refEntry.bonusShiftPP || 0) + integerBonus;
    else refEntry.bonusDailyPP = (refEntry.bonusDailyPP || 0) + integerBonus;
  }

  refProfile.earningsLog.unshift({
    id: `rb_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
    fromUid: srcKey,
    fromName: srcUser.name || "Jogador",
    poolType: isShift ? "shift" : "daily",
    sourceLabel,
    sourceAmount: amt,
    bonusPP: integerBonus,
    at: nowMs
  });
  if (refProfile.earningsLog.length > 40) {
    refProfile.earningsLog = refProfile.earningsLog.slice(0, 40);
  }
  refProfile.updatedAt = nowMs;
  saveDb();

  return {
    referrerUid: refUid,
    referrerName: refProfile.name || "Jogador",
    integerBonus,
    pendingRemainder: refProfile[remKey]
  };
}

export function claimReferralMilestone(uid, milestoneId) {
  const user = ensureReferralProfile(uid);
  if (!user) return { ok: false, error: "Perfil não encontrado." };
  const ms = REFERRAL_MILESTONES.find((m) => m.id === milestoneId);
  if (!ms) return { ok: false, error: "Marco de convite inválido." };
  if (user.milestoneClaimed[milestoneId]) {
    return { ok: false, error: "Recompensa já resgatada." };
  }
  const count = (user.referredList || []).length;
  if (count < ms.count) {
    return { ok: false, error: "Ainda não atingiste o número de referidos necessário." };
  }
  user.milestoneClaimed[milestoneId] = Date.now();
  user.updatedAt = Date.now();
  saveDb();
  return {
    ok: true,
    milestone: ms,
    reward: { bronze: ms.bronze, pp: ms.pp }
  };
}

export function claimReferralWelcomeBonus(uid) {
  const user = ensureReferralProfile(uid);
  if (!user) return { ok: false, error: "Perfil não encontrado." };
  if (!user.referrerUid) {
    return { ok: false, error: "Vincule um código de convite primeiro." };
  }
  if (user.welcomeBonusClaimed) {
    return { ok: false, error: "Bónus de boas-vindas já resgatado." };
  }
  user.welcomeBonusClaimed = true;
  user.updatedAt = Date.now();
  saveDb();
  return {
    ok: true,
    reward: { bronze: 30, pp: 40 }
  };
}

export function getReferralSummary(uid, name = null) {
  const user = ensureReferralProfile(uid, name);
  const count = (user.referredList || []).length;
  return {
    uid: user.uid,
    code: user.code,
    ratePercent: Math.round(REFERRAL_POOL_RATE * 100),
    referrerUid: user.referrerUid,
    referrerName: user.referrerName,
    referredAt: user.referredAt || 0,
    welcomeBonusClaimed: !!user.welcomeBonusClaimed,
    referredCount: count,
    referredList: (user.referredList || []).slice(0, 50),
    bonusShiftPP: user.bonusShiftPP || 0,
    bonusDailyPP: user.bonusDailyPP || 0,
    pendingShiftRem: Number((user.pendingShiftRem || 0).toFixed(2)),
    pendingDailyRem: Number((user.pendingDailyRem || 0).toFixed(2)),
    earningsLog: (user.earningsLog || []).slice(0, 20),
    milestones: REFERRAL_MILESTONES.map((m) => ({
      ...m,
      claimed: !!user.milestoneClaimed?.[m.id],
      unlocked: count >= m.count
    }))
  };
}
