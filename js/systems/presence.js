// Multiplayer presence: publish my position + city + actions + gather updates + Host election metadata.
import { db, ref, update, onValue, onChildAdded, onChildChanged, onChildRemoved, onDisconnect, serverTimestamp } from "../firebase.js";
import { S, now, getLocalEquippedGear } from "../state.js";
import { sanitizeLook } from "../data/character.js";
import { receivePresenceChat, clearSeenPresenceChat } from "./chat.js";
import { mergeRemotePlayerLandOps } from "./lands.js";
import { mergeBillboardAds } from "./market.js";
import { registerLocalActionHook, ACTION_DURATIONS } from "../world/actionFx.js";
import {
  getSessionJoinedAt,
  reconcileHostElection,
  recordPlayerActionForHost,
  ingestRemoteHostSync,
  broadcastHostSync,
  isLocalHost,
  hostNow
} from "./hostSync.js";
import { on } from "../bus.js";
import { reportRtdbConnected } from "./networkGuard.js";

const STALE_MS = 60_000;
let offs = [];
let myRef = null;
let lastSent = { x: 0, y: 0, d: "", room: "", city: "", t: 0, actSeq: 0, eqKey: "" };
let lastSentRestKey = "";
let unsubRestAction = null;

const DISCONNECT_FIELDS = [
  "x", "y", "d", "m", "room", "city", "t", "chat", "gatherSync", "eq",
  "act", "restAction", "joinedAt", "hostSync", "netSlow"
];
const PRESENCE_FIELDS = [
  "name", "look", "eq", "x", "y", "d", "m", "room", "city", "t", "chat",
  "act", "restAction", "gatherSync", "joinedAt", "hostSync", "netSlow"
];

function sanitizeEquipped(eq) {
  if (!eq || typeof eq !== "object") return {};
  const clean = {};
  for (const k of ["sword", "armor", "backpack", "pickaxe", "axe", "rod"]) {
    if (typeof eq[k] === "string" && eq[k].length > 0 && eq[k].length <= 64) {
      clean[k] = eq[k];
    }
  }
  return clean;
}

function serializedEqKey(eq) {
  return `${eq.sword || ""}|${eq.armor || ""}|${eq.backpack || ""}|${eq.pickaxe || ""}|${eq.axe || ""}|${eq.rod || ""}`;
}
const gatherHandlers = new Map();     // kind -> fn({ kind, cityId, node, at })
const latestGatherCache = new Map();  // `${kind}:${cityId}` -> Map(nodeId -> node)

function shouldAcceptGatherNode(current, incoming) {
  if (!incoming || typeof incoming !== "object" || !incoming.id) return false;
  if (!current || typeof current !== "object") return true;
  const curCycle = Number(current.cycle) || 0;
  const incCycle = Number(incoming.cycle) || 0;
  if (incCycle !== curCycle) return incCycle > curCycle;
  const curTs = Number(current.updatedAt) || 0;
  const incTs = Number(incoming.updatedAt) || 0;
  if (incTs !== curTs) return incTs > curTs;
  return (Number(incoming.hp) || 0) < (Number(current.hp) || 0);
}

function recordGatherSync(gs) {
  if (!gs || typeof gs !== "object" || !gs.kind || !gs.node || !gs.node.id) return;
  const kind = String(gs.kind);
  const cityId = String(gs.cityId || gs.node.cityId || "kwanza_central");
  const cacheKey = `${kind}:${cityId}`;
  let bucket = latestGatherCache.get(cacheKey);
  if (!bucket) {
    bucket = new Map();
    latestGatherCache.set(cacheKey, bucket);
  }
  const existing = bucket.get(gs.node.id);
  if (shouldAcceptGatherNode(existing, gs.node)) {
    bucket.set(gs.node.id, { ...gs.node, cityId });
    const handler = gatherHandlers.get(kind);
    if (handler) {
      try { handler({ kind, cityId, node: { ...gs.node, cityId }, at: Number(gs.at) || Date.now() }); } catch (_) {}
    }
  }
}

export function registerGatherSyncHandler(kind, handler) {
  if (!kind) return;
  if (typeof handler === "function") gatherHandlers.set(kind, handler);
  else gatherHandlers.delete(kind);
}

export function getBufferedGatherNodes(kind, cityId) {
  const bucket = latestGatherCache.get(`${kind}:${cityId || "kwanza_central"}`);
  if (!bucket) return [];
  return Array.from(bucket.values());
}

export function applyHostGatherNode(kind, cityId, node) {
  if (!kind || !node || !node.id) return;
  recordGatherSync({
    kind: String(kind),
    cityId: cityId || node.cityId || S.currentCity || "kwanza_central",
    node,
    at: Date.now()
  });
}

export function publishGatherSync(kind, cityId, node) {
  if (!myRef || !kind || !node || !node.id) return;
  const safeCity = cityId || node.cityId || S.currentCity || "kwanza_central";
  const payload = {
    kind: String(kind),
    cityId: safeCity,
    node: { ...node, cityId: safeCity },
    at: Date.now()
  };
  recordGatherSync(payload);
  update(myRef, { gatherSync: payload }).catch(() => {});
  if (isLocalHost()) {
    broadcastHostSync({ force: true });
  }
}

export function publishHostSync(payload) {
  if (!myRef || !payload || typeof payload !== "object") return;
  const { hostIsAdmin: _omitAdmin, ...publicPayload } = payload;
  update(myRef, { hostSync: publicPayload }).catch(() => {});
}

export function publishCityPresence(cityId) {
  if (!myRef || !cityId) return;
  lastSent.city = cityId;
  update(myRef, { city: cityId, t: serverTimestamp() }).catch(() => {});
}

export function publishRestaurantAction(restAction = null) {
  if (!myRef) return;
  const clean = restAction && typeof restAction === "object"
    ? {
        cityId: String(restAction.cityId || S.currentCity || "kwanza_central"),
        orderId: restAction.orderId ? String(restAction.orderId) : null,
        stage: String(restAction.stage || "none"),
        foodId: restAction.foodId ? String(restAction.foodId) : null,
        foodEmoji: restAction.foodEmoji ? String(restAction.foodEmoji) : null,
        foodName: restAction.foodName ? String(restAction.foodName).slice(0, 48) : null,
        energyGain: Number(restAction.energyGain) || 0,
        tableId: restAction.tableId ? String(restAction.tableId) : null,
        seatIdx: typeof restAction.seatIdx === "number" ? restAction.seatIdx : null,
        plate: restAction.plate ? String(restAction.plate) : null,
        dirty: Boolean(restAction.dirty),
        dirtyEmoji: restAction.dirtyEmoji ? String(restAction.dirtyEmoji) : null,
        dirtyAt: Number(restAction.dirtyAt) || 0,
        eatDuration: Number(restAction.eatDuration) || 5,
        updatedAt: Number(restAction.updatedAt) || Date.now()
      }
    : null;

  const key = clean
    ? `${clean.cityId}|${clean.orderId}|${clean.stage}|${clean.tableId}|${clean.seatIdx}|${clean.plate}|${clean.dirty ? 1 : 0}|${clean.dirtyEmoji}|${clean.dirtyAt}`
    : "null";
  if (key === lastSentRestKey) return;
  lastSentRestKey = key;
  update(myRef, { restAction: clean, t: serverTimestamp() }).catch(() => {});
  if (isLocalHost()) {
    broadcastHostSync({ force: true });
  }
}

const round = (n) => Math.round(n * 100) / 100;

function serializeLocalAction(me, actionObj = me?.action) {
  if (!actionObj || !actionObj.kind || !ACTION_DURATIONS[actionObj.kind]) return null;
  const durationMs = Math.max(180, Number(actionObj.durationMs) || ACTION_DURATIONS[actionObj.kind]);
  if (Date.now() - actionObj.startedAt >= durationMs) return null;
  if (!actionObj.hostAt) {
    const elapsed = Math.max(0, Date.now() - actionObj.startedAt);
    actionObj.hostAt = hostNow() - elapsed;
  }
  return {
    k: actionObj.kind,
    at: actionObj.hostAt,
    durationMs,
    d: actionObj.dir || me?.dir || "down",
    tx: typeof actionObj.tx === "number" ? actionObj.tx : null,
    ty: typeof actionObj.ty === "number" ? actionObj.ty : null,
    tool: actionObj.toolId || null,
    emote: actionObj.emoji || null,
    seq: Number(actionObj.seq) || 0
  };
}

/** Immediately publish an action pose to RTDB and the Host relay without waiting for the 130ms tick. */
export function publishActionNow(me, actionOverride = null) {
  if (!myRef || !me) return;
  const actObj = actionOverride || me.action;
  const serialized = serializeLocalAction(me, actObj);
  if (!serialized) return;

  const x = round(me.x), y = round(me.y), room = S.room || "world";
  const city = S.currentCity || "kwanza_central";
  const eq = sanitizeEquipped(getLocalEquippedGear());
  lastSent = {
    x, y, d: me.dir, room, city, t: Date.now(),
    actSeq: serialized.seq, eqKey: serializedEqKey(eq)
  };

  if (S.uid) {
    recordPlayerActionForHost(S.uid, serialized);
  }
  update(myRef, {
    x, y, d: me.dir, m: me.moving ? 1 : 0, room, city, eq,
    act: serialized,
    t: serverTimestamp()
  }).catch(() => {});

  if (isLocalHost()) {
    broadcastHostSync({ force: true });
  }
}

export function startPresence(me) {
  stopPresence();
  const uid = S.uid;
  myRef = ref(db, `world/players/${uid}`);
  const joinedAt = getSessionJoinedAt();

  registerLocalActionHook((actor, action) => {
    if (actor === me && myRef) {
      publishActionNow(me, action);
    }
  });
  unsubRestAction = on("rest:localAction", (payload) => {
    publishRestaurantAction(payload);
  });

  // (Re)announce myself every time the connection is (re)established.
  offs.push(onValue(ref(db, ".info/connected"), (s) => {
    const isConnected = s.val() === true;
    reportRtdbConnected(isConnected);
    if (!isConnected) return;

    for (const f of DISCONNECT_FIELDS) {
      onDisconnect(ref(db, `world/players/${uid}/${f}`)).remove();
    }
    const city = S.currentCity || "kwanza_central";
    const eq = sanitizeEquipped(getLocalEquippedGear());
    lastSent.eqKey = serializedEqKey(eq);
    update(myRef, {
      name: S.profile.username,
      look: sanitizeLook(S.profile.look),
      eq,
      x: round(me.x),
      y: round(me.y),
      d: me.dir,
      m: 0,
      room: S.room || "world",
      city,
      joinedAt,
      netSlow: false,
      t: serverTimestamp()
    }).catch(() => {});
    reconcileHostElection();
  }));

  const upsert = (s) => {
    const v = s.val();
    if (v && typeof v === "object" && v.landsOps) {
      mergeRemotePlayerLandOps(v.landsOps);
    }
    if (v && typeof v === "object" && v.billboardAds) {
      mergeBillboardAds(v.billboardAds);
    }
    if (s.key === S.uid) return;
    if (v && typeof v === "object" && v.gatherSync) {
      recordGatherSync(v.gatherSync);
    }
    if (!v || typeof v.x !== "number") {
      if (S.players[s.key]) {
        delete S.players[s.key];
        reconcileHostElection();
      }
      return;
    }
    const p = S.players[s.key];
    const isNew = !p;
    const prevNetSlow = p ? Boolean(p.netSlow) : false;
    const prevJoined = p ? Number(p.joinedAt) || 0 : 0;
    const roomChanged = p && ((p.room || "world") !== (v.room || "world") || (p.city || "kwanza_central") !== (v.city || "kwanza_central"));
    const cleanEq = sanitizeEquipped(v.eq);
    const cleanRest = v.restAction && typeof v.restAction === "object" ? v.restAction : null;
    const { isAdmin: _omitAdmin, ...cleanV } = v;
    if (!p) S.players[s.key] = { ...cleanV, look: sanitizeLook(v.look), eq: cleanEq, restAction: cleanRest, dx: v.x, dy: v.y, phase: 0 };
    else {
      Object.assign(p, cleanV, { look: sanitizeLook(v.look), eq: cleanEq, restAction: cleanRest });
      if (roomChanged || Math.hypot(v.x - p.dx, v.y - p.dy) > 5.0) {
        p.dx = v.x;
        p.dy = v.y;
      }
    }

    if (v.act && typeof v.act === "object" && v.act.k) {
      recordPlayerActionForHost(s.key, v.act);
    }

    if (isNew || prevNetSlow !== Boolean(v.netSlow) || prevJoined !== (Number(v.joinedAt) || 0)) {
      reconcileHostElection();
    }

    if (v.hostSync && typeof v.hostSync === "object") {
      ingestRemoteHostSync(s.key, v.hostSync);
    }

    if (v.chat && v.chat.text) {
      receivePresenceChat(s.key, cleanV.name || v.chat.name, v.chat);
    }
  };
  const players = ref(db, "world/players");
  offs.push(onChildAdded(players, upsert), onChildChanged(players, upsert));
  offs.push(onChildRemoved(players, (s) => {
    delete S.players[s.key];
    clearSeenPresenceChat(s.key);
    reconcileHostElection();
  }));
}

/** Send my position (throttled by the game loop). */
export function publishPosition(me) {
  if (!myRef) return;
  const x = round(me.x), y = round(me.y), room = S.room || "world";
  const city = S.currentCity || "kwanza_central";
  const nowMs = Date.now();
  const serializedAct = serializeLocalAction(me);
  const actSeq = serializedAct ? serializedAct.seq : 0;
  const eq = sanitizeEquipped(getLocalEquippedGear());
  const eqKey = serializedEqKey(eq);
  const eqChanged = eqKey !== lastSent.eqKey;
  const changed = x !== lastSent.x || y !== lastSent.y || me.dir !== lastSent.d || room !== lastSent.room || city !== lastSent.city || actSeq !== lastSent.actSeq || eqChanged;
  const heartbeat = nowMs - lastSent.t > 15_000;
  if (!changed && !heartbeat) return;
  const prevActSeq = lastSent.actSeq;
  lastSent = { x, y, d: me.dir, room, city, t: nowMs, actSeq, eqKey };
  const payload = {
    x, y, d: me.dir, m: me.moving ? 1 : 0, room, city,
    t: serverTimestamp()
  };
  if (eqChanged || heartbeat) payload.eq = eq;
  if (heartbeat) payload.joinedAt = getSessionJoinedAt();
  if (serializedAct) {
    payload.act = serializedAct;
  } else if (prevActSeq) {
    payload.act = null;
  }
  update(myRef, payload).catch(() => {});
}

export const isFresh = (p) => !p.t || now() - p.t < STALE_MS;

export function stopPresence() {
  registerLocalActionHook(null);
  if (unsubRestAction) { try { unsubRestAction(); } catch (_) {} unsubRestAction = null; }
  offs.forEach((off) => { try { off(); } catch (_) {} });
  offs = [];
  latestGatherCache.clear();
  if (myRef) {
    for (const f of DISCONNECT_FIELDS) {
      if (S.uid) onDisconnect(ref(db, `world/players/${S.uid}/${f}`)).cancel().catch(() => {});
    }
    const clearPatch = {};
    for (const f of PRESENCE_FIELDS) clearPatch[f] = null;
    update(myRef, clearPatch).catch(() => {});
  }
  myRef = null;
  lastSent = { x: 0, y: 0, d: "", room: "", city: "", t: 0, actSeq: 0, eqKey: "" };
  lastSentRestKey = "";
  clearSeenPresenceChat();
  S.players = {};
}
