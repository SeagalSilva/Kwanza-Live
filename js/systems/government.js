// Governo (Government Center) & City Hall system
// Admin: seagalsilva@gmail.com can resize map, add lands, and move map items via drag-and-drop.
// President: Elected by players via voting system. Can issue civic decisions/decrees for the city.
import { db, ref, get, update } from "../firebase.js";
import { S } from "../state.js";
import { emit } from "../bus.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { applyMapConfig } from "../world/map.js";
import { isDraggingMapItem } from "../world/editor.js";
import { syncLandsFromServer } from "./lands.js";
import { syncMarketConfigFromServer, applyServerMarketIfChanged } from "./economy.js";
import { handleServerBannerBroadcast } from "./adSign.js";
import { publishCityPresence } from "./presence.js";
import { forceRestaurantSyncNow } from "./restaurantSync.js";
import { checkAndTriggerBroadcast } from "./notifications.js";

const ADMIN_EMAIL = "seagalsilva@gmail.com";

let lastMapHash = "";
let lastMapUpdatedAt = 0;
let pendingAdminWrites = 0;
let mapSyncTimer = null;

export function getLastMapUpdatedAt() {
  return lastMapUpdatedAt;
}

export function isAdmin() {
  return S.user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

async function getAuthHeaders(extra = {}) {
  const headers = { ...extra };
  try {
    if (S.user && typeof S.user.getIdToken === "function") {
      const token = await S.user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch (_) {}
  return headers;
}

function toSafeRtdbArray(val) {
  if (Array.isArray(val)) return val.filter(Boolean);
  if (val && typeof val === "object") return Object.values(val).filter(Boolean);
  return [];
}

function sanitizeRtdbGovState(state) {
  if (!state || typeof state !== "object") return null;
  return JSON.parse(JSON.stringify({
    president: state.president || null,
    candidates: toSafeRtdbArray(state.candidates),
    votedUids: toSafeRtdbArray(state.votedUids),
    customLands: toSafeRtdbArray(state.customLands),
    cities: toSafeRtdbArray(state.cities),
    playerCities: state.playerCities && typeof state.playerCities === "object" ? state.playerCities : {},
    cityDecrees: state.cityDecrees && typeof state.cityDecrees === "object" ? state.cityDecrees : {},
    cityMaps: state.cityMaps && typeof state.cityMaps === "object" ? state.cityMaps : {},
    mapConfig: state.mapConfig && typeof state.mapConfig === "object" ? state.mapConfig : null,
    signBannerBroadcast: state.signBannerBroadcast && typeof state.signBannerBroadcast === "object" ? state.signBannerBroadcast : null,
    adminBroadcast: state.adminBroadcast && typeof state.adminBroadcast === "object" ? state.adminBroadcast : null,
    updatedAt: Number(state.updatedAt) || Date.now(),
    mapUpdatedAt: Number(state.mapUpdatedAt) || Number(state.updatedAt) || Date.now()
  }));
}

async function mirrorGovStateToRtdb(govState) {
  if (!S.uid || !isAdmin() || !govState || typeof govState !== "object") return false;
  const snapshot = sanitizeRtdbGovState(govState);
  if (!snapshot) return false;

  let ok = false;
  try {
    await update(ref(db, "world/govState"), snapshot);
    ok = true;
  } catch (_) {}

  try {
    await update(ref(db, `users/${S.uid}/save/adminGovState`), snapshot);
    ok = true;
  } catch (_) {}

  return ok;
}

async function readBestRtdbGovState() {
  if (!S.uid) return null;
  let worldSnap = null;
  let adminSnap = null;

  try {
    const s = await get(ref(db, "world/govState"));
    if (s.exists()) worldSnap = s.val();
  } catch (_) {}

  if (isAdmin()) {
    try {
      const s = await get(ref(db, `users/${S.uid}/save/adminGovState`));
      if (s.exists()) adminSnap = s.val();
    } catch (_) {}
  }

  const wTime = Number(worldSnap?.updatedAt) || 0;
  const aTime = Number(adminSnap?.updatedAt) || 0;
  if (aTime > wTime && adminSnap && typeof adminSnap === "object") return adminSnap;
  if (worldSnap && typeof worldSnap === "object") return worldSnap;
  if (adminSnap && typeof adminSnap === "object") return adminSnap;
  return null;
}

function hasMapData(snap) {
  return Boolean(snap && (snap.cityMaps || snap.mapConfig));
}

function getEffectiveMapTs(snap) {
  if (!snap || typeof snap !== "object") return 0;
  const explicit = Number(snap.mapUpdatedAt);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return Number(snap.updatedAt) || 0;
}

function canonicalMapSignature(cityId, activeMap, customLands) {
  const m = activeMap && typeof activeMap === "object" ? activeMap : {};
  const sortedObj = (obj) => {
    if (!obj || typeof obj !== "object") return {};
    const out = {};
    for (const k of Object.keys(obj).sort()) out[k] = obj[k];
    return out;
  };
  const cleanCustom = (Array.isArray(customLands) ? customLands : [])
    .filter((l) => l && l.id)
    .map((l) => ({
      id: String(l.id),
      x0: Number(l.x0) || 20,
      y0: Number(l.y0) || 20,
      priceGold: Number(l.priceGold) || 10
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify({
    cityId,
    width: Number(m.width) || 48,
    height: Number(m.height) || 40,
    publicFarm: m.publicFarm ? { x0: Number(m.publicFarm.x0) || 12, y0: Number(m.publicFarm.y0) || 12 } : { x0: 12, y0: 12 },
    buildings: sortedObj(m.buildings),
    lands: sortedObj(m.lands),
    customLands: cleanCustom
  });
}

async function reconcileGovStateWithRtdb(serverData) {
  if (!S.uid || !serverData || typeof serverData !== "object") return serverData;
  const rtdbSnap = await readBestRtdbGovState();
  if (
    (rtdbSnap?.marketConfig && typeof rtdbSnap.marketConfig === "object") ||
    (rtdbSnap?.animalMarketConfig && typeof rtdbSnap.animalMarketConfig === "object") ||
    (rtdbSnap?.blacksmithConfig && typeof rtdbSnap.blacksmithConfig === "object")
  ) {
    applyServerMarketIfChanged(
      rtdbSnap.marketConfig,
      rtdbSnap.marketUpdatedAt,
      rtdbSnap.animalMarketConfig,
      rtdbSnap.blacksmithConfig
    );
  }
  const serverMapTs = getEffectiveMapTs(serverData);
  const rtdbMapTs = getEffectiveMapTs(rtdbSnap);

  const srvBroadcast = serverData.adminBroadcast && typeof serverData.adminBroadcast === "object" ? serverData.adminBroadcast : null;
  const rtdbBroadcast = rtdbSnap?.adminBroadcast && typeof rtdbSnap.adminBroadcast === "object" ? rtdbSnap.adminBroadcast : null;
  const bestBroadcast = (Number(rtdbBroadcast?.triggeredAt) || 0) > (Number(srvBroadcast?.triggeredAt) || 0)
    ? rtdbBroadcast
    : srvBroadcast;

  if (rtdbSnap && rtdbMapTs > serverMapTs && hasMapData(rtdbSnap)) {
    const merged = {
      ...serverData,
      ...rtdbSnap,
      cities: toSafeRtdbArray(rtdbSnap.cities).length > 0 ? toSafeRtdbArray(rtdbSnap.cities) : serverData.cities,
      candidates: toSafeRtdbArray(serverData.candidates).length > 0 ? toSafeRtdbArray(serverData.candidates) : toSafeRtdbArray(rtdbSnap.candidates),
      votedUids: toSafeRtdbArray(serverData.votedUids).length > 0 ? toSafeRtdbArray(serverData.votedUids) : toSafeRtdbArray(rtdbSnap.votedUids),
      playerCities: { ...(rtdbSnap.playerCities || {}), ...(serverData.playerCities || {}) },
      cityDecrees: { ...(rtdbSnap.cityDecrees || {}), ...(serverData.cityDecrees || {}) },
      customLands: toSafeRtdbArray(rtdbSnap.customLands),
      adminBroadcast: bestBroadcast || null,
      mapUpdatedAt: rtdbMapTs
    };
    const activeCityId =
      S.save?.cityId ||
      (S.uid && merged.playerCities && merged.playerCities[S.uid]) ||
      S.currentCity ||
      merged.cities?.[0]?.id ||
      "kwanza_central";
    const activeMap = (merged.cityMaps && merged.cityMaps[activeCityId]) || merged.mapConfig || null;
    merged.activeCityId = activeCityId;
    if (activeMap) {
      merged.mapConfig = activeMap;
      merged.customLands = toSafeRtdbArray(activeMap.customLands);
    }

    if (isAdmin()) {
      try {
        const headers = await getAuthHeaders({ "Content-Type": "application/json" });
        await fetch("/api/government/admin/restore-map", {
          method: "POST",
          headers,
          body: JSON.stringify({
            adminEmail: S.user?.email,
            uid: S.uid,
            cityId: activeCityId,
            govState: merged
          })
        });
      } catch (_) {}
    }

    return merged;
  }

  if (isAdmin() && serverMapTs > rtdbMapTs && serverMapTs > 1) {
    mirrorGovStateToRtdb(serverData).catch(() => {});
  }

  if (bestBroadcast && bestBroadcast !== srvBroadcast) {
    return { ...serverData, adminBroadcast: bestBroadcast };
  }

  return serverData;
}

export function applyServerMapIfChanged(state, { force = false } = {}) {
  if (!state || typeof state !== "object") return;
  const incomingMapTs = getEffectiveMapTs(state);
  if (!force && incomingMapTs > 0 && lastMapUpdatedAt > 0 && incomingMapTs < lastMapUpdatedAt) {
    return;
  }
  if (incomingMapTs > lastMapUpdatedAt) {
    lastMapUpdatedAt = incomingMapTs;
  }

  const rawCities = toSafeRtdbArray(state.cities);
  const cities = rawCities.length > 0 ? rawCities : null;
  let targetCityId =
    S.save?.cityId ||
    state.cityId ||
    state.activeCityId ||
    (S.uid && state.playerCities && state.playerCities[S.uid]) ||
    S.currentCity ||
    (cities && cities[0]?.id) ||
    "kwanza_central";

  if (cities && !cities.some((c) => c.id === targetCityId)) {
    targetCityId = cities[0].id;
  }
  if (S.currentCity !== targetCityId) {
    S.currentCity = targetCityId;
    publishCityPresence(targetCityId);
  } else {
    S.currentCity = targetCityId;
  }

  const hasCityMap = Boolean(state.cityMaps && state.cityMaps[targetCityId]);
  const activeMap = hasCityMap ? state.cityMaps[targetCityId] : (state.mapConfig || null);
  const rawCustomLands = hasCityMap
    ? toSafeRtdbArray(activeMap?.customLands)
    : toSafeRtdbArray(activeMap?.customLands ?? state.customLands);

  const hash = canonicalMapSignature(targetCityId, activeMap, rawCustomLands);
  if (force || hash !== lastMapHash) {
    lastMapHash = hash;
    applyMapConfig(activeMap, rawCustomLands);
    forceRestaurantSyncNow().catch(() => {});
  }
}

export async function getGovernmentState({ skipSyncGuard = false } = {}) {
  try {
    const params = new URLSearchParams();
    if (S.uid) params.set("uid", S.uid);
    if (S.currentCity) params.set("cityId", S.currentCity);
    const qs = params.toString();
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/government/state${qs ? `?${qs}` : ""}`, { headers });
    if (!res.ok) throw new Error("HTTP error " + res.status);
    const data = await res.json();
    const finalData = await reconcileGovStateWithRtdb(data);
    if (finalData?.signBannerBroadcast && typeof finalData.signBannerBroadcast === "object") {
      handleServerBannerBroadcast(finalData.signBannerBroadcast);
    }
    if (finalData?.adminBroadcast && typeof finalData.adminBroadcast === "object") {
      checkAndTriggerBroadcast(finalData);
    }
    if (skipSyncGuard || (!isDraggingMapItem() && pendingAdminWrites === 0)) {
      applyServerMapIfChanged(finalData);
    }
    return finalData;
  } catch (err) {
    console.warn("[government]", err);
    return {
      president: null,
      candidates: [],
      cities: [
        { id: "kwanza_central", name: "Kwanza Central" },
        { id: "nova_luanda", name: "Nova Luanda" },
        { id: "benguela_sul", name: "Benguela Sul" }
      ],
      playerCities: {},
      cityDecrees: {},
      cityMaps: {},
      customLands: [],
      mapConfig: null
    };
  }
}

export async function syncMapFromServer() {
  if (pendingAdminWrites > 0 || isDraggingMapItem()) return null;
  return await getGovernmentState();
}

export function startMapSync() {
  stopMapSync();
  mapSyncTimer = setInterval(() => {
    syncMapFromServer();
    syncLandsFromServer();
    syncMarketConfigFromServer();
  }, 5000);
}

export function stopMapSync() {
  if (mapSyncTimer) {
    clearInterval(mapSyncTimer);
    mapSyncTimer = null;
  }
  lastMapHash = "";
  lastMapUpdatedAt = 0;
  pendingAdminWrites = 0;
}

export async function voteForCandidate(candidateUid) {
  try {
    const res = await fetch("/api/government/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ voterUid: S.uid, candidateUid })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Vote failed");
    toast(t("gov.voted"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  }
}

export async function registerCandidate() {
  if (!S.profile) return false;
  try {
    const res = await fetch("/api/government/candidate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, name: S.profile.username })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Register failed");
    toast(t("gov.registered"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  }
}

export async function chooseCity(cityId) {
  if (!S.uid) return false;
  try {
    const res = await fetch("/api/government/city", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, cityId })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "City change failed");
    S.currentCity = data.cityId;
    publishCityPresence(data.cityId);
    if (S.save) S.save.cityId = data.cityId;
    update(ref(db), { [`users/${S.uid}/save/cityId`]: data.cityId }).catch(() => {});
    applyServerMapIfChanged(data, { force: true });
    emit("save");
    toast(t("gov.cityChanged"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  }
}

export async function issuePresidentDecree(cityId, title, message) {
  try {
    const res = await fetch("/api/government/president/decree", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, cityId, title, message })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Decree failed");
    toast(t("gov.decreePublished"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  }
}

export async function adminAddLand(landData, cityId = S.currentCity) {
  if (!isAdmin()) {
    toast(t("gov.adminOnly"), "bad");
    return false;
  }
  pendingAdminWrites++;
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/government/admin/add-land", {
      method: "POST",
      headers,
      body: JSON.stringify({
        adminEmail: S.user.email,
        cityId: cityId || S.currentCity,
        uid: S.uid,
        landData
      })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Admin action failed");
    applyServerMapIfChanged(data, { force: true });
    await mirrorGovStateToRtdb(data.govState || data);
    toast(t("gov.landAdded"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  } finally {
    pendingAdminWrites = Math.max(0, pendingAdminWrites - 1);
  }
}

export async function adminUpdateMap(payload) {
  if (!isAdmin()) {
    toast(t("gov.adminOnly"), "bad");
    return false;
  }
  pendingAdminWrites++;
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/government/admin/update-map", {
      method: "POST",
      headers,
      body: JSON.stringify({
        adminEmail: S.user.email,
        cityId: payload?.cityId || S.currentCity,
        uid: S.uid,
        ...payload
      })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Admin map update failed");
    applyServerMapIfChanged(data, { force: true });
    await mirrorGovStateToRtdb(data.govState || data);
    toast(t("gov.mapUpdated"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  } finally {
    pendingAdminWrites = Math.max(0, pendingAdminWrites - 1);
  }
}

export async function adminCreateCity(name) {
  if (!isAdmin()) { toast(t("gov.adminOnly"), "bad"); return false; }
  pendingAdminWrites++;
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/government/admin/city/create", {
      method: "POST",
      headers,
      body: JSON.stringify({ adminEmail: S.user.email, uid: S.uid, name })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Create city failed");
    await mirrorGovStateToRtdb(data.govState || data);
    toast(t("gov.cityCreated"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  } finally {
    pendingAdminWrites = Math.max(0, pendingAdminWrites - 1);
  }
}

export async function adminRenameCity(cityId, name) {
  if (!isAdmin()) { toast(t("gov.adminOnly"), "bad"); return false; }
  pendingAdminWrites++;
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/government/admin/city/rename", {
      method: "POST",
      headers,
      body: JSON.stringify({ adminEmail: S.user.email, uid: S.uid, cityId, name })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Rename city failed");
    await mirrorGovStateToRtdb(data.govState || data);
    toast(t("gov.cityRenamed"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  } finally {
    pendingAdminWrites = Math.max(0, pendingAdminWrites - 1);
  }
}

export async function adminDeleteCity(cityId) {
  if (!isAdmin()) { toast(t("gov.adminOnly"), "bad"); return false; }
  pendingAdminWrites++;
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/government/admin/city/delete", {
      method: "POST",
      headers,
      body: JSON.stringify({ adminEmail: S.user.email, uid: S.uid, cityId })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || "Delete city failed");
    if (S.uid && data.playerCities && data.playerCities[S.uid]) {
      S.currentCity = data.playerCities[S.uid];
    } else if (S.currentCity === cityId && Array.isArray(data.cities) && data.cities[0]?.id) {
      S.currentCity = data.cities[0].id;
    }
    applyServerMapIfChanged(data, { force: true });
    await mirrorGovStateToRtdb(data.govState || data);
    toast(t("gov.cityDeleted"), "good");
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  } finally {
    pendingAdminWrites = Math.max(0, pendingAdminWrites - 1);
  }
}

export async function adminBroadcastNotification(title, message) {
  if (!isAdmin()) {
    toast(t("gov.adminOnly"), "bad");
    return false;
  }
  try {
    const headers = await getAuthHeaders({ "Content-Type": "application/json" });
    const res = await fetch("/api/government/admin/broadcast-notification", {
      method: "POST",
      headers,
      body: JSON.stringify({
        adminEmail: S.user.email,
        uid: S.uid,
        title,
        message
      })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) throw new Error(data?.error || "Broadcast failed");
    const govWithBroadcast = {
      ...(data.govState || {}),
      adminBroadcast: data.broadcast || data.govState?.adminBroadcast || null
    };
    await mirrorGovStateToRtdb(govWithBroadcast);
    if (data.broadcast) {
      try {
        await update(ref(db, "world/govState"), {
          adminBroadcast: data.broadcast,
          updatedAt: Number(govWithBroadcast.updatedAt) || Date.now()
        });
      } catch (_) {}
      checkAndTriggerBroadcast({ adminBroadcast: data.broadcast });
      emit("gov:adminBroadcast", data.broadcast);
    }
    toast(t("notif.sentSuccess"), "good", 4000);
    return data;
  } catch (err) {
    toast(err?.message || t("msg.error"), "bad");
    return false;
  }
}
