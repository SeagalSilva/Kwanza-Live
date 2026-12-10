// Real-time client sync bridge for the Restaurant Waiter & Dining Hall.
// Connects via Server-Sent Events (/api/restaurant/stream) with adaptive live HTTP
// polling fallback whenever SSE is buffered by a proxy or temporarily disconnected.
import { S } from "../state.js";
import { on, emit } from "../bus.js";
import { auth } from "../firebase.js";

async function getAuthHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    const token = await auth?.currentUser?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

let eventSource = null;
let pollTimer = null;
let reconnectTimer = null;
let syncedCity = null;
let latestSnapshot = null;
let latestReceivedAt = 0;
let lastSseMessageAt = 0;
let lastSseOpenAt = 0;
let latestHostSummary = null;
let latestHostSummaryAt = 0;
let unsubMapUpdate = null;
let unsubHostChanged = null;
let liveFetchInFlight = null;
let hostSummaryProvider = null;

function currentCity() {
  return String(S.currentCity || "kwanza_central").trim() || "kwanza_central";
}

function isInRestaurantArea() {
  return S.room === "restaurant" || S.room === "kitchen";
}

export function registerHostRestaurantSummaryProvider(provider) {
  hostSummaryProvider = typeof provider === "function" ? provider : null;
}

export function getLatestRestaurantSnapshot() {
  return latestSnapshot;
}

export function getLatestRestaurantReceivedAt() {
  return latestReceivedAt;
}

export function getLatestRestaurantVersion() {
  return Number(latestSnapshot?.version) || 0;
}

export function getLatestHostSummaryReceivedAt() {
  return latestHostSummaryAt;
}

export function isHostRestaurantSummaryFresh(maxAgeMs = 12_000) {
  if (!latestHostSummary || latestHostSummary.cityId !== currentCity()) return false;
  return Date.now() - latestHostSummaryAt < maxAgeMs;
}

export function getLatestHostRestaurantSummary() {
  if (!latestHostSummary || latestHostSummary.cityId !== currentCity()) return null;
  if (Date.now() - latestHostSummaryAt > 20_000) return null;
  return latestHostSummary;
}

export function getHostRestaurantSummary(cityId = currentCity()) {
  if (typeof hostSummaryProvider === "function") {
    try {
      const live = hostSummaryProvider(cityId);
      if (live && live.cityId === cityId) return live;
    } catch (_) {}
  }
  const snap = latestSnapshot;
  if (!snap || snap.cityId !== cityId) return null;
  if (Date.now() - latestReceivedAt > 20_000) return null;
  return {
    cityId: snap.cityId,
    ver: Number(snap.version) || 0,
    at: Number(snap.serverNow) || Date.now(),
    waiter: snap.waiter
      ? {
          location: snap.waiter.location,
          state: snap.waiter.state,
          subPhase: snap.waiter.subPhase || null,
          targetTableId: snap.waiter.targetTableId || null,
          targetSeatIdx: typeof snap.waiter.targetSeatIdx === "number" ? snap.waiter.targetSeatIdx : null,
          outdoorTarget: snap.waiter.outdoorTarget || null,
          waterBankFace: snap.waiter.waterBankFace || "down",
          waiterTray: snap.waiter.waiterTray || null,
          waiterTool: snap.waiter.waiterTool || null,
          activeOrderId: snap.waiter.activeOrderId || null,
          dir: snap.waiter.dir || "down",
          taskTimer: Number(snap.waiter.taskTimer) || 0,
          taskDuration: Number(snap.waiter.taskDuration) || 0,
          action: snap.waiter.action || null,
          bubbleKey: snap.waiter.bubbleKey || null,
          bubbleRemainingMs: snap.waiter.bubbleRemainingMs || 0
        }
      : null,
    seats: Array.isArray(snap.seats)
      ? snap.seats
          .filter((s) => s.occupied || s.plate || s.dirty || s.orderFoodEmoji)
          .map((s) => ({
            tableId: s.tableId,
            seatIdx: s.seatIdx,
            occupied: Boolean(s.occupied),
            occupant: s.occupant || null,
            occupantName: s.occupantName || null,
            orderId: s.orderId || null,
            orderFoodEmoji: s.orderFoodEmoji || null,
            plate: s.plate || null,
            dirty: Boolean(s.dirty),
            dirtyEmoji: s.dirtyEmoji || null,
            dirtyAt: Number(s.dirtyAt) || 0
          }))
      : [],
    orders: Array.isArray(snap.orders)
      ? snap.orders.slice(0, 12).map((o) => ({
          id: o.id,
          uid: o.uid,
          playerName: o.playerName,
          foodEmoji: o.foodEmoji,
          foodName: o.foodName,
          stage: o.stage,
          tableId: o.tableId,
          seatIdx: o.seatIdx,
          queuePos: o.queuePos || 0,
          eatTimer: o.eatTimer || 0,
          eatDuration: o.eatDuration || 5
        }))
      : []
  };
}

export function applyHostRestaurantSummary(summary) {
  if (!summary || typeof summary !== "object") return;
  if (summary.cityId && summary.cityId !== currentCity()) return;
  latestHostSummary = summary;
  latestHostSummaryAt = Date.now();
  emit("restaurantHostSummary", summary);
}

export function applyServerRestaurantSnapshot(snap) {
  if (!snap || typeof snap !== "object" || !snap.waiter) return;
  if (snap.cityId && snap.cityId !== currentCity()) return;
  if (
    latestSnapshot &&
    snap.cityId === latestSnapshot.cityId &&
    (snap.serverNow || 0) < (latestSnapshot.serverNow || 0) &&
    (snap.version || 0) <= (latestSnapshot.version || 0)
  ) {
    return;
  }
  latestSnapshot = snap;
  latestReceivedAt = Date.now();
  emit("restaurantSync", snap);
}

export async function fetchRestaurantLiveSnapshot() {
  if (!S.uid) return null;
  if (liveFetchInFlight) return liveFetchInFlight;
  const cityId = currentCity();
  liveFetchInFlight = (async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/restaurant/live?cityId=${encodeURIComponent(cityId)}&_t=${Date.now()}`, {
        cache: "no-store",
        headers
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (data?.success && data.snapshot) {
        applyServerRestaurantSnapshot(data.snapshot);
        return data.snapshot;
      }
    } catch (_) {}
    return null;
  })().finally(() => {
    liveFetchInFlight = null;
  });
  return liveFetchInFlight;
}

export function forceRestaurantSyncNow() {
  if (!S.uid) return Promise.resolve(null);
  return fetchRestaurantLiveSnapshot();
}

function connectStream() {
  if (!S.uid) return;
  const cityId = currentCity();
  syncedCity = cityId;
  lastSseMessageAt = 0;

  if (eventSource) {
    try { eventSource.close(); } catch (_) {}
    eventSource = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (typeof EventSource !== "undefined") {
    try {
      const es = new EventSource(`/api/restaurant/stream?cityId=${encodeURIComponent(cityId)}`);
      es.onopen = () => {
        lastSseOpenAt = Date.now();
      };
      es.addEventListener("restaurant", (ev) => {
        try {
          lastSseMessageAt = Date.now();
          const snap = JSON.parse(ev.data);
          applyServerRestaurantSnapshot(snap);
        } catch (_) {}
      });
      es.onerror = () => {
        try { es.close(); } catch (_) {}
        if (eventSource === es) eventSource = null;
        if (S.uid && !reconnectTimer) {
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            if (S.uid) connectStream();
          }, 2500);
        }
      };
      eventSource = es;
    } catch (_) {}
  }

  fetchRestaurantLiveSnapshot().catch(() => {});
}

function scheduleAdaptivePoll() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (!S.uid) return;

  const inArea = isInRestaurantArea();
  const hasMyOrder = Boolean(S.restaurantOrder);
  const hostFresh = !hasMyOrder && isHostRestaurantSummaryFresh(10_000);
  const sseConnected = Boolean(eventSource && eventSource.readyState === 1);
  const sseFreshMs = Date.now() - lastSseMessageAt;
  const sseHealthy = sseConnected && ((lastSseMessageAt > 0 && sseFreshMs < 2500) || (lastSseOpenAt > 0 && Date.now() - lastSseOpenAt < 4500));

  const delayMs = hostFresh
    ? (inArea ? 5000 : 8000)
    : inArea
      ? (sseHealthy ? 2200 : (hasMyOrder ? 650 : 1800))
      : (sseHealthy ? 4500 : (hasMyOrder ? 1500 : 4000));

  pollTimer = setTimeout(async () => {
    pollTimer = null;
    if (!S.uid) return;
    const cityId = currentCity();
    if (cityId !== syncedCity) {
      latestSnapshot = null;
      latestReceivedAt = 0;
      latestHostSummary = null;
      latestHostSummaryAt = 0;
      connectStream();
      scheduleAdaptivePoll();
      return;
    }
    const staleNow = Date.now() - lastSseMessageAt;
    const streamJustDelivered = Boolean(eventSource && eventSource.readyState === 1 && lastSseMessageAt > 0 && staleNow < 1500);
    if (!streamJustDelivered && (S.restaurantOrder || !isHostRestaurantSummaryFresh(8000))) {
      await fetchRestaurantLiveSnapshot().catch(() => {});
    }
    scheduleAdaptivePoll();
  }, delayMs);
}

export function startRestaurantSync() {
  stopRestaurantSync();
  if (!S.uid) return;
  connectStream();
  scheduleAdaptivePoll();

  unsubMapUpdate = on("mapUpdated", () => {
    if (!S.uid) return;
    if (currentCity() !== syncedCity) {
      latestSnapshot = null;
      latestReceivedAt = 0;
      connectStream();
      scheduleAdaptivePoll();
    } else {
      fetchRestaurantLiveSnapshot().catch(() => {});
    }
  });

  unsubHostChanged = on("hostChanged", (nextHost) => {
    if (!nextHost || (latestHostSummary?.hostUid && latestHostSummary.hostUid !== nextHost.uid)) {
      latestHostSummary = null;
      latestHostSummaryAt = 0;
    }
  });
}

export function stopRestaurantSync() {
  if (eventSource) {
    try { eventSource.close(); } catch (_) {}
    eventSource = null;
  }
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (unsubMapUpdate) {
    unsubMapUpdate();
    unsubMapUpdate = null;
  }
  if (unsubHostChanged) {
    unsubHostChanged();
    unsubHostChanged = null;
  }
  syncedCity = null;
  latestSnapshot = null;
  latestReceivedAt = 0;
  lastSseMessageAt = 0;
  lastSseOpenAt = 0;
  latestHostSummary = null;
  latestHostSummaryAt = 0;
}

export async function notifyRestaurantSit({ tableId, seatIdx, orderId = null, orderToken = null }) {
  if (!S.uid) return { ok: true, localOnly: true };
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/restaurant/sit", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        name: S.profile?.username || "Jogador",
        cityId: currentCity(),
        tableId,
        seatIdx,
        orderId,
        orderToken
      })
    });
    const data = await res.json().catch(() => ({}));
    if (data?.snapshot) applyServerRestaurantSnapshot(data.snapshot);
    if (!res.ok || !data?.success) {
      return {
        ok: false,
        status: res.status,
        errorCode: data?.errorCode || null,
        error: data?.error || null,
        snapshot: data?.snapshot || null
      };
    }
    return {
      ok: true,
      order: data.order || null,
      queuePos: Number(data.queuePos) || 0,
      waiterBusy: Boolean(data.waiterBusy),
      snapshot: data.snapshot || null
    };
  } catch (_) {
    return { ok: false, error: "network_error" };
  }
}

export async function notifyRestaurantStand() {
  if (!S.uid) return { ok: true };
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/restaurant/stand", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        cityId: currentCity()
      })
    });
    const data = await res.json().catch(() => ({}));
    if (data?.snapshot) applyServerRestaurantSnapshot(data.snapshot);
    return { ok: res.ok && Boolean(data?.success), errorCode: data?.errorCode };
  } catch (_) {
    return { ok: false };
  }
}

export async function notifyRestaurantLeave({ keepalive = false } = {}) {
  if (!S.uid) return { ok: true };
  try {
    const headers = keepalive
      ? { "Content-Type": "application/json" }
      : await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/restaurant/leave", {
      method: "POST",
      keepalive: Boolean(keepalive),
      headers,
      body: JSON.stringify({
        uid: S.uid,
        cityId: currentCity()
      })
    });
    const data = await res.json().catch(() => ({}));
    if (data?.snapshot) applyServerRestaurantSnapshot(data.snapshot);
    return { ok: res.ok && Boolean(data?.success) };
  } catch (_) {
    return { ok: false };
  }
}

export async function notifyAckOrderComplete(orderId) {
  if (!S.uid || !orderId) return { ok: false };
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/restaurant/ack-complete", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        cityId: currentCity(),
        orderId
      })
    });
    return await res.json().catch(() => ({ ok: false }));
  } catch (_) {
    return { ok: false };
  }
}
