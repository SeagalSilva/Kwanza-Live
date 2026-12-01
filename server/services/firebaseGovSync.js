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

export function buildRtdbGovSnapshot(govState) {
  if (!govState || typeof govState !== "object") return null;
  return {
    president: govState.president || null,
    candidates: Array.isArray(govState.candidates) ? govState.candidates : [],
    votedUids: Array.isArray(govState.votedUids) ? govState.votedUids : [],
    customLands: Array.isArray(govState.customLands) ? govState.customLands : [],
    cities: Array.isArray(govState.cities) ? govState.cities : [],
    playerCities: govState.playerCities && typeof govState.playerCities === "object" ? govState.playerCities : {},
    cityDecrees: govState.cityDecrees && typeof govState.cityDecrees === "object" ? govState.cityDecrees : {},
    cityMaps: govState.cityMaps && typeof govState.cityMaps === "object" ? govState.cityMaps : {},
    mapConfig: govState.mapConfig && typeof govState.mapConfig === "object" ? govState.mapConfig : null,
    updatedAt: Number(govState.updatedAt) || Date.now()
  };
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

async function rtdbGet(dbPath, authToken) {
  const query = authToken ? `?auth=${encodeURIComponent(authToken)}` : "";
  const res = await fetch(`${FIREBASE_DB_URL}/${dbPath}.json${query}`, {
    method: "GET",
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) return null;
  return await res.json();
}

export async function pushGovStateToRtdb(govState, { idToken = "", adminUid = "" } = {}) {
  const auth = idToken || FIREBASE_DB_SECRET;
  if (!auth) return false;

  const snapshot = buildRtdbGovSnapshot(govState);
  if (!snapshot) return false;

  let persisted = false;
  try {
    if (await rtdbPut("world/govState", snapshot, auth)) {
      persisted = true;
    }
  } catch (_) {}

  if (adminUid && idToken) {
    try {
      if (await rtdbPut(`users/${encodeURIComponent(adminUid)}/save/adminGovState`, snapshot, idToken)) {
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
