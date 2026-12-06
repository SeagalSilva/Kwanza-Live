// Atomic Firebase Realtime Database wallet & player lookup utilities.
// Uses Firebase ETag optimistic concurrency (If-Match) so server-verified actions
// safely inspect and adjust a player's bronze/silver/gold balance using their Bearer ID token.
import { dbState } from "../db.js";

const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");

const VALID_CURRENCIES = new Set(["bronze", "silver", "gold", "pp"]);

export async function atomicAdjustUserCurrency(
  uid,
  idToken,
  currency,
  delta,
  { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  if (!uid || !idToken || !VALID_CURRENCIES.has(currency) || !Number.isInteger(delta) || delta === 0) {
    return { ok: false, errorCode: "INVALID_WALLET_OP", error: "Invalid wallet operation" };
  }

  const walletUrl = `${dbUrl}/users/${encodeURIComponent(uid)}/save/wallet/${encodeURIComponent(currency)}.json?auth=${encodeURIComponent(idToken)}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const getRes = await fetchImpl(walletUrl, {
        method: "GET",
        headers: { "X-Firebase-ETag": "true" },
        signal: AbortSignal.timeout(6000)
      });
      if (!getRes.ok) {
        return { ok: false, errorCode: "WALLET_READ_FAILED", error: "Failed to read wallet balance" };
      }
      const etag = getRes.headers?.get?.("etag") || getRes.headers?.get?.("ETag") || "";
      const rawVal = await getRes.json();
      const currentVal = Number.isFinite(Number(rawVal)) ? Math.floor(Number(rawVal)) : 0;
      const nextVal = currentVal + delta;

      if (nextVal < 0) {
        return {
          ok: false,
          errorCode: "INSUFFICIENT_FUNDS",
          current: currentVal,
          needed: -delta,
          error: "Insufficient coins"
        };
      }

      const headers = { "Content-Type": "application/json" };
      if (etag) headers["If-Match"] = etag;

      const putRes = await fetchImpl(walletUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify(nextVal),
        signal: AbortSignal.timeout(6000)
      });

      if (putRes.status === 412) {
        continue;
      }
      if (!putRes.ok) {
        return { ok: false, errorCode: "WALLET_WRITE_FAILED", error: "Failed to update wallet balance" };
      }

      return { ok: true, previous: currentVal, current: nextVal };
    } catch (_) {
      if (attempt === 2) {
        return { ok: false, errorCode: "WALLET_NETWORK_ERROR", error: "Wallet service unreachable" };
      }
    }
  }

  return { ok: false, errorCode: "WALLET_CONFLICT", error: "Concurrent wallet update, try again" };
}

const VALID_ITEM_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const EQUIP_SLOT_KEYS = ["pickaxe", "axe", "rod", "sword", "armor", "backpack"];

export async function atomicAdjustUserInventory(
  uid,
  idToken,
  itemId,
  delta,
  { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  if (!uid || !idToken || typeof itemId !== "string" || !VALID_ITEM_ID_RE.test(itemId) || !Number.isInteger(delta) || delta === 0) {
    return { ok: false, errorCode: "INVALID_INV_OP", error: "Invalid inventory operation" };
  }

  const itemUrl = `${dbUrl}/users/${encodeURIComponent(uid)}/save/inv/${encodeURIComponent(itemId)}.json?auth=${encodeURIComponent(idToken)}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const getRes = await fetchImpl(itemUrl, {
        method: "GET",
        headers: { "X-Firebase-ETag": "true" },
        signal: AbortSignal.timeout(6000)
      });
      if (!getRes.ok) {
        return { ok: false, errorCode: "INV_READ_FAILED", error: "Failed to read inventory item" };
      }
      const etag = getRes.headers?.get?.("etag") || getRes.headers?.get?.("ETag") || "";
      const rawVal = await getRes.json();
      const currentVal = Number.isFinite(Number(rawVal)) ? Math.max(0, Math.floor(Number(rawVal))) : 0;
      const nextVal = currentVal + delta;

      if (nextVal < 0) {
        return {
          ok: false,
          errorCode: "INSUFFICIENT_ITEMS",
          current: currentVal,
          needed: -delta,
          error: "Insufficient items"
        };
      }

      const headers = { "Content-Type": "application/json" };
      if (etag) headers["If-Match"] = etag;

      const putRes = await fetchImpl(itemUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify(nextVal),
        signal: AbortSignal.timeout(6000)
      });

      if (putRes.status === 412) {
        continue;
      }
      if (!putRes.ok) {
        return { ok: false, errorCode: "INV_WRITE_FAILED", error: "Failed to update inventory item" };
      }

      return { ok: true, previous: currentVal, current: nextVal };
    } catch (_) {
      if (attempt === 2) {
        return { ok: false, errorCode: "INV_NETWORK_ERROR", error: "Inventory service unreachable" };
      }
    }
  }

  return { ok: false, errorCode: "INV_CONFLICT", error: "Concurrent inventory update, try again" };
}

export async function clearEquippedSlotIfEmpty(
  uid,
  idToken,
  itemId,
  newQty,
  { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  if (!uid || !idToken || !itemId || (Number(newQty) || 0) > 0) return [];
  try {
    const toolsUrl = `${dbUrl}/users/${encodeURIComponent(uid)}/save/tools.json?auth=${encodeURIComponent(idToken)}`;
    const res = await fetchImpl(toolsUrl, { method: "GET", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return [];
    const tools = await res.json();
    if (!tools || typeof tools !== "object") return [];
    const cleared = [];
    const patch = {};
    for (const slot of EQUIP_SLOT_KEYS) {
      if (tools[slot] === itemId) {
        patch[slot] = null;
        cleared.push(slot);
      }
    }
    if (cleared.length === 0) return [];
    await fetchImpl(toolsUrl, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
      signal: AbortSignal.timeout(5000)
    });
    return cleared;
  } catch (_) {
    return [];
  }
}

export async function readUserProfileFromRtdb(
  uid,
  idToken,
  { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  if (!uid || !idToken) return null;
  try {
    const res = await fetchImpl(
      `${dbUrl}/users/${encodeURIComponent(uid)}/profile.json?auth=${encodeURIComponent(idToken)}`,
      { method: "GET", signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== "object") return null;
    return {
      uid: String(uid),
      username: typeof data.username === "string" ? data.username : String(uid),
      look: data.look || null
    };
  } catch (_) {
    return null;
  }
}

export async function resolveRecipientByQuery(
  queryStr,
  idToken,
  { fetchImpl = globalThis.fetch, dbUrl = FIREBASE_DB_URL } = {}
) {
  const raw = typeof queryStr === "string" ? queryStr.trim() : "";
  if (!raw || raw.length > 128) return null;
  const lower = raw.toLowerCase();

  // 1) Look up username index in Firebase RTDB
  if (idToken && /^[a-z0-9_]{3,16}$/.test(lower)) {
    try {
      const nameRes = await fetchImpl(
        `${dbUrl}/usernames/${encodeURIComponent(lower)}.json?auth=${encodeURIComponent(idToken)}`,
        { method: "GET", signal: AbortSignal.timeout(5000) }
      );
      if (nameRes.ok) {
        const mappedUid = await nameRes.json();
        if (typeof mappedUid === "string" && mappedUid.trim()) {
          const profile = await readUserProfileFromRtdb(mappedUid.trim(), idToken, { fetchImpl, dbUrl });
          return {
            uid: mappedUid.trim(),
            username: profile?.username || raw
          };
        }
      }
    } catch (_) {}
  }

  // 2) Direct UID lookup in Firebase RTDB (valid Firebase keys never contain . # $ [ ] /)
  if (idToken && raw.length >= 6 && !/[.#$\[\]/]/.test(raw)) {
    const profile = await readUserProfileFromRtdb(raw, idToken, { fetchImpl, dbUrl });
    if (profile) {
      return { uid: profile.uid, username: profile.username };
    }
  }

  // 3) Fallback to known server-side player registries (local/offline/test players)
  if (dbState.userMail && dbState.userMail[raw]) {
    return { uid: raw, username: raw };
  }
  const wsUser = dbState.workstationUsers?.[raw];
  if (wsUser) {
    return { uid: raw, username: wsUser.name || raw };
  }
  for (const [uId, ws] of Object.entries(dbState.workstationUsers || {})) {
    if (ws?.name && String(ws.name).toLowerCase() === lower) {
      return { uid: uId, username: ws.name };
    }
  }
  for (const [uId, op] of Object.entries(dbState.landOperations || {})) {
    if (op?.owner && op?.ownerName && String(op.ownerName).toLowerCase() === lower) {
      return { uid: String(op.owner), username: op.ownerName };
    }
    void uId;
  }

  return null;
}
