import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DB_PATH = path.join(ROOT_DIR, "data", "server-db.json");

const { dbState } = await import("../server/db.js");
const { addShiftPoolPoints, getShiftPoolView, CYCLE_DURATION_MS } = await import("../server/services/workstationShift.js");
const { recordDailyPoints, getDailyPoolView, getUtcDateKey } = await import("../server/services/dailyPool.js");
const { buildPublicPoolBoardEnvelope, mergeUserPoolLedgerIntoDb, signLedger } = await import("../server/services/firebasePoolSync.js");
const {
  ensureReferralProfile,
  bindReferrer,
  getReferralSummary,
  claimReferralWelcomeBonus,
  claimReferralMilestone
} = await import("../server/services/referralService.js");
const {
  getMissionsState,
  recordMissionProgress
} = await import("../server/services/missionsService.js");
const { createSocialRouter } = await import("../server/routes/social.js");
const { createMissionsRouter } = await import("../server/routes/missions.js");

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
    dbState.socialUsers = parsed.socialUsers || {};
    dbState.parties = parsed.parties || {};
    dbState.guilds = parsed.guilds || {};
    dbState.missionsUsers = parsed.missionsUsers || {};
    dbState.referrals = parsed.referrals || { codeToUid: {}, users: {} };
  }
});

test("Referral binding prevents self/duplicate/circular links and auto-credits 10% to Referrer in 30-min Shift & Daily Pools", () => {
  const now = Date.now();
  const rootUid = `__test_ref_root_${now}`;
  const aliceUid = `__test_ref_alice_${now}`;
  const bobUid = `__test_ref_bob_${now}`;
  const todayKey = getUtcDateKey(now);

  try {
    const rootProfile = ensureReferralProfile(rootUid, "Root");
    const aliceProfile = ensureReferralProfile(aliceUid, "Alice");
    const bobProfile = ensureReferralProfile(bobUid, "Bob");

    // Alice was referred by Root
    assert.equal(bindReferrer(aliceUid, "Alice", rootProfile.code, now).ok, true);

    // Self-referral rejected
    assert.equal(bindReferrer(bobUid, "Bob", bobProfile.code, now).ok, false);

    // Bob binds Alice's invite link code
    const bindRes = bindReferrer(bobUid, "Bob", aliceProfile.code, now);
    assert.equal(bindRes.ok, true);
    assert.equal(bindRes.referrerUid, aliceUid);

    // Duplicate bind rejected
    const dupRes = bindReferrer(bobUid, "Bob", rootProfile.code, now);
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.alreadyBound, true);

    // Circular bind (Root -> Bob) rejected
    const circRes = bindReferrer(rootUid, "Root", bobProfile.code, now);
    assert.equal(circRes.ok, false);

    // 1. Bob deposits 100 PP into 30-min Shift Pool -> Alice automatically gets +10 PP in Shift Pool
    addShiftPoolPoints(bobUid, "Bob", 100, now, { source: "deposit" });
    assert.equal(dbState.workstationUsers[bobUid].depositedPP, 100);
    assert.equal(dbState.workstationUsers[aliceUid].depositedPP, 10);
    // Zero infinite cascading: Root must NOT get cascaded bonus from Alice's referral payout
    assert.equal(dbState.workstationUsers[rootUid]?.depositedPP || 0, 0);

    // Fractional carryover in Shift Pool: 5 PP (0.5 rem) + 5 PP (0.5 + 0.5 = 1 PP credited)
    addShiftPoolPoints(bobUid, "Bob", 5, now + 100, { source: "deposit" });
    assert.equal(dbState.workstationUsers[aliceUid].depositedPP, 10);
    addShiftPoolPoints(bobUid, "Bob", 5, now + 200, { source: "deposit" });
    assert.equal(dbState.workstationUsers[aliceUid].depositedPP, 11);

    // 2. Bob adds 100 PP to Daily Pool -> Alice automatically gets +10 PP in Daily Pool
    recordDailyPoints(bobUid, "Bob", 100, now, "deposit");
    const dayPlayers = dbState.dailyPool.days[todayKey].players;
    assert.equal(dayPlayers[bobUid].points, 100);
    assert.equal(dayPlayers[aliceUid].points, 10);
    assert.equal(dayPlayers[rootUid]?.points || 0, 0);

    // Fractional carryover in Daily Pool: 5 PP + 5 PP -> +1 PP
    recordDailyPoints(bobUid, "Bob", 5, now + 300, "earned");
    assert.equal(dayPlayers[aliceUid].points, 10);
    recordDailyPoints(bobUid, "Bob", 5, now + 400, "earned");
    assert.equal(dayPlayers[aliceUid].points, 11);

    const aliceSummary = getReferralSummary(aliceUid, "Alice");
    assert.equal(aliceSummary.bonusShiftPP, 11);
    assert.equal(aliceSummary.bonusDailyPP, 11);
    assert.equal(aliceSummary.referredCount, 1);

    // Welcome & milestone reward idempotency
    const welcome1 = claimReferralWelcomeBonus(bobUid);
    assert.equal(welcome1.ok, true);
    assert.deepEqual(welcome1.reward, { bronze: 30, pp: 40 });
    assert.equal(claimReferralWelcomeBonus(bobUid).ok, false);

    const ms1 = claimReferralMilestone(aliceUid, "ref_1");
    assert.equal(ms1.ok, true);
    assert.equal(claimReferralMilestone(aliceUid, "ref_1").ok, false);
    assert.equal(claimReferralMilestone(aliceUid, "ref_3").ok, false);
  } finally {
    delete dbState.workstationUsers?.[rootUid];
    delete dbState.workstationUsers?.[aliceUid];
    delete dbState.workstationUsers?.[bobUid];
    if (dbState.dailyPool?.days?.[todayKey]?.players) {
      delete dbState.dailyPool.days[todayKey].players[rootUid];
      delete dbState.dailyPool.days[todayKey].players[aliceUid];
      delete dbState.dailyPool.days[todayKey].players[bobUid];
    }
    delete dbState.referrals?.users?.[rootUid];
    delete dbState.referrals?.users?.[aliceUid];
    delete dbState.referrals?.users?.[bobUid];
  }
});

test("Social HTTP API manages Friends, Parties (max 4), and Guilds (50 silver cost, roles, chat, treasury)", async () => {
  const ts = Date.now();
  const uids = [1, 2, 3, 4, 5].map((n) => `__test_soc_${n}_${ts}`);
  const [u1, u2, u3, u4, u5] = uids;
  const mockSilver = new Map([[u1, 60], [u2, 10]]);

  const app = express();
  app.use(express.json());
  app.use("/api/social", createSocialRouter({
    adjustWallet: async (uid, _token, currency, delta) => {
      if (currency === "silver") {
        const cur = mockSilver.get(uid) || 0;
        if (cur + delta < 0) {
          return { ok: false, errorCode: "INSUFFICIENT_FUNDS", error: "Insufficient coins" };
        }
        mockSilver.set(uid, cur + delta);
      }
      return { ok: true };
    }
  }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/social`;

  try {
    // Seed social profiles so names resolve cleanly
    for (let i = 0; i < uids.length; i++) {
      await fetch(`${base}/state?uid=${encodeURIComponent(uids[i])}&name=${encodeURIComponent(`Player${i + 1}_${ts}`)}`);
    }

    // --- FRIENDS ---
    let res = await fetch(`${base}/friend/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, name: `Player1_${ts}`, target: `Player2_${ts}` })
    });
    assert.equal(res.status, 200);

    // Check incoming friend request contains normalized fromUid/fromName fields
    res = await fetch(`${base}/state?uid=${encodeURIComponent(u2)}&name=${encodeURIComponent(`Player2_${ts}`)}`);
    const state2 = await res.json();
    assert.equal(state2.social.friendReqIn.length, 1);
    assert.equal(state2.social.friendReqIn[0].fromUid, u1);
    assert.equal(state2.social.friendReqIn[0].fromName, `Player1_${ts}`);

    res = await fetch(`${base}/friend/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u2, name: `Player2_${ts}`, fromUid: u1, accept: true })
    });
    let data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.social.friends.some((f) => f.uid === u1), true);

    res = await fetch(`${base}/friend/remove`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, friendUid: u2 })
    });
    data = await res.json();
    assert.equal(data.social.friends.length, 0);

    // --- PARTY (max 4 members) ---
    await fetch(`${base}/party/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, name: `Player1_${ts}` })
    });

    for (const memberUid of [u2, u3, u4]) {
      const invRes = await fetch(`${base}/party/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: u1, targetUid: memberUid, targetName: memberUid })
      });
      const invData = await invRes.json();
      assert.equal(invRes.status, 200);
      const pid = invData.party.id;

      const accRes = await fetch(`${base}/party/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: memberUid, partyId: pid, accept: true })
      });
      assert.equal(accRes.status, 200);
    }

    // 5th invite rejected because party is full (4/4)
    res = await fetch(`${base}/party/invite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, targetUid: u5, targetName: u5 })
    });
    assert.equal(res.status, 400);

    // Leader kicks u4, then leaves (transfers leadership)
    res = await fetch(`${base}/party/kick`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, targetUid: u4 })
    });
    data = await res.json();
    assert.equal(data.party.members.length, 3);

    await fetch(`${base}/party/leave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1 })
    });
    const partyAfterLeave = Object.values(dbState.parties).find((p) => p.members.some((m) => m.uid === u2));
    assert.equal(partyAfterLeave.leaderUid, u2);

    // --- GUILD (50 silver creation fee) ---
    const gName = `Guilda_${ts}`;
    const gTag = `G${String(ts).slice(-3)}`;

    // Player with only 10 silver cannot create a guild
    res = await fetch(`${base}/guild/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u2, name: `Player2_${ts}`, guildName: `Poor_${ts}`, tag: "POOR" })
    });
    assert.equal(res.status, 400);
    assert.equal(mockSilver.get(u2), 10);

    // Player with 60 silver pays 50 silver -> 10 silver remaining
    res = await fetch(`${base}/guild/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, name: `Player1_${ts}`, guildName: gName, tag: gTag, description: "Forte" })
    });
    data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.creationCostSilver, 50);
    assert.equal(data.walletDeducted, true);
    assert.equal(mockSilver.get(u1), 10);
    const guildId = data.social.guild.id;

    // Duplicate guild name rejected BEFORE charging silver
    mockSilver.set(u2, 80);
    res = await fetch(`${base}/guild/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u2, guildName: gName, tag: "ALT" })
    });
    assert.equal(res.status, 400);
    assert.equal(mockSilver.get(u2), 80);

    // u2 joins guild, gets promoted, chats, and donates Bronze
    res = await fetch(`${base}/guild/join`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u2, name: `Player2_${ts}`, guildId })
    });
    assert.equal(res.status, 200);

    res = await fetch(`${base}/guild/role`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, targetUid: u2, role: "officer" })
    });
    data = await res.json();
    assert.equal(data.guild.members.find((m) => m.uid === u2).role, "officer");

    res = await fetch(`${base}/guild/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u2, name: `Player2_${ts}`, text: "Bom jogo a todos!" })
    });
    data = await res.json();
    assert.ok(data.guild.chat.some((c) => c.text === "Bom jogo a todos!"));

    res = await fetch(`${base}/guild/donate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: u1, amount: 50 })
    });
    data = await res.json();
    assert.equal(data.guild.treasuryBronze, 50);
    assert.ok(data.guild.xp > 20);
  } finally {
    for (const u of uids) {
      delete dbState.socialUsers?.[u];
      delete dbState.missionsUsers?.[u];
      delete dbState.referrals?.users?.[u];
    }
    for (const [pid, p] of Object.entries(dbState.parties || {})) {
      if (p?.members?.some((m) => uids.includes(m.uid))) delete dbState.parties[pid];
    }
    for (const [gid, g] of Object.entries(dbState.guilds || {})) {
      if (g?.members?.some((m) => uids.includes(m.uid))) delete dbState.guilds[gid];
    }
    server.close();
  }
});

test("Missions track daily/career progress, prevent duplicate claims, and reset daily stats on new UTC day", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/missions", createMissionsRouter({ adjustWallet: async () => ({ ok: true }) }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/missions`;

  const uid = `__test_mis_${Date.now()}`;
  try {
    // Verify all daily and career missions pay strictly Pool Points (PP) and never bronze
    const initRes = await fetch(`${base}/state?uid=${encodeURIComponent(uid)}`);
    const initData = await initRes.json();
    assert.equal(initRes.status, 200);
    for (const m of initData.missions.missions) {
      assert.equal(m.reward?.bronze || 0, 0, `Mission ${m.id} must NOT grant bronze`);
      assert.ok((m.reward?.pp || 0) > 0, `Mission ${m.id} must grant Pool Points (pp)`);
      assert.deepEqual(Object.keys(m.reward), ["pp"], `Mission ${m.id} reward must contain only pp`);
    }

    // Report 6 farm harvests -> completes daily_farm_harvest (target 6)
    let res = await fetch(`${base}/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, metric: "farm_harvest", delta: 6 })
    });
    let data = await res.json();
    assert.equal(res.status, 200);
    const harvestMis = data.missions.missions.find((m) => m.id === "daily_farm_harvest");
    assert.equal(harvestMis.canClaim, true);

    // Claim daily_farm_harvest once -> succeeds with PP only, second attempt fails
    res = await fetch(`${base}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, missionId: "daily_farm_harvest" })
    });
    data = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(data.reward, { pp: 55 });

    res = await fetch(`${base}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, missionId: "daily_farm_harvest" })
    });
    assert.equal(res.status, 400);

    // Simulate UTC day rollover: career stats stay at 6 while daily stats reset to 0
    const tomorrowMs = Date.now() + 24 * 60 * 60 * 1000;
    recordMissionProgress(uid, "dungeon_kills", 3, Date.now());
    const nextDayState = getMissionsState(uid, tomorrowMs);
    const nextDayHarvest = nextDayState.missions.find((m) => m.id === "daily_farm_harvest");
    const careerHarvest = nextDayState.missions.find((m) => m.id === "career_farm_harvest_30");

    assert.equal(nextDayHarvest.progress, 0, "Daily mission progress must reset on new UTC date");
    assert.equal(nextDayHarvest.claimed, false, "Daily mission claim state must reset on new UTC date");
    assert.equal(careerHarvest.progress, 6, "Career mission progress must persist across UTC days");
  } finally {
    delete dbState.missionsUsers?.[uid];
    server.close();
  }
});

test("Players without valid names (farmer, Jogador, etc.) cannot participate in shift or daily pools", () => {
  const now = Date.now();
  const cycleId = Math.floor(now / CYCLE_DURATION_MS);
  const todayUtc = getUtcDateKey(now);
  const uid = `__test_anon_${now}`;
  const uidFarmer = `__test_farmer_${now}`;
  try {
    const resShift = addShiftPoolPoints(uid, "farmer", 50, now);
    assert.equal(resShift, null, "farmer name must not be allowed to add shift pool points");
    assert.equal(dbState.workstationUsers?.[uid], undefined, "invalid name must not create workstation user record");

    const resDaily = recordDailyPoints(uid, "Jogador", 50, now);
    assert.equal(resDaily, null, "Jogador name must not be allowed to record daily points");

    // Legacy / Firebase RTDB entries with placeholder names must be scrubbed and excluded from pools
    dbState.workstationUsers[uidFarmer] = {
      cycleId,
      name: "Farmer",
      depositedPP: 120,
      firstDepositedAt: now - 1000,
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
    if (!dbState.dailyPool.days[todayUtc]) {
      dbState.dailyPool.days[todayUtc] = { settled: false, players: {} };
    }
    dbState.dailyPool.days[todayUtc].players[uidFarmer] = {
      name: "Jogador",
      points: 200,
      earnedPoints: 200,
      unspentEarnedPoints: 200,
      depositedPoints: 0,
      firstEarnedAt: now - 1000,
      updatedAt: now
    };

    assert.equal(buildPublicPoolBoardEnvelope(uidFarmer, now), null, "Invalid player name must not build public pool board envelope");

    const shiftView = getShiftPoolView(uidFarmer, now);
    assert.equal(shiftView.leaderboard.some((r) => r.uid === uidFarmer), false, "Farmer must be excluded from shift leaderboard");
    assert.equal(dbState.workstationUsers[uidFarmer].depositedPP, 0, "Legacy invalid shift deposit must be scrubbed");

    const dailyView = getDailyPoolView(uidFarmer, now);
    assert.equal(dailyView.leaderboard.some((r) => r.uid === uidFarmer), false, "Jogador must be excluded from daily leaderboard");
    assert.equal(dbState.dailyPool.days[todayUtc].players[uidFarmer], undefined, "Legacy invalid daily entry must be deleted");

    // Merging a signed RTDB payload for Farmer/Jogador must not inject them back into pools
    const fakePayload = {
      v: 1,
      uid: uidFarmer,
      name: "Farmer",
      cycleId,
      depositedPP: 300,
      firstDepositedAt: now - 500,
      todayDaily: {
        date: todayUtc,
        name: "Farmer",
        points: 300,
        earnedPoints: 300,
        unspentEarnedPoints: 300,
        depositedPoints: 0,
        firstEarnedAt: now - 500,
        updatedAt: now
      },
      updatedAt: now
    };
    const { sig, bootId } = signLedger(uidFarmer, fakePayload);
    mergeUserPoolLedgerIntoDb(uidFarmer, { payload: fakePayload, sig, bootId }, now + 50);
    assert.equal(dbState.workstationUsers[uidFarmer].depositedPP, 0, "Firebase sync must not restore invalid-name shift points");
    assert.equal(dbState.dailyPool.days[todayUtc].players[uidFarmer], undefined, "Firebase sync must not restore invalid-name daily points");
  } finally {
    delete dbState.workstationUsers?.[uid];
    delete dbState.workstationUsers?.[uidFarmer];
    if (dbState.dailyPool?.days?.[todayUtc]?.players) {
      delete dbState.dailyPool.days[todayUtc].players[uidFarmer];
    }
  }
});
