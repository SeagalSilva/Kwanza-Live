import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  dbState,
  createDefaultCityMap,
  createDefaultMarketConfig,
  normalizeGovState,
  normalizeMarketConfig
} from "../server/db.js";
import { getShiftPoolView, CYCLE_DURATION_MS } from "../server/services/workstationShift.js";
import { getDailyPoolView, recordDailyPoints, getUtcDateKey } from "../server/services/dailyPool.js";
import { buildPublicPoolBoardEnvelope, mergeUserPoolLedgerIntoDb } from "../server/services/firebasePoolSync.js";
import { buildRtdbGovSnapshot } from "../server/services/firebaseGovSync.js";
import { applyMapConfig, LAND_META } from "../js/world/map.js";
import { CROPS, applyMarketConfig } from "../js/data/crops.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DB_PATH = path.join(ROOT_DIR, "data", "server-db.json");

let originalDbRaw = null;
let originalDbExisted = false;

before(() => {
  originalDbExisted = fs.existsSync(DB_PATH);
  if (originalDbExisted) {
    originalDbRaw = fs.readFileSync(DB_PATH, "utf8");
  }
});

after(() => {
  if (originalDbExisted && originalDbRaw !== null) {
    fs.writeFileSync(DB_PATH, originalDbRaw, "utf8");
    const parsed = JSON.parse(originalDbRaw);
    dbState.workstationUsers = parsed.workstationUsers || {};
    dbState.dailyPool = parsed.dailyPool || { days: {}, pendingSellTx: {} };
    dbState.marketConfig = normalizeMarketConfig(parsed.marketConfig);
    dbState.marketUpdatedAt = Number(parsed.marketUpdatedAt) || 0;
    dbState.govState = normalizeGovState(parsed.govState);
  }
});

test("public pool board sync produces identical shift and daily ranks for all players across instances", () => {
  const now = Date.now();
  const cycleId = Math.floor(now / CYCLE_DURATION_MS);
  const todayKey = getUtcDateKey(now);
  const prevUsers = JSON.parse(JSON.stringify(dbState.workstationUsers || {}));
  const prevDay = dbState.dailyPool?.days?.[todayKey]
    ? JSON.parse(JSON.stringify(dbState.dailyPool.days[todayKey]))
    : null;

  const uidA = `__test_sync_a_${now}`;
  const uidB = `__test_sync_b_${now}`;
  const uidC = `__test_sync_c_${now}`;

  try {
    // Simulate Instance 1 generating signed public board entries for three players
    // Note: Player B & C tie at 120 PP in Shift, Player B deposited earlier so B must rank above C.
    dbState.workstationUsers[uidA] = {
      cycleId,
      name: "Alice",
      depositedPP: 300,
      firstDepositedAt: now - 30_000,
      updatedAt: now - 30_000,
      readyToClaimBronze: 0,
      history: [],
      claimedShiftCycles: {},
      pendingTx: {},
      pendingClaim: null,
      pendingShiftClaims: {},
      dailyReadyToClaimBronze: 0,
      pendingDailyClaim: null,
      pendingDailyClaims: {},
      claimedDailyDates: {},
      dailyHistory: []
    };
    dbState.workstationUsers[uidB] = {
      ...dbState.workstationUsers[uidA],
      name: "Bruno",
      depositedPP: 120,
      firstDepositedAt: now - 25_000,
      updatedAt: now - 25_000
    };
    dbState.workstationUsers[uidC] = {
      ...dbState.workstationUsers[uidA],
      name: "Carla",
      depositedPP: 120,
      firstDepositedAt: now - 10_000,
      updatedAt: now - 10_000
    };

    dbState.dailyPool.days[todayKey] = { settled: false, players: {} };
    recordDailyPoints(uidA, "Alice", 500, now - 30_000, "deposited");
    recordDailyPoints(uidB, "Bruno", 250, now - 25_000, "earned");
    recordDailyPoints(uidC, "Carla", 90, now - 10_000, "earned");

    const envA = buildPublicPoolBoardEnvelope(uidA, now);
    const envB = buildPublicPoolBoardEnvelope(uidB, now);
    const envC = buildPublicPoolBoardEnvelope(uidC, now);

    assert.ok(envA && envB && envC, "Public board envelopes must be generated");

    // Simulate Cold Instance 2 with empty memory before syncing from Firebase RTDB
    dbState.workstationUsers = {};
    dbState.dailyPool.days[todayKey] = { settled: false, players: {} };

    assert.equal(mergeUserPoolLedgerIntoDb(uidC, envC, now + 100), true);
    assert.equal(mergeUserPoolLedgerIntoDb(uidA, envA, now + 100), true);
    assert.equal(mergeUserPoolLedgerIntoDb(uidB, envB, now + 100), true);

    const shiftForA = getShiftPoolView(uidA, now + 200);
    const shiftForB = getShiftPoolView(uidB, now + 200);
    const shiftForC = getShiftPoolView(uidC, now + 200);

    assert.deepEqual(shiftForA.leaderboard, shiftForB.leaderboard, "Shift leaderboard must be identical for A and B");
    assert.deepEqual(shiftForB.leaderboard, shiftForC.leaderboard, "Shift leaderboard must be identical for B and C");
    assert.equal(shiftForA.leaderboard.map((r) => r.name).join(","), "Alice,Bruno,Carla");
    assert.equal(shiftForA.myRank, 1);
    assert.equal(shiftForB.myRank, 2);
    assert.equal(shiftForC.myRank, 3);

    const dailyForA = getDailyPoolView(uidA, now + 200);
    const dailyForB = getDailyPoolView(uidB, now + 200);
    const dailyForC = getDailyPoolView(uidC, now + 200);

    assert.deepEqual(dailyForA.leaderboard, dailyForB.leaderboard, "Daily leaderboard must be identical for A and B");
    assert.deepEqual(dailyForB.leaderboard, dailyForC.leaderboard, "Daily leaderboard must be identical for B and C");
    assert.equal(dailyForA.leaderboard.map((r) => r.name).join(","), "Alice,Bruno,Carla");
    assert.equal(dailyForA.myRank, 1);
    assert.equal(dailyForB.myRank, 2);
    assert.equal(dailyForC.myRank, 3);
  } finally {
    dbState.workstationUsers = prevUsers;
    if (prevDay) {
      dbState.dailyPool.days[todayKey] = prevDay;
    } else {
      delete dbState.dailyPool.days[todayKey];
    }
  }
});

test("server createDefaultCityMap and normalizeGovState preserve price-only land overrides and custom land prices", () => {
  const cityMap = createDefaultCityMap({
    width: 48,
    height: 40,
    lands: {
      L3: { priceGold: 42 },
      L11: { x0: 14, y0: 25, priceGold: 55 }
    },
    customLands: [{ id: "L11", x0: 14, y0: 25, priceGold: 55 }]
  });

  assert.deepEqual(cityMap.lands.L3, { priceGold: 42 }, "Price-only override for L3 must be preserved without moving");
  assert.deepEqual(cityMap.lands.L11, { x0: 14, y0: 25, priceGold: 55 });

  const gov = normalizeGovState({
    cities: [{ id: "kwanza_central", name: "Kwanza Central" }],
    cityMaps: { kwanza_central: cityMap },
    updatedAt: 123456
  });

  assert.equal(gov.cityMaps.kwanza_central.lands.L3.priceGold, 42);
  applyMapConfig(gov.cityMaps.kwanza_central, gov.cityMaps.kwanza_central.customLands);
  const l3 = LAND_META.find((l) => l.id === "L3");
  const l11 = LAND_META.find((l) => l.id === "L11");
  assert.equal(l3?.priceGold, 42);
  assert.equal(l3?.x0, 40);
  assert.equal(l3?.y0, 24);
  assert.equal(l11?.priceGold, 55);
});

test("market config normalization and cold-instance gov snapshots protect admin-edited prices", () => {
  const prevMarket = JSON.parse(JSON.stringify(dbState.marketConfig || createDefaultMarketConfig()));
  const prevMarketTs = dbState.marketUpdatedAt;

  try {
    const adminEdited = normalizeMarketConfig({
      corn: { packPrice: 1, packSize: 5, yield: 2, sell: 12 },
      pineapple: { packPrice: 160, packSize: 6, yield: 5, sell: 40 }
    });
    assert.equal(adminEdited.corn.packPrice, 1);
    assert.equal(adminEdited.corn.sell, 12);
    assert.equal(adminEdited.pineapple.packPrice, 160);
    assert.equal(adminEdited.pineapple.packSize, 6);

    applyMarketConfig(adminEdited);
    assert.equal(CROPS.corn.packPrice, 1);
    assert.equal(CROPS.corn.sell, 12);
    assert.equal(CROPS.pineapple.packPrice, 160);

    // Cold instance with marketUpdatedAt=0 must NOT stamp default marketConfig over RTDB during map edits
    dbState.marketUpdatedAt = 0;
    const coldGovSnap = buildRtdbGovSnapshot({ cities: [], updatedAt: 999 });
    assert.equal("marketConfig" in coldGovSnap, false, "Cold gov snapshot must not clobber RTDB marketConfig");

    // Warm instance with marketUpdatedAt > 0 includes normalized marketConfig
    dbState.marketConfig = adminEdited;
    dbState.marketUpdatedAt = 5000;
    const warmGovSnap = buildRtdbGovSnapshot({ cities: [], updatedAt: 999 });
    assert.equal(warmGovSnap.marketUpdatedAt, 5000);
    assert.equal(warmGovSnap.marketConfig.corn.packPrice, 1);
  } finally {
    dbState.marketConfig = prevMarket;
    dbState.marketUpdatedAt = prevMarketTs;
    applyMarketConfig(createDefaultMarketConfig());
  }
});
