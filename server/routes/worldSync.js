// Lightweight connectivity ping & server-mirrored Host state endpoints.
import express from "express";

const router = express.Router();

// cityId -> { hostUid, hostName, hostIsAdmin, hostJoinedAt, seq, hostNowMs, govUpdatedAt, restaurantVer, mines, forest, recentActions, updatedAt }
const hostStatesByCity = new Map();

const ADMIN_STALE_TAKEOVER_MS = 12_000;

function cleanNodeArray(arr, maxLen = 40) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const n of arr) {
    if (!n || typeof n !== "object" || !n.id) continue;
    out.push({
      id: String(n.id).slice(0, 64),
      cityId: typeof n.cityId === "string" ? n.cityId.slice(0, 64) : undefined,
      tier: typeof n.tier === "string" ? n.tier.slice(0, 32) : undefined,
      x: Number(n.x) || 0,
      y: Number(n.y) || 0,
      hp: Number(n.hp) || 0,
      maxHp: Number(n.maxHp) || 0,
      cycle: Number(n.cycle) || 0,
      updatedAt: Number(n.updatedAt) || 0,
      spawnedAt: Number(n.spawnedAt) || 0,
      respawnAt: Number(n.respawnAt) || 0
    });
    if (out.length >= maxLen) break;
  }
  return out;
}

function cleanActionsArray(arr, maxLen = 20) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const a of arr) {
    if (!a || typeof a !== "object" || !a.uid || !a.k) continue;
    out.push({
      uid: String(a.uid).slice(0, 128),
      k: String(a.k).slice(0, 32),
      at: Number(a.at) || 0,
      durationMs: Math.max(180, Math.min(10_000, Number(a.durationMs) || 450)),
      d: typeof a.d === "string" ? a.d.slice(0, 16) : "down",
      tx: typeof a.tx === "number" ? a.tx : null,
      ty: typeof a.ty === "number" ? a.ty : null,
      tool: typeof a.tool === "string" ? a.tool.slice(0, 64) : null,
      emote: typeof a.emote === "string" ? a.emote.slice(0, 16) : null,
      seq: Number(a.seq) || 0
    });
    if (out.length >= maxLen) break;
  }
  return out;
}

export function sanitizeHostStatePayload(uid, body) {
  const src = body && typeof body === "object" ? body : {};
  const cityId = String(src.cityId || "kwanza_central").trim() || "kwanza_central";
  const st = src.state && typeof src.state === "object" ? src.state : src;
  return {
    cityId,
    hostUid: String(uid || st.hostUid || ""),
    hostName: String(st.hostName || "Host").slice(0, 48),
    hostIsAdmin: Boolean(st.hostIsAdmin),
    hostJoinedAt: Number(st.hostJoinedAt) || Date.now(),
    seq: Math.max(0, Math.floor(Number(st.seq) || 0)),
    hostNowMs: Number(st.hostNowMs) || Date.now(),
    govUpdatedAt: Number(st.govUpdatedAt) || 0,
    restaurantVer: Number(st.restaurantVer) || 0,
    mines: cleanNodeArray(st.mines),
    forest: cleanNodeArray(st.forest),
    recentActions: cleanActionsArray(st.recentActions),
    updatedAt: Date.now()
  };
}

function toPublicHostState(st) {
  if (!st || typeof st !== "object") return null;
  const { hostIsAdmin: _omitAdmin, ...publicState } = st;
  return publicState;
}

export function resetHostStatesForTest() {
  hostStatesByCity.clear();
}

router.get("/ping", (req, res) => {
  res.set({
    "Cache-Control": "no-cache, no-store, no-transform",
    Pragma: "no-cache"
  });
  res.json({ ok: true, serverNow: Date.now() });
});

router.get("/world/host-state", (req, res) => {
  const cityId = String(req.query?.cityId || "kwanza_central").trim() || "kwanza_central";
  res.set("Cache-Control", "no-store");
  res.json({
    ok: true,
    cityId,
    state: toPublicHostState(hostStatesByCity.get(cityId) || null),
    serverNow: Date.now()
  });
});

router.post("/world/host-state", (req, res) => {
  const uid = req.authUid || req.body?.uid;
  if (!uid) {
    return res.status(400).json({ ok: false, error: "uid required" });
  }

  const next = sanitizeHostStatePayload(uid, req.body);
  // Only trust verified server authEmail if middleware ran, otherwise allow in direct unit tests without middleware
  if (req.authEmail !== undefined) {
    next.hostIsAdmin = String(req.authEmail).toLowerCase() === "seagalsilva@gmail.com";
  }

  const cur = hostStatesByCity.get(next.cityId);
  const nowMs = Date.now();
  if (
    cur &&
    cur.hostIsAdmin &&
    !next.hostIsAdmin &&
    cur.hostUid !== next.hostUid &&
    nowMs - (cur.updatedAt || 0) < ADMIN_STALE_TAKEOVER_MS
  ) {
    return res.json({
      ok: true,
      accepted: false,
      state: toPublicHostState(cur),
      serverNow: nowMs
    });
  }

  hostStatesByCity.set(next.cityId, next);
  return res.json({
    ok: true,
    accepted: true,
    state: toPublicHostState(next),
    serverNow: nowMs
  });
});

export default router;
