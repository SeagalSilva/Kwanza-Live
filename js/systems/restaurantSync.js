// Real-time client sync bridge for the Restaurant Waiter & Dining Hall.
// Connects via Server-Sent Events (/api/restaurant/stream) with automatic reconnect
// and polling fallback, ensuring every player sees the same live Waiter & tables.
import { S } from "../state.js";
import { on, emit } from "../bus.js";

let eventSource = null;
let pollTimer = null;
let reconnectTimer = null;
let syncedCity = null;
let latestSnapshot = null;
let latestReceivedAt = 0;
let unsubMapUpdate = null;

function currentCity() {
  return String(S.currentCity || "kwanza_central").trim() || "kwanza_central";
}

export function getLatestRestaurantSnapshot() {
  return latestSnapshot;
}

export function getLatestRestaurantReceivedAt() {
  return latestReceivedAt;
}

export function applyServerRestaurantSnapshot(snap) {
  if (!snap || typeof snap !== "object" || !snap.waiter) return;
  if (snap.cityId && snap.cityId !== currentCity()) return;
  if (latestSnapshot && snap.cityId === latestSnapshot.cityId && (snap.serverNow || 0) < (latestSnapshot.serverNow || 0)) {
    return;
  }
  latestSnapshot = snap;
  latestReceivedAt = Date.now();
  emit("restaurantSync", snap);
}

export async function fetchRestaurantLiveSnapshot() {
  if (!S.uid) return null;
  const cityId = currentCity();
  try {
    const res = await fetch(`/api/restaurant/live?cityId=${encodeURIComponent(cityId)}`);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.success && data.snapshot) {
      applyServerRestaurantSnapshot(data.snapshot);
      return data.snapshot;
    }
  } catch (_) {}
  return null;
}

function connectStream() {
  if (!S.uid) return;
  const cityId = currentCity();
  syncedCity = cityId;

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
      es.addEventListener("restaurant", (ev) => {
        try {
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
          }, 3000);
        }
      };
      eventSource = es;
    } catch (_) {}
  }

  fetchRestaurantLiveSnapshot().catch(() => {});
}

export function startRestaurantSync() {
  stopRestaurantSync();
  if (!S.uid) return;
  connectStream();

  // Periodic safety sync when SSE is unavailable or while city changes
  pollTimer = setInterval(() => {
    if (!S.uid) return;
    const cityId = currentCity();
    if (cityId !== syncedCity) {
      connectStream();
      return;
    }
    if (!eventSource || eventSource.readyState !== 1) {
      fetchRestaurantLiveSnapshot().catch(() => {});
    }
  }, S.room === "restaurant" ? 1200 : 2500);

  unsubMapUpdate = on("mapUpdated", () => {
    if (S.uid && currentCity() !== syncedCity) {
      connectStream();
    }
  });
}

export function stopRestaurantSync() {
  if (eventSource) {
    try { eventSource.close(); } catch (_) {}
    eventSource = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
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
  syncedCity = null;
  latestSnapshot = null;
  latestReceivedAt = 0;
}

export async function notifyRestaurantSit({ tableId, seatIdx, orderId = null }) {
  if (!S.uid) return { ok: true, localOnly: true };
  try {
    const res = await fetch("/api/restaurant/sit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: S.uid,
        name: S.profile?.username || "Jogador",
        cityId: currentCity(),
        tableId,
        seatIdx,
        orderId
      })
    });
    const data = await res.json().catch(() => ({}));
    if (data?.snapshot) applyServerRestaurantSnapshot(data.snapshot);
    if (!res.ok || !data?.success) {
      return {
        ok: false,
        status: res.status,
        errorCode: data?.errorCode || null,
        error: data?.error || null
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
    const res = await fetch("/api/restaurant/stand", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    const res = await fetch("/api/restaurant/leave", {
      method: "POST",
      keepalive: Boolean(keepalive),
      headers: { "Content-Type": "application/json" },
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
    const res = await fetch("/api/restaurant/ack-complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
