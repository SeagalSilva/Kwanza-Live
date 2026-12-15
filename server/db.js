import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const ADMIN_EMAIL = "seagalsilva@gmail.com";

export function isAdminEmail(email) {
  return typeof email === "string" && email.trim().toLowerCase() === ADMIN_EMAIL;
}

export const MIN_SEED_PACK = 5;

export function createDefaultMarketConfig() {
  return {
    corn:      { packPrice: 25,  packSize: 5, yield: 2, sell: 4  },
    beans:     { packPrice: 40,  packSize: 5, yield: 2, sell: 7  },
    peanut:    { packPrice: 60,  packSize: 5, yield: 3, sell: 6  },
    cassava:   { packPrice: 100, packSize: 5, yield: 3, sell: 12 },
    banana:    { packPrice: 175, packSize: 5, yield: 4, sell: 15 },
    pineapple: { packPrice: 300, packSize: 5, yield: 4, sell: 28 }
  };
}

export function normalizeMarketConfig(loaded) {
  const def = createDefaultMarketConfig();
  const src = loaded && typeof loaded === "object" ? loaded : {};
  const out = {};
  for (const [id, d] of Object.entries(def)) {
    const row = src[id] && typeof src[id] === "object" ? src[id] : {};
    const packPrice = Number.isFinite(Number(row.packPrice)) ? Math.max(1, Math.round(Number(row.packPrice))) : d.packPrice;
    const packSize = Number.isFinite(Number(row.packSize)) ? Math.max(MIN_SEED_PACK, Math.round(Number(row.packSize))) : d.packSize;
    const cropYield = Number.isFinite(Number(row.yield)) ? Math.max(1, Math.round(Number(row.yield))) : d.yield;
    const sell = Number.isFinite(Number(row.sell)) ? Math.max(1, Math.round(Number(row.sell))) : d.sell;
    out[id] = { packPrice, packSize, yield: cropYield, sell };
  }
  return out;
}

export function createDefaultAnimalMarketConfig() {
  return {
    chicken: { yieldQty: 2, sellPp: 6, feedCostBronze: 15 },
    goat:    { yieldQty: 3, sellPp: 12, feedCostBronze: 35 },
    cow:     { yieldQty: 4, sellPp: 22, feedCostBronze: 75 }
  };
}

export function normalizeAnimalMarketConfig(loaded) {
  const def = createDefaultAnimalMarketConfig();
  const src = loaded && typeof loaded === "object" ? loaded : {};
  const out = {};
  for (const [id, d] of Object.entries(def)) {
    const row = src[id] && typeof src[id] === "object" ? src[id] : {};
    const yieldQty = Number.isFinite(Number(row.yieldQty)) ? Math.max(1, Math.round(Number(row.yieldQty))) : d.yieldQty;
    const sellPp = Number.isFinite(Number(row.sellPp)) ? Math.max(1, Math.round(Number(row.sellPp))) : d.sellPp;
    const feedCostBronze = Number.isFinite(Number(row.feedCostBronze)) ? Math.max(1, Math.round(Number(row.feedCostBronze))) : d.feedCostBronze;
    out[id] = { yieldQty, sellPp, feedCostBronze };
  }
  return out;
}

export function createDefaultBlacksmithConfig() {
  return {
    parts: {
      part_wood_handle:     { craftFeeBronze: 5 },
      part_hardwood_handle: { craftFeeBronze: 12 },
      part_elder_shaft:     { craftFeeBronze: 25 },
      part_copper_head:     { craftFeeBronze: 8 },
      part_iron_ingot:      { craftFeeBronze: 15 },
      part_gold_ingot:      { craftFeeBronze: 30 },
      part_diamond_core:    { craftFeeBronze: 60 }
    },
    tools: {
      tool_pickaxe_wood:          { buyBronze: 60,   craftFeeBronze: 10,  repairFeeBronze: 10 },
      tool_pickaxe_iron:          { buyBronze: 220,  craftFeeBronze: 25,  repairFeeBronze: 25 },
      tool_pickaxe_gold:          { buyBronze: 650,  craftFeeBronze: 55,  repairFeeBronze: 50 },
      tool_pickaxe_diamond:       { buyBronze: 1500, craftFeeBronze: 110, repairFeeBronze: 100 },
      tool_axe_wood:              { buyBronze: 55,   craftFeeBronze: 10,  repairFeeBronze: 10 },
      tool_axe_iron:              { buyBronze: 210,  craftFeeBronze: 20,  repairFeeBronze: 22 },
      tool_axe_gold:              { buyBronze: 620,  craftFeeBronze: 50,  repairFeeBronze: 48 },
      tool_axe_diamond:           { buyBronze: 1450, craftFeeBronze: 100, repairFeeBronze: 95 },
      tool_rod_wood:              { buyBronze: 50,   craftFeeBronze: 8,   repairFeeBronze: 8 },
      tool_rod_iron:              { buyBronze: 190,  craftFeeBronze: 20,  repairFeeBronze: 20 },
      tool_rod_gold:              { buyBronze: 580,  craftFeeBronze: 45,  repairFeeBronze: 42 },
      tool_rod_diamond:           { buyBronze: 1350, craftFeeBronze: 95,  repairFeeBronze: 85 },
      tool_sword_improvised_iron: { buyBronze: 200,  craftFeeBronze: 15,  repairFeeBronze: 25 },
      tool_sword_iron:            { buyBronze: 250,  craftFeeBronze: 30,  repairFeeBronze: 35 },
      tool_sword_gold:            { buyBronze: 700,  craftFeeBronze: 60,  repairFeeBronze: 65 },
      tool_sword_diamond:         { buyBronze: 1600, craftFeeBronze: 120, repairFeeBronze: 125 },
      tool_armor_improvised_iron: { buyBronze: 500,  craftFeeBronze: 20,  repairFeeBronze: 45 },
      tool_armor_iron:            { buyBronze: 300,  craftFeeBronze: 35,  repairFeeBronze: 55 },
      tool_armor_diamond:         { buyBronze: 1800, craftFeeBronze: 140, repairFeeBronze: 150 }
    }
  };
}

export function normalizeBlacksmithConfig(loaded) {
  const def = createDefaultBlacksmithConfig();
  const src = loaded && typeof loaded === "object" ? loaded : {};
  const srcParts = src.parts && typeof src.parts === "object" ? src.parts : {};
  const srcTools = src.tools && typeof src.tools === "object" ? src.tools : {};
  const parts = {};
  for (const [id, d] of Object.entries(def.parts)) {
    const row = srcParts[id] && typeof srcParts[id] === "object" ? srcParts[id] : {};
    const craftFeeBronze = Number.isFinite(Number(row.craftFeeBronze))
      ? Math.max(0, Math.min(10_000_000, Math.round(Number(row.craftFeeBronze))))
      : d.craftFeeBronze;
    parts[id] = { craftFeeBronze };
  }
  const tools = {};
  for (const [id, d] of Object.entries(def.tools)) {
    const row = srcTools[id] && typeof srcTools[id] === "object" ? srcTools[id] : {};
    const buyBronze = Number.isFinite(Number(row.buyBronze))
      ? Math.max(1, Math.min(10_000_000, Math.round(Number(row.buyBronze))))
      : d.buyBronze;
    const craftFeeBronze = Number.isFinite(Number(row.craftFeeBronze))
      ? Math.max(0, Math.min(10_000_000, Math.round(Number(row.craftFeeBronze))))
      : d.craftFeeBronze;
    const repairFeeBronze = Number.isFinite(Number(row.repairFeeBronze))
      ? Math.max(1, Math.min(10_000_000, Math.round(Number(row.repairFeeBronze))))
      : d.repairFeeBronze;
    tools[id] = { buyBronze, craftFeeBronze, repairFeeBronze };
  }
  return { parts, tools };
}

function toList(val) {
  if (Array.isArray(val)) return val.filter((x) => x !== null && x !== undefined);
  if (val && typeof val === "object") return Object.values(val).filter((x) => x !== null && x !== undefined);
  return [];
}

export function createDefaultCityMap(base = null, fallbackCustomLands = []) {
  const defBuildings = {
    workstation: { x: 6, y: 12 },
    government: { x: 18, y: 4 },
    gameMarket: { x: 27, y: 12 },
    bazaar: { x: 34, y: 12 },
    casino: { x: 30, y: 4 },
    mines: { x: 6, y: 4 },
    postOffice: { x: 38, y: 4 },
    restaurant: { x: 13, y: 4 },
    blacksmith: { x: 2, y: 12 }
  };
  const src = base && typeof base === "object" ? base : {};
  const width = Math.max(20, Math.min(200, Math.round(Number(src.width)) || 48));
  const height = Math.max(20, Math.min(200, Math.round(Number(src.height)) || 40));

  const buildings = { ...defBuildings };
  if (src.buildings && typeof src.buildings === "object") {
    for (const [id, pos] of Object.entries(src.buildings)) {
      if (id === "dungeon") continue;
      if (pos && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.y))) {
        buildings[id] = {
          x: Math.max(2, Math.round(Number(pos.x))),
          y: Math.max(2, Math.round(Number(pos.y)))
        };
      }
    }
  }

  const lands = {};
  if (src.lands && typeof src.lands === "object") {
    for (const [id, pos] of Object.entries(src.lands)) {
      if (!pos || typeof pos !== "object") continue;
      const entry = {};
      if (Number.isFinite(Number(pos.x0)) && Number.isFinite(Number(pos.y0))) {
        entry.x0 = Math.max(2, Math.round(Number(pos.x0)));
        entry.y0 = Math.max(2, Math.round(Number(pos.y0)));
      }
      const pGold = Number(pos.priceGold);
      if (Number.isFinite(pGold) && pGold >= 1) {
        entry.priceGold = Math.min(100000, Math.round(pGold));
      }
      if (Object.keys(entry).length > 0) {
        lands[id] = entry;
      }
    }
  }

  const rawCustomLands = src.customLands !== undefined ? toList(src.customLands) : toList(fallbackCustomLands);
  const customLands = rawCustomLands
    .filter((l) => l && l.id)
    .map((l) => ({
      id: String(l.id).trim().slice(0, 12),
      x0: Math.max(2, Math.round(Number(l.x0) || 20)),
      y0: Math.max(2, Math.round(Number(l.y0) || 20)),
      priceGold: Number(l.priceGold) || 10
    }));

  const pfX = Number(src.publicFarm?.x0);
  const pfY = Number(src.publicFarm?.y0);

  return {
    width,
    height,
    publicFarm: {
      x0: Number.isFinite(pfX) ? Math.max(2, Math.round(pfX)) : 12,
      y0: Number.isFinite(pfY) ? Math.max(2, Math.round(pfY)) : 12
    },
    buildings,
    lands,
    customLands,
    updatedAt: Number(src.updatedAt) || 0
  };
}

function createDefaultData() {
  const defaultCities = [
    { id: "kwanza_central", name: "Kwanza Central" },
    { id: "nova_luanda", name: "Nova Luanda" },
    { id: "benguela_sul", name: "Benguela Sul" }
  ];
  const cityMaps = {};
  for (const c of defaultCities) {
    cityMaps[c.id] = createDefaultCityMap();
  }
  return {
    chatMessages: [],
    nextMsgId: 1,
    workstationUsers: {},
    govState: {
      president: null,
      candidates: [],
      votedUids: [],
      customLands: [],
      cities: defaultCities,
      playerCities: {},
      cityDecrees: {},
      cityMaps,
      mapConfig: createDefaultCityMap(),
      updatedAt: 0,
      mapUpdatedAt: 0
    },
    landOperations: {},
    freeSeedVisits: {},
    marketConfig: createDefaultMarketConfig(),
    animalMarketConfig: createDefaultAnimalMarketConfig(),
    blacksmithConfig: createDefaultBlacksmithConfig(),
    marketUpdatedAt: 0,
    dailyPool: {
      days: {},
      pendingSellTx: {}
    },
    casino: {
      machines: {},
      rouletteSessions: {},
      slotSessions: {},
      pendingSpins: {},
      pendingPayouts: {},
      recentWins: []
    },
    mines: {
      byCity: {},
      rocks: {}
    },
    forest: {
      byCity: {},
      trees: {}
    },
    adExemptions: {},
    userMail: {},
    billboardAds: {},
    dungeonUsers: {},
    dungeonDrops: [],
    ptcState: {
      users: {},
      sessions: {},
      pendingClaims: {},
      taskCache: {},
      claimedJtis: {},
      verifiedJtis: {},
      postbackCompletions: {},
      processedPostbackTxs: {}
    },
    restaurant: {
      playerBreadClaims: {},
      playerStock: {}
    },
    usedCaptchaTokens: {},
    rewardsUsers: {},
    groundDrops: {},
    withdrawals: [],
    socialUsers: {},
    parties: {},
    guilds: {},
    missionsUsers: {},
    referrals: {
      codeToUid: {},
      users: {}
    },
    users: {}
  };
}

function resolveDbPath() {
  const localDir = path.join(ROOT_DIR, "data");
  try {
    if (!fs.existsSync(localDir)) fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return path.join(localDir, "server-db.json");
  } catch (_) {
    return path.join("/tmp", "kwanza-server-db.json");
  }
}

const DB_PATH = resolveDbPath();

export function normalizeGovState(loadedGov, defGov = createDefaultData().govState) {
  const gov = loadedGov && typeof loadedGov === "object" ? loadedGov : {};
  const mapCfg = gov.mapConfig && typeof gov.mapConfig === "object" ? gov.mapConfig : {};
  const legacyCustomLands = toList(gov.customLands);
  const rawCities = toList(gov.cities).filter((c) => c && c.id);
  const cities = rawCities.length > 0 ? rawCities : defGov.cities;
  const normalizedLegacyMap = createDefaultCityMap(mapCfg, legacyCustomLands);

  const loadedCityMaps = gov.cityMaps && typeof gov.cityMaps === "object" ? gov.cityMaps : {};
  const cityMaps = {};
  for (const c of cities) {
    if (!c || !c.id) continue;
    if (loadedCityMaps[c.id] && typeof loadedCityMaps[c.id] === "object") {
      cityMaps[c.id] = createDefaultCityMap(loadedCityMaps[c.id], []);
    } else {
      cityMaps[c.id] = createDefaultCityMap(normalizedLegacyMap, legacyCustomLands);
    }
  }

  const primaryId = cities[0]?.id || "kwanza_central";
  const primaryMap = cityMaps[primaryId] || normalizedLegacyMap;

  const hasMapContent = (m) => Boolean(
    m && (
      m.width !== 48 ||
      m.height !== 40 ||
      m.publicFarm?.x0 !== 12 ||
      m.publicFarm?.y0 !== 12 ||
      Object.keys(m.lands || {}).length > 0 ||
      (m.customLands || []).length > 0
    )
  );
  const maxCityMapUpdatedAt = Object.values(cityMaps).reduce(
    (max, m) => Math.max(max, Number(m?.updatedAt) || 0),
    0
  );
  const explicitUpdatedAt = Number(gov.updatedAt);
  const inferredUpdatedAt = Number.isFinite(explicitUpdatedAt) && explicitUpdatedAt > 0
    ? explicitUpdatedAt
    : (maxCityMapUpdatedAt > 0 || Object.keys(loadedCityMaps).length > 0 || Object.keys(mapCfg).length > 0 ? 1 : 0);

  const explicitMapUpdatedAt = Number(gov.mapUpdatedAt);
  const anyEditedMap = Object.values(cityMaps).some(hasMapContent) || cities.length !== 3;
  const inferredMapUpdatedAt = Number.isFinite(explicitMapUpdatedAt) && explicitMapUpdatedAt > 0
    ? explicitMapUpdatedAt
    : (maxCityMapUpdatedAt > 0 ? maxCityMapUpdatedAt : (anyEditedMap ? inferredUpdatedAt : 0));

  return {
    president: gov.president || null,
    candidates: toList(gov.candidates),
    votedUids: toList(gov.votedUids),
    customLands: primaryMap.customLands || legacyCustomLands,
    cities,
    playerCities: gov.playerCities && typeof gov.playerCities === "object" ? gov.playerCities : {},
    cityDecrees: gov.cityDecrees && typeof gov.cityDecrees === "object" ? gov.cityDecrees : {},
    cityMaps,
    mapConfig: primaryMap,
    signBannerBroadcast: gov.signBannerBroadcast && typeof gov.signBannerBroadcast === "object"
      ? gov.signBannerBroadcast
      : null,
    adminBroadcast: gov.adminBroadcast && typeof gov.adminBroadcast === "object"
      ? gov.adminBroadcast
      : null,
    billboardAds: gov.billboardAds && typeof gov.billboardAds === "object" ? gov.billboardAds : {},
    updatedAt: inferredUpdatedAt,
    mapUpdatedAt: inferredMapUpdatedAt
  };
}

function mergeDefaults(loaded) {
  const def = createDefaultData();
  if (!loaded || typeof loaded !== "object") return def;

  const normalizedGov = normalizeGovState(loaded.govState, def.govState);

  const dp = loaded.dailyPool && typeof loaded.dailyPool === "object" ? loaded.dailyPool : {};
  const cas = loaded.casino && typeof loaded.casino === "object" ? loaded.casino : {};

  return {
    chatMessages: Array.isArray(loaded.chatMessages) ? loaded.chatMessages : def.chatMessages,
    nextMsgId: Number(loaded.nextMsgId) || def.nextMsgId,
    workstationUsers: loaded.workstationUsers && typeof loaded.workstationUsers === "object" ? loaded.workstationUsers : {},
    govState: normalizedGov,
    landOperations: loaded.landOperations && typeof loaded.landOperations === "object" ? loaded.landOperations : {},
    freeSeedVisits: loaded.freeSeedVisits && typeof loaded.freeSeedVisits === "object" ? loaded.freeSeedVisits : {},
    marketConfig: normalizeMarketConfig(loaded.marketConfig),
    animalMarketConfig: normalizeAnimalMarketConfig(loaded.animalMarketConfig),
    blacksmithConfig: normalizeBlacksmithConfig(loaded.blacksmithConfig),
    marketUpdatedAt: Number(loaded.marketUpdatedAt) || 0,
    dailyPool: {
      days: dp.days && typeof dp.days === "object" ? dp.days : {},
      pendingSellTx: dp.pendingSellTx && typeof dp.pendingSellTx === "object" ? dp.pendingSellTx : {}
    },
    casino: {
      machines: cas.machines && typeof cas.machines === "object" ? cas.machines : {},
      rouletteSessions: cas.rouletteSessions && typeof cas.rouletteSessions === "object" ? cas.rouletteSessions : {},
      slotSessions: cas.slotSessions && typeof cas.slotSessions === "object" ? cas.slotSessions : {},
      pendingSpins: cas.pendingSpins && typeof cas.pendingSpins === "object" ? cas.pendingSpins : {},
      pendingPayouts: cas.pendingPayouts && typeof cas.pendingPayouts === "object" ? cas.pendingPayouts : {},
      recentWins: Array.isArray(cas.recentWins) ? cas.recentWins : []
    },
    mines: {
      byCity: loaded.mines?.byCity && typeof loaded.mines.byCity === "object" ? loaded.mines.byCity : {},
      rocks: loaded.mines?.rocks && typeof loaded.mines.rocks === "object" ? loaded.mines.rocks : {}
    },
    forest: {
      byCity: loaded.forest?.byCity && typeof loaded.forest.byCity === "object" ? loaded.forest.byCity : {},
      trees: loaded.forest?.trees && typeof loaded.forest.trees === "object" ? loaded.forest.trees : {}
    },
    adExemptions: loaded.adExemptions && typeof loaded.adExemptions === "object" ? loaded.adExemptions : {},
    userMail: loaded.userMail && typeof loaded.userMail === "object" ? loaded.userMail : {},
    billboardAds: loaded.billboardAds && typeof loaded.billboardAds === "object" ? loaded.billboardAds : {},
    dungeonUsers: loaded.dungeonUsers && typeof loaded.dungeonUsers === "object" ? loaded.dungeonUsers : {},
    dungeonDrops: Array.isArray(loaded.dungeonDrops) ? loaded.dungeonDrops : [],
    ptcState: {
      users: loaded.ptcState?.users && typeof loaded.ptcState.users === "object" ? loaded.ptcState.users : {},
      sessions: loaded.ptcState?.sessions && typeof loaded.ptcState.sessions === "object" ? loaded.ptcState.sessions : {},
      pendingClaims: loaded.ptcState?.pendingClaims && typeof loaded.ptcState.pendingClaims === "object" ? loaded.ptcState.pendingClaims : {},
      taskCache: loaded.ptcState?.taskCache && typeof loaded.ptcState.taskCache === "object" ? loaded.ptcState.taskCache : {},
      claimedJtis: loaded.ptcState?.claimedJtis && typeof loaded.ptcState.claimedJtis === "object" ? loaded.ptcState.claimedJtis : {},
      verifiedJtis: loaded.ptcState?.verifiedJtis && typeof loaded.ptcState.verifiedJtis === "object" ? loaded.ptcState.verifiedJtis : {},
      postbackCompletions: loaded.ptcState?.postbackCompletions && typeof loaded.ptcState.postbackCompletions === "object" ? loaded.ptcState.postbackCompletions : {},
      processedPostbackTxs: loaded.ptcState?.processedPostbackTxs && typeof loaded.ptcState.processedPostbackTxs === "object" ? loaded.ptcState.processedPostbackTxs : {}
    },
    restaurant: loaded.restaurant && typeof loaded.restaurant === "object" ? loaded.restaurant : { playerBreadClaims: {}, playerStock: {} },
    usedCaptchaTokens: loaded.usedCaptchaTokens && typeof loaded.usedCaptchaTokens === "object" ? loaded.usedCaptchaTokens : {},
    rewardsUsers: loaded.rewardsUsers && typeof loaded.rewardsUsers === "object" ? loaded.rewardsUsers : {},
    groundDrops: loaded.groundDrops && typeof loaded.groundDrops === "object" ? loaded.groundDrops : {},
    withdrawals: Array.isArray(loaded.withdrawals) ? loaded.withdrawals : [],
    socialUsers: loaded.socialUsers && typeof loaded.socialUsers === "object" ? loaded.socialUsers : {},
    parties: loaded.parties && typeof loaded.parties === "object" ? loaded.parties : {},
    guilds: loaded.guilds && typeof loaded.guilds === "object" ? loaded.guilds : {},
    missionsUsers: loaded.missionsUsers && typeof loaded.missionsUsers === "object" ? loaded.missionsUsers : {},
    referrals: {
      codeToUid: loaded.referrals?.codeToUid && typeof loaded.referrals.codeToUid === "object" ? loaded.referrals.codeToUid : {},
      users: loaded.referrals?.users && typeof loaded.referrals.users === "object" ? loaded.referrals.users : {}
    },
    users: loaded.users && typeof loaded.users === "object" ? loaded.users : {}
  };
}

function loadFromDisk() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, "utf8");
      if (raw.trim()) {
        return mergeDefaults(JSON.parse(raw));
      }
    }
  } catch (err) {
    console.warn("[db] Failed to load server DB, starting with defaults:", err.message);
  }
  const initial = createDefaultData();
  saveToDisk(initial);
  return initial;
}

function saveToDisk(data) {
  try {
    const tmpPath = `${DB_PATH}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmpPath, DB_PATH);
  } catch (err) {
    console.error("[db] Failed to persist server DB:", err.message);
  }
}

export const dbState = loadFromDisk();

export function saveDb() {
  saveToDisk(dbState);
}
