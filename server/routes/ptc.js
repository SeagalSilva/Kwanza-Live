import { Router } from "express";
import crypto from "crypto";
import { dbState, saveDb } from "../db.js";
import { extractBearerToken } from "../services/firebaseGovSync.js";
import { recordRewardEventWithSync, undoRewardEventWithSync } from "../services/rewards.js";

const router = Router();

const DEFAULT_PLACEMENT = "task-buwW3kiVwzkt";
const USD_TO_BRONZE_RATE = 10000; // Fallback when AdsLab virtual currency isn't enabled ($0.0010 -> 10 bronze)
const MIN_BRONZE_PER_TASK = 5;
const MIN_DURATION_SEC = 5;
const MAX_DURATION_SEC = 300;
const SESSION_TTL_MS = 20 * 60 * 1000;
const CACHE_TTL_MS = 60 * 60 * 1000;
const POSTBACK_TTL_MS = 24 * 60 * 60 * 1000;
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString("hex");

function getSigningKey() {
  const secret = (process.env.PTC_TOKEN_SECRET || process.env.ADSLAB_TASKS_API_KEY || "").trim();
  return secret || EPHEMERAL_FALLBACK_KEY;
}

function signPayload(obj) {
  const data = Buffer.from(JSON.stringify(obj), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningKey()).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifySignedPayload(token, maxAgeMs) {
  if (typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = crypto.createHmac("sha256", getSigningKey()).update(data).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    if (maxAgeMs && (!parsed.iat || Date.now() - Number(parsed.iat) > maxAgeMs)) {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

function ensurePtcState() {
  if (!dbState.ptcState || typeof dbState.ptcState !== "object") {
    dbState.ptcState = {
      users: {},
      sessions: {},
      pendingClaims: {},
      taskCache: {},
      claimedJtis: {},
      verifiedJtis: {},
      postbackCompletions: {},
      processedPostbackTxs: {}
    };
  }
  if (!dbState.ptcState.users || typeof dbState.ptcState.users !== "object") dbState.ptcState.users = {};
  if (!dbState.ptcState.sessions || typeof dbState.ptcState.sessions !== "object") dbState.ptcState.sessions = {};
  if (!dbState.ptcState.pendingClaims || typeof dbState.ptcState.pendingClaims !== "object") dbState.ptcState.pendingClaims = {};
  if (!dbState.ptcState.taskCache || typeof dbState.ptcState.taskCache !== "object") dbState.ptcState.taskCache = {};
  if (!dbState.ptcState.claimedJtis || typeof dbState.ptcState.claimedJtis !== "object") dbState.ptcState.claimedJtis = {};
  if (!dbState.ptcState.verifiedJtis || typeof dbState.ptcState.verifiedJtis !== "object") dbState.ptcState.verifiedJtis = {};
  if (!dbState.ptcState.postbackCompletions || typeof dbState.ptcState.postbackCompletions !== "object") dbState.ptcState.postbackCompletions = {};
  if (!dbState.ptcState.processedPostbackTxs || typeof dbState.ptcState.processedPostbackTxs !== "object") dbState.ptcState.processedPostbackTxs = {};
  return dbState.ptcState;
}

function getUtcDateStr(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function ensureUserRecord(uid, now = Date.now()) {
  const ptc = ensurePtcState();
  const key = String(uid);
  const today = getUtcDateStr(now);
  let u = ptc.users[key];
  if (!u || typeof u !== "object") {
    u = {
      utcDate: today,
      dailyCounts: {},
      lastCompletedAt: {},
      history: [],
      totalCompleted: 0,
      totalBronzeEarned: 0
    };
    ptc.users[key] = u;
  }
  if (u.utcDate !== today) {
    u.utcDate = today;
    u.dailyCounts = {};
  }
  if (!u.dailyCounts || typeof u.dailyCounts !== "object") u.dailyCounts = {};
  if (!u.lastCompletedAt || typeof u.lastCompletedAt !== "object") u.lastCompletedAt = {};
  if (!Array.isArray(u.history)) u.history = [];
  return u;
}

function upsertUserHistory(userRec, entry) {
  if (!Array.isArray(userRec.history)) userRec.history = [];
  const idx = userRec.history.findIndex((h) => h && h.id === entry.id);
  if (idx >= 0) {
    userRec.history[idx] = { ...userRec.history[idx], ...entry };
  } else {
    userRec.history.unshift(entry);
    if (userRec.history.length > 40) userRec.history.length = 40;
  }
}

function safeHttpUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch (_) {}
  return "";
}

function extractClientIp(req) {
  const raw =
    req.headers["cf-connecting-ip"] ||
    req.headers["x-real-ip"] ||
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "127.0.0.1";
  const first = String(raw).split(",")[0].trim().replace(/^::ffff:/, "");
  return /^[a-fA-F0-9:.]+$/.test(first) ? first : "127.0.0.1";
}

function extractCountry(req) {
  const raw = req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || "US";
  const clean = String(raw).trim().toUpperCase();
  return /^[A-Z]{2}$/.test(clean) ? clean : "US";
}

function pruneExpiredPtcEntries(now = Date.now()) {
  const ptc = ensurePtcState();
  for (const [token, sess] of Object.entries(ptc.sessions)) {
    if (!sess || now - (sess.startedAt || 0) > SESSION_TTL_MS) {
      delete ptc.sessions[token];
    }
  }
  for (const [k, item] of Object.entries(ptc.taskCache)) {
    if (!item || now - (item.cachedAt || 0) > CACHE_TTL_MS) {
      delete ptc.taskCache[k];
    }
  }
  for (const [jti, ts] of Object.entries(ptc.claimedJtis)) {
    if (!ts || now - Number(ts) > SESSION_TTL_MS) {
      delete ptc.claimedJtis[jti];
    }
  }
  for (const [jti, ts] of Object.entries(ptc.verifiedJtis)) {
    if (!ts || now - Number(ts) > SESSION_TTL_MS) {
      delete ptc.verifiedJtis[jti];
    }
  }
  for (const [k, list] of Object.entries(ptc.postbackCompletions)) {
    if (!Array.isArray(list)) {
      delete ptc.postbackCompletions[k];
      continue;
    }
    const kept = list.filter((item) => item && now - (Number(item.at) || 0) <= POSTBACK_TTL_MS);
    if (kept.length === 0) delete ptc.postbackCompletions[k];
    else ptc.postbackCompletions[k] = kept;
  }
  for (const [tx, ts] of Object.entries(ptc.processedPostbackTxs)) {
    if (!ts || now - Number(ts) > POSTBACK_TTL_MS) {
      delete ptc.processedPostbackTxs[tx];
    }
  }
}

function extractTaskCounters(raw) {
  const rawVisitsLeft = raw?.visitsLeft ?? raw?.remainingVisits ?? raw?.visits_left ?? raw?.remaining;
  const rawUserVisits = raw?.userVisits ?? raw?.visitsDone ?? raw?.user_visits ?? raw?.completedToday;
  const visitsLeft = Number.isFinite(Number(rawVisitsLeft)) && rawVisitsLeft !== null && rawVisitsLeft !== ""
    ? Math.max(0, Math.floor(Number(rawVisitsLeft)))
    : null;
  const userVisits = Number.isFinite(Number(rawUserVisits)) && rawUserVisits !== null && rawUserVisits !== ""
    ? Math.max(0, Math.floor(Number(rawUserVisits)))
    : null;
  const statusStr = String(raw?.status || "").trim().toLowerCase();
  const completedFlag = Boolean(
    raw?.completed === true ||
    raw?.isCompleted === true ||
    raw?.done === true ||
    statusStr === "completed" ||
    statusStr === "done"
  );
  const cooldownRemaining = Number(raw?.cooldownRemaining ?? raw?.cooldown_remaining ?? 0) || 0;
  return { visitsLeft, userVisits, completedFlag, cooldownRemaining };
}

function normalizeTask(raw, uid, userRec, context = {}, now = Date.now()) {
  const rawId = raw?.id ?? raw?._id;
  if (!rawId) return null;
  const id = String(rawId).slice(0, 128);
  const url = safeHttpUrl(raw?.url);
  if (!url) return null;

  const icon = safeHttpUrl(raw?.icon || raw?.image || "");
  const duration = Math.max(MIN_DURATION_SEC, Math.min(MAX_DURATION_SEC, Math.round(Number(raw?.duration) || 10)));
  const rawReward = Math.max(0, Number(raw?.reward) || 0);
  const rewardUsd = Math.max(0, Number(raw?.reward_usd) || 0);
  const vsingular = String(raw?.vsingular || "$").trim();
  const vplural = String(raw?.vplural || "$").trim();
  const hasVirtualCurrency =
    (vsingular && vsingular !== "$") ||
    (vplural && vplural !== "$") ||
    (rawReward > 0 && rewardUsd > 0 && Math.abs(rawReward - rewardUsd) > 1e-6);

  const bronzeReward = hasVirtualCurrency
    ? Math.max(1, Math.round(rawReward))
    : Math.max(MIN_BRONZE_PER_TASK, Math.round((rewardUsd || rawReward) * USD_TO_BRONZE_RATE));

  const visitsPerUser = Math.max(0, Math.floor(Number(raw?.visitsPerUser) || 0));
  const cooldownMinutes = Math.max(0, Number(raw?.cooldownMinutes) || 0);
  const counters = extractTaskCounters(raw);

  const completedToday = Math.max(0, Math.floor(Number(userRec.dailyCounts[id]) || 0));
  const lastAt = Number(userRec.lastCompletedAt[id]) || 0;
  const cooldownMs = cooldownMinutes * 60 * 1000;
  const cooldownRemainingMs = cooldownMs > 0 && lastAt > 0 ? Math.max(0, cooldownMs - (now - lastAt)) : 0;
  const dailyLimitReached = visitsPerUser > 0 && completedToday >= visitsPerUser;
  const canStart = !dailyLimitReached && cooldownRemainingMs <= 0;
  const title = String(raw?.title || raw?.name || "PTC Task").slice(0, 120);

  // Stateless HMAC-signed token so /start works across Vercel serverless instances
  const taskToken = signPayload({
    uid: String(uid),
    id,
    title,
    url,
    duration,
    bronzeReward,
    visitsPerUser,
    cooldownMinutes,
    initialVisitsLeft: counters.visitsLeft,
    initialUserVisits: counters.userVisits,
    country: context.country || "US",
    userIp: context.userIp || "127.0.0.1",
    iat: now
  });

  return {
    id,
    taskToken,
    type: String(raw?.type || "PTC").slice(0, 24),
    title,
    description: String(raw?.description || "").slice(0, 300),
    url,
    icon,
    duration,
    rawReward,
    rewardUsd,
    vsingular: vsingular.slice(0, 32),
    usingAdsLabVirtualCurrency: hasVirtualCurrency,
    bronzeReward,
    visitsPerUser,
    cooldownMinutes,
    initialVisitsLeft: counters.visitsLeft,
    initialUserVisits: counters.userVisits,
    country: context.country || "US",
    userIp: context.userIp || "127.0.0.1",
    completedToday,
    cooldownRemainingMs,
    dailyLimitReached,
    canStart
  };
}

async function fetchAdsLabPtcTasks({ uid, country, userIp, userAgent }) {
  const placement = (process.env.ADSLAB_TASKS_PLACEMENT || DEFAULT_PLACEMENT).trim();
  const apiKey = (process.env.ADSLAB_TASKS_API_KEY || "").trim();

  if (!apiKey) {
    return {
      ok: false,
      status: 503,
      errorCode: "ADSLAB_NOT_CONFIGURED",
      error: "ADSLAB_TASKS_API_KEY is not configured on the server"
    };
  }

  const apiUrl =
    `https://adslab.me/api/tasks-share/${encodeURIComponent(placement)}/${encodeURIComponent(apiKey)}/${encodeURIComponent(country)}/${encodeURIComponent(uid)}/${encodeURIComponent(userIp)}/ptc`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(apiUrl, {
      method: "GET",
      headers: {
        "User-Agent": String(userAgent || "KwanzaLive/1.0").slice(0, 300),
        "Accept": "application/json"
      },
      signal: controller.signal
    });
    clearTimeout(timer);

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const upstreamMsg = payload?.error || payload?.message || `AdsLab HTTP ${response.status}`;
      console.warn("[ptc/tasks] upstream non-OK:", response.status, upstreamMsg);
      return {
        ok: false,
        status: 502,
        errorCode: "UPSTREAM_ERROR",
        error: String(upstreamMsg).slice(0, 180)
      };
    }

    if (!payload || !payload.success || !Array.isArray(payload.tasks)) {
      const upstreamMsg = payload?.error || payload?.message || "Invalid AdsLab response";
      console.warn("[ptc/tasks] upstream invalid payload:", upstreamMsg);
      return {
        ok: false,
        status: 502,
        errorCode: "UPSTREAM_INVALID",
        error: String(upstreamMsg).slice(0, 180)
      };
    }

    return { ok: true, rawTasks: payload.tasks };
  } catch (err) {
    clearTimeout(timer);
    console.error("[ptc/tasks]", err?.message || err);
    return {
      ok: false,
      status: 502,
      errorCode: "FETCH_FAILED",
      error: "Failed to fetch PTC tasks"
    };
  }
}

function buildVerifiedToken(sess, jti, verifiedAt) {
  return signPayload({
    type: "ptc_verified",
    jti,
    uid: String(sess.uid),
    taskId: String(sess.taskId),
    title: sess.title || "PTC Task",
    bronzeReward: Number(sess.bronzeReward) || MIN_BRONZE_PER_TASK,
    durationSec: Number(sess.durationSec) || MIN_DURATION_SEC,
    startedAt: Number(sess.startedAt) || verifiedAt,
    verifiedAt,
    iat: verifiedAt
  });
}

function resolveSessionFromRequest(uid, token) {
  const ptc = ensurePtcState();
  let sess = verifySignedPayload(token, SESSION_TTL_MS);
  let jti = sess?.jti || token;
  if (sess && sess.uid !== uid) {
    sess = null;
  }
  if (!sess && ptc.sessions[token] && ptc.sessions[token].uid === uid && !ptc.sessions[token].claimed) {
    sess = ptc.sessions[token];
    jti = token;
  }
  return { sess, jti };
}

async function verifySessionWithAdsLab(sess, jti, req) {
  const now = Date.now();
  const ptc = ensurePtcState();

  if (ptc.verifiedJtis[jti]) {
    const verifiedAt = Number(ptc.verifiedJtis[jti]) || now;
    return { verified: true, source: "cached_verify", verifiedAt };
  }

  // 1. Check S2S AdsLab postback completions recorded after session started
  const pbKey = `${sess.uid}:${sess.taskId}`;
  const pbList = Array.isArray(ptc.postbackCompletions[pbKey]) ? ptc.postbackCompletions[pbKey] : [];
  const startedAt = Number(sess.startedAt) || 0;
  const matchingPb = pbList.find(
    (entry) => entry && !entry.consumedByJti && Number(entry.at) >= startedAt - 5000
  );
  if (matchingPb) {
    matchingPb.consumedByJti = jti;
    matchingPb.consumedAt = now;
    ptc.verifiedJtis[jti] = now;
    saveDb();
    return { verified: true, source: "adslab_postback", verifiedAt: now };
  }

  // 2. Query AdsLab tasks-share API live for this exact user/country/IP
  const country = sess.country || extractCountry(req);
  const userIp = sess.userIp || extractClientIp(req);
  const adslabRes = await fetchAdsLabPtcTasks({
    uid: sess.uid,
    country,
    userIp,
    userAgent: req.headers["user-agent"]
  });

  if (!adslabRes.ok) {
    return {
      verified: false,
      upstreamError: true,
      status: adslabRes.status || 502,
      errorCode: adslabRes.errorCode || "ADSLAB_VERIFY_UNAVAILABLE",
      error: adslabRes.error || "Could not verify task with AdsLab"
    };
  }

  const found = adslabRes.rawTasks.find((raw) => {
    const rid = raw?.id ?? raw?._id;
    return rid !== undefined && String(rid) === String(sess.taskId);
  });

  if (!found) {
    // Task was available for (uid, userIp, country) on start and is now consumed/completed on AdsLab
    ptc.verifiedJtis[jti] = now;
    saveDb();
    return { verified: true, source: "adslab_tasks_share_consumed", verifiedAt: now };
  }

  const counters = extractTaskCounters(found);
  const initLeft = sess.initialVisitsLeft !== undefined && sess.initialVisitsLeft !== null
    ? Number(sess.initialVisitsLeft)
    : null;
  const initUserVisits = sess.initialUserVisits !== undefined && sess.initialUserVisits !== null
    ? Number(sess.initialUserVisits)
    : null;

  const progressDetected =
    counters.completedFlag ||
    counters.cooldownRemaining > 0 ||
    (initLeft !== null && counters.visitsLeft !== null && counters.visitsLeft < initLeft) ||
    (initUserVisits !== null && counters.userVisits !== null && counters.userVisits > initUserVisits);

  if (progressDetected) {
    ptc.verifiedJtis[jti] = now;
    saveDb();
    return { verified: true, source: "adslab_tasks_share_progress", verifiedAt: now };
  }

  return {
    verified: false,
    upstreamError: false,
    errorCode: "NOT_COMPLETED_ON_ADSLAB",
    error: "Task has not been completed on AdsLab yet"
  };
}

router.get("/tasks", async (req, res) => {
  const uid = String(req.query.uid || "").trim();
  if (!uid) return res.status(400).json({ error: "UID is required" });

  const country = extractCountry(req);
  const userIp = extractClientIp(req);
  const userAgent = String(req.headers["user-agent"] || "KwanzaLive/1.0").slice(0, 300);

  const adslabRes = await fetchAdsLabPtcTasks({ uid, country, userIp, userAgent });
  if (!adslabRes.ok) {
    return res.status(adslabRes.status || 502).json({
      success: false,
      errorCode: adslabRes.errorCode || "FETCH_FAILED",
      error: adslabRes.error || "Failed to fetch PTC tasks"
    });
  }

  const now = Date.now();
  const ptc = ensurePtcState();
  const userRec = ensureUserRecord(uid, now);
  pruneExpiredPtcEntries(now);

  const tasks = [];
  for (const rawTask of adslabRes.rawTasks) {
    const normalized = normalizeTask(rawTask, uid, userRec, { country, userIp }, now);
    if (!normalized) continue;
    ptc.taskCache[`${uid}:${normalized.id}`] = {
      ...normalized,
      cachedAt: now
    };
    tasks.push(normalized);
  }

  let activeSession = null;
  for (const [token, sess] of Object.entries(ptc.sessions)) {
    if (sess && sess.uid === uid && !sess.claimed && !ptc.claimedJtis[token]) {
      const elapsedSec = Math.floor((now - sess.startedAt) / 1000);
      const isVerified = !!ptc.verifiedJtis[token];
      const verifiedAt = Number(ptc.verifiedJtis[token]) || 0;
      activeSession = {
        sessionToken: token,
        taskId: sess.taskId,
        title: sess.title,
        url: sess.url,
        durationSec: sess.durationSec,
        elapsedSec,
        remainingSec: Math.max(0, sess.durationSec - elapsedSec),
        bronzeReward: sess.bronzeReward,
        verified: isVerified,
        verifiedAt,
        verifiedToken: isVerified ? buildVerifiedToken(sess, token, verifiedAt) : ""
      };
      break;
    }
  }

  saveDb();
  res.json({
    success: true,
    tasks,
    activeSession,
    history: userRec.history.slice(0, 40),
    stats: {
      totalCompleted: userRec.totalCompleted || 0,
      totalBronzeEarned: userRec.totalBronzeEarned || 0
    }
  });
});

router.post("/start", (req, res) => {
  const { uid, taskId, taskToken } = req.body || {};
  const cleanUid = String(uid || "").trim();
  const cleanTaskId = String(taskId || "").trim();
  if (!cleanUid || !cleanTaskId) {
    return res.status(400).json({ allowed: false, error: "UID and taskId are required" });
  }

  const now = Date.now();
  const ptc = ensurePtcState();
  const userRec = ensureUserRecord(cleanUid, now);
  pruneExpiredPtcEntries(now);

  let taskMeta = ptc.taskCache[`${cleanUid}:${cleanTaskId}`];
  if (!taskMeta && taskToken) {
    const verified = verifySignedPayload(taskToken, CACHE_TTL_MS);
    if (verified && verified.uid === cleanUid && verified.id === cleanTaskId) {
      taskMeta = verified;
    }
  }

  if (!taskMeta) {
    return res.status(404).json({ allowed: false, errorCode: "TASK_EXPIRED", error: "Task cache expired, please refresh" });
  }

  const completedToday = Math.max(0, Math.floor(Number(userRec.dailyCounts[cleanTaskId]) || 0));
  if (taskMeta.visitsPerUser > 0 && completedToday >= taskMeta.visitsPerUser) {
    return res.status(400).json({ allowed: false, errorCode: "DAILY_LIMIT", error: "Daily visit limit reached for this task" });
  }

  const lastAt = Number(userRec.lastCompletedAt[cleanTaskId]) || 0;
  const cooldownMs = (Number(taskMeta.cooldownMinutes) || 0) * 60 * 1000;
  if (cooldownMs > 0 && lastAt > 0 && now - lastAt < cooldownMs) {
    return res.status(400).json({
      allowed: false,
      errorCode: "COOLDOWN",
      cooldownRemainingMs: cooldownMs - (now - lastAt)
    });
  }

  // Clear any older abandoned session for this user on this instance
  for (const [tok, sess] of Object.entries(ptc.sessions)) {
    if (sess && sess.uid === cleanUid) {
      delete ptc.sessions[tok];
    }
  }

  const country = taskMeta.country || extractCountry(req);
  const userIp = taskMeta.userIp || extractClientIp(req);
  const initialVisitsLeft = taskMeta.initialVisitsLeft ?? null;
  const initialUserVisits = taskMeta.initialUserVisits ?? null;

  const jti = crypto.randomUUID();
  const sessionToken = signPayload({
    jti,
    uid: cleanUid,
    taskId: cleanTaskId,
    title: taskMeta.title,
    url: taskMeta.url,
    durationSec: taskMeta.duration,
    bronzeReward: taskMeta.bronzeReward,
    initialVisitsLeft,
    initialUserVisits,
    country,
    userIp,
    startedAt: now,
    iat: now
  });

  ptc.sessions[jti] = {
    uid: cleanUid,
    taskId: cleanTaskId,
    title: taskMeta.title,
    url: taskMeta.url,
    durationSec: taskMeta.duration,
    bronzeReward: taskMeta.bronzeReward,
    initialVisitsLeft,
    initialUserVisits,
    country,
    userIp,
    startedAt: now,
    claimed: false
  };

  upsertUserHistory(userRec, {
    id: jti,
    taskId: cleanTaskId,
    title: taskMeta.title,
    bronzeReward: taskMeta.bronzeReward,
    durationSec: taskMeta.duration,
    startedAt: now,
    claimedAt: 0,
    verified: false,
    verifiedAt: 0,
    verifiedToken: "",
    status: "pending",
    sessionToken
  });

  saveDb();

  res.json({
    allowed: true,
    sessionId: jti,
    sessionToken,
    taskId: cleanTaskId,
    title: taskMeta.title,
    url: taskMeta.url,
    durationSec: taskMeta.duration,
    bronzeReward: taskMeta.bronzeReward,
    startedAt: now
  });
});

router.post("/verify", async (req, res) => {
  const { uid, sessionToken } = req.body || {};
  const cleanUid = String(uid || "").trim();
  const token = String(sessionToken || "").trim();
  if (!cleanUid || !token) {
    return res.status(400).json({ verified: false, error: "UID and sessionToken required" });
  }

  const now = Date.now();
  const ptc = ensurePtcState();
  pruneExpiredPtcEntries(now);

  const { sess, jti } = resolveSessionFromRequest(cleanUid, token);
  if (!sess || ptc.claimedJtis[jti]) {
    return res.status(400).json({ verified: false, errorCode: "SESSION_INVALID", error: "Task session not found or already claimed" });
  }

  const elapsedMs = now - Number(sess.startedAt || 0);
  const requiredMs = Number(sess.durationSec || MIN_DURATION_SEC) * 1000;
  if (elapsedMs < requiredMs) {
    return res.json({
      verified: false,
      errorCode: "TOO_EARLY",
      elapsedSec: Math.floor(elapsedMs / 1000),
      requiredSec: sess.durationSec,
      remainingSec: Math.ceil((requiredMs - elapsedMs) / 1000)
    });
  }

  const ver = await verifySessionWithAdsLab(sess, jti, req);
  if (!ver.verified) {
    return res.status(ver.upstreamError ? ver.status || 502 : 200).json({
      verified: false,
      errorCode: ver.errorCode || "NOT_COMPLETED_ON_ADSLAB",
      error: ver.error || "Task not completed on AdsLab yet"
    });
  }

  const verifiedAt = Number(ver.verifiedAt) || now;
  const verifiedToken = buildVerifiedToken(sess, jti, verifiedAt);
  const userRec = ensureUserRecord(cleanUid, now);
  upsertUserHistory(userRec, {
    id: jti,
    taskId: sess.taskId,
    title: sess.title || "PTC Task",
    bronzeReward: sess.bronzeReward,
    durationSec: sess.durationSec || MIN_DURATION_SEC,
    startedAt: Number(sess.startedAt) || now,
    claimedAt: 0,
    verified: true,
    verifiedAt,
    verifiedToken,
    status: "pending",
    sessionToken: token
  });
  saveDb();

  res.json({
    verified: true,
    sessionId: jti,
    taskId: sess.taskId,
    bronzeReward: sess.bronzeReward,
    verifiedAt,
    verifiedToken,
    source: ver.source
  });
});

router.post("/claim", async (req, res) => {
  const { uid, sessionToken, verifiedToken } = req.body || {};
  const cleanUid = String(uid || "").trim();
  const token = String(sessionToken || "").trim();
  if (!cleanUid || !token) {
    return res.status(400).json({ allowed: false, error: "UID and sessionToken required" });
  }

  const now = Date.now();
  const ptc = ensurePtcState();
  pruneExpiredPtcEntries(now);

  const { sess, jti } = resolveSessionFromRequest(cleanUid, token);
  if (!sess || ptc.claimedJtis[jti]) {
    return res.status(400).json({ allowed: false, errorCode: "SESSION_INVALID", error: "Task session not found or already claimed" });
  }

  const elapsedMs = now - Number(sess.startedAt || 0);
  const requiredMs = Number(sess.durationSec || MIN_DURATION_SEC) * 1000;
  if (elapsedMs < requiredMs) {
    return res.json({
      allowed: false,
      errorCode: "TOO_EARLY",
      elapsedSec: Math.floor(elapsedMs / 1000),
      requiredSec: sess.durationSec,
      remainingSec: Math.ceil((requiredMs - elapsedMs) / 1000)
    });
  }

  // Require server-signed AdsLab verification token OR live AdsLab completion check
  let isVerified = false;
  if (verifiedToken) {
    const parsedVerified = verifySignedPayload(String(verifiedToken).trim(), SESSION_TTL_MS);
    if (
      parsedVerified &&
      parsedVerified.type === "ptc_verified" &&
      parsedVerified.uid === cleanUid &&
      parsedVerified.jti === jti &&
      parsedVerified.taskId === sess.taskId
    ) {
      isVerified = true;
    }
  }

  if (!isVerified) {
    const ver = await verifySessionWithAdsLab(sess, jti, req);
    if (!ver.verified) {
      return res.status(ver.upstreamError ? ver.status || 502 : 403).json({
        allowed: false,
        errorCode: ver.errorCode || "NOT_COMPLETED_ON_ADSLAB",
        error: ver.error || "Task has not been completed on AdsLab yet"
      });
    }
    isVerified = true;
  }

  ptc.claimedJtis[jti] = now;
  delete ptc.verifiedJtis[jti];
  delete ptc.sessions[jti];

  const userRec = ensureUserRecord(cleanUid, now);
  userRec.dailyCounts[sess.taskId] = (userRec.dailyCounts[sess.taskId] || 0) + 1;
  userRec.lastCompletedAt[sess.taskId] = now;
  userRec.totalCompleted = (userRec.totalCompleted || 0) + 1;
  userRec.totalBronzeEarned = (userRec.totalBronzeEarned || 0) + sess.bronzeReward;

  upsertUserHistory(userRec, {
    id: jti,
    taskId: sess.taskId,
    title: sess.title || "PTC Task",
    bronzeReward: sess.bronzeReward,
    durationSec: sess.durationSec || MIN_DURATION_SEC,
    startedAt: Number(sess.startedAt) || now,
    claimedAt: now,
    verified: true,
    verifiedToken: "",
    status: "withdrawn"
  });

  const claimId = crypto.randomUUID();
  ptc.pendingClaims[claimId] = {
    uid: cleanUid,
    taskId: sess.taskId,
    bronzeReward: sess.bronzeReward,
    jti,
    at: now
  };
  const idToken = extractBearerToken(req);
  const rewardUpdate = await recordRewardEventWithSync(cleanUid, "ptc", { eventId: `ptc:${jti}` }, now, { idToken });
  saveDb();

  res.json({
    allowed: true,
    sessionId: jti,
    claimId,
    taskId: sess.taskId,
    bronzeReward: sess.bronzeReward,
    claimedAt: now,
    rewardPtsAdded: rewardUpdate?.ptsAdded || 0,
    rewardSnapshot: rewardUpdate?.snapshot || null,
    stats: {
      totalCompleted: userRec.totalCompleted,
      totalBronzeEarned: userRec.totalBronzeEarned
    }
  });
});

function handlePostback(req, res) {
  const params = { ...(req.query || {}), ...(req.body && typeof req.body === "object" ? req.body : {}) };
  const expectedSecret = (process.env.ADSLAB_POSTBACK_SECRET || "").trim();
  if (expectedSecret) {
    const provided = String(params.secret || params.token || params.key || params.sig || "").trim();
    const a = Buffer.from(provided);
    const b = Buffer.from(expectedSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ success: false, error: "Invalid postback secret" });
    }
  }

  const uid = String(params.uid || params.user_id || params.userid || params.sub_id || params.subid || "").trim();
  const taskId = String(params.taskId || params.task_id || params.offer_id || params.campaign_id || params.ad_id || "").trim();
  const status = String(params.status || "completed").trim().toLowerCase();
  const txId = String(params.txId || params.tx_id || params.trans_id || params.transaction_id || params.click_id || "").trim();

  if (!uid || !taskId) {
    return res.status(400).json({ success: false, error: "uid and taskId are required" });
  }
  if (["rejected", "reversed", "chargeback", "failed", "cancelled", "0", "false"].includes(status)) {
    return res.json({ success: true, ignored: true, status });
  }

  const now = Date.now();
  const ptc = ensurePtcState();
  pruneExpiredPtcEntries(now);

  if (txId && ptc.processedPostbackTxs[txId]) {
    return res.json({ success: true, duplicate: true });
  }
  if (txId) ptc.processedPostbackTxs[txId] = now;

  const key = `${uid}:${taskId}`;
  if (!Array.isArray(ptc.postbackCompletions[key])) ptc.postbackCompletions[key] = [];
  ptc.postbackCompletions[key].push({
    at: now,
    txId,
    reward: Number(params.reward || params.amount || 0) || 0,
    consumedByJti: ""
  });
  if (ptc.postbackCompletions[key].length > 20) {
    ptc.postbackCompletions[key] = ptc.postbackCompletions[key].slice(-20);
  }

  saveDb();
  res.json({ success: true });
}

router.get("/postback", handlePostback);
router.post("/postback", handlePostback);
router.get("/callback", handlePostback);
router.post("/callback", handlePostback);

router.post("/claim-confirm", (req, res) => {
  const { uid, claimId } = req.body || {};
  const ptc = ensurePtcState();
  const pending = claimId && ptc.pendingClaims[String(claimId)];
  if (pending && pending.uid === String(uid)) {
    delete ptc.pendingClaims[String(claimId)];
    saveDb();
  }
  res.json({ success: true });
});

router.post("/claim-rollback", async (req, res) => {
  const { uid, claimId } = req.body || {};
  const ptc = ensurePtcState();
  const pending = claimId && ptc.pendingClaims[String(claimId)];
  if (pending && pending.uid === String(uid)) {
    const userRec = ensureUserRecord(pending.uid);
    userRec.dailyCounts[pending.taskId] = Math.max(0, (userRec.dailyCounts[pending.taskId] || 1) - 1);
    userRec.totalCompleted = Math.max(0, (userRec.totalCompleted || 1) - 1);
    userRec.totalBronzeEarned = Math.max(0, (userRec.totalBronzeEarned || pending.bronzeReward) - pending.bronzeReward);
    if (pending.jti) {
      delete ptc.claimedJtis[pending.jti];
      const idToken = extractBearerToken(req);
      await undoRewardEventWithSync(pending.uid, `ptc:${pending.jti}`, Date.now(), { idToken });
      const entry = userRec.history.find((h) => h && h.id === pending.jti);
      if (entry) {
        entry.status = "pending";
        entry.claimedAt = 0;
      }
    }
    delete ptc.pendingClaims[String(claimId)];
    saveDb();
  }
  res.json({ success: true });
});

export default router;
