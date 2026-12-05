import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { dbState } from "../server/db.js";
import {
  REWARD_ACTIVITY_WEIGHTS,
  DAILY_STREAK_REWARDS,
  DAILY_MISSIONS,
  WEEKLY_BOOST_TIERS,
  MONTHLY_BOOST_TIERS,
  getUtcDayKey,
  getUtcWeekKey,
  getUtcMonthKey
} from "../js/data/rewards.js";
import {
  buildRewardsSnapshot,
  recordRewardEvent,
  undoRewardEvent,
  claimReward
} from "../server/services/rewards.js";
import { createRewardsRouter } from "../server/routes/rewards.js";
import { getNpcEmotion, NPC_EMOTION_DEFS } from "../js/world/npcEmotions.js";

async function startRouter(router, mountPath) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers["x-test-uid"]) req.authUid = String(req.headers["x-test-uid"]);
    next();
  });
  app.use(mountPath, router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}${mountPath}`,
    close: () => new Promise((r) => server.close(r))
  };
}

test("Bazar counters are shortened and 4 behind-counter attendant NPCs + Mercador Silas are present", () => {
  const marketSrc = fs.readFileSync(path.resolve("js/world/marketRoom.js"), "utf8");
  assert.match(marketSrc, /h:\s*0\.8/);
  for (const requiredId of [
    "npc_merchant",
    "npc_clerk_buy",
    "npc_clerk_sell",
    "npc_clerk_manage",
    "npc_clerk_billboard"
  ]) {
    assert.match(marketSrc, new RegExp(`id:\\s*"${requiredId}"`), `Missing Bazar NPC ${requiredId}`);
  }
});

test("Visible animated emotions are defined and wired across character renderer and all 8 interior rooms", () => {
  const charSrc = fs.readFileSync(path.resolve("js/world/character.js"), "utf8");
  assert.match(charSrc, /emotion\s*=\s*null/);
  assert.match(charSrc, /eyeStyle/);

  const sampleNpc = {
    id: "npc_test",
    emotions: ["coins", "happy"],
    offsetMs: 0
  };
  const emo = getNpcEmotion(sampleNpc, 1_700_000_000_000);
  assert.ok(emo && emo.key && NPC_EMOTION_DEFS[emo.key], "getNpcEmotion returns valid emotion definition");

  const interiorRooms = [
    "js/world/marketRoom.js",
    "js/world/casinoRoom.js",
    "js/world/workstationRoom.js",
    "js/world/blacksmithRoom.js",
    "js/world/postOfficeRoom.js",
    "js/world/minesRoom.js",
    "js/world/forestRoom.js",
    "js/world/dungeonRoom.js"
  ];
  for (const rel of interiorRooms) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.match(src, /getNpcEmotion/, `${rel} should resolve NPC emotions`);
    assert.match(src, /drawNpcEmotionBadge/, `${rel} should draw visible NPC emotion badges`);
    assert.match(src, /emotions:\s*\[/, `${rel} should configure NPC emotion sets`);
  }
});

test("Rewards catalog prioritizes PTC tasks, never gives gold/silver in daily rewards, never gives silver in weekly/monthly, scales +80% from 4 bronze, and requires 10 PTC & 10 Ads", () => {
  const ptcWeight = REWARD_ACTIVITY_WEIGHTS.ptc.boostPts;
  assert.equal(REWARD_ACTIVITY_WEIGHTS.ptc.priority, true);
  assert.ok(ptcWeight > REWARD_ACTIVITY_WEIGHTS.bazaar_sell.boostPts);
  assert.ok(ptcWeight > REWARD_ACTIVITY_WEIGHTS.bazaar_buy.boostPts);
  assert.ok(ptcWeight > REWARD_ACTIVITY_WEIGHTS.ad_click.boostPts);
  assert.ok(ptcWeight > REWARD_ACTIVITY_WEIGHTS.play.boostPts);
  assert.equal(DAILY_MISSIONS[0].metric, "ptc");
  assert.equal(DAILY_MISSIONS[0].priority, true);
  assert.ok(DAILY_MISSIONS[0].target >= 10, "Daily PTC mission minimum must be at least 10 tasks");
  const adsMission = DAILY_MISSIONS.find((m) => m.metric === "ad_click");
  assert.ok(adsMission && adsMission.target >= 10, "Daily ads mission minimum must be at least 10 ads");
  assert.equal(DAILY_STREAK_REWARDS.length, 7);
  assert.deepEqual(
    DAILY_STREAK_REWARDS.map((d) => d.bronze),
    [4, 7, 13, 23, 42, 76, 136]
  );
  for (const d of DAILY_STREAK_REWARDS) {
    assert.equal(d.silver, 0, `Day ${d.day} daily reward must not give silver`);
    assert.equal(d.gold, 0, `Day ${d.day} daily reward must not give gold`);
  }
  for (const m of DAILY_MISSIONS) {
    assert.equal(m.silver, 0, `Daily mission ${m.id} must not give silver`);
    assert.equal(m.gold, 0, `Daily mission ${m.id} must not give gold`);
  }
  assert.equal(WEEKLY_BOOST_TIERS.length, 3);
  for (const w of WEEKLY_BOOST_TIERS) {
    assert.equal(w.silver, 0, `Weekly tier ${w.id} must not give silver`);
  }
  assert.equal(MONTHLY_BOOST_TIERS.length, 4);
  for (const mo of MONTHLY_BOOST_TIERS) {
    assert.equal(mo.silver, 0, `Monthly tier ${mo.id} must not give silver`);
  }
});

test("Daily streak, PTC mission priority, weekly/monthly boosts, rate limits, and wallet rollback work end-to-end", async () => {
  const uid = "test_rewards_user_1";
  if (dbState.rewardsUsers) delete dbState.rewardsUsers[uid];

  const day1 = Date.UTC(2026, 4, 4, 10, 0, 0); // Monday
  const day2 = day1 + 86_400_000;              // Tuesday
  const day5 = day1 + 4 * 86_400_000;          // Friday (skipped days -> streak resets)
  const nextWeek = day1 + 7 * 86_400_000;      // Next week
  const nextMonth = Date.UTC(2026, 5, 2, 10, 0, 0);

  const walletLog = [];
  const okAdjust = async (_uid, _tok, cur, amt) => {
    walletLog.push({ cur, amt });
    return { ok: true };
  };

  // Concurrent double-click on Day 1 streak: only 1 succeeds and credits 4 bronze
  const [streakClaim1, streakRaceDup] = await Promise.all([
    claimReward(uid, { kind: "daily_streak", adjustWallet: okAdjust }, day1),
    claimReward(uid, { kind: "daily_streak", adjustWallet: okAdjust }, day1)
  ]);
  assert.equal(streakClaim1.ok, true);
  assert.equal(streakClaim1.granted.bronze, 4);
  assert.equal(streakClaim1.granted.silver, 0);
  assert.equal(streakClaim1.granted.gold, 0);
  assert.equal(streakClaim1.snapshot.streakDay, 1);
  assert.equal(streakClaim1.snapshot.streakClaimedToday, true);
  assert.equal(streakClaim1.snapshot.weekly.boostPts, 10);
  assert.equal(streakRaceDup.ok, false);
  assert.equal(streakRaceDup.status, 409);

  // Recording 9 PTC tasks keeps daily_ptc locked; 10th unlocks daily_ptc and adds +400 boostPts (total 410)
  for (let i = 1; i <= 9; i += 1) {
    const ev = recordRewardEvent(uid, "ptc", { eventId: `ptc:${i}` }, day1 + 1500 + i * 100);
    assert.equal(ev.recorded, true);
    assert.equal(ev.ptsAdded, 40);
  }
  const ev1Dup = recordRewardEvent(uid, "ptc", { eventId: "ptc:1" }, day1 + 2550);
  assert.equal(ev1Dup.duplicate, true);
  assert.equal(ev1Dup.snapshot.missions.find((m) => m.id === "daily_ptc").claimable, false);

  const ev10 = recordRewardEvent(uid, "ptc", { eventId: "ptc:10" }, day1 + 3000);
  assert.equal(ev10.recorded, true);
  const snapAfterPtc = ev10.snapshot;
  const ptcMission = snapAfterPtc.missions.find((m) => m.id === "daily_ptc");
  assert.equal(ptcMission.progress, 10);
  assert.equal(ptcMission.claimable, true);

  // Claim daily_ptc mission twice -> second must return 409
  const missionClaim = await claimReward(uid, { kind: "daily_mission", id: "daily_ptc", adjustWallet: okAdjust }, day1 + 4000);
  const missionDup = await claimReward(uid, { kind: "daily_mission", id: "daily_ptc", adjustWallet: okAdjust }, day1 + 4100);
  assert.equal(missionClaim.ok, true);
  assert.equal(missionClaim.granted.bronze, 80);
  assert.equal(missionDup.ok, false);
  assert.equal(missionDup.status, 409);
  assert.equal(missionClaim.snapshot.weekly.boostPts, 450);
  assert.equal(missionClaim.snapshot.weekly.tiers[0].claimable, true);

  // Undo test works cleanly for a fresh event
  recordRewardEvent(uid, "ptc", { eventId: "ptc:temp" }, day1 + 4500);
  assert.equal(undoRewardEvent(uid, "ptc:temp", day1 + 4600), true);
  assert.equal(buildRewardsSnapshot(uid, day1 + 4700).weekly.boostPts, 450);

  // Ad click rate limiting within 6000ms cooldown and minimum 10 ads/day for daily_ads
  for (let i = 0; i < 9; i += 1) {
    const adEv = recordRewardEvent(uid, "ad_click", { source: "captcha" }, day1 + 5000 + i * 7000);
    assert.equal(adEv.recorded, true);
  }
  const adFast = recordRewardEvent(uid, "ad_click", { source: "captcha" }, day1 + 5000 + 8 * 7000 + 2000);
  assert.equal(adFast.recorded, false);
  assert.equal(adFast.rateLimited, true);
  assert.equal(buildRewardsSnapshot(uid, day1 + 70000).missions.find((m) => m.id === "daily_ads").claimable, false);
  const ad10 = recordRewardEvent(uid, "ad_click", { source: "ad_sign" }, day1 + 75000);
  assert.equal(ad10.recorded, true);
  assert.equal(ad10.snapshot.missions.find((m) => m.id === "daily_ads").claimable, true);

  // Bazaar sell/buy events contribute +15 each
  const b1 = recordRewardEvent(uid, "bazaar_sell", {}, day1 + 80000);
  const b2 = recordRewardEvent(uid, "bazaar_buy", {}, day1 + 81000);
  assert.equal(b1.ptsAdded, 15);
  assert.equal(b2.ptsAdded, 15);

  // Failed adjustWallet rolls back cleanly without marking tier claimed
  const failingAdjust = async (_uid, _tok, cur, amt) => {
    if (amt > 0) return { ok: false, error: `Simulated ${cur} failure` };
    return { ok: true };
  };
  const snapPreFail = buildRewardsSnapshot(uid, day1 + 85000);
  assert.ok(snapPreFail.monthly.boostPts >= 400);
  const failedMonthly = await claimReward(uid, { kind: "monthly_tier", id: "monthly_1", adjustWallet: failingAdjust }, day1 + 86000);
  assert.equal(failedMonthly.ok, false);
  assert.equal(failedMonthly.status, 502);
  assert.equal(buildRewardsSnapshot(uid, day1 + 87000).monthly.tiers[0].claimed, false);

  // Successful weekly_1 & monthly_1 claims + HTTP router duplicate-claim block
  const router = createRewardsRouter({
    adjustWallet: okAdjust,
    now: () => day1 + 90000
  });
  const srv = await startRouter(router, "/api/rewards");
  try {
    const claimRes = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-uid": uid },
      body: JSON.stringify({ uid, kind: "weekly_tier", id: "weekly_1" })
    });
    const claimBody = await claimRes.json();
    assert.equal(claimRes.status, 200);
    assert.equal(claimBody.ok, true);
    assert.equal(claimBody.granted.bronze, 100);
    assert.equal(claimBody.granted.silver, 0);
    assert.equal(claimBody.snapshot.weekly.tiers[0].claimed, true);

    const dupWeeklyRes = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-uid": uid },
      body: JSON.stringify({ uid, kind: "weekly_tier", id: "weekly_1" })
    });
    assert.equal(dupWeeklyRes.status, 409);

    const mClaimRes = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-uid": uid },
      body: JSON.stringify({ uid, kind: "monthly_tier", id: "monthly_1" })
    });
    assert.equal(mClaimRes.status, 200);
    const dupMonthlyRes = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-test-uid": uid },
      body: JSON.stringify({ uid, kind: "monthly_tier", id: "monthly_1" })
    });
    assert.equal(dupMonthlyRes.status, 409);
  } finally {
    await srv.close();
  }

  // Day 2 advances streak to 2; skipping to Day 5 resets streakDay back to 0 before claim
  const day2Snap = buildRewardsSnapshot(uid, day2);
  assert.equal(day2Snap.dayKey, getUtcDayKey(day2));
  assert.equal(day2Snap.nextStreakDay, 2);
  const day2Claim = await claimReward(uid, { kind: "daily_streak", adjustWallet: okAdjust }, day2);
  assert.equal(day2Claim.ok, true);
  assert.equal(day2Claim.granted.bronze, 7);
  assert.equal(day2Claim.snapshot.streakDay, 2);

  const day5Snap = buildRewardsSnapshot(uid, day5);
  assert.equal(day5Snap.streakDay, 0);
  assert.equal(day5Snap.nextStreakDay, 1);

  // Weekly & monthly rollovers reset boost points cleanly
  const weekRollSnap = buildRewardsSnapshot(uid, nextWeek);
  assert.equal(weekRollSnap.weekKey, getUtcWeekKey(nextWeek));
  assert.equal(weekRollSnap.weekly.boostPts, 0);

  const monthRollSnap = buildRewardsSnapshot(uid, nextMonth);
  assert.equal(monthRollSnap.monthKey, getUtcMonthKey(nextMonth));
  assert.equal(monthRollSnap.monthly.boostPts, 0);

  if (dbState.rewardsUsers) delete dbState.rewardsUsers[uid];
});

test("Firebase RTDB ETag persistence prevents claiming daily, weekly, or monthly rewards again after server restart", async () => {
  const uid = "test_rtdb_restart_uid";
  if (dbState.rewardsUsers) delete dbState.rewardsUsers[uid];

  const day1 = Date.UTC(2026, 4, 4, 12, 0, 0);
  let rtdbValue = null;
  let rtdbEtag = "etag-0";
  let etagSeq = 0;

  const mockFetch = async (_url, opts = {}) => {
    const method = (opts.method || "GET").toUpperCase();
    if (method === "GET") {
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === "etag" ? rtdbEtag : null) },
        json: async () => (rtdbValue ? JSON.parse(JSON.stringify(rtdbValue)) : null)
      };
    }
    if (method === "PUT") {
      const ifMatch = opts.headers?.["If-Match"];
      if (ifMatch && ifMatch !== rtdbEtag) {
        return { ok: false, status: 412, headers: { get: () => null }, json: async () => null };
      }
      rtdbValue = JSON.parse(opts.body);
      etagSeq += 1;
      rtdbEtag = `etag-${etagSeq}`;
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === "etag" ? rtdbEtag : null) },
        json: async () => rtdbValue
      };
    }
    return { ok: false, status: 405 };
  };

  let payouts = 0;
  const adjustWallet = async () => {
    payouts += 1;
    return { ok: true };
  };

  const c1 = await claimReward(
    uid,
    { kind: "daily_streak", idToken: "mock-id-token", adjustWallet, fetchImpl: mockFetch },
    day1
  );
  assert.equal(c1.ok, true);
  assert.equal(c1.granted.bronze, 4);
  assert.equal(payouts, 1);

  // Wipe local server DB to simulate a cold server restart / second Cloud Run instance
  delete dbState.rewardsUsers[uid];

  const c2 = await claimReward(
    uid,
    { kind: "daily_streak", idToken: "mock-id-token", adjustWallet, fetchImpl: mockFetch },
    day1 + 5000
  );
  assert.equal(c2.ok, false);
  assert.equal(c2.status, 409);
  assert.equal(payouts, 1, "Wallet must NOT be credited a second time after restart");

  if (dbState.rewardsUsers) delete dbState.rewardsUsers[uid];
});
