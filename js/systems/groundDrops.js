// Client-side sync & actions for multiplayer ground item drops.
import { S } from "../state.js";
import { emit } from "../bus.js";
import { t, fmtNum } from "../i18n.js";
import { itemName } from "../data/items.js";
import { toast } from "../ui/toast.js";
import { playHarvest, playEnterBuilding } from "./audio.js";
import { me } from "../world/player.js";
import { triggerPlayerAction } from "../world/actionFx.js";
import { getDropsInRoom } from "../world/groundDropVisuals.js";

export { getDropsInRoom };

let pollTimer = null;
let fetching = false;
let lastDropsSig = "";

function computeDropsSignature(drops) {
  const keys = Object.keys(drops || {}).sort();
  return keys.map((k) => {
    const d = drops[k];
    return `${k}:${d?.itemId || ""}:${d?.qty || 0}:${d?.protectedUntil || 0}:${d?.expiresAt || 0}`;
  }).join("|");
}

async function getAuthHeaders(includeJson = true) {
  const headers = includeJson ? { "Content-Type": "application/json" } : {};
  try {
    const token = await S.user?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export async function fetchGroundDrops() {
  if (!S.uid || fetching) return false;
  fetching = true;
  try {
    const res = await fetch("/api/drops/list");
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    if (data?.success && data.drops && typeof data.drops === "object") {
      const nextSig = computeDropsSignature(data.drops);
      if (nextSig !== lastDropsSig) {
        lastDropsSig = nextSig;
        S.groundDrops = data.drops;
        emit("groundDrops", S.groundDrops);
        return true;
      }
    }
    return false;
  } catch (_) {
    return false;
  } finally {
    fetching = false;
  }
}

export function startGroundDropsSync() {
  stopGroundDropsSync();
  fetchGroundDrops().catch(() => {});
  pollTimer = setInterval(() => {
    if (S.uid) fetchGroundDrops().catch(() => {});
  }, 3000);
}

export function stopGroundDropsSync() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  lastDropsSig = "";
  S.groundDrops = {};
}

export async function dropItemToGround(itemId, qty = 1) {
  if (!S.uid || !itemId) return false;
  const cleanQty = Math.max(1, Math.floor(Number(qty) || 1));

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/drops/drop", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        ownerName: S.profile?.username || "Jogador",
        itemId,
        qty: cleanQty,
        room: S.room || "world",
        cityId: S.currentCity || "kwanza_central",
        x: me.x,
        y: me.y
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.allowed) {
      toast(data.error || t("msg.notEnough"), "bad");
      return false;
    }

    if (!S.save.inv) S.save.inv = {};
    S.save.inv[itemId] = Number.isFinite(Number(data.newQty))
      ? Math.max(0, Number(data.newQty))
      : Math.max(0, (S.save.inv[itemId] || 0) - cleanQty);

    if (Array.isArray(data.clearedSlots) && S.save.tools) {
      for (const slot of data.clearedSlots) {
        S.save.tools[slot] = null;
      }
    }

    if (data.drop?.id) {
      if (!S.groundDrops) S.groundDrops = {};
      S.groundDrops[data.drop.id] = data.drop;
    }

    playEnterBuilding();
    triggerPlayerAction(me, "plant", { tx: Math.floor(me.x), ty: Math.floor(me.y) });
    emit("save");
    emit("groundDrops", S.groundDrops);
    toast(t("drop.placedSuccess", { qty: fmtNum(cleanQty), item: itemName(itemId) }), "good", 4200);
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}

export async function pickupGroundDrop(dropId) {
  if (!S.uid || !dropId) return false;
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/drops/pickup", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        dropId
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.allowed) {
      if (data.errorCode === "THEFT_PROTECTED") {
        toast(t("drop.protectedWait", { sec: data.remainingSec || 1 }), "bad", 3000);
      } else {
        toast(data.error || t("msg.error"), "bad");
        if (res.status === 404 && S.groundDrops?.[dropId]) {
          delete S.groundDrops[dropId];
          emit("groundDrops", S.groundDrops);
        }
      }
      return false;
    }

    if (!S.save.inv) S.save.inv = {};
    S.save.inv[data.itemId] = Number.isFinite(Number(data.newQty))
      ? Number(data.newQty)
      : (S.save.inv[data.itemId] || 0) + (Number(data.qty) || 1);

    if (S.groundDrops?.[dropId]) {
      delete S.groundDrops[dropId];
    }

    playHarvest();
    triggerPlayerAction(me, "harvest", { tx: Math.floor(me.x), ty: Math.floor(me.y) });
    emit("save");
    emit("groundDrops", S.groundDrops);
    toast(t("drop.pickedUpSuccess", { qty: fmtNum(data.qty || 1), item: itemName(data.itemId) }), "good", 3600);
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}
