import { test } from "node:test";
import assert from "node:assert/strict";
import { syncUserShiftClaimable, settleAllExpiredWorkstationShifts, CYCLE_DURATION_MS } from "../server/services/workstationShift.js";
import { syncUserDailyClaimable, settlePastDailyPools, recordDailyPoints } from "../server/services/dailyPool.js";
import { ensureWorkstationUserRecord } from "../server/services/dailyPool.js";

test("shift pool prizes accumulate and are claimable immediately when settled", () => {
  const uid = "__test_shift_expire_" + Date.now();
  const user = ensureWorkstationUserRecord(uid);
  const now = Date.now();
  const pastCycleId = Math.floor(now / CYCLE_DURATION_MS) - 2;
  
  user.history = [{
    cycleId: pastCycleId,
    depositedPP: 100,
    bronzeEarned: 5,
    completedAt: now - 1000, // 1 second ago (within 1 week)
    claimed: false
  }];

  const ready = syncUserShiftClaimable(user, now);
  assert.equal(ready, 5, "Unclaimed recent shift prize should be immediately claimable");
});

test("shift pool prizes older than 1 week without collection are permanently pruned", () => {
  const uid = "__test_shift_old_" + Date.now();
  const user = ensureWorkstationUserRecord(uid);
  const now = Date.now();
  const oldCompletedAt = now - (8 * 24 * 60 * 60 * 1000); // 8 days ago (> 1 week)

  user.history = [{
    cycleId: 12345,
    depositedPP: 100,
    bronzeEarned: 5,
    completedAt: oldCompletedAt,
    claimed: false
  }];

  const ready = syncUserShiftClaimable(user, now);
  assert.equal(ready, 0, "Shift prizes older than 7 days must expire and be pruned permanently");
  assert.equal(user.history.length, 0, "Expired uncollected shift history row must be deleted from server");
});

test("daily pool prizes older than 1 week without collection are permanently pruned", () => {
  const uid = "__test_daily_old_" + Date.now();
  const user = ensureWorkstationUserRecord(uid);
  const now = Date.now();
  const oldSettledAt = now - (8 * 24 * 60 * 60 * 1000); // 8 days ago (> 1 week)

  user.dailyHistory = [{
    date: "2026-11-20",
    rank: 1,
    participantsCount: 5,
    points: 100,
    bronzeEarned: 10,
    inTop: true,
    tier: "top10",
    settledAt: oldSettledAt,
    claimed: false
  }];

  const ready = syncUserDailyClaimable(user, now);
  assert.equal(ready, 0, "Daily pool prizes older than 7 days must expire and be pruned permanently");
  assert.equal(user.dailyHistory.length, 0, "Expired uncollected daily history row must be deleted from server");
});
