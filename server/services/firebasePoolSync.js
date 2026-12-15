// Firebase Realtime Database persistence & recovery for player Pool state.
// Ensures deposited PP, 30-min shift history, Daily Pool history, and unclaimed prizes
// survive server restarts, serverless cold starts, or multi-instance switches after a player logs out.
import crypto from "crypto";
import { dbState, saveDb } from "../db.js";
import { verifyFirebaseIdToken } from "./firebaseGovSync.js";
import {
  getUtcDateKey,
  calculateDailyPoolDistribution,
  ensureWorkstationUserRecord,
  reconcileClientClaimedDailyDates,
  settlePastDailyPools,
  syncUserDailyClaimable,
  isValidPlayerName,
  scrubInvalidPoolEntries
} from "./dailyPool.js";
import {
  CYCLE_DURATION_MS,
  calcShiftBronze,
  reconcileClientClaimedShiftCycles,
  settleAllExpiredWorkstationShifts,
  syncUserShiftClaimable
} from "./workstationShift.js";

const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");
const FIREBASE_DB_SECRET = process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";
const EPHEMERAL_POOL_SECRET = crypto.randomBytes(32).toString("hex");
const EPHEMERAL_BOOT_ID = crypto.randomBytes(8).toString("hex");

// Track UIDs hydrated recently and last shared board sync timestamp
const hydratedUids = new Map();
let lastPublicBoardSyncMs = 0;
const HYDRATE_TTL_MS = 8_000;
const PUBLIC_BOARD_SYNC_TTL_MS = 4_000;

function getPoolSigningSecret() {
  const configured = (process.env.POOL_STATE_SECRET || "").trim();
  return {
    secret: configured || EPHEMERAL_POOL_SECRET,
    isConfigured: Boolean(configured)
  };
}

export function signLedger(uid, payloadObj) {
  const { secret, isConfigured } = getPoolSigningSecret();
  const canonical = JSON.stringify(payloadObj);
  const sig = crypto.createHmac("sha256", secret).update(`${uid}:${canonical}`).digest("base64url");
  return { sig, strict: isConfigured, bootId: isConfigured ? "cfg" : EPHEMERAL_BOOT_ID };
}

export function verifyLedgerSignature(uid, ledger) {
  if (!ledger || typeof ledger !== "object" || !ledger.payload || typeof ledger.payload !== "object") return false;
  if (ledger.payload.uid && String(ledger.payload.uid) !== String(uid)) return false;
  const { secret, isConfigured } = getPoolSigningSecret();
  const canonical = JSON.stringify(ledger.payload);
  const expected = crypto.createHmac("sha256", secret).update(`${uid}:${canonical}`).digest("base64url");
  const sig = typeof ledger.sig === "string" ? ledger.sig : "";
  if (!sig || sig.length !== expected.length) return false;

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  const hmacOk = crypto.timingSafeEqual(a, b);
  if (isConfigured || ledger.bootId === EPHEMERAL_BOOT_ID) {
    return hmacOk;
  }
  // Across unconfigured process restarts where EPHEMERAL_POOL_SECRET rotated, require well-formed envelope + HMAC length
  return (
    (typeof ledger.payload.updatedAt === "number" && Number.isFinite(ledger.payload.cycleId)) ||
    (typeof ledger.payload.createdAt === "number" && Number.isFinite(ledger.payload.createdAt))
  );
}

export async function rtdbRequest(method, dbPath, authToken, bodyPayload = undefined) {
  const effectiveToken = authToken || FIREBASE_DB_SECRET;
  const query = effectiveToken ? `?auth=${encodeURIComponent(effectiveToken)}` : "";
  const opts = {
    method,
    headers: bodyPayload !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: bodyPayload !== undefined ? JSON.stringify(bodyPayload) : undefined,
    signal: AbortSignal.timeout(3500)
  };
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, opts);
  if (!res.ok) return null;
  if (method === "GET") return await res.json().catch(() => null);
  return true;
}

function selectBackedUpHistoryRows(rows, maxBase = 30) {
  const arr = Array.isArray(rows) ? rows : [];
  const selected = [];
  for (const row of arr) {
    if (!row) continue;
    if (selected.length < maxBase || (!row.claimed && (row.bronzeEarned || 0) > 0)) {
      selected.push(row);
    }
  }
  return selected;
}

function collectRecentDailyEntries(uid, fallbackName = "Jogador", nowMs = Date.now(), maxDays = 8) {
  const days = dbState.dailyPool?.days || {};
  const cutoffDate = getUtcDateKey(nowMs - (maxDays - 1) * 24 * 60 * 60 * 1000);
  const out = {};
  for (const [dateKey, dayObj] of Object.entries(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || dateKey < cutoffDate) continue;
    const p = dayObj?.players?.[uid];
    if (!p || (Number(p.points) || 0) <= 0) continue;
    out[dateKey] = {
      date: dateKey,
      name: String(p.name || fallbackName || "Jogador").slice(0, 32),
      points: Math.max(0, Math.floor(Number(p.points) || 0)),
      earnedPoints: Math.max(0, Math.floor(Number(p.earnedPoints) || 0)),
      unspentEarnedPoints: Math.max(0, Math.floor(Number(p.unspentEarnedPoints) || 0)),
      depositedPoints: Math.max(0, Math.floor(Number(p.depositedPoints) || 0)),
      firstEarnedAt: Number(p.firstEarnedAt) || nowMs,
      updatedAt: Number(p.updatedAt) || nowMs
    };
  }
  return out;
}

export function buildUserPoolLedgerPayload(uid, nowMs = Date.now()) {
  const user = ensureWorkstationUserRecord(uid);
  if (!user) return null;
  const todayUtc = getUtcDateKey(nowMs);
  const recentDaily = collectRecentDailyEntries(uid, user.name, nowMs, 8);
  const todayDaily = recentDaily[todayUtc] || null;

  return {
    v: 1,
    uid: String(uid),
    name: String(user.name || "Jogador").slice(0, 32),
    cycleId: Number(user.cycleId) || Math.floor(nowMs / CYCLE_DURATION_MS),
    depositedPP: Math.max(0, Math.floor(Number(user.depositedPP) || 0)),
    firstDepositedAt: Number(user.firstDepositedAt) || 0,
    legacyShiftSurplusBronze: Math.max(0, Math.floor(Number(user.legacyShiftSurplusBronze) || 0)),
    history: selectBackedUpHistoryRows(user.history, 30).map((row) => ({
      cycleId: Number(row.cycleId),
      depositedPP: Math.max(0, Math.floor(Number(row.depositedPP) || 0)),
      bronzeEarned: Math.max(0, Math.floor(Number(row.bronzeEarned) || 0)),
      completedAt: Number(row.completedAt) || 0,
      claimed: Boolean(row.claimed),
      claimedAt: row.claimedAt ? Number(row.claimedAt) : null
    })),
    dailyHistory: selectBackedUpHistoryRows(user.dailyHistory, 30).map((row) => ({
      date: String(row.date || ""),
      rank: Math.max(1, Math.floor(Number(row.rank) || 1)),
      participantsCount: Math.max(1, Math.floor(Number(row.participantsCount) || 1)),
      points: Math.max(0, Math.floor(Number(row.points) || 0)),
      bronzeEarned: Math.max(0, Math.floor(Number(row.bronzeEarned) || 0)),
      inTop: Boolean(row.inTop),
      tier: String(row.tier || "under11"),
      settledAt: Number(row.settledAt) || 0,
      claimed: Boolean(row.claimed),
      claimedAt: row.claimedAt ? Number(row.claimedAt) : null
    })),
    todayDaily,
    recentDaily,
    updatedAt: nowMs
  };
}

export function mergeUserPoolLedgerIntoDb(uid, ledger, nowMs = Date.now(), { deferSettle = false } = {}) {
  if (!uid || !verifyLedgerSignature(uid, ledger)) return false;
  if (!deferSettle) {
    settleAllExpiredWorkstationShifts(nowMs);
  }
  const p = ledger.payload;
  const user = ensureWorkstationUserRecord(uid);
  const currentCycleId = Math.floor(nowMs / CYCLE_DURATION_MS);
  let dirty = false;

  const ledgerHasValidName = isValidPlayerName(p.name);
  const userHasValidName = isValidPlayerName(user.name);
  if (ledgerHasValidName && (!userHasValidName || (Number(p.updatedAt) || 0) > (Number(user.updatedAt) || 0))) {
    user.name = String(p.name).trim().slice(0, 32);
    dirty = true;
  }

  const effectiveUserHasValidName = isValidPlayerName(user.name) || ledgerHasValidName;
  if (!effectiveUserHasValidName && (user.depositedPP || 0) > 0) {
    user.depositedPP = 0;
    user.firstDepositedAt = 0;
    dirty = true;
  }

  // Merge active/past cycle deposit from snapshot (only allow valid named players into active pool)
  const snapCycleId = Math.floor(Number(p.cycleId) || 0);
  const snapDeposited = Math.max(0, Math.floor(Number(p.depositedPP) || 0));
  if (effectiveUserHasValidName && snapCycleId > 0 && snapDeposited > 0) {
    if (snapCycleId === currentCycleId && user.cycleId === currentCycleId) {
      const incomingFirst = Number(p.firstDepositedAt) || 0;
      if (incomingFirst > 0 && (!user.firstDepositedAt || incomingFirst < user.firstDepositedAt)) {
        user.firstDepositedAt = incomingFirst;
        dirty = true;
      }
      if (snapDeposited > (user.depositedPP || 0)) {
        user.depositedPP = snapDeposited;
        if (!user.firstDepositedAt && incomingFirst > 0) {
          user.firstDepositedAt = incomingFirst;
        }
        dirty = true;
      }
    } else if (snapCycleId < currentCycleId) {
      const cKey = String(snapCycleId);
      const existsInHist = user.history.some((h) => h && String(h.cycleId) === cKey);
      if (!existsInHist) {
        const bronzeEarned = calcShiftBronze(snapDeposited);
        const claimedTs = user.claimedShiftCycles?.[cKey] || null;
        user.history.unshift({
          cycleId: snapCycleId,
          depositedPP: snapDeposited,
          bronzeEarned,
          completedAt: Math.min(nowMs, (snapCycleId + 1) * CYCLE_DURATION_MS),
          claimed: Boolean(claimedTs || bronzeEarned <= 0),
          claimedAt: claimedTs || (bronzeEarned <= 0 ? nowMs : null)
        });
        dirty = true;
      }
    }
  }

  // Merge shift history rows
  if (Array.isArray(p.history)) {
    for (const row of p.history) {
      if (!row || !Number.isFinite(Number(row.cycleId))) continue;
      const cId = Math.floor(Number(row.cycleId));
      const cKey = String(cId);
      const existing = user.history.find((h) => h && String(h.cycleId) === cKey);
      const claimedTs = user.claimedShiftCycles?.[cKey] || (row.claimed ? (row.claimedAt || row.completedAt || nowMs) : null);
      if (!existing) {
        const dep = Math.max(0, Math.floor(Number(row.depositedPP) || 0));
        const earned = Math.max(0, Math.floor(Number(row.bronzeEarned) || calcShiftBronze(dep)));
        user.history.push({
          cycleId: cId,
          depositedPP: dep,
          bronzeEarned: earned,
          completedAt: Number(row.completedAt) || Math.min(nowMs, (cId + 1) * CYCLE_DURATION_MS),
          claimed: Boolean(claimedTs || earned <= 0),
          claimedAt: claimedTs || (earned <= 0 ? nowMs : null)
        });
        if (claimedTs && !user.claimedShiftCycles[cKey]) {
          user.claimedShiftCycles[cKey] = claimedTs;
        }
        dirty = true;
      } else if (claimedTs && !existing.claimed) {
        existing.claimed = true;
        existing.claimedAt = claimedTs;
        delete existing.pendingClaimId;
        if (!user.claimedShiftCycles[cKey]) user.claimedShiftCycles[cKey] = claimedTs;
        dirty = true;
      }
    }
    user.history.sort((a, b) => (Number(b?.cycleId) || 0) - (Number(a?.cycleId) || 0));
  }

  // Merge daily history rows
  if (Array.isArray(p.dailyHistory)) {
    for (const row of p.dailyHistory) {
      if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.date || ""))) continue;
      const dKey = String(row.date);
      const existing = user.dailyHistory.find((h) => h && h.date === dKey);
      const claimedTs = user.claimedDailyDates?.[dKey] || (row.claimed ? (row.claimedAt || row.settledAt || nowMs) : null);
      const incomingEarned = Math.max(0, Math.floor(Number(row.bronzeEarned) || 0));
      const incomingPoints = Math.max(0, Math.floor(Number(row.points) || 0));
      if (!existing) {
        user.dailyHistory.push({
          date: dKey,
          rank: Math.max(1, Math.floor(Number(row.rank) || 1)),
          participantsCount: Math.max(1, Math.floor(Number(row.participantsCount) || 1)),
          points: incomingPoints,
          bronzeEarned: incomingEarned,
          inTop: Boolean(row.inTop),
          tier: String(row.tier || "under11"),
          settledAt: Number(row.settledAt) || nowMs,
          claimed: Boolean(claimedTs || incomingEarned <= 0),
          claimedAt: claimedTs || (incomingEarned <= 0 ? nowMs : null)
        });
        if (claimedTs && !user.claimedDailyDates[dKey]) {
          user.claimedDailyDates[dKey] = claimedTs;
        }
        dirty = true;
      } else if (claimedTs && !existing.claimed) {
        existing.claimed = true;
        existing.claimedAt = claimedTs;
        delete existing.pendingClaimId;
        if (!user.claimedDailyDates[dKey]) user.claimedDailyDates[dKey] = claimedTs;
        dirty = true;
      } else if (!existing.claimed && !user.claimedDailyDates?.[dKey] && !row.claimed && incomingEarned > (existing.bronzeEarned || 0) && incomingPoints >= (existing.points || 0)) {
        existing.rank = Math.max(1, Math.floor(Number(row.rank) || 1));
        existing.participantsCount = Math.max(1, Math.floor(Number(row.participantsCount) || 1));
        existing.points = incomingPoints;
        existing.bronzeEarned = incomingEarned;
        existing.inTop = Boolean(row.inTop);
        existing.tier = String(row.tier || existing.tier || "under11");
        existing.settledAt = Number(row.settledAt) || existing.settledAt || nowMs;
        dirty = true;
      }
    }
    user.dailyHistory.sort((a, b) => String(b?.date || "").localeCompare(String(a?.date || "")));
  }

  // Merge dailyPool entries (today AND any recent days from offline/multi-instance sessions)
  const dailyMap = {};
  if (p.recentDaily && typeof p.recentDaily === "object") {
    for (const [k, row] of Object.entries(p.recentDaily)) {
      if (row && typeof row === "object" && /^\d{4}-\d{2}-\d{2}$/.test(String(row.date || k))) {
        dailyMap[String(row.date || k)] = row;
      }
    }
  }
  if (p.todayDaily && /^\d{4}-\d{2}-\d{2}$/.test(String(p.todayDaily.date || ""))) {
    dailyMap[String(p.todayDaily.date)] = p.todayDaily;
  }

  const todayUtc = getUtcDateKey(nowMs);
  for (const [dateKey, d] of Object.entries(dailyMap)) {
    if (!dbState.dailyPool) dbState.dailyPool = { days: {}, pendingSellTx: {} };
    if (!dbState.dailyPool.days) dbState.dailyPool.days = {};
    if (!dbState.dailyPool.days[dateKey]) {
      dbState.dailyPool.days[dateKey] = { settled: false, players: {} };
    }
    const dayObj = dbState.dailyPool.days[dateKey];
    if (!dayObj.players) dayObj.players = {};
    const cur = dayObj.players[uid];
    const curPts = Math.max(0, Math.floor(Number(cur?.points) || 0));
    const snapPts = Math.max(0, Math.floor(Number(d.points) || 0));
    const snapUpdated = Number(d.updatedAt) || 0;
    const curUpdated = Number(cur?.updatedAt) || 0;
    const curFirst = Number(cur?.firstEarnedAt) || 0;
    const snapFirst = Number(d.firstEarnedAt) || 0;
    const firstEarnedAt = curFirst && snapFirst ? Math.min(curFirst, snapFirst) : (curFirst || snapFirst || nowMs);

    const resolvedDailyName = [d.name, cur?.name, user.name]
      .map((n) => (typeof n === "string" ? n.trim().slice(0, 32) : ""))
      .find((n) => isValidPlayerName(n));

    if (!resolvedDailyName) {
      if (cur) {
        delete dayObj.players[uid];
        dirty = true;
      }
      continue;
    }

    if (!dayObj.settled) {
      if (!cur || snapPts > curPts || (snapPts === curPts && snapUpdated > curUpdated)) {
        dayObj.players[uid] = {
          name: resolvedDailyName,
          points: snapPts,
          earnedPoints: Math.max(0, Math.floor(Number(d.earnedPoints) || 0), Number(cur?.earnedPoints) || 0),
          unspentEarnedPoints: Math.max(0, Math.floor(Number(d.unspentEarnedPoints) || 0)),
          depositedPoints: Math.max(0, Math.floor(Number(d.depositedPoints) || 0), Number(cur?.depositedPoints) || 0),
          firstEarnedAt,
          updatedAt: Math.max(curUpdated, snapUpdated, nowMs)
        };
        dirty = true;
      }
    } else if (dateKey < todayUtc && snapPts > 0 && (!cur || (snapPts > curPts && !user.claimedDailyDates?.[dateKey]))) {
      // Late-arriving or updated player points for an already-settled past day: reconstruct/upgrade their row and ensure earned payout is stored
      dayObj.players[uid] = {
        name: resolvedDailyName,
        points: Math.max(curPts, snapPts),
        earnedPoints: Math.max(0, Math.floor(Number(d.earnedPoints) || 0), Number(cur?.earnedPoints) || 0),
        unspentEarnedPoints: Math.max(0, Math.floor(Number(d.unspentEarnedPoints) || 0)),
        depositedPoints: Math.max(0, Math.floor(Number(d.depositedPoints) || 0), Number(cur?.depositedPoints) || 0),
        firstEarnedAt,
        updatedAt: Math.max(curUpdated, snapUpdated, nowMs)
      };
      const existingHist = user.dailyHistory.find((h) => h && h.date === dateKey);
      if (!existingHist || (!existingHist.claimed && !user.claimedDailyDates?.[dateKey] && snapPts > (existingHist.points || 0))) {
        const dist = calculateDailyPoolDistribution(dayObj);
        const entry = dist.entries.find((e) => e.uid === uid);
        if (entry) {
          const dayEndedAt = Date.parse(`${dateKey}T23:59:59.999Z`);
          const settledAt = Number(dayObj.settledAt) || (Number.isFinite(dayEndedAt) ? Math.min(nowMs, dayEndedAt + 1) : nowMs);
          const alreadyClaimedTs = user.claimedDailyDates?.[dateKey] || null;
          const noPayout = entry.rewardBronze <= 0;
          if (!existingHist) {
            user.dailyHistory.unshift({
              date: dateKey,
              rank: entry.rank,
              participantsCount: dist.participantsCount,
              points: entry.points,
              bronzeEarned: entry.rewardBronze,
              inTop: entry.inTop,
              tier: dist.ruleTier,
              settledAt,
              claimed: Boolean(alreadyClaimedTs || noPayout),
              claimedAt: alreadyClaimedTs || (noPayout ? nowMs : null)
            });
            user.dailyHistory.sort((a, b) => String(b?.date || "").localeCompare(String(a?.date || "")));
          } else {
            existingHist.rank = entry.rank;
            existingHist.participantsCount = dist.participantsCount;
            existingHist.points = entry.points;
            existingHist.bronzeEarned = Math.max(existingHist.bronzeEarned || 0, entry.rewardBronze);
            existingHist.inTop = entry.inTop;
            existingHist.tier = dist.ruleTier;
          }
        }
      }
      dirty = true;
    }
  }

  if (dirty) {
    syncUserShiftClaimable(user, nowMs);
    syncUserDailyClaimable(user, nowMs);
    saveDb();
  }
  if (!deferSettle) {
    settleAllExpiredWorkstationShifts(nowMs);
    settlePastDailyPools(nowMs);
  }
  return dirty;
}

export async function resolveOptionalFirebaseUid(req, claimedUid) {
  const header = req.headers?.authorization || req.headers?.Authorization || "";
  if (typeof header !== "string" || !header.startsWith("Bearer ")) {
    return { uid: String(claimedUid || ""), idToken: "", verified: false };
  }
  const token = header.slice(7).trim();
  if (!token) return { uid: String(claimedUid || ""), idToken: "", verified: false };
  const verified = await verifyFirebaseIdToken(token);
  if (!verified || !verified.uid) {
    return { uid: String(claimedUid || ""), idToken: "", verified: false };
  }
  return { uid: verified.uid, idToken: token, verified: true };
}

export async function hydrateUserPoolFromFirebase(uid, idToken, { force = false, deferSettle = false } = {}) {
  const authToken = idToken || FIREBASE_DB_SECRET;
  if (!uid || !authToken) return false;
  const lastAt = hydratedUids.get(uid) || 0;
  if (!force && lastAt > 0 && Date.now() - lastAt < HYDRATE_TTL_MS && dbState.workstationUsers?.[uid]) {
    return false;
  }

  try {
    const wsNode = await rtdbRequest("GET", `users/${encodeURIComponent(uid)}/save/workstation`, authToken);
    hydratedUids.set(uid, Date.now());
    if (!wsNode || typeof wsNode !== "object") return false;

    if (wsNode.claimedDailyDates) {
      reconcileClientClaimedDailyDates(uid, wsNode.claimedDailyDates);
    }
    if (wsNode.claimedShiftCycles) {
      reconcileClientClaimedShiftCycles(uid, wsNode.claimedShiftCycles);
    }
    if (wsNode.serverLedger) {
      mergeUserPoolLedgerIntoDb(uid, wsNode.serverLedger, Date.now(), { deferSettle });
    }
    return true;
  } catch (err) {
    console.warn("[pool-sync] hydrate error:", err?.message || err);
    return false;
  }
}

export function buildPublicPoolBoardEnvelope(uid, nowMs = Date.now()) {
  const user = dbState.workstationUsers?.[uid];
  const todayUtc = getUtcDateKey(nowMs);
  const recentDaily = collectRecentDailyEntries(uid, user?.name || "", nowMs, 8);
  const todayPlayer = recentDaily[todayUtc] || null;
  if (!user && Object.keys(recentDaily).length === 0) return null;

  const validName = [todayPlayer?.name, user?.name]
    .map((n) => (typeof n === "string" ? n.trim().slice(0, 32) : ""))
    .find((n) => isValidPlayerName(n));
  if (!validName) return null;

  const payload = {
    v: 1,
    uid: String(uid),
    name: validName,
    cycleId: Number(user?.cycleId) || Math.floor(nowMs / CYCLE_DURATION_MS),
    depositedPP: Math.max(0, Math.floor(Number(user?.depositedPP) || 0)),
    firstDepositedAt: Number(user?.firstDepositedAt) || 0,
    todayDaily: todayPlayer,
    recentDaily,
    updatedAt: nowMs
  };
  const { sig, bootId } = signLedger(uid, payload);
  return { payload, sig, bootId };
}

export async function syncAllPlayersPoolFromFirebase(idToken, { force = false, deferSettle = false } = {}) {
  const authToken = idToken || FIREBASE_DB_SECRET;
  if (!authToken) return false;
  const nowMs = Date.now();
  if (!force && lastPublicBoardSyncMs > 0 && nowMs - lastPublicBoardSyncMs < PUBLIC_BOARD_SYNC_TTL_MS) {
    return false;
  }
  lastPublicBoardSyncMs = nowMs;

  try {
    const [playersNode, boardNode] = await Promise.all([
      rtdbRequest("GET", "world/players", authToken).catch(() => null),
      rtdbRequest("GET", "world/poolBoard", authToken).catch(() => null)
    ]);

    let mergedAny = false;
    if (playersNode && typeof playersNode === "object") {
      for (const [pUid, pObj] of Object.entries(playersNode)) {
        if (!pUid || !pObj || typeof pObj !== "object" || !pObj.pool) continue;
        if (mergeUserPoolLedgerIntoDb(pUid, pObj.pool, nowMs, { deferSettle: true })) {
          mergedAny = true;
        }
      }
    }
    if (boardNode && typeof boardNode === "object") {
      for (const [pUid, entry] of Object.entries(boardNode)) {
        if (!pUid || !entry || typeof entry !== "object") continue;
        if (mergeUserPoolLedgerIntoDb(pUid, entry, nowMs, { deferSettle: true })) {
          mergedAny = true;
        }
      }
    }
    scrubInvalidPoolEntries();
    if (!deferSettle) {
      settleAllExpiredWorkstationShifts(nowMs);
      settlePastDailyPools(nowMs);
    }
    return mergedAny;
  } catch (err) {
    console.warn("[pool-sync] shared board sync error:", err?.message || err);
    return false;
  }
}

export function buildSignedUserPoolLedger(uid, nowMs = Date.now()) {
  const payload = buildUserPoolLedgerPayload(uid, nowMs);
  if (!payload) return null;
  const { sig, bootId } = signLedger(uid, payload);
  return { payload, sig, bootId };
}

export async function persistUserPoolToFirebase(uid, idToken) {
  const authToken = idToken || FIREBASE_DB_SECRET;
  if (!uid || !authToken) return false;
  const nowMs = Date.now();
  const envelope = buildSignedUserPoolLedger(uid, nowMs);
  const publicEnvelope = buildPublicPoolBoardEnvelope(uid, nowMs);
  let ok = false;
  try {
    const tasks = [];
    if (envelope) {
      tasks.push(
        rtdbRequest("PUT", `users/${encodeURIComponent(uid)}/save/workstation/serverLedger`, authToken, envelope)
          .then((res) => { if (res) ok = true; })
          .catch(() => {})
      );
    }
    if (publicEnvelope) {
      tasks.push(
        rtdbRequest("PUT", `world/players/${encodeURIComponent(uid)}/pool`, authToken, publicEnvelope)
          .then((res) => { if (res) ok = true; })
          .catch(() => {})
      );
      tasks.push(
        rtdbRequest("PUT", `world/poolBoard/${encodeURIComponent(uid)}`, authToken, publicEnvelope)
          .catch(() => {})
      );
    }
    await Promise.all(tasks);
    return ok;
  } catch (_) {
    return false;
  }
}
