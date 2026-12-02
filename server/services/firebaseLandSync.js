// Firebase Realtime Database synchronization for private land operations (mode, animals, shop stock, earnings).
// Mirrors owner-authoritative land state to world/players/{uid}/landsOps and buyer shop purchases
// to world/players/{buyerUid}/landEvents so all players and server instances stay identical.
import { dbState, saveDb } from "../db.js";

const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");
const FIREBASE_DB_SECRET = process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";

const LAND_MODES = new Set(["farm", "animals", "bulkShop", "luckShop"]);
const COINS = new Set(["bronze", "silver", "gold"]);
const SYNC_TTL_MS = 3_000;

let lastSyncMs = 0;

function ensureProcessedLandEvents() {
  if (!dbState.processedLandEvents || typeof dbState.processedLandEvents !== "object") {
    dbState.processedLandEvents = {};
  }
  return dbState.processedLandEvents;
}

export function normalizeLandOp(raw, fallbackOwner = null, fallbackName = null) {
  const src = raw && typeof raw === "object" ? raw : {};
  const animals = {};
  if (src.animals && typeof src.animals === "object") {
    for (const [k, v] of Object.entries(src.animals)) {
      if (!k || !v || typeof v !== "object" || !v.type) continue;
      animals[k] = {
        type: String(v.type),
        boughtAt: Number(v.boughtAt) || 0,
        firstFedAt: Number(v.firstFedAt) || 0,
        deadAt: Number(v.deadAt) || 0,
        fedUntil: Number(v.fedUntil) || 0,
        lastAt: Number(v.lastAt) || 0
      };
    }
  }
  const stock = {};
  if (src.stock && typeof src.stock === "object") {
    for (const [k, v] of Object.entries(src.stock)) {
      if (!k || !v || typeof v !== "object" || !v.item) continue;
      const qty = Math.floor(Number(v.qty) || 0);
      const price = Math.floor(Number(v.price) || 0);
      if (qty < 1 || price < 1) continue;
      stock[k] = {
        item: String(v.item),
        qty,
        price,
        currency: COINS.has(v.currency) ? v.currency : "bronze"
      };
    }
  }
  const pe = src.pendingEarnings && typeof src.pendingEarnings === "object" ? src.pendingEarnings : {};
  return {
    owner: src.owner ? String(src.owner) : (fallbackOwner ? String(fallbackOwner) : null),
    ownerName: src.ownerName ? String(src.ownerName) : (fallbackName ? String(fallbackName) : null),
    mode: LAND_MODES.has(src.mode) ? src.mode : "farm",
    modeChangedAt: src.modeChangedAt ? Number(src.modeChangedAt) : null,
    animals,
    stock,
    luckPrice: Math.max(1, Math.floor(Number(src.luckPrice) || 5)),
    luckCurrency: COINS.has(src.luckCurrency) ? src.luckCurrency : "bronze",
    pendingEarnings: {
      bronze: Math.max(0, Math.floor(Number(pe.bronze) || 0)),
      silver: Math.max(0, Math.floor(Number(pe.silver) || 0)),
      gold: Math.max(0, Math.floor(Number(pe.gold) || 0))
    },
    updatedAt: Number(src.updatedAt) || 0
  };
}

async function rtdbRequest(method, dbPath, authToken, payload = undefined) {
  const query = authToken ? `?auth=${encodeURIComponent(authToken)}` : "";
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, {
    method,
    headers: payload !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) return null;
  if (method === "GET") return await res.json().catch(() => null);
  return true;
}

export function mergeRemoteLandOpIntoDb(landId, rawOp, expectedOwner = null) {
  if (!landId || !rawOp || typeof rawOp !== "object") return false;
  if (!dbState.landOperations || typeof dbState.landOperations !== "object") {
    dbState.landOperations = {};
  }
  const incoming = normalizeLandOp(rawOp, expectedOwner);
  if (expectedOwner && incoming.owner && incoming.owner !== String(expectedOwner)) {
    return false;
  }
  const cur = dbState.landOperations[landId];
  if (!cur) {
    dbState.landOperations[landId] = incoming;
    return true;
  }
  const curTs = Number(cur.updatedAt) || 0;
  const incTs = Number(incoming.updatedAt) || 0;
  if (incTs > curTs) {
    dbState.landOperations[landId] = {
      ...incoming,
      owner: incoming.owner || cur.owner || expectedOwner || null,
      ownerName: incoming.ownerName || cur.ownerName || null
    };
    return true;
  }
  return false;
}

export function applyRemoteLandEventIntoDb(eventId, ev) {
  if (!eventId || !ev || typeof ev !== "object" || !ev.landId) return false;
  const processed = ensureProcessedLandEvents();
  if (processed[eventId]) return false;

  const landId = String(ev.landId);
  const cur = dbState.landOperations?.[landId];
  const evTs = Number(ev.ts) || 0;
  if (!cur || !evTs || evTs <= (Number(cur.updatedAt) || 0)) {
    processed[eventId] = evTs || Date.now();
    return false;
  }
  if (ev.ownerUid && cur.owner && String(ev.ownerUid) !== String(cur.owner)) {
    return false;
  }

  let changed = false;
  if ((ev.action === "buyBulk" || ev.action === "spinLuck") && ev.stockKey) {
    if (cur.stock && cur.stock[ev.stockKey]) {
      delete cur.stock[ev.stockKey];
      changed = true;
    }
    const price = Math.max(0, Math.floor(Number(ev.price) || 0));
    const curKey = COINS.has(ev.currency) ? ev.currency : "bronze";
    if (price > 0) {
      cur.pendingEarnings = cur.pendingEarnings || { bronze: 0, silver: 0, gold: 0 };
      cur.pendingEarnings[curKey] = (cur.pendingEarnings[curKey] || 0) + price;
      changed = true;
    }
    cur.updatedAt = Math.max(Number(cur.updatedAt) || 0, evTs);
  }

  processed[eventId] = evTs;
  return changed;
}

export async function persistLandOpToFirebase(landId, ownerUid, idToken = "") {
  const op = dbState.landOperations?.[landId];
  const targetOwner = ownerUid || op?.owner;
  const authToken = idToken || FIREBASE_DB_SECRET;
  if (!landId || !targetOwner || !op || !authToken) return false;

  const normalized = normalizeLandOp(op, targetOwner);
  try {
    const ok = await rtdbRequest(
      "PUT",
      `world/players/${encodeURIComponent(targetOwner)}/landsOps/${encodeURIComponent(landId)}`,
      authToken,
      normalized
    );
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

export async function recordBuyerLandEventToFirebase(buyerUid, eventId, eventPayload, idToken = "") {
  const authToken = idToken || FIREBASE_DB_SECRET;
  if (!buyerUid || !eventId || !eventPayload || !authToken) return false;

  const tasks = [
    rtdbRequest(
      "PUT",
      `world/players/${encodeURIComponent(buyerUid)}/landEvents/${encodeURIComponent(eventId)}`,
      authToken,
      eventPayload
    ).catch(() => false)
  ];

  if (FIREBASE_DB_SECRET && eventPayload.landId && eventPayload.ownerUid) {
    tasks.push(persistLandOpToFirebase(eventPayload.landId, eventPayload.ownerUid, FIREBASE_DB_SECRET));
  }

  const results = await Promise.all(tasks);
  return results.some(Boolean);
}

export async function syncLandOpsFromFirebase(idToken = "", { force = false } = {}) {
  const authToken = idToken || FIREBASE_DB_SECRET;
  if (!authToken) return false;

  const now = Date.now();
  if (!force && lastSyncMs > 0 && now - lastSyncMs < SYNC_TTL_MS) {
    return false;
  }

  try {
    const [playersNode, worldLands] = await Promise.all([
      rtdbRequest("GET", "world/players", authToken).catch(() => null),
      rtdbRequest("GET", "world/lands", authToken).catch(() => null)
    ]);
    if (!playersNode && !worldLands) return false;
    lastSyncMs = now;

    let dirty = false;

    // 1) Ensure any bought land in world/lands has a base operation record if missing
    if (worldLands && typeof worldLands === "object") {
      if (!dbState.landOperations || typeof dbState.landOperations !== "object") {
        dbState.landOperations = {};
      }
      for (const [landId, lObj] of Object.entries(worldLands)) {
        if (!landId || !lObj || typeof lObj !== "object" || !lObj.owner) continue;
        const cur = dbState.landOperations[landId];
        if (!cur) {
          dbState.landOperations[landId] = normalizeLandOp({
            owner: lObj.owner,
            ownerName: lObj.ownerName || "Player",
            mode: LAND_MODES.has(lObj.mode) ? lObj.mode : "farm",
            updatedAt: Number(lObj.at) || 1
          });
          dirty = true;
        } else {
          if (!cur.owner && lObj.owner) { cur.owner = String(lObj.owner); dirty = true; }
          if (!cur.ownerName && lObj.ownerName) { cur.ownerName = String(lObj.ownerName); dirty = true; }
        }
      }
    }

    // 2) Merge authoritative owner landsOps from world/players/{uid}/landsOps
    const pendingEvents = [];
    if (playersNode && typeof playersNode === "object") {
      for (const [pUid, pObj] of Object.entries(playersNode)) {
        if (!pUid || !pObj || typeof pObj !== "object") continue;
        if (pObj.landsOps && typeof pObj.landsOps === "object") {
          for (const [landId, rawOp] of Object.entries(pObj.landsOps)) {
            if (mergeRemoteLandOpIntoDb(landId, rawOp, pUid)) {
              dirty = true;
            }
          }
        }
        if (pObj.landEvents && typeof pObj.landEvents === "object") {
          for (const [evId, ev] of Object.entries(pObj.landEvents)) {
            if (ev && typeof ev === "object") {
              pendingEvents.push([evId, ev]);
            }
          }
        }
      }
    }

    // 3) Replay any newer buyer shop events chronologically onto owner ops
    pendingEvents.sort((a, b) => (Number(a[1]?.ts) || 0) - (Number(b[1]?.ts) || 0));
    for (const [evId, ev] of pendingEvents) {
      if (applyRemoteLandEventIntoDb(evId, ev)) {
        dirty = true;
      }
    }

    if (dirty) saveDb();
    return dirty;
  } catch (err) {
    console.warn("[land-sync] sync error:", err?.message || err);
    return false;
  }
}
