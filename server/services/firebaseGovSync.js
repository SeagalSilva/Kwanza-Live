// Firebase Realtime Database persistence & auth helper for government/city map state.
// Ensures admin edits to building positions and city dimensions survive server restarts,
// serverless cold starts, and application updates.

const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || "AIzaSyBcjcNzMLCv-jSCpy9N29GmEESVqRn_xRU";
const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");
const FIREBASE_DB_SECRET = process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";
const ADMIN_EMAIL = "seagalsilva@gmail.com";

export function normalizeRtdbArray(val) {
  if (Array.isArray(val)) return val.filter(Boolean);
  if (val && typeof val === "object") return Object.values(val).filter(Boolean);
  return [];
}

export function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || "";
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.body && typeof req.body.idToken === "string" && req.body.idToken.trim()) {
    return req.body.idToken.trim();
  }
  if (req.query && typeof req.query.idToken === "string" && req.query.idToken.trim()) {
    return req.query.idToken.trim();
  }
  return "";
}

export async function verifyFirebaseIdToken(idToken) {
  if (!idToken || typeof idToken !== "string") return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(4500)
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const user = Array.isArray(data?.users) ? data.users[0] : null;
    if (!user || !user.localId) return null;
    return {
      uid: String(user.localId),
      email: typeof user.email === "string" ? user.email.trim().toLowerCase() : "",
      idToken
    };
  } catch (_) {
    return null;
  }
}

export async function authorizeAdminRequest(req) {
  const idToken = extractBearerToken(req);
  const bodyEmail = typeof req.body?.adminEmail === "string" ? req.body.adminEmail.trim().toLowerCase() : "";

  if (idToken) {
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified) {
      return { ok: false, error: "Invalid Firebase authentication token", idToken: "" };
    }
    if (verified.email !== ADMIN_EMAIL) {
      return { ok: false, error: "Unauthorized admin", idToken: "" };
    }
    return { ok: true, uid: verified.uid, email: verified.email, idToken };
  }

  // Never trust an email typed in the request body: admin rights need a verified token.
  // (bodyEmail is kept only to be ignored; a body claim without a token is refused.)
  void bodyEmail;
  return { ok: false, error: "Unauthorized admin", idToken: "" };
}

import { dbState, normalizeMarketConfig, normalizeAnimalMarketConfig, normalizeBlacksmithConfig } from "../db.js";

export function buildRtdbGovSnapshot(govState, extra = {}) {
  if (!govState || typeof govState !== "object") return null;
  const dbHasMarket = (Number(dbState.marketUpdatedAt) || 0) > 0;
  const rawMarket = extra.marketConfig || govState.marketConfig || (dbHasMarket ? dbState.marketConfig : null);
  const rawAnimals = extra.animalMarketConfig || govState.animalMarketConfig || (dbHasMarket ? dbState.animalMarketConfig : null);
  const rawBlacksmith = extra.blacksmithConfig || govState.blacksmithConfig || (dbHasMarket ? dbState.blacksmithConfig : null);
  const rawMarketUpdatedAt = Number(extra.marketUpdatedAt ?? govState.marketUpdatedAt ?? (dbHasMarket ? dbState.marketUpdatedAt : 0)) || 0;
  const snap = {
    president: govState.president || null,
    candidates: Array.isArray(govState.candidates) ? govState.candidates : [],
    votedUids: Array.isArray(govState.votedUids) ? govState.votedUids : [],
    customLands: Array.isArray(govState.customLands) ? govState.customLands : [],
    cities: Array.isArray(govState.cities) ? govState.cities : [],
    playerCities: govState.playerCities && typeof govState.playerCities === "object" ? govState.playerCities : {},
    cityDecrees: govState.cityDecrees && typeof govState.cityDecrees === "object" ? govState.cityDecrees : {},
    cityMaps: govState.cityMaps && typeof govState.cityMaps === "object" ? govState.cityMaps : {},
    mapConfig: govState.mapConfig && typeof govState.mapConfig === "object" ? govState.mapConfig : null,
    updatedAt: Number(govState.updatedAt) || Date.now(),
    mapUpdatedAt: Number(govState.mapUpdatedAt) || 0
  };
  if (govState.signBannerBroadcast && typeof govState.signBannerBroadcast === "object") {
    snap.signBannerBroadcast = govState.signBannerBroadcast;
  }
  if (govState.adminBroadcast && typeof govState.adminBroadcast === "object") {
    snap.adminBroadcast = govState.adminBroadcast;
  }
  if (govState.billboardAds && typeof govState.billboardAds === "object") {
    snap.billboardAds = govState.billboardAds;
  }
  if (rawMarket && typeof rawMarket === "object") {
    snap.marketConfig = normalizeMarketConfig(rawMarket);
    snap.marketUpdatedAt = rawMarketUpdatedAt;
  }
  if (rawAnimals && typeof rawAnimals === "object") {
    snap.animalMarketConfig = normalizeAnimalMarketConfig(rawAnimals);
    snap.marketUpdatedAt = rawMarketUpdatedAt;
  }
  if (rawBlacksmith && typeof rawBlacksmith === "object") {
    snap.blacksmithConfig = normalizeBlacksmithConfig(rawBlacksmith);
    snap.marketUpdatedAt = rawMarketUpdatedAt;
  }
  return snap;
}

async function rtdbPut(dbPath, payload, authToken) {
  const query = authToken ? `?auth=${encodeURIComponent(authToken)}` : "";
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000)
  });
  return res.ok;
}

async function rtdbPatch(dbPath, payload, authToken) {
  const query = authToken ? `?auth=${encodeURIComponent(authToken)}` : "";
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000)
  });
  return res.ok;
}

async function rtdbGet(dbPath, authToken) {
  const query = authToken ? `?auth=${encodeURIComponent(authToken)}` : "";
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, {
    method: "GET",
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) return null;
  return await res.json();
}

export async function pushGovStateToRtdb(govState, { idToken = "", adminUid = "", marketConfig = null, marketUpdatedAt = undefined } = {}) {
  const auth = idToken || FIREBASE_DB_SECRET;
  if (!auth) return false;

  const snapshot = buildRtdbGovSnapshot(govState, { marketConfig, marketUpdatedAt });
  if (!snapshot) return false;

  let persisted = false;
  try {
    if (await rtdbPatch("world/govState", snapshot, auth)) {
      persisted = true;
    }
  } catch (_) {}

  if (adminUid && idToken) {
    try {
      if (await rtdbPatch(`users/${encodeURIComponent(adminUid)}/save/adminGovState`, snapshot, idToken)) {
        persisted = true;
      }
    } catch (_) {}
  }

  return persisted;
}

export async function fetchGovStateFromRtdb({ idToken = "", adminUid = "" } = {}) {
  const auth = idToken || FIREBASE_DB_SECRET;
  if (!auth) return null;

  let worldSnap = null;
  try {
    worldSnap = await rtdbGet("world/govState", auth);
  } catch (_) {}

  let adminSnap = null;
  if (adminUid && idToken) {
    try {
      adminSnap = await rtdbGet(`users/${encodeURIComponent(adminUid)}/save/adminGovState`, idToken);
    } catch (_) {}
  }

  const wTime = Number(worldSnap?.updatedAt) || 0;
  const aTime = Number(adminSnap?.updatedAt) || 0;
  if (aTime > wTime && adminSnap) return adminSnap;
  if (worldSnap && typeof worldSnap === "object") return worldSnap;
  if (adminSnap && typeof adminSnap === "object") return adminSnap;
  return null;
}

export async function pushMarketConfigToRtdb(crops, updatedAt, { idToken = "", adminUid = "", animals = null, blacksmith = null } = {}) {
  const auth = idToken || FIREBASE_DB_SECRET;
  if (!auth) return false;
  const normalized = normalizeMarketConfig(crops || dbState.marketConfig);
  const normalizedAnimals = normalizeAnimalMarketConfig(animals || dbState.animalMarketConfig);
  const normalizedBlacksmith = normalizeBlacksmithConfig(blacksmith || dbState.blacksmithConfig);
  const ts = Number(updatedAt) || Date.now();
  let persisted = false;

  try {
    if (await rtdbPatch("world/govState", {
      marketConfig: normalized,
      animalMarketConfig: normalizedAnimals,
      blacksmithConfig: normalizedBlacksmith,
      marketUpdatedAt: ts
    }, auth)) {
      persisted = true;
    }
  } catch (_) {}

  if (adminUid && idToken) {
    try {
      if (await rtdbPut(
        `users/${encodeURIComponent(adminUid)}/save/adminMarketConfig`,
        { crops: normalized, animals: normalizedAnimals, blacksmith: normalizedBlacksmith, updatedAt: ts },
        idToken
      )) {
        persisted = true;
      }
    } catch (_) {}
  }

  return persisted;
}

export async function fetchMarketConfigFromRtdb({ idToken = "", adminUid = "" } = {}) {
  const auth = idToken || FIREBASE_DB_SECRET;
  if (!auth) return null;

  let worldCrops = null;
  let worldAnimals = null;
  let worldBlacksmith = null;
  let worldTs = 0;
  try {
    const [c, a, b, t] = await Promise.all([
      rtdbGet("world/govState/marketConfig", auth),
      rtdbGet("world/govState/animalMarketConfig", auth),
      rtdbGet("world/govState/blacksmithConfig", auth),
      rtdbGet("world/govState/marketUpdatedAt", auth)
    ]);
    if ((c && typeof c === "object") || (a && typeof a === "object") || (b && typeof b === "object")) {
      worldCrops = c && typeof c === "object" ? c : null;
      worldAnimals = a && typeof a === "object" ? a : null;
      worldBlacksmith = b && typeof b === "object" ? b : null;
      worldTs = Number(t) || 0;
    }
  } catch (_) {}

  let adminNode = null;
  if (adminUid && idToken) {
    try {
      adminNode = await rtdbGet(`users/${encodeURIComponent(adminUid)}/save/adminMarketConfig`, idToken);
    } catch (_) {}
  }

  const adminTs = Number(adminNode?.updatedAt) || 0;
  if ((adminNode?.crops || adminNode?.animals || adminNode?.blacksmith) && adminTs > worldTs) {
    return {
      crops: normalizeMarketConfig(adminNode.crops),
      animals: normalizeAnimalMarketConfig(adminNode.animals),
      blacksmith: normalizeBlacksmithConfig(adminNode.blacksmith),
      updatedAt: adminTs
    };
  }
  if (worldCrops || worldAnimals || worldBlacksmith) {
    return {
      crops: normalizeMarketConfig(worldCrops),
      animals: normalizeAnimalMarketConfig(worldAnimals),
      blacksmith: normalizeBlacksmithConfig(worldBlacksmith),
      updatedAt: worldTs
    };
  }
  if (adminNode?.crops || adminNode?.animals || adminNode?.blacksmith) {
    return {
      crops: normalizeMarketConfig(adminNode.crops),
      animals: normalizeAnimalMarketConfig(adminNode.animals),
      blacksmith: normalizeBlacksmithConfig(adminNode.blacksmith),
      updatedAt: adminTs
    };
  }
  return null;
}
