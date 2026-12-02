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
import {
  getShiftPoolView,
  beginShiftClaim,
  confirmShiftClaim,
  syncUserShiftClaimable,
  CYCLE_DURATION_MS
} from "../server/services/workstationShift.js";
import {
  getDailyPoolView,
  recordDailyPoints,
  getUtcDateKey,
  beginDailyPoolClaim,
  confirmDailyPoolClaim,
  settlePastDailyPools
} from "../server/services/dailyPool.js";
import {
  buildPublicPoolBoardEnvelope,
  buildSignedUserPoolLedger,
  buildUserPoolLedgerPayload,
  mergeUserPoolLedgerIntoDb
} from "../server/services/firebasePoolSync.js";
import { buildRtdbGovSnapshot } from "../server/services/firebaseGovSync.js";
import { mergeRemoteLandOpIntoDb, applyRemoteLandEventIntoDb } from "../server/services/firebaseLandSync.js";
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

test("absent player recovers and claims 30-min Shift prizes after cold restart and keeps unclaimed rows beyond 30 entries", () => {
  const prevUsers = JSON.parse(JSON.stringify(dbState.workstationUsers || {}));
  const prevDays = JSON.parse(JSON.stringify(dbState.dailyPool?.days || {}));

  const depositTime = Date.now() - 2 * 60 * 60 * 1000; // 2 hours ago (4 shift cycles prior)
  const oldCycleId = Math.floor(depositTime / CYCLE_DURATION_MS);
  const returnTime = depositTime + 2 * 60 * 60 * 1000;
  const uidA = `__test_absent_shift_${depositTime}`;

  try {
    dbState.workstationUsers = {};
    dbState.dailyPool.days = {};

    dbState.workstationUsers[uidA] = {
      cycleId: oldCycleId,
      name: "Viajante",
      depositedPP: 200,
      firstDepositedAt: depositTime,
      updatedAt: depositTime,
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

    // Player goes offline right after depositing; RTDB backup was written at depositTime
    const signedLedger = buildSignedUserPoolLedger(uidA, depositTime);
    assert.ok(signedLedger, "Signed ledger must be created at deposit time");

    // Simulate cold server restart 2 hours later
    dbState.workstationUsers = {};
    assert.equal(mergeUserPoolLedgerIntoDb(uidA, signedLedger, returnTime), true);

    const recoveredUser = dbState.workstationUsers[uidA];
    assert.ok(recoveredUser, "Absent user record must be restored");
    const ready = syncUserShiftClaimable(recoveredUser, returnTime);
    assert.equal(ready, 10, "5% of 200 PP = 10 bronze must be claimable after absence");

    // Add 32 newer already-claimed cycles and confirm old unclaimed row inside 7 days is NOT truncated in RTDB payload
    for (let i = 1; i <= 32; i++) {
      recoveredUser.history.unshift({
        cycleId: oldCycleId + i,
        depositedPP: 100,
        bronzeEarned: 5,
        completedAt: returnTime - i * 1000,
        claimed: true,
        claimedAt: returnTime - i * 1000
      });
    }
    const payload = buildUserPoolLedgerPayload(uidA, returnTime);
    assert.ok(
      payload.history.some((r) => r.cycleId === oldCycleId && !r.claimed && r.bronzeEarned === 10),
      "Unclaimed shift reward beyond 30 newer entries must be preserved in RTDB backup"
    );

    const claim = beginShiftClaim(uidA, null, returnTime);
    assert.equal(claim.allowed, true);
    assert.equal(claim.claimedBronze, 10);
    assert.equal(confirmShiftClaim(uidA, claim.claimId, returnTime + 50), true);
    assert.equal(syncUserShiftClaimable(recoveredUser, returnTime + 100), 0);
  } finally {
    dbState.workstationUsers = prevUsers;
    dbState.dailyPool.days = prevDays;
  }
});

test("absent player recovers Daily Pool prize even when day already settled before return, and expires after 7 days", () => {
  const prevUsers = JSON.parse(JSON.stringify(dbState.workstationUsers || {}));
  const prevDays = JSON.parse(JSON.stringify(dbState.dailyPool?.days || {}));

  const now = Date.now();
  const twoDaysAgoMs = now - 2 * 24 * 60 * 60 * 1000;
  const dateD2 = getUtcDateKey(twoDaysAgoMs);
  const uidA = `__test_absent_daily_a_${now}`;
  const uidB = `__test_absent_daily_b_${now}`;

  try {
    // Player A earns 300 PP on D-2 (e.g. from Mines/Forest/Dungeon/Crops) and goes offline before midnight
    dbState.workstationUsers = {};
    dbState.dailyPool.days = {};
    recordDailyPoints(uidA, "Ausente", 300, twoDaysAgoMs, "earned");

    // Public board & private ledger snapshot captured for Player A before going offline (or on D-1 when logging in on another server)
    const envA = buildPublicPoolBoardEnvelope(uidA, twoDaysAgoMs + 60_000);
    assert.ok(envA && envA.payload.recentDaily[dateD2], "Public board envelope must preserve D-2 points");

    // Simulate Cold Instance 2 where Player B also played D-2 and settled D-2 WITHOUT Player A synced yet
    dbState.workstationUsers = {};
    dbState.dailyPool.days = {};
    recordDailyPoints(uidB, "Presente", 500, twoDaysAgoMs + 120_000, "deposited");
    settlePastDailyPools(now);
    assert.equal(dbState.dailyPool.days[dateD2].settled, true, "D-2 must be settled by returning Player B");
    assert.equal(dbState.dailyPool.days[dateD2].players[uidA], undefined, "Player A was absent during settlement");

    // Player A finally returns 2 days later (< 7 days): sync merges Player A's board/ledger
    assert.equal(mergeUserPoolLedgerIntoDb(uidA, envA, now), true);

    const viewA = getDailyPoolView(uidA, now);
    assert.equal(viewA.dailyReadyToClaimBronze, 12, "4% of 300 PP = 12 bronze recovered for absent Player A");
    assert.ok(viewA.unclaimedDates.includes(dateD2), "D-2 must appear in unclaimedDates");

    const claim = beginDailyPoolClaim(uidA, null, now);
    assert.equal(claim.allowed, true);
    assert.equal(claim.claimedBronze, 12);
    assert.deepEqual(claim.claimedDates, [dateD2]);
    assert.equal(confirmDailyPoolClaim(uidA, claim.claimId, now + 50), true);
    assert.equal(getDailyPoolView(uidA, now + 100).dailyReadyToClaimBronze, 0);

    // Verify 7-day unclaimed expiration rule
    const uidExpired = `__test_expired_daily_${now}`;
    const tenDaysAgoMs = now - 10 * 24 * 60 * 60 * 1000;
    const dateD10 = getUtcDateKey(tenDaysAgoMs);
    dbState.workstationUsers[uidExpired] = {
      cycleId: Math.floor(now / CYCLE_DURATION_MS),
      name: "Expirado",
      depositedPP: 0,
      readyToClaimBronze: 0,
      history: [],
      claimedShiftCycles: {},
      pendingTx: {},
      pendingClaim: null,
      pendingShiftClaims: {},
      dailyReadyToClaimBronze: 8,
      pendingDailyClaim: null,
      pendingDailyClaims: {},
      claimedDailyDates: {},
      dailyHistory: [{
        date: dateD10,
        rank: 1,
        participantsCount: 1,
        points: 200,
        bronzeEarned: 8,
        inTop: true,
        tier: "under11",
        settledAt: tenDaysAgoMs,
        claimed: false,
        claimedAt: null
      }]
    };
    const expiredView = getDailyPoolView(uidExpired, now);
    assert.equal(expiredView.dailyReadyToClaimBronze, 0, "Unclaimed prizes older than 7 days must expire");
  } finally {
    dbState.workstationUsers = prevUsers;
    dbState.dailyPool.days = prevDays;
  }
});

test("land mapUpdatedAt stays isolated from gov votes and landOperations sync identically across instances", () => {
  const prevLandOps = JSON.parse(JSON.stringify(dbState.landOperations || {}));
  const prevProcessed = JSON.parse(JSON.stringify(dbState.processedLandEvents || {}));

  try {
    // 1) Untouched map with bumped govState.updatedAt must keep mapUpdatedAt=0 so RTDB map edits always win
    const uneditedWithVoteBump = normalizeGovState({
      cities: [
        { id: "kwanza_central", name: "Kwanza Central" },
        { id: "nova_luanda", name: "Nova Luanda" },
        { id: "benguela_sul", name: "Benguela Sul" }
      ],
      updatedAt: 999999999
    });
    assert.equal(uneditedWithVoteBump.mapUpdatedAt, 0, "Non-map gov updates must not invent a mapUpdatedAt");

    // 2) Admin map edit sets mapUpdatedAt > 0 and snapshot preserves it
    const editedGov = normalizeGovState({
      cities: [
        { id: "kwanza_central", name: "Kwanza Central" },
        { id: "lubizi", name: "Lubizi" }
      ],
      cityMaps: {
        kwanza_central: createDefaultCityMap({ lands: { L1: { x0: 30, y0: 25, priceGold: 25 } } }),
        lubizi: createDefaultCityMap({})
      },
      updatedAt: 5000,
      mapUpdatedAt: 5000
    });
    assert.equal(editedGov.mapUpdatedAt, 5000);
    const rtdbGovSnap = buildRtdbGovSnapshot(editedGov);
    assert.equal(rtdbGovSnap.mapUpdatedAt, 5000);
    assert.equal(rtdbGovSnap.cityMaps.kwanza_central.lands.L1.priceGold, 25);

    // 3) Land operations (mode, animals, shop stock, earnings) merge deterministically across instances
    dbState.landOperations = {};
    dbState.processedLandEvents = {};

    const remoteOp = {
      owner: "owner_1",
      ownerName: "Fazendeiro",
      mode: "bulkShop",
      modeChangedAt: 1000,
      animals: {},
      stock: {
        stk_1: { item: "crop_corn", qty: 5, price: 20, currency: "bronze" },
        stk_2: { item: "crop_beans", qty: 3, price: 30, currency: "bronze" }
      },
      luckPrice: 5,
      luckCurrency: "bronze",
      pendingEarnings: { bronze: 0, silver: 0, gold: 0 },
      updatedAt: 2000
    };

    assert.equal(mergeRemoteLandOpIntoDb("L1", remoteOp, "owner_1"), true);
    // Stale overwrite with older updatedAt must be rejected
    assert.equal(mergeRemoteLandOpIntoDb("L1", { ...remoteOp, mode: "farm", updatedAt: 1500 }, "owner_1"), false);
    assert.equal(dbState.landOperations.L1.mode, "bulkShop");

    // Buyer purchase event on another instance applies idempotently and removes bought item + credits earnings
    const ev = {
      action: "buyBulk",
      landId: "L1",
      ownerUid: "owner_1",
      stockKey: "stk_1",
      price: 20,
      currency: "bronze",
      ts: 2500
    };
    assert.equal(applyRemoteLandEventIntoDb("ev_2500_abc", ev), true);
    assert.equal(applyRemoteLandEventIntoDb("ev_2500_abc", ev), false, "Duplicate event must be ignored");
    assert.equal(dbState.landOperations.L1.stock.stk_1, undefined);
    assert.equal(dbState.landOperations.L1.stock.stk_2.qty, 3);
    assert.equal(dbState.landOperations.L1.pendingEarnings.bronze, 20);
  } finally {
    dbState.landOperations = prevLandOps;
    dbState.processedLandEvents = prevProcessed;
  }
});

