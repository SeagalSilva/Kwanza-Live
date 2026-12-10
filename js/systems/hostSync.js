// Authoritative Host Election & Real-Time Synchronization.
// Rules:
// 1. Whenever the Admin account (seagalsilva@gmail.com) is online & healthy, Admin is ALWAYS Host.
// 2. If Admin is offline/absent, all clients deterministically elect the earliest-joined online player.
// 3. The Host broadcasts authoritative clock, recent player actions, gather snapshots, and version markers
//    so every connected player sees identical actions and world state.
import { S, now } from "../state.js";
import { emit } from "../bus.js";
import { ACTION_DURATIONS, triggerPlayerAction } from "../world/actionFx.js";

export const ADMIN_EMAIL = "seagalsilva@gmail.com";
const STALE_PLAYER_MS = 60_000;
const CLOCK_DELTA_MAX_MS = 5_000;
const ACTION_TTL_MS = 6_000;
const MAX_RECENT_ACTIONS = 16;

let sessionJoinedAt = 0;
let currentHost = null;
let hostSyncSeq = 0;
let hostClockDeltaMs = 0;

let syncLoopTimer = null;
let serverBackupTimer = null;
let lastBroadcastAt = 0;
let lastBroadcastDigest = "";
let lastGatherDigest = "";
let lastGatherFullSentAt = 0;
let lastKnownPlayersCount = 0;
let lastIngestedHostSyncAt = 0;
let lastGovPullAt = 0;
let lastRestPullAt = 0;
let lastServerFetchAt = 0;
let serverAuthoritativeHostUid = null;
let serverAuthoritativeHostAt = 0;
let running = false;

const recentHostActions = new Map(); // uid -> actionObj
const appliedRemoteActionKeys = new Map(); // key -> seenAtMs

let hooks = {
  publishHostSync: null,
  getGatherSnapshot: null,
  applyGatherNode: null,
  getGovUpdatedAt: null,
  getRestaurantVer: null,
  getRestaurantSummary: null,
  onGovAhead: null,
  onRestaurantAhead: null,
  onRestaurantSummary: null,
  getAdminBroadcast: null,
  onAdminBroadcast: null,
  fetchImpl: null
};

export function isLocalAdminAccount() {
  return S.user?.email?.toLowerCase() === ADMIN_EMAIL;
}

export function getSessionJoinedAt() {
  if (!sessionJoinedAt) sessionJoinedAt = Date.now();
  return sessionJoinedAt;
}

export function resetSessionJoinedAt(ts = 0) {
  sessionJoinedAt = Number(ts) || 0;
}

export function getCurrentHost() {
  return currentHost;
}

export function isLocalHost() {
  return Boolean(S.uid && currentHost && currentHost.uid === S.uid);
}

/** Synchronized visual/action clock anchored to the elected Host (safe ±5s bound from now()). */
export function hostNow() {
  if (isLocalHost()) return now();
  const delta = Math.max(-CLOCK_DELTA_MAX_MS, Math.min(CLOCK_DELTA_MAX_MS, hostClockDeltaMs || 0));
  return Math.round(now() + delta);
}

/**
 * Pure deterministic Host election across online players:
 * - Admin (`isAdmin === true`) ALWAYS takes precedence over non-admins regardless of join time.
 * - Otherwise earliest `joinedAt` (or `t` fallback) wins; ties break lexicographically by `uid`.
 */
export function electAuthoritativeHost(
  playersMap = {},
  selfInfo = null,
  { nowMs = Date.now(), staleMs = STALE_PLAYER_MS, serverHostUid = null } = {}
) {
  const candidates = new Map();

  const addCandidate = (uid, p) => {
    if (!uid || !p || typeof p !== "object") return;
    if (p.netSlow) return;
    const lastT = Number(p.t) || 0;
    if (lastT > 0 && nowMs - lastT >= staleMs) return;
    // Ignore cleared/empty presence records (unless explicitly marked active selfInfo)
    if (!p._isSelf && typeof p.x !== "number" && !p.name) return;

    const joinedAt = Number(p.joinedAt) > 0 ? Number(p.joinedAt) : (lastT > 0 ? lastT : nowMs);
    candidates.set(String(uid), {
      uid: String(uid),
      name: String(p.name || "?"),
      isAdmin: Boolean(p.isAdmin),
      isServerPinned: Boolean(serverHostUid && String(uid) === String(serverHostUid)),
      joinedAt,
      city: p.city || "kwanza_central",
      room: p.room || "world"
    });
  };

  if (playersMap && typeof playersMap === "object") {
    for (const [uid, p] of Object.entries(playersMap)) {
      addCandidate(uid, p);
    }
  }
  if (selfInfo && selfInfo.uid) {
    addCandidate(selfInfo.uid, { ...selfInfo, _isSelf: true, t: selfInfo.t || nowMs });
  }

  if (candidates.size === 0) return null;

  const list = Array.from(candidates.values());
  list.sort((a, b) => {
    if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1;
    if (a.isServerPinned !== b.isServerPinned) return a.isServerPinned ? -1 : 1;
    if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
    return a.uid.localeCompare(b.uid);
  });
  return list[0];
}

export function reconcileHostElection({ nowMs = Date.now(), selfNetSlow = false } = {}) {
  const selfInfo = S.uid && !selfNetSlow
    ? {
        uid: S.uid,
        name: S.profile?.username || S.user?.displayName || "Jogador",
        isAdmin: isLocalAdminAccount(),
        joinedAt: getSessionJoinedAt(),
        city: S.currentCity || "kwanza_central",
        room: S.room || "world",
        netSlow: false,
        t: nowMs
      }
    : null;

  const activeServerHostUid = (serverAuthoritativeHostUid && nowMs - serverAuthoritativeHostAt < 18_000)
    ? serverAuthoritativeHostUid
    : null;
  const next = electAuthoritativeHost(S.players, selfInfo, {
    nowMs,
    staleMs: STALE_PLAYER_MS,
    serverHostUid: activeServerHostUid
  });
  const prevUid = currentHost?.uid || null;
  const nextUid = next?.uid || null;
  const changed =
    prevUid !== nextUid ||
    Boolean(currentHost?.isAdmin) !== Boolean(next?.isAdmin) ||
    currentHost?.name !== next?.name;

  currentHost = next;
  S.host = next;

  if (next && next.uid === S.uid) {
    hostClockDeltaMs = 0;
  }

  if (changed) {
    emit("hostChanged", next);
    if (next && next.uid === S.uid && running) {
      broadcastHostSync({ force: true });
    }
  }
  return next;
}

export function recordPlayerActionForHost(uid, act) {
  if (!uid || !act || typeof act !== "object") return;
  const kind = act.k || act.kind;
  if (!kind || !ACTION_DURATIONS[kind]) return;
  const at = Number(act.at || act.startedAt) || hostNow();
  const durationMs = Math.max(180, Number(act.durationMs) || ACTION_DURATIONS[kind]);
  const entry = {
    uid: String(uid),
    k: String(kind),
    at,
    durationMs,
    d: act.d || act.dir || "down",
    tx: typeof act.tx === "number" ? act.tx : null,
    ty: typeof act.ty === "number" ? act.ty : null,
    tool: act.tool || act.toolId || null,
    emote: act.emote || act.emoji || null,
    seq: Number(act.seq) || 0
  };
  recentHostActions.set(entry.uid, entry);

  // Prune expired entries & cap size
  const cutoff = Date.now() - ACTION_TTL_MS;
  for (const [kUid, item] of recentHostActions.entries()) {
    if ((Number(item.at) || 0) < cutoff && Date.now() - (Number(item.at) || 0) > ACTION_TTL_MS) {
      recentHostActions.delete(kUid);
    }
  }
  while (recentHostActions.size > MAX_RECENT_ACTIONS) {
    const firstKey = recentHostActions.keys().next().value;
    recentHostActions.delete(firstKey);
  }
}

export function buildHostSyncPayload(cityId = S.currentCity || "kwanza_central") {
  hostSyncSeq += 1;
  const nowRef = hostNow();
  const cutoff = nowRef - ACTION_TTL_MS;
  const actions = [];
  for (const act of recentHostActions.values()) {
    if (act.at >= cutoff - 2000) actions.push(act);
  }

  const mines = typeof hooks.getGatherSnapshot === "function" ? hooks.getGatherSnapshot("mines", cityId) : [];
  const forest = typeof hooks.getGatherSnapshot === "function" ? hooks.getGatherSnapshot("forest", cityId) : [];

  return {
    hostUid: S.uid,
    hostName: S.profile?.username || "Host",
    hostIsAdmin: isLocalAdminAccount(),
    hostJoinedAt: getSessionJoinedAt(),
    cityId,
    seq: hostSyncSeq,
    hostNowMs: nowRef,
    govUpdatedAt: typeof hooks.getGovUpdatedAt === "function" ? Number(hooks.getGovUpdatedAt()) || 0 : 0,
    restaurantVer: typeof hooks.getRestaurantVer === "function" ? Number(hooks.getRestaurantVer()) || 0 : 0,
    restaurantSummary: typeof hooks.getRestaurantSummary === "function" ? hooks.getRestaurantSummary(cityId) : null,
    adminBroadcast: typeof hooks.getAdminBroadcast === "function" ? hooks.getAdminBroadcast() : null,
    mines: Array.isArray(mines) ? mines.slice(0, 32) : [],
    forest: Array.isArray(forest) ? forest.slice(0, 32) : [],
    recentActions: actions
  };
}

export function ingestRemoteHostSync(senderUid, syncData) {
  if (!syncData || typeof syncData !== "object") return false;
  if (!senderUid || senderUid === S.uid) return false;
  if (!currentHost || currentHost.uid !== senderUid) return false;

  // 1. Align visual/action clock smoothly to Host within safe ±5s guard
  const remoteNow = Number(syncData.hostNowMs) || 0;
  if (remoteNow > 0) {
    const rawDelta = Math.max(-CLOCK_DELTA_MAX_MS, Math.min(CLOCK_DELTA_MAX_MS, remoteNow - now()));
    hostClockDeltaMs = hostClockDeltaMs === 0 ? rawDelta : Math.round(hostClockDeltaMs * 0.65 + rawDelta * 0.35);
  }

  // 2. Apply authoritative player actions relayed by the Host
  const myCity = S.currentCity || "kwanza_central";
  if (Array.isArray(syncData.recentActions)) {
    const pruneBefore = Date.now() - 15_000;
    for (const [k, seenAt] of appliedRemoteActionKeys.entries()) {
      if (seenAt < pruneBefore) appliedRemoteActionKeys.delete(k);
    }

    for (const act of syncData.recentActions) {
      if (!act || !act.uid || !act.k || act.uid === S.uid) continue;
      if (!ACTION_DURATIONS[act.k]) continue;
      const dedupeKey = `${act.uid}:${act.k}:${act.seq || act.at}`;
      if (appliedRemoteActionKeys.has(dedupeKey)) continue;
      appliedRemoteActionKeys.set(dedupeKey, Date.now());

      const targetPlayer = S.players?.[act.uid];
      if (!targetPlayer) continue;
      const durationMs = Math.max(180, Number(act.durationMs) || ACTION_DURATIONS[act.k]);
      const at = Number(act.at) || hostNow();
      targetPlayer.act = {
        k: act.k,
        at,
        durationMs,
        d: act.d || targetPlayer.d || "down",
        tx: typeof act.tx === "number" ? act.tx : null,
        ty: typeof act.ty === "number" ? act.ty : null,
        tool: act.tool || null,
        emote: act.emote || null,
        seq: Number(act.seq) || 0
      };
      triggerPlayerAction(targetPlayer, act.k, {
        dir: targetPlayer.act.d,
        tx: targetPlayer.act.tx,
        ty: targetPlayer.act.ty,
        toolId: targetPlayer.act.tool,
        emoji: targetPlayer.act.emote,
        durationMs
      }, at);
    }
  }

  // 3. Reconcile mines & forest nodes from Host snapshot
  const syncCity = syncData.cityId || myCity;
  if (syncCity === myCity && typeof hooks.applyGatherNode === "function") {
    if (Array.isArray(syncData.mines)) {
      for (const node of syncData.mines) {
        if (node && node.id) hooks.applyGatherNode("mines", syncCity, node);
      }
    }
    if (Array.isArray(syncData.forest)) {
      for (const node of syncData.forest) {
        if (node && node.id) hooks.applyGatherNode("forest", syncCity, node);
      }
    }
  }

  // 4. Trigger Gov/Map or Restaurant resync if Host is on a newer revision
  const localGovAt = typeof hooks.getGovUpdatedAt === "function" ? Number(hooks.getGovUpdatedAt()) || 0 : 0;
  if (
    Number(syncData.govUpdatedAt) > localGovAt &&
    typeof hooks.onGovAhead === "function" &&
    Date.now() - lastGovPullAt > 2000
  ) {
    lastGovPullAt = Date.now();
    try { hooks.onGovAhead(); } catch (_) {}
  }

  const localRestVer = typeof hooks.getRestaurantVer === "function" ? Number(hooks.getRestaurantVer()) || 0 : 0;
  if (
    !syncData.restaurantSummary &&
    Number(syncData.restaurantVer) > localRestVer &&
    typeof hooks.onRestaurantAhead === "function" &&
    Date.now() - lastRestPullAt > 2000
  ) {
    lastRestPullAt = Date.now();
    try { hooks.onRestaurantAhead(); } catch (_) {}
  }

  lastIngestedHostSyncAt = Date.now();

  if (syncData.restaurantSummary && typeof hooks.onRestaurantSummary === "function") {
    try { hooks.onRestaurantSummary(syncData.restaurantSummary); } catch (_) {}
  }

  if (syncData.adminBroadcast && typeof hooks.onAdminBroadcast === "function") {
    try { hooks.onAdminBroadcast(syncData.adminBroadcast); } catch (_) {}
  }

  return true;
}

function summarizeGatherKey(mines = [], forest = []) {
  const m = Array.isArray(mines) ? mines.map((n) => `${n.id}:${n.hp}:${n.cycle}`).join(",") : "";
  const f = Array.isArray(forest) ? forest.map((n) => `${n.id}:${n.hp}:${n.cycle}`).join(",") : "";
  return `${m}|${f}`;
}

function summarizeRestaurantKey(rs) {
  if (!rs || typeof rs !== "object") return "none";
  const w = rs.waiter;
  const wKey = w
    ? `${w.location || "restaurant"}:${w.state || "idle"}:${w.subPhase || ""}:${w.waiterTray || ""}:${w.waiterTool || ""}:${w.activeOrderId || ""}:${w.targetTableId || ""}:${w.targetSeatIdx ?? ""}:${w.bubbleKey || ""}:${w.action?.kind || ""}`
    : "nw";
  const sKey = Array.isArray(rs.seats)
    ? rs.seats.map((s) => `${s.tableId}:${s.seatIdx}:${s.occupied ? 1 : 0}:${s.orderFoodEmoji || ""}:${s.plate || ""}:${s.dirty ? 1 : 0}`).join(",")
    : "";
  return `${rs.cityId || ""}|${wKey}|${sKey}`;
}

export function broadcastHostSync({ force = false } = {}) {
  if (!S.uid || !isLocalHost()) return null;
  const nowMs = Date.now();
  if (!force && nowMs - lastBroadcastAt < 150) return null;

  const payload = buildHostSyncPayload(S.currentCity || "kwanza_central");
  const gatherDigest = summarizeGatherKey(payload.mines, payload.forest);
  const actionsKey = payload.recentActions.map((a) => `${a.uid}:${a.k}:${a.seq}:${a.at}`).join(",");
  const restKey = summarizeRestaurantKey(payload.restaurantSummary);
  const fullDigest = `${payload.cityId}|${actionsKey}|${restKey}|${payload.govUpdatedAt}|${payload.adminBroadcast?.id || ""}|${gatherDigest}`;

  if (!force && fullDigest === lastBroadcastDigest && nowMs - lastBroadcastAt < 2500) {
    return null;
  }

  const playersCount = S.players ? Object.keys(S.players).length : 0;
  const needFullGather =
    force ||
    gatherDigest !== lastGatherDigest ||
    playersCount > lastKnownPlayersCount ||
    nowMs - lastGatherFullSentAt >= 6000;

  lastBroadcastAt = nowMs;
  lastBroadcastDigest = fullDigest;
  lastKnownPlayersCount = playersCount;

  let wirePayload = payload;
  if (needFullGather) {
    lastGatherDigest = gatherDigest;
    lastGatherFullSentAt = nowMs;
  } else {
    const { mines: _omitM, forest: _omitF, ...delta } = payload;
    wirePayload = delta;
  }

  if (typeof hooks.publishHostSync === "function") {
    try { hooks.publishHostSync(wirePayload); } catch (_) {}
  }
  return wirePayload;
}

async function pushHostStateToServer() {
  if (!S.uid || !isLocalHost()) return;
  const fetchFn = hooks.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
  if (!fetchFn) return;
  const payload = buildHostSyncPayload(S.currentCity || "kwanza_central");
  try {
    const res = await fetchFn("/api/world/host-state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: S.uid,
        cityId: payload.cityId,
        state: payload
      })
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (data?.state?.hostUid) {
      serverAuthoritativeHostUid = data.state.hostUid;
      serverAuthoritativeHostAt = Date.now();
      if (data.accepted === false && data.state.hostUid !== S.uid) {
        reconcileHostElection();
        if (currentHost && data.state.hostUid === currentHost.uid) {
          ingestRemoteHostSync(data.state.hostUid, data.state);
        }
      }
    }
  } catch (_) {}
}

async function pullHostStateFromServerFallback() {
  if (!S.uid || isLocalHost()) return;
  const fetchFn = hooks.fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
  if (!fetchFn) return;
  const nowMs = Date.now();
  if (nowMs - lastServerFetchAt < 2200) return;
  lastServerFetchAt = nowMs;
  const cityId = S.currentCity || "kwanza_central";
  try {
    const res = await fetchFn(`/api/world/host-state?cityId=${encodeURIComponent(cityId)}`, {
      cache: "no-store"
    });
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (data?.state?.hostUid) {
      serverAuthoritativeHostUid = data.state.hostUid;
      serverAuthoritativeHostAt = Date.now();
      reconcileHostElection();
      if (currentHost && data.state.hostUid === currentHost.uid) {
        ingestRemoteHostSync(data.state.hostUid, data.state);
      }
    }
  } catch (_) {}
}

export function configureHostSync(nextHooks = {}) {
  hooks = { ...hooks, ...nextHooks };
}

export function startHostSync(nextHooks = {}) {
  stopHostSync();
  configureHostSync(nextHooks);
  running = true;
  if (!sessionJoinedAt) sessionJoinedAt = Date.now();
  reconcileHostElection();

  if (typeof window !== "undefined") {
    if (isLocalHost()) pushHostStateToServer();
    else pullHostStateFromServerFallback();

    syncLoopTimer = setInterval(() => {
      if (!running || !S.uid) return;
      reconcileHostElection();
      if (isLocalHost()) broadcastHostSync();
    }, 160);

    serverBackupTimer = setInterval(() => {
      if (!running || !S.uid) return;
      if (isLocalHost()) {
        pushHostStateToServer();
      } else if (Date.now() - lastIngestedHostSyncAt > 4500) {
        pullHostStateFromServerFallback();
      }
    }, 2400);
  }
}

export function stopHostSync({ resetJoined = false } = {}) {
  running = false;
  if (syncLoopTimer) { clearInterval(syncLoopTimer); syncLoopTimer = null; }
  if (serverBackupTimer) { clearInterval(serverBackupTimer); serverBackupTimer = null; }
  recentHostActions.clear();
  appliedRemoteActionKeys.clear();
  hostClockDeltaMs = 0;
  lastBroadcastAt = 0;
  lastBroadcastDigest = "";
  lastGatherDigest = "";
  lastGatherFullSentAt = 0;
  lastKnownPlayersCount = 0;
  lastIngestedHostSyncAt = 0;
  lastServerFetchAt = 0;
  serverAuthoritativeHostUid = null;
  serverAuthoritativeHostAt = 0;
  currentHost = null;
  S.host = null;
  if (resetJoined) resetSessionJoinedAt(0);
}
