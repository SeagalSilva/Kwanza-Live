import { Router } from "express";
import { dbState, saveDb, createDefaultCityMap, normalizeGovState } from "../db.js";
import {
  authorizeAdminRequest,
  extractBearerToken,
  fetchGovStateFromRtdb,
  pushGovStateToRtdb
} from "../services/firebaseGovSync.js";

const router = Router();

const BUILDING_DIMS = {
  workstation: { w: 6, h: 4 },
  government:  { w: 6, h: 4 },
  gameMarket:  { w: 5, h: 4 },
  bazaar:      { w: 7, h: 4 },
  casino:      { w: 6, h: 4 },
  mines:       { w: 6, h: 4 },
  postOffice:  { w: 6, h: 4 },
  restaurant:  { w: 5, h: 4 },
  blacksmith:  { w: 4, h: 4 }
};

let lastRtdbSyncMs = 0;

function nextGovTimestamp() {
  const cur = Number(dbState.govState.updatedAt) || 0;
  const next = Math.max(Date.now(), cur + 1);
  dbState.govState.updatedAt = next;
  return next;
}

function nextMapTimestamp() {
  const curMap = Number(dbState.govState.mapUpdatedAt) || 0;
  const curGov = Number(dbState.govState.updatedAt) || 0;
  const next = Math.max(Date.now(), curMap + 1, curGov + 1);
  dbState.govState.mapUpdatedAt = next;
  dbState.govState.updatedAt = next;
  return next;
}

function resolveValidCityId(preferredId, uid, preferPlayerCity = false) {
  const cities = dbState.govState.cities || [];
  const fallbackId = cities[0]?.id || "kwanza_central";
  const playerCityId = uid ? dbState.govState.playerCities?.[String(uid)] : null;
  const candidates = preferPlayerCity
    ? [playerCityId, preferredId, fallbackId]
    : [preferredId, playerCityId, fallbackId];

  for (const cid of candidates) {
    if (cid && cities.some((c) => c.id === cid)) return cid;
  }
  return fallbackId;
}

function ensureCityMap(cityId) {
  if (!dbState.govState.cityMaps || typeof dbState.govState.cityMaps !== "object") {
    dbState.govState.cityMaps = {};
  }
  const targetId = resolveValidCityId(cityId);
  if (!dbState.govState.cityMaps[targetId]) {
    dbState.govState.cityMaps[targetId] = createDefaultCityMap();
  }
  if (!dbState.govState.cityMaps[targetId].buildings || typeof dbState.govState.cityMaps[targetId].buildings !== "object") {
    dbState.govState.cityMaps[targetId].buildings = createDefaultCityMap().buildings;
  }
  if (!dbState.govState.cityMaps[targetId].lands || typeof dbState.govState.cityMaps[targetId].lands !== "object") {
    dbState.govState.cityMaps[targetId].lands = {};
  }
  if (!Array.isArray(dbState.govState.cityMaps[targetId].customLands)) {
    dbState.govState.cityMaps[targetId].customLands = [];
  }
  return { cityId: targetId, cityMap: dbState.govState.cityMaps[targetId] };
}

function ensureAllCityMaps() {
  for (const c of dbState.govState.cities || []) {
    if (c && c.id) ensureCityMap(c.id);
  }
}

function syncLegacyPrimaryMap(targetId, cityMap) {
  const primaryId = dbState.govState.cities?.[0]?.id || "kwanza_central";
  if (targetId === primaryId) {
    dbState.govState.mapConfig = cityMap;
    dbState.govState.customLands = cityMap.customLands || [];
  }
}

async function maybeHydrateFromRtdb(req) {
  const now = Date.now();
  const curMapTs = Number(dbState.govState.mapUpdatedAt) || 0;
  const curUpdatedAt = Number(dbState.govState.updatedAt) || 0;
  // Avoid hammering RTDB on every 5s poll once hydrated with a valid map, unless mapUpdatedAt is still 0
  if (curMapTs > 0 && now - lastRtdbSyncMs < 5_000) return;

  const idToken = extractBearerToken(req);
  const adminUid = req.query?.uid || req.body?.uid || "";
  const rtdbGov = await fetchGovStateFromRtdb({ idToken, adminUid });
  if (!rtdbGov || typeof rtdbGov !== "object") return;
  lastRtdbSyncMs = now;

  const normalizedRtdb = normalizeGovState(rtdbGov, dbState.govState);
  const rtdbMapTs = Number(normalizedRtdb.mapUpdatedAt) || 0;
  const rtdbUpdatedAt = Number(normalizedRtdb.updatedAt) || 0;
  let dirty = false;

  if (rtdbMapTs > curMapTs) {
    dbState.govState.cities = normalizedRtdb.cities;
    dbState.govState.cityMaps = normalizedRtdb.cityMaps;
    dbState.govState.mapConfig = normalizedRtdb.mapConfig;
    dbState.govState.customLands = normalizedRtdb.customLands;
    dbState.govState.mapUpdatedAt = rtdbMapTs;
    dbState.govState.updatedAt = Math.max(curUpdatedAt, rtdbMapTs);
    ensureAllCityMaps();
    dirty = true;
  }

  if (rtdbUpdatedAt > curUpdatedAt) {
    dbState.govState.president = normalizedRtdb.president;
    dbState.govState.candidates = normalizedRtdb.candidates;
    dbState.govState.votedUids = normalizedRtdb.votedUids;
    dbState.govState.cityDecrees = normalizedRtdb.cityDecrees;
    dbState.govState.playerCities = {
      ...(normalizedRtdb.playerCities || {}),
      ...(dbState.govState.playerCities || {})
    };
    if (
      normalizedRtdb.signBannerBroadcast &&
      Number(normalizedRtdb.signBannerBroadcast.triggeredAt || 0) >
      Number(dbState.govState.signBannerBroadcast?.triggeredAt || 0)
    ) {
      dbState.govState.signBannerBroadcast = normalizedRtdb.signBannerBroadcast;
    }
    if (
      normalizedRtdb.adminBroadcast &&
      Number(normalizedRtdb.adminBroadcast.triggeredAt || 0) >
      Number(dbState.govState.adminBroadcast?.triggeredAt || 0)
    ) {
      dbState.govState.adminBroadcast = normalizedRtdb.adminBroadcast;
    }
    dbState.govState.updatedAt = rtdbUpdatedAt;
    dirty = true;
  }

  if (
    normalizedRtdb.adminBroadcast &&
    Number(normalizedRtdb.adminBroadcast.triggeredAt || 0) >
    Number(dbState.govState.adminBroadcast?.triggeredAt || 0)
  ) {
    dbState.govState.adminBroadcast = normalizedRtdb.adminBroadcast;
    dbState.govState.updatedAt = Math.max(Number(dbState.govState.updatedAt) || 0, rtdbUpdatedAt);
    dirty = true;
  }

  const rtdbMarketTs = Number(rtdbGov.marketUpdatedAt) || 0;
  if (
    (rtdbGov.marketConfig || rtdbGov.animalMarketConfig || rtdbGov.blacksmithConfig) &&
    rtdbMarketTs > (Number(dbState.marketUpdatedAt) || 0)
  ) {
    const { normalizeMarketConfig, normalizeAnimalMarketConfig, normalizeBlacksmithConfig } = await import("../db.js");
    if (rtdbGov.marketConfig && typeof rtdbGov.marketConfig === "object") {
      dbState.marketConfig = normalizeMarketConfig(rtdbGov.marketConfig);
    }
    if (rtdbGov.animalMarketConfig && typeof rtdbGov.animalMarketConfig === "object") {
      dbState.animalMarketConfig = normalizeAnimalMarketConfig(rtdbGov.animalMarketConfig);
    }
    if (rtdbGov.blacksmithConfig && typeof rtdbGov.blacksmithConfig === "object") {
      dbState.blacksmithConfig = normalizeBlacksmithConfig(rtdbGov.blacksmithConfig);
    }
    dbState.marketUpdatedAt = rtdbMarketTs;
    dirty = true;
  }

  if (dirty) {
    saveDb();
  }
}

router.get("/state", async (req, res) => {
  await maybeHydrateFromRtdb(req);
  ensureAllCityMaps();
  const activeCityId = resolveValidCityId(req.query?.cityId, req.query?.uid, true);
  const { cityMap } = ensureCityMap(activeCityId);
  res.json({
    ...dbState.govState,
    activeCityId,
    mapConfig: cityMap,
    customLands: cityMap.customLands || [],
    serverTimeUtc: Date.now()
  });
});

router.post("/admin/restore-map", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }
  const incoming = req.body?.govState;
  if (!incoming || typeof incoming !== "object") {
    return res.status(400).json({ error: "Invalid govState payload" });
  }

  const normalized = normalizeGovState(incoming, dbState.govState);
  const curMapTs = Number(dbState.govState.mapUpdatedAt) || 0;
  const incMapTs = Number(normalized.mapUpdatedAt) || Number(normalized.updatedAt) || 0;

  if (incMapTs >= curMapTs) {
    dbState.govState = normalized;
    if (!dbState.govState.mapUpdatedAt) dbState.govState.mapUpdatedAt = incMapTs;
    ensureAllCityMaps();
    saveDb();
    await pushGovStateToRtdb(dbState.govState, {
      idToken: auth.idToken,
      adminUid: auth.uid || req.body?.uid
    });
  }

  const activeCityId = resolveValidCityId(req.body?.cityId, req.body?.uid, true);
  const { cityMap } = ensureCityMap(activeCityId);
  res.json({
    success: true,
    restored: incMapTs >= curMapTs,
    ...dbState.govState,
    activeCityId,
    cityId: activeCityId,
    mapConfig: cityMap,
    customLands: cityMap.customLands || []
  });
});

router.post("/admin/update-map", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }

  const { cityId, uid, width, height, publicFarm, buildings, lands } = req.body || {};
  const targetId = resolveValidCityId(cityId, uid, false);
  const { cityMap: cfg } = ensureCityMap(targetId);

  if (width !== undefined && Number.isFinite(Number(width))) {
    cfg.width = Math.max(20, Math.min(200, Math.round(Number(width))));
  }
  if (height !== undefined && Number.isFinite(Number(height))) {
    cfg.height = Math.max(20, Math.min(200, Math.round(Number(height))));
  }

  if (publicFarm && typeof publicFarm === "object") {
    const x0 = Number(publicFarm.x0);
    const y0 = Number(publicFarm.y0);
    if (Number.isFinite(x0) && Number.isFinite(y0)) {
      const maxX = Math.max(2, cfg.width - 2 - 7);
      const maxY = Math.max(2, cfg.height - 2 - 6);
      cfg.publicFarm = {
        x0: Math.max(2, Math.min(maxX, Math.round(x0))),
        y0: Math.max(2, Math.min(maxY, Math.round(y0)))
      };
    }
  }

  if (buildings && typeof buildings === "object") {
    delete cfg.buildings.dungeon;
    for (const [id, pos] of Object.entries(buildings)) {
      if (id === "dungeon") continue;
      if (pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y))) {
        const dims = BUILDING_DIMS[id] || { w: 6, h: 4 };
        const maxX = Math.max(2, cfg.width - 2 - dims.w);
        const maxY = Math.max(2, cfg.height - 3 - dims.h);
        cfg.buildings[id] = {
          x: Math.max(2, Math.min(maxX, Math.round(Number(pos.x)))),
          y: Math.max(2, Math.min(maxY, Math.round(Number(pos.y))))
        };
      }
    }
  }

  if (lands && typeof lands === "object") {
    for (const [id, pos] of Object.entries(lands)) {
      if (pos && Number.isFinite(Number(pos.x0)) && Number.isFinite(Number(pos.y0))) {
        const maxX = Math.max(2, cfg.width - 2 - 6);
        const maxY = Math.max(2, cfg.height - 2 - 6);
        const cleanPos = {
          x0: Math.max(2, Math.min(maxX, Math.round(Number(pos.x0)))),
          y0: Math.max(2, Math.min(maxY, Math.round(Number(pos.y0))))
        };
        const prevLand = cfg.lands[id] && typeof cfg.lands[id] === "object" ? cfg.lands[id] : {};
        cfg.lands[id] = { ...prevLand, ...cleanPos };
        const custom = cfg.customLands.find((l) => l.id === id);
        if (custom) {
          custom.x0 = cleanPos.x0;
          custom.y0 = cleanPos.y0;
        }
      }
    }
  }

  const ts = nextMapTimestamp();
  cfg.updatedAt = ts;
  syncLegacyPrimaryMap(targetId, cfg);
  saveDb();
  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || uid
  });

  res.json({
    success: true,
    cityId: targetId,
    activeCityId: targetId,
    updatedAt: ts,
    mapUpdatedAt: ts,
    cities: dbState.govState.cities,
    playerCities: dbState.govState.playerCities,
    cityMaps: dbState.govState.cityMaps,
    mapConfig: cfg,
    customLands: cfg.customLands || [],
    govState: dbState.govState
  });
});

router.post("/candidate", (req, res) => {
  const { uid, name } = req.body || {};
  if (!uid || !name) return res.status(400).json({ error: "Missing uid or name" });

  if (!dbState.govState.candidates.some((c) => c.uid === uid)) {
    dbState.govState.candidates.push({ uid: String(uid), name: String(name).slice(0, 16), votes: 0 });
    nextGovTimestamp();
    saveDb();
  }
  res.json({ success: true, candidates: dbState.govState.candidates });
});

router.post("/vote", (req, res) => {
  const { voterUid, candidateUid } = req.body || {};
  if (!voterUid || !candidateUid) return res.status(400).json({ error: "Missing IDs" });

  const voterKey = String(voterUid);
  if (dbState.govState.votedUids.includes(voterKey)) {
    return res.status(400).json({ error: "Already voted" });
  }

  const cand = dbState.govState.candidates.find((c) => c.uid === candidateUid);
  if (!cand) return res.status(404).json({ error: "Candidate not found" });

  cand.votes = (cand.votes || 0) + 1;
  dbState.govState.votedUids.push(voterKey);

  dbState.govState.candidates.sort((a, b) => b.votes - a.votes);
  const currentPresVotes = dbState.govState.candidates.find((c) => c.uid === dbState.govState.president?.uid)?.votes || 0;
  if (!dbState.govState.president || dbState.govState.candidates[0].votes >= currentPresVotes) {
    dbState.govState.president = {
      uid: dbState.govState.candidates[0].uid,
      name: dbState.govState.candidates[0].name
    };
  }

  nextGovTimestamp();
  saveDb();
  res.json({
    success: true,
    president: dbState.govState.president,
    candidates: dbState.govState.candidates
  });
});

router.post("/city", (req, res) => {
  const { uid, cityId } = req.body || {};
  if (!uid || !cityId) return res.status(400).json({ error: "Missing uid or cityId" });
  if (!dbState.govState.cities.some((c) => c.id === cityId)) {
    return res.status(404).json({ error: "City not found" });
  }
  const cleanCityId = String(cityId);
  dbState.govState.playerCities[String(uid)] = cleanCityId;
  const { cityMap } = ensureCityMap(cleanCityId);
  const ts = nextGovTimestamp();
  saveDb();
  res.json({
    success: true,
    cityId: cleanCityId,
    activeCityId: cleanCityId,
    updatedAt: ts,
    mapUpdatedAt: Number(dbState.govState.mapUpdatedAt) || 0,
    cities: dbState.govState.cities,
    playerCities: dbState.govState.playerCities,
    cityMaps: dbState.govState.cityMaps,
    mapConfig: cityMap,
    customLands: cityMap.customLands || []
  });
});

router.post("/admin/city/create", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }
  const cleanName = String(req.body?.name || "").trim().slice(0, 32);
  if (!cleanName) return res.status(400).json({ error: "City name required" });

  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "city";
  let id = slug;
  let n = 2;
  while (dbState.govState.cities.some((c) => c.id === id)) {
    id = `${slug}_${n++}`;
  }
  const ts = nextMapTimestamp();
  const createdCity = { id, name: cleanName, createdAt: Date.now() };
  dbState.govState.cities.push(createdCity);
  if (!dbState.govState.cityMaps || typeof dbState.govState.cityMaps !== "object") {
    dbState.govState.cityMaps = {};
  }
  dbState.govState.cityMaps[id] = { ...createDefaultCityMap(), updatedAt: ts };
  saveDb();
  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || req.body?.uid
  });
  res.json({
    success: true,
    updatedAt: ts,
    mapUpdatedAt: ts,
    createdCity,
    cities: dbState.govState.cities,
    cityMaps: dbState.govState.cityMaps,
    govState: dbState.govState
  });
});

router.post("/admin/city/rename", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }
  const { cityId, name } = req.body || {};
  const cleanName = String(name || "").trim().slice(0, 32);
  if (!cleanName) return res.status(400).json({ error: "City name required" });

  const city = dbState.govState.cities.find((c) => c.id === cityId);
  if (!city) return res.status(404).json({ error: "City not found" });
  city.name = cleanName;
  const ts = nextMapTimestamp();
  saveDb();
  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || req.body?.uid
  });
  res.json({
    success: true,
    updatedAt: ts,
    mapUpdatedAt: ts,
    cities: dbState.govState.cities,
    cityMaps: dbState.govState.cityMaps,
    govState: dbState.govState
  });
});

router.post("/admin/city/delete", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }
  const { cityId } = req.body || {};
  if (dbState.govState.cities.length <= 1) {
    return res.status(400).json({ error: "At least one city must exist" });
  }
  const idx = dbState.govState.cities.findIndex((c) => c.id === cityId);
  if (idx === -1) return res.status(404).json({ error: "City not found" });

  dbState.govState.cities.splice(idx, 1);
  delete dbState.govState.cityDecrees[cityId];
  if (dbState.govState.cityMaps) {
    delete dbState.govState.cityMaps[cityId];
  }
  const fallbackId = dbState.govState.cities[0].id;
  for (const [uid, cid] of Object.entries(dbState.govState.playerCities)) {
    if (cid === cityId) dbState.govState.playerCities[uid] = fallbackId;
  }
  const { cityMap: fallbackMap } = ensureCityMap(fallbackId);
  syncLegacyPrimaryMap(fallbackId, fallbackMap);
  const ts = nextMapTimestamp();
  saveDb();
  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || req.body?.uid
  });
  res.json({
    success: true,
    updatedAt: ts,
    mapUpdatedAt: ts,
    cities: dbState.govState.cities,
    playerCities: dbState.govState.playerCities,
    cityDecrees: dbState.govState.cityDecrees,
    cityMaps: dbState.govState.cityMaps,
    mapConfig: fallbackMap,
    customLands: fallbackMap.customLands || [],
    govState: dbState.govState
  });
});

router.post("/president/decree", (req, res) => {
  const { uid, cityId, title, message } = req.body || {};
  if (!dbState.govState.president || dbState.govState.president.uid !== uid) {
    return res.status(403).json({ error: "Only the elected president can issue decrees" });
  }
  const cleanTitle = String(title || "").trim().slice(0, 60);
  const cleanMsg = String(message || "").trim().slice(0, 200);
  if (!cleanTitle || !cleanMsg) {
    return res.status(400).json({ error: "Title and message are required" });
  }
  const targetCity = dbState.govState.cities.some((c) => c.id === cityId)
    ? cityId
    : (dbState.govState.cities[0]?.id || "kwanza_central");
  dbState.govState.cityDecrees[targetCity] = {
    title: cleanTitle,
    message: cleanMsg,
    byName: dbState.govState.president.name,
    updatedAt: Date.now()
  };
  nextGovTimestamp();
  saveDb();
  res.json({ success: true, cityDecrees: dbState.govState.cityDecrees });
});

router.post("/admin/add-land", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }
  const { cityId, uid, landData } = req.body || {};
  if (!landData || !landData.id) {
    return res.status(400).json({ error: "Invalid land data" });
  }

  const targetId = resolveValidCityId(cityId, uid, false);
  const { cityMap } = ensureCityMap(targetId);

  const cleanId = String(landData.id).trim().replace(/[.#$\[\]/]/g, "_").slice(0, 12);
  if (!cleanId) return res.status(400).json({ error: "Invalid land ID" });
  const maxX = Math.max(2, cityMap.width - 2 - 6);
  const maxY = Math.max(2, cityMap.height - 2 - 6);

  // x0 / y0 / priceGold are each optional. Sending only { id, priceGold } reprices
  // a land (including default L1-L10) without moving it.
  const isSet = (v) => v !== undefined && v !== null && v !== "";
  const hasX = isSet(landData.x0), hasY = isSet(landData.y0), hasPrice = isSet(landData.priceGold);
  const x0 = hasX ? Math.max(2, Math.min(maxX, Math.round(Number(landData.x0)))) : undefined;
  const y0 = hasY ? Math.max(2, Math.min(maxY, Math.round(Number(landData.y0)))) : undefined;
  const price = hasPrice ? Math.min(100000, Math.round(Number(landData.priceGold))) : undefined;
  if (hasX && !Number.isFinite(x0)) return res.status(400).json({ error: "Invalid x0" });
  if (hasY && !Number.isFinite(y0)) return res.status(400).json({ error: "Invalid y0" });
  if (hasPrice && (!Number.isFinite(price) || price < 1)) return res.status(400).json({ error: "Invalid price" });
  if (!hasX && !hasY && !hasPrice) return res.status(400).json({ error: "Nothing to update" });

  const existing = cityMap.customLands.find((l) => l.id === cleanId);
  const known = !!existing || !!cityMap.lands[cleanId];
  if (existing) {
    if (hasX) existing.x0 = x0;
    if (hasY) existing.y0 = y0;
    if (hasPrice) existing.priceGold = price;
  } else if (hasX && hasY && !known) {
    // Genuinely new plot: needs a position.
    cityMap.customLands.push({ id: cleanId, x0, y0, priceGold: hasPrice ? price : 10 });
  }

  // Overrides for every land id (default or custom). Keep fields not sent this time.
  const ov = { ...(cityMap.lands[cleanId] || {}) };
  if (existing) {
    ov.x0 = existing.x0; ov.y0 = existing.y0; ov.priceGold = existing.priceGold;
  } else {
    if (hasX) ov.x0 = x0;
    if (hasY) ov.y0 = y0;
    if (hasPrice) ov.priceGold = price;
  }
  cityMap.lands[cleanId] = ov;
  const ts = nextMapTimestamp();
  cityMap.updatedAt = ts;
  syncLegacyPrimaryMap(targetId, cityMap);
  saveDb();
  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || uid
  });
  res.json({
    success: true,
    cityId: targetId,
    activeCityId: targetId,
    updatedAt: ts,
    mapUpdatedAt: ts,
    cities: dbState.govState.cities,
    playerCities: dbState.govState.playerCities,
    cityMaps: dbState.govState.cityMaps,
    customLands: cityMap.customLands,
    mapConfig: cityMap,
    govState: dbState.govState
  });
});

router.post("/admin/trigger-banner", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }

  const triggeredAt = Date.now();
  const broadcast = {
    id: `${triggeredAt}_${Math.random().toString(36).slice(2, 7)}`,
    triggeredAt,
    countdownMs: 10000,
    labelKey: "ad.signTitle",
    byUid: auth.uid || ""
  };

  dbState.govState.signBannerBroadcast = broadcast;
  nextGovTimestamp();
  saveDb();

  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || req.body?.uid
  });

  res.json({
    success: true,
    broadcast,
    govState: dbState.govState
  });
});

router.post("/admin/broadcast-notification", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ error: auth.error || "Unauthorized admin" });
  }

  const { title, message } = req.body || {};
  const cleanTitle = String(title || "Kwanza Live").trim().slice(0, 60);
  const cleanMsg = String(message || "").trim().slice(0, 250);
  if (!cleanMsg) {
    return res.status(400).json({ success: false, error: "Message required" });
  }

  const triggeredAt = Date.now();
  const broadcast = {
    id: `notif_${triggeredAt}_${Math.random().toString(36).slice(2, 7)}`,
    triggeredAt,
    title: cleanTitle,
    message: cleanMsg,
    byUid: auth.uid || ""
  };

  dbState.govState.adminBroadcast = broadcast;
  nextGovTimestamp();
  saveDb();

  await pushGovStateToRtdb(dbState.govState, {
    idToken: auth.idToken,
    adminUid: auth.uid || req.body?.uid
  });

  res.json({
    success: true,
    broadcast,
    govState: dbState.govState
  });
});

export default router;
