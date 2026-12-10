import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { S, resetState } from "../js/state.js";
import {
  ADMIN_EMAIL,
  electAuthoritativeHost,
  reconcileHostElection,
  startHostSync,
  stopHostSync,
  getCurrentHost,
  isLocalHost,
  hostNow,
  recordPlayerActionForHost,
  buildHostSyncPayload,
  broadcastHostSync,
  ingestRemoteHostSync
} from "../js/systems/hostSync.js";
import {
  measureConnectionSpeed,
  startNetworkGuard,
  stopNetworkGuard,
  runNetworkCheckOnce,
  attemptManualReconnect,
  isNetworkDisconnected,
  getLastDisconnectInfo
} from "../js/systems/networkGuard.js";
import { getActivePlayerAction } from "../js/world/actionFx.js";
import worldSyncRoutes, { resetHostStatesForTest } from "../server/routes/worldSync.js";

test("Host election prioritizes Admin regardless of join time, then earliest online player", () => {
  const t0 = 1_700_000_000_000;
  const players = {
    uid_early: { name: "FirstPlayer", x: 10, y: 10, joinedAt: t0 + 100, t: t0 + 5000, isAdmin: false },
    uid_second: { name: "SecondPlayer", x: 12, y: 10, joinedAt: t0 + 500, t: t0 + 5000, isAdmin: false },
    uid_admin: { name: "BossAdmin", x: 14, y: 10, joinedAt: t0 + 4000, t: t0 + 5000, isAdmin: true }
  };

  // Admin entered last, yet MUST be elected Host
  const hostWithAdmin = electAuthoritativeHost(players, null, { nowMs: t0 + 5200 });
  assert.equal(hostWithAdmin.uid, "uid_admin");
  assert.equal(hostWithAdmin.isAdmin, true);

  // Admin leaves -> earliest player who joined wins
  const withoutAdmin = { ...players };
  delete withoutAdmin.uid_admin;
  const hostFirstPlayer = electAuthoritativeHost(withoutAdmin, null, { nowMs: t0 + 5200 });
  assert.equal(hostFirstPlayer.uid, "uid_early");
  assert.equal(hostFirstPlayer.isAdmin, false);

  // First player becomes very slow / disconnects -> second-earliest takes over
  withoutAdmin.uid_early = { ...withoutAdmin.uid_early, netSlow: true };
  const hostFailover = electAuthoritativeHost(withoutAdmin, null, { nowMs: t0 + 5200 });
  assert.equal(hostFailover.uid, "uid_second");
});

test("Host sync accepts authoritative actions, gather nodes, clock alignment, and rejects non-host spoofs", () => {
  resetState();
  stopHostSync({ resetJoined: true });

  try {
    S.uid = "player_b";
    S.user = { uid: "player_b", email: "playerb@example.com" };
    S.profile = { username: "PlayerB" };
    S.currentCity = "kwanza_central";

    const t0 = Date.now();
    S.players = {
      uid_admin: { name: "Admin", x: 15, y: 15, isAdmin: true, joinedAt: t0 + 500, t: t0 },
      uid_other: { name: "Other", x: 18, y: 15, isAdmin: false, joinedAt: t0 + 100, t: t0 }
    };

    const appliedNodes = [];
    let govPulls = 0;
    let restPulls = 0;

    startHostSync({
      applyGatherNode: (kind, cityId, node) => appliedNodes.push({ kind, cityId, node }),
      getGovUpdatedAt: () => 100,
      getRestaurantVer: () => 5,
      onGovAhead: () => { govPulls += 1; },
      onRestaurantAhead: () => { restPulls += 1; }
    });

    assert.equal(getCurrentHost()?.uid, "uid_admin");
    assert.equal(isLocalHost(), false);

    // Non-host spoofed sync MUST be rejected
    const spoofed = ingestRemoteHostSync("uid_other", {
      hostUid: "uid_other",
      hostNowMs: t0 + 2000,
      govUpdatedAt: 999,
      restaurantVer: 99,
      mines: [{ id: "rock_1", hp: 0, cycle: 9 }],
      recentActions: [{ uid: "uid_other", k: "mine", at: t0, durationMs: 600, seq: 1 }]
    });
    assert.equal(spoofed, false);
    assert.equal(appliedNodes.length, 0);
    assert.equal(govPulls, 0);

    // Authoritative sync from elected Admin Host MUST be applied
    const valid = ingestRemoteHostSync("uid_admin", {
      hostUid: "uid_admin",
      cityId: "kwanza_central",
      hostNowMs: t0 + 1800,
      govUpdatedAt: 250,
      restaurantVer: 8,
      mines: [{ id: "rock_1", hp: 20, maxHp: 50, cycle: 2 }],
      forest: [{ id: "tree_1", hp: 10, maxHp: 40, cycle: 1 }],
      recentActions: [
        { uid: "uid_other", k: "chop", at: t0 + 1700, durationMs: 750, d: "right", tx: 9, ty: 6, tool: "tool_axe_gold", seq: 42 }
      ]
    });
    assert.equal(valid, true);
    assert.equal(appliedNodes.length, 2);
    assert.equal(govPulls, 1);
    assert.equal(restPulls, 1);
    assert.ok(hostNow() > t0, "hostNow should align toward host clock");

    const active = getActivePlayerAction(S.players.uid_other, t0 + 1800);
    assert.equal(active?.kind, "chop");
    assert.equal(active?.toolId, "tool_axe_gold");

    // Admin disconnects -> local player promotes to Host if earliest remaining
    S.players = {};
    const promoted = reconcileHostElection({ nowMs: Date.now() });
    assert.equal(promoted.uid, "player_b");
    assert.equal(isLocalHost(), true);

    recordPlayerActionForHost("player_b", { kind: "plant", startedAt: Date.now(), durationMs: 430, dir: "down", tx: 5, ty: 5, seq: 7 });
    const built = buildHostSyncPayload("kwanza_central");
    assert.equal(built.hostUid, "player_b");
    assert.equal(built.hostIsAdmin, false);
    assert.equal(built.recentActions.length, 1);
    assert.equal(ADMIN_EMAIL, "seagalsilva@gmail.com");
  } finally {
    stopHostSync({ resetJoined: true });
    resetState();
  }
});

test("Network guard detects offline & slow internet (>2500ms), disconnects cleanly, and reconnects when healthy", async () => {
  stopNetworkGuard();
  try {
    // 1. Offline browser flag
    const offRes = await measureConnectionSpeed({ onLine: false });
    assert.equal(offRes.ok, false);
    assert.equal(offRes.reason, "offline");

    // 2. Fetch network error -> offline
    const errRes = await measureConnectionSpeed({
      onLine: true,
      fetchImpl: async () => { throw new Error("network down"); }
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.reason, "offline");

    // 3. Slow probe simulation (abort/slow threshold exceeded)
    const slowRes = await measureConnectionSpeed({
      onLine: true,
      slowThresholdMs: 25,
      fetchImpl: async () => {
        await new Promise((r) => setTimeout(r, 45));
        return { ok: true, json: async () => ({ ok: true }) };
      }
    });
    assert.equal(slowRes.ok, false);
    assert.equal(slowRes.reason, "slow");
    assert.ok(slowRes.rtt > 25);

    // 4. Sustained slow probes trigger onDisconnect, and fast reconnect recovers cleanly
    let simulatedSlow = true;
    let disconnectEvents = 0;
    let reconnectEvents = 0;

    startNetworkGuard({
      slowThresholdMs: 20,
      maxConsecutiveSlow: 2,
      onDisconnect: () => { disconnectEvents += 1; },
      onReconnect: () => { reconnectEvents += 1; },
      fetchImpl: async () => {
        if (simulatedSlow) await new Promise((r) => setTimeout(r, 40));
        return { ok: true, json: async () => ({ ok: true }) };
      }
    });

    await runNetworkCheckOnce();
    assert.equal(isNetworkDisconnected(), false, "1 slow check should warn without instant disconnect");
    await runNetworkCheckOnce();
    assert.equal(isNetworkDisconnected(), true, "2 consecutive slow checks must disconnect");
    assert.equal(disconnectEvents, 1);
    assert.equal(getLastDisconnectInfo().reason, "slow");

    // Recover when connection becomes fast again
    simulatedSlow = false;
    const okReconnect = await attemptManualReconnect({ manual: false });
    assert.equal(okReconnect, true);
    assert.equal(isNetworkDisconnected(), false);
    assert.equal(reconnectEvents, 1);

    // 5. Verify Connection screen markup exists in index.html
    const html = fs.readFileSync(path.resolve("index.html"), "utf8");
    assert.match(html, /id="screen-connection"/);
    assert.match(html, /id="btn-reconnect-net"/);
    assert.match(html, /id="connection-reason"/);
  } finally {
    stopNetworkGuard();
  }
});

test("Server /api/ping and /api/world/host-state enforce Admin priority and serve RTT probes", async () => {
  resetHostStatesForTest();
  const app = express();
  app.use(express.json());
  app.use("/api", worldSyncRoutes);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    const pingRes = await fetch(`${base}/api/ping`);
    assert.equal(pingRes.status, 200);
    const pingData = await pingRes.json();
    assert.equal(pingData.ok, true);
    assert.ok(pingData.serverNow > 0);

    // Admin posts authoritative host state
    const adminPost = await fetch(`${base}/api/world/host-state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "admin_uid",
        cityId: "kwanza_central",
        state: {
          hostName: "AdminBoss",
          hostIsAdmin: true,
          seq: 10,
          recentActions: [{ uid: "p1", k: "mine", at: Date.now(), durationMs: 440, seq: 1 }]
        }
      })
    });
    const adminJson = await adminPost.json();
    assert.equal(adminJson.accepted, true);
    assert.equal(adminJson.state.hostUid, "admin_uid");
    assert.equal(adminJson.state.hostIsAdmin, undefined, "Public response must not leak hostIsAdmin");

    // Non-admin cannot overwrite a fresh Admin host state
    const guestPost = await fetch(`${base}/api/world/host-state`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "guest_uid",
        cityId: "kwanza_central",
        state: {
          hostName: "Guest1",
          hostIsAdmin: false,
          seq: 11
        }
      })
    });
    const guestJson = await guestPost.json();
    assert.equal(guestJson.accepted, false);
    assert.equal(guestJson.state.hostUid, "admin_uid");
    assert.equal(guestJson.state.hostIsAdmin, undefined, "Rejected response must not leak hostIsAdmin");

    const getRes = await fetch(`${base}/api/world/host-state?cityId=kwanza_central`);
    const getData = await getRes.json();
    assert.equal(getData.state.hostName, "AdminBoss");
    assert.equal(getData.state.recentActions.length, 1);
    assert.equal(getData.state.hostIsAdmin, undefined, "GET host-state must never expose hostIsAdmin to players");
  } finally {
    server.close();
  }
});

test("Admin identity is completely hidden from other players in Online Players UI and RTDB presence while serverHostUid preserves priority", () => {
  const t0 = 1_700_000_000_000;
  // In production RTDB, players carry NO isAdmin property; serverHostUid elects silently
  const players = {
    uid_early: { name: "FirstPlayer", x: 10, y: 10, joinedAt: t0 + 100, t: t0 + 5000 },
    uid_stealth_admin: { name: "SecretBoss", x: 14, y: 10, joinedAt: t0 + 4000, t: t0 + 5000 }
  };

  const elected = electAuthoritativeHost(players, null, {
    nowMs: t0 + 5200,
    serverHostUid: "uid_stealth_admin"
  });
  assert.equal(elected?.uid, "uid_stealth_admin");
  assert.equal(elected?.isAdmin, false);

  const presenceSrc = fs.readFileSync(path.resolve("js/systems/presence.js"), "utf8");
  assert.equal(presenceSrc.includes("isLocalAdminAccount"), false, "RTDB presence must never publish isAdmin");

  const onlinePlayersSrc = fs.readFileSync(path.resolve("js/ui/modals/onlinePlayers.js"), "utf8");
  assert.equal(onlinePlayersSrc.includes("hostAdminBadge"), false, "Online Players modal must never display Admin badge");
  assert.equal(onlinePlayersSrc.includes("👑"), false, "Online Players modal must never display Admin crown");
  assert.equal(onlinePlayersSrc.includes("hostBanner"), false, "Online Players modal must never reveal Sync Host takeover");
});

test("Host broadcastHostSync skips Waiter coordinate movement and emits lightweight delta only on Waiter action changes", async () => {
  resetState();
  stopHostSync({ resetJoined: true });

  const published = [];
  let waiterX = 7.0;
  let waiterState = "idle";
  try {
    S.uid = "host_delta_1";
    S.user = { uid: "host_delta_1", email: "host@example.com" };
    S.profile = { username: "HostDelta" };
    S.currentCity = "kwanza_central";
    S.players = {};

    startHostSync({
      publishHostSync: (p) => published.push(p),
      getGatherSnapshot: () => [{ id: "node_1", hp: 50, cycle: 1 }],
      getRestaurantSummary: () => ({
        hostUid: "host_delta_1",
        cityId: "kwanza_central",
        ver: 1,
        at: Date.now(),
        waiter: { location: "restaurant", state: waiterState, x: waiterX, y: 5.2, dir: "down", moving: waiterX !== 7.0 },
        seats: [],
        orders: []
      })
    });

    assert.equal(published.length, 1, "startHostSync initial election triggers first broadcast");
    published.length = 0;

    const first = broadcastHostSync({ force: true });
    assert.ok(Array.isArray(first?.mines), "Forced broadcast must include mines gather snapshot");
    assert.equal(published.length, 1);

    await new Promise((r) => setTimeout(r, 170));
    // Pure coordinate/movement change must NOT trigger a Host broadcast
    waiterX = 8.4;
    const skippedMove = broadcastHostSync();
    assert.equal(skippedMove, null, "Waiter coordinate move without action change must skip RTDB write");
    assert.equal(published.length, 1);

    // Waiter action state change (gather unchanged) -> emits lightweight delta WITHOUT mines/forest arrays!
    waiterState = "serving_food";
    const delta = broadcastHostSync();
    assert.ok(delta, "Waiter action change must broadcast immediately");
    assert.equal(delta.mines, undefined, "Delta broadcast must omit unchanged mines array");
    assert.equal(delta.forest, undefined, "Delta broadcast must omit unchanged forest array");
    assert.equal(delta.restaurantSummary.waiter.state, "serving_food");
  } finally {
    stopHostSync({ resetJoined: true });
    resetState();
  }
});
