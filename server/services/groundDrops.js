// Server-authoritative multiplayer ground item drops service.
// Enforces: 1-minute theft protection for dropper, 30-minute floor lifetime,
// atomic RTDB inventory updates, and per-drop concurrency locks.
import crypto from "crypto";
import { dbState, saveDb } from "../db.js";
import { parseItem } from "../../js/data/items.js";
import {
  atomicAdjustUserInventory,
  clearEquippedSlotIfEmpty,
  readUserProfileFromRtdb
} from "./firebaseWallet.js";

export const THEFT_PROTECTION_MS = 60_000;        // 1 minute owner-only pickup protection
export const GROUND_DROP_TTL_MS = 30 * 60_000;    // 30 minutes until item disappears
export const MAX_ACTIVE_DROPS_PER_USER = 50;

const ALLOWED_ROOMS = new Set([
  "world",
  "casino",
  "mines",
  "dungeon",
  "workstation",
  "forest",
  "blacksmith",
  "marketRoom",
  "gameMarket",
  "postOffice"
]);

const inFlightUserDrops = new Set();
const inFlightPickupIds = new Set();

function ensureGroundDropsStore() {
  if (!dbState.groundDrops || typeof dbState.groundDrops !== "object") {
    dbState.groundDrops = {};
  }
  return dbState.groundDrops;
}

export function pruneExpiredDrops(nowMs = Date.now()) {
  const store = ensureGroundDropsStore();
  let changed = false;
  for (const [id, drop] of Object.entries(store)) {
    if (
      !drop ||
      typeof drop !== "object" ||
      !drop.itemId ||
      (Number(drop.qty) || 0) <= 0 ||
      (Number(drop.expiresAt) || 0) <= nowMs
    ) {
      delete store[id];
      changed = true;
    }
  }
  if (changed) saveDb();
  return changed;
}

export function listActiveDrops({ room = null, cityId = null, nowMs = Date.now() } = {}) {
  pruneExpiredDrops(nowMs);
  const store = ensureGroundDropsStore();
  const out = {};
  for (const [id, drop] of Object.entries(store)) {
    if (!drop) continue;
    if (room && drop.room !== room) continue;
    if (cityId && drop.cityId !== cityId) continue;
    out[id] = drop;
  }
  return out;
}

export async function dropItemForUser({
  uid,
  idToken,
  ownerName = "",
  itemId,
  qty,
  room = "world",
  cityId = "kwanza_central",
  x = 12,
  y = 12,
  nowMs = Date.now(),
  adjustInvImpl = atomicAdjustUserInventory,
  clearEquipImpl = clearEquippedSlotIfEmpty,
  readProfileImpl = readUserProfileFromRtdb
}) {
  if (!uid || !idToken) {
    return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Autenticação obrigatória." };
  }
  if (!parseItem(itemId)) {
    return { ok: false, status: 400, errorCode: "INVALID_ITEM", error: "Item inválido para deixar no chão." };
  }
  const cleanQty = Math.floor(Number(qty));
  if (!Number.isFinite(cleanQty) || cleanQty < 1 || cleanQty > 9999 || cleanQty !== Number(qty)) {
    return { ok: false, status: 400, errorCode: "INVALID_QTY", error: "Quantidade inválida." };
  }

  if (inFlightUserDrops.has(uid)) {
    return { ok: false, status: 429, errorCode: "DROP_IN_PROGRESS", error: "Aguarda um momento antes de largar outro item." };
  }

  inFlightUserDrops.add(uid);
  try {
    pruneExpiredDrops(nowMs);
    const store = ensureGroundDropsStore();
    const userDropCount = Object.values(store).filter((d) => d && d.ownerUid === uid).length;
    if (userDropCount >= MAX_ACTIVE_DROPS_PER_USER) {
      return {
        ok: false,
        status: 400,
        errorCode: "TOO_MANY_DROPS",
        error: "Já tens demasiados itens no chão ao mesmo tempo."
      };
    }

    const debit = await adjustInvImpl(uid, idToken, itemId, -cleanQty);
    if (!debit.ok) {
      const isInsufficient = debit.errorCode === "INSUFFICIENT_ITEMS";
      return {
        ok: false,
        status: isInsufficient ? 400 : 502,
        errorCode: debit.errorCode || "INV_ERROR",
        error: isInsufficient ? "Não tens quantidade suficiente deste item." : (debit.error || "Falha ao remover item do inventário.")
      };
    }

    const clearedSlots = debit.current <= 0
      ? await clearEquipImpl(uid, idToken, itemId, debit.current)
      : [];

    let cleanOwner = typeof ownerName === "string" ? ownerName.trim().slice(0, 24) : "";
    if (!cleanOwner) {
      try {
        const prof = await readProfileImpl(uid, idToken);
        if (prof?.username) cleanOwner = prof.username.slice(0, 24);
      } catch (_) {}
    }
    if (!cleanOwner) cleanOwner = "Jogador";

    const safeRoom = ALLOWED_ROOMS.has(room) ? room : "world";
    const safeCity = typeof cityId === "string" && /^[a-z0-9_]{2,32}$/i.test(cityId)
      ? cityId
      : "kwanza_central";
    const safeX = Number.isFinite(Number(x)) ? Math.max(0.5, Math.min(200, Math.round(Number(x) * 100) / 100)) : 12;
    const safeY = Number.isFinite(Number(y)) ? Math.max(0.5, Math.min(200, Math.round(Number(y) * 100) / 100)) : 12;

    const drop = {
      id: `drop_${nowMs}_${crypto.randomUUID().slice(0, 8)}`,
      ownerUid: String(uid),
      ownerName: cleanOwner,
      itemId: String(itemId),
      qty: cleanQty,
      room: safeRoom,
      cityId: safeCity,
      x: safeX,
      y: safeY,
      createdAt: nowMs,
      protectedUntil: nowMs + THEFT_PROTECTION_MS,
      expiresAt: nowMs + GROUND_DROP_TTL_MS
    };

    store[drop.id] = drop;
    saveDb();

    return {
      ok: true,
      status: 200,
      drop,
      newQty: debit.current,
      clearedSlots
    };
  } finally {
    inFlightUserDrops.delete(uid);
  }
}

export async function pickupDropForUser({
  uid,
  idToken,
  dropId,
  nowMs = Date.now(),
  adjustInvImpl = atomicAdjustUserInventory
}) {
  if (!uid || !idToken) {
    return { ok: false, status: 401, errorCode: "AUTH_REQUIRED", error: "Autenticação obrigatória." };
  }
  const cleanDropId = typeof dropId === "string" ? dropId.trim() : "";
  if (!cleanDropId) {
    return { ok: false, status: 400, errorCode: "INVALID_DROP", error: "Item inválido." };
  }

  if (inFlightPickupIds.has(cleanDropId)) {
    return { ok: false, status: 409, errorCode: "PICKUP_CONFLICT", error: "Outro jogador está a apanhar este item." };
  }

  inFlightPickupIds.add(cleanDropId);
  try {
    pruneExpiredDrops(nowMs);
    const store = ensureGroundDropsStore();
    const drop = store[cleanDropId];

    if (!drop || nowMs >= (Number(drop.expiresAt) || 0)) {
      if (drop) {
        delete store[cleanDropId];
        saveDb();
      }
      return {
        ok: false,
        status: 404,
        errorCode: "DROP_EXPIRED",
        error: "Este item já desapareceu ou foi recolhido."
      };
    }

    // 1-minute theft protection: only owner can pick up while protected
    if (String(drop.ownerUid) !== String(uid) && nowMs < (Number(drop.protectedUntil) || 0)) {
      const remainingSec = Math.max(1, Math.ceil((drop.protectedUntil - nowMs) / 1000));
      return {
        ok: false,
        status: 403,
        errorCode: "THEFT_PROTECTED",
        remainingSec,
        protectedUntil: drop.protectedUntil,
        error: `Protegido contra roubo por mais ${remainingSec}s.`
      };
    }

    // Reserve drop optimistically inside per-drop lock
    delete store[cleanDropId];

    const credit = await adjustInvImpl(uid, idToken, drop.itemId, drop.qty);
    if (!credit.ok) {
      // Restore drop on failure so items are never lost
      store[cleanDropId] = drop;
      saveDb();
      return {
        ok: false,
        status: 502,
        errorCode: credit.errorCode || "INV_CREDIT_FAILED",
        error: credit.error || "Falha ao guardar item no inventário."
      };
    }

    saveDb();
    return {
      ok: true,
      status: 200,
      drop,
      itemId: drop.itemId,
      qty: drop.qty,
      newQty: credit.current
    };
  } finally {
    inFlightPickupIds.delete(cleanDropId);
  }
}
