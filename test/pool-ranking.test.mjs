import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { dbState } from "../server/db.js";
import { getShiftPoolView, CYCLE_DURATION_MS } from "../server/services/workstationShift.js";
import { getDailyPoolView, recordDailyPoints, getUtcDateKey } from "../server/services/dailyPool.js";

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
  }
});

test("getShiftPoolView returns all active shift participants without rank truncation", () => {
  const now = Date.now();
  const cycleId = Math.floor(now / CYCLE_DURATION_MS);
  const createdUids = [];

  try {
    for (let i = 1; i <= 35; i++) {
      const uid = `__test_shift_rank_${i}_${now}`;
      createdUids.push(uid);
      dbState.workstationUsers[uid] = {
        cycleId,
        name: `Player_${i}`,
        depositedPP: 1000 - i * 10,
        firstDepositedAt: now - (40 - i) * 1000,
        updatedAt: now,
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
    }

    const view = getShiftPoolView(createdUids[34], now);
    const testEntries = view.leaderboard.filter((e) => createdUids.includes(e.uid));

    assert.equal(testEntries.length, 35, "All 35 test shift participants must appear in leaderboard");
    assert.equal(view.participantsCount, view.leaderboard.length, "participantsCount must match full leaderboard length");

    for (let idx = 0; idx < view.leaderboard.length; idx++) {
      assert.equal(view.leaderboard[idx].rank, idx + 1, "Shift ranks must be strictly sequential 1..N");
      if (idx > 0) {
        assert.ok(
          view.leaderboard[idx - 1].depositedPP >= view.leaderboard[idx].depositedPP,
          "Shift leaderboard must stay sorted descending by depositedPP"
        );
      }
    }

    const lastEntry = view.leaderboard.find((e) => e.uid === createdUids[34]);
    assert.ok(lastEntry, "Rank #35 player must be present in returned leaderboard");
    assert.equal(view.myRank, lastEntry.rank, "myRank must match player position even beyond top 25");
  } finally {
    for (const uid of createdUids) {
      delete dbState.workstationUsers[uid];
    }
  }
});

test("getDailyPoolView returns all participants in both top10 and top10pct tiers with exact totals", () => {
  const now = Date.now();
  const todayKey = getUtcDateKey(now);
  const prevUsers = JSON.parse(JSON.stringify(dbState.workstationUsers || {}));
  const prevDay = dbState.dailyPool.days[todayKey]
    ? JSON.parse(JSON.stringify(dbState.dailyPool.days[todayKey]))
    : null;
  const createdUids = [];

  try {
    dbState.workstationUsers = {};
    dbState.dailyPool.days[todayKey] = { settled: false, players: {} };

    // 10 participants (< 11) -> under11 tier, 4% accumulated pool
    for (let i = 1; i <= 10; i++) {
      const uid = `__test_daily_rank_${i}_${now}`;
      createdUids.push(uid);
      recordDailyPoints(uid, `DailyPlayer_${i}`, (300 - i) * 10, now + i, "earned");
    }

    const view10 = getDailyPoolView(createdUids[9], now + 20);
    assert.equal(view10.participantsCount, 10);
    assert.equal(view10.ruleTier, "under11");
    assert.equal(view10.poolPct, 4);
    assert.equal(view10.poolBronze, Math.floor(view10.totalPoints * 0.04));

    // 11th participant -> crosses into top10 tier, 6% accumulated pool
    const uid11 = `__test_daily_rank_11_${now}`;
    createdUids.push(uid11);
    recordDailyPoints(uid11, "DailyPlayer_11", (300 - 11) * 10, now + 11, "earned");
    const view11 = getDailyPoolView(uid11, now + 25);
    assert.equal(view11.participantsCount, 11);
    assert.equal(view11.ruleTier, "top10");
    assert.equal(view11.poolPct, 6);
    assert.equal(view11.poolBronze, Math.floor(view11.totalPoints * 0.06));

    // 25 participants -> top10 tier, 6% accumulated pool
    for (let i = 12; i <= 25; i++) {
      const uid = `__test_daily_rank_${i}_${now}`;
      createdUids.push(uid);
      recordDailyPoints(uid, `DailyPlayer_${i}`, (300 - i) * 10, now + i, "earned");
    }

    const view25 = getDailyPoolView(createdUids[24], now + 50);
    assert.equal(view25.participantsCount, 25);
    assert.equal(view25.ruleTier, "top10");
    assert.equal(view25.poolPct, 6);
    assert.equal(view25.poolBronze, Math.floor(view25.totalPoints * 0.06));
    assert.equal(view25.topCount, 10);
    assert.equal(view25.leaderboard.length, 25, "All 25 daily participants must appear without truncation");
    assert.equal(view25.myRank, 25);
    assert.equal(view25.myInTop, false);
    assert.equal(view25.leaderboard[9].inTop, true);
    assert.equal(view25.leaderboard[10].inTop, false);
    const sum25 = view25.leaderboard.reduce((s, r) => s + r.estimatedBronze, 0);
    assert.equal(sum25, view25.poolBronze, "Sum of all 25 daily estimated rewards must match 6% poolBronze");

    // 100 participants -> still top10 tier, 6% accumulated pool
    for (let i = 26; i <= 100; i++) {
      const uid = `__test_daily_rank_${i}_${now}`;
      createdUids.push(uid);
      recordDailyPoints(uid, `DailyPlayer_${i}`, (300 - i) * 10, now + i, "earned");
    }
    const view100 = getDailyPoolView(createdUids[99], now + 150);
    assert.equal(view100.participantsCount, 100);
    assert.equal(view100.ruleTier, "top10");
    assert.equal(view100.poolPct, 6);
    assert.equal(view100.poolBronze, Math.floor(view100.totalPoints * 0.06));

    // Add 5 more participants -> 105 total (> 100) -> top10pct tier, 11% accumulated pool
    for (let i = 101; i <= 105; i++) {
      const uid = `__test_daily_rank_${i}_${now}`;
      createdUids.push(uid);
      recordDailyPoints(uid, `DailyPlayer_${i}`, (300 - i) * 10, now + i, "earned");
    }

    const view105 = getDailyPoolView(createdUids[104], now + 200);
    assert.equal(view105.participantsCount, 105);
    assert.equal(view105.ruleTier, "top10pct");
    assert.equal(view105.poolPct, 11);
    assert.equal(view105.poolBronze, Math.floor(view105.totalPoints * 0.11));
    assert.equal(view105.topCount, 20);
    assert.equal(view105.leaderboard.length, 105, "All 105 daily participants must appear without 50-row cap");
    assert.equal(view105.myRank, 105);
    assert.equal(view105.myInTop, false);
    assert.equal(view105.leaderboard[19].inTop, true);
    assert.equal(view105.leaderboard[20].inTop, false);
    for (let idx = 0; idx < view105.leaderboard.length; idx++) {
      assert.equal(view105.leaderboard[idx].rank, idx + 1, "Daily ranks must be strictly sequential 1..105");
    }
    const sum105 = view105.leaderboard.reduce((s, r) => s + r.estimatedBronze, 0);
    assert.equal(sum105, view105.poolBronze, "Sum of all 105 daily estimated rewards must match 11% poolBronze");
  } finally {
    dbState.workstationUsers = prevUsers;
    if (prevDay) {
      dbState.dailyPool.days[todayKey] = prevDay;
    } else {
      delete dbState.dailyPool.days[todayKey];
    }
  }
});

test("workstation modal enforces 10-second polling cadence without save-triggered DOM wipes", () => {
  const wsPath = path.join(ROOT_DIR, "js", "ui", "modals", "workstation.js");
  const source = fs.readFileSync(wsPath, "utf8");

  assert.match(source, /const\s+POLL_INTERVAL_MS\s*=\s*10_000\s*;/, "Server polling interval must be 10 seconds");
  assert.match(source, /const\s+CLOCK_INTERVAL_MS\s*=\s*1_000\s*;/, "Local clock display interval must be 1 second");
  assert.match(source, /prevLbScrolls/, "Leaderboard scroll positions must be preserved across 10s updates");

  const offSaveBlock = source.match(/offSave\s*=\s*on\("save",\s*\(\)\s*=>\s*\{[\s\S]*?\}\);/);
  assert.ok(offSaveBlock, "offSave handler must exist");
  assert.ok(!/refreshStatus\s*\(/.test(offSaveBlock[0]), "save listener must not trigger extra server polls");
  assert.ok(!/updateView\s*\(/.test(offSaveBlock[0]), "save listener must not wipe modal DOM");
});
