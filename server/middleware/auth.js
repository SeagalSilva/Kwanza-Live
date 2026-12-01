// Server-side identity check for /api routes.
//
// Any request that names a player (body/query/params `uid`) or claims admin
// rights (body `adminEmail`) must carry a valid Firebase ID token in the
// Authorization header. The token's uid must match the uid the request names,
// and an admin claim must match the verified token's email.
//
// Requests without those fields (public reads such as /market-config) pass through.
import crypto from "crypto";
import { isAdminEmail } from "../db.js";
import { extractBearerToken, verifyFirebaseIdToken as defaultVerify } from "../services/firebaseGovSync.js";

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 2000;
const cache = new Map(); // sha256(token) -> { at, verified }

function tokenKey(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createAuthMiddleware({ verify = defaultVerify, now = () => Date.now() } = {}) {
  async function verifyCached(token) {
    const key = tokenKey(token);
    const hit = cache.get(key);
    if (hit && now() - hit.at < CACHE_TTL_MS) return hit.verified;
    const verified = await verify(token);
    if (verified && verified.uid) {
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
      cache.set(key, { at: now(), verified });
    }
    return verified;
  }

  return async function requireMatchingIdentity(req, res, next) {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const query = req.query && typeof req.query === "object" ? req.query : {};
    const params = req.params && typeof req.params === "object" ? req.params : {};

    const namedUid = [body.uid, query.uid, params.uid].find((v) => v !== undefined && v !== null && v !== "");
    const claimedAdmin = body.adminEmail;
    if (namedUid === undefined && claimedAdmin === undefined) return next();

    const token = extractBearerToken(req);
    const verified = token ? await verifyCached(token) : null;
    if (!verified || !verified.uid) {
      return res.status(401).json({ success: false, allowed: false, error: "Sessão inválida. Inicia sessão novamente." });
    }

    if (namedUid !== undefined && String(namedUid) !== verified.uid) {
      return res.status(403).json({ success: false, allowed: false, error: "UID mismatch" });
    }

    if (claimedAdmin !== undefined) {
      const sameEmail = String(claimedAdmin).trim().toLowerCase() === (verified.email || "");
      if (!sameEmail || !isAdminEmail(verified.email)) {
        return res.status(403).json({ success: false, error: "Unauthorized admin" });
      }
    }

    req.authUid = verified.uid;
    req.authEmail = verified.email || "";
    return next();
  };
}

export const requireMatchingIdentity = createAuthMiddleware();
