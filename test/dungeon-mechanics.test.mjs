import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import express from "express";

const loaderSrc = `
export async function load(url, context, nextLoad) {
  if (url.startsWith("https://www.gstatic.com/firebasejs/")) {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export const initializeApp = () => ({});
        export const getAuth = () => ({});
        export const onAuthStateChanged = () => () => {};
        export const signInWithEmailAndPassword = async () => ({});
        export const createUserWithEmailAndPassword = async () => ({});
        export const signOut = async () => {};
        export const sendPasswordResetEmail = async () => {};
        export const GoogleAuthProvider = function(){ this.setCustomParameters = () => {}; };
        export const signInWithPopup = async () => ({});
        export const signInWithRedirect = async () => ({});
        export const signInAnonymously = async () => ({});
        export const getDatabase = () => ({});
        export const ref = () => ({});
        export const get = async () => ({ val: () => null });
        export const set = async () => {};
        export const update = async () => {};
        export const onValue = () => () => {};
        export const onChildAdded = () => () => {};
        export const onChildChanged = () => () => {};
        export const onChildRemoved = () => () => {};
        export const onDisconnect = () => ({ remove: () => {}, set: () => {} });
        export const push = async () => ({ key: "k" });
        export const remove = async () => {};
        export const query = () => ({});
        export const orderByChild = () => ({});
        export const limitToLast = () => ({});
        export const serverTimestamp = () => 0;
        export const increment = (n) => n;
      \`
    };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(loaderSrc).toString("base64")}`, import.meta.url);

if (typeof globalThis.document === "undefined") {
  globalThis.document = {
    documentElement: { lang: "pt", setAttribute: () => {}, classList: { add: () => {}, toggle: () => {} } },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}
if (typeof globalThis.localStorage === "undefined") {
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
}

const {
  getAllFloorTemplates,
  buildFloorRunState,
  rollEnemyDrop,
  rollChestLoot,
  isValidStartShortcutFloor
} = await import("../server/dungeonData.js");
const { dbState } = await import("../server/db.js");
const { default: dungeonRouter } = await import("../server/routes/dungeon.js");
const { isPointInAttackArea } = await import("../js/world/dungeonSprites.js");
const { applyServerActiveRun } = await import("../js/world/dungeonRoom.js");

function countSeeds(loot) {
  return Object.values(loot?.seeds || {}).reduce((acc, v) => acc + (Number(v) || 0), 0);
}

test("All 10 dungeon floors have distinct layouts, themes, obstacles, and per-monster stats", () => {
  const floors = getAllFloorTemplates();
  assert.equal(floors.length, 10);

  const themes = new Set();
  const pathStyles = new Set();
  const obstacleSignatures = new Set();
  const groundColors = new Set();

  for (const fl of floors) {
    const run = buildFloorRunState("forest_entrance", fl.floor);
    assert.ok(run.layout, `Floor ${fl.floor} must expose layout`);
    themes.add(run.layout.theme);
    pathStyles.add(run.layout.pathStyle);
    groundColors.add(run.layout.palette.groundA);
    obstacleSignatures.add(JSON.stringify(run.layout.obstacles));

    for (const e of run.enemies) {
      assert.ok(Number(e.visionRange) > 0, `Enemy ${e.kind} must define visionRange`);
      assert.ok(Number(e.attackRange) > 0, `Enemy ${e.kind} must define attackRange`);
      assert.ok(Number(e.atkCooldownMs) >= 1000, `Enemy ${e.kind} must define atkCooldownMs`);
      assert.ok(Number(e.windupMs) > 0, `Enemy ${e.kind} must define windupMs`);
      assert.ok(["circle", "cone", "line"].includes(e.attackShape), `Enemy ${e.kind} must define attackShape`);
    }
  }

  assert.equal(themes.size, 10, "Each of the 10 floors must have a unique theme");
  assert.equal(pathStyles.size, 10, "Each of the 10 floors must have a unique stone path style");
  assert.equal(groundColors.size, 10, "Each of the 10 floors must have a unique ground palette");
  assert.equal(obstacleSignatures.size, 10, "Each of the 10 floors must have a unique obstacle layout");
});

test("Seed rewards are reduced by 70% for chests and enemies", () => {
  // Floor 10 chest previously dropped 10 seeds -> now 3 seeds (30%)
  for (let i = 0; i < 20; i++) {
    const chest10 = rollChestLoot(10);
    assert.equal(countSeeds(chest10), 3, "Floor 10 chest must drop 3 seeds (70% reduction from 10)");
  }

  // Boss drop previously dropped 5 seeds -> now 1 or 2 seeds (avg 1.5)
  let bossSeedSum = 0;
  for (let i = 0; i < 100; i++) {
    const s = countSeeds(rollEnemyDrop(10, { isBoss: true }));
    assert.ok(s >= 1 && s <= 2, "Boss seed drop must be 1 or 2 (down from 5)");
    bossSeedSum += s;
  }
  assert.ok(bossSeedSum >= 110 && bossSeedSum <= 190, `Boss seed avg (${bossSeedSum / 100}) should be ~1.5`);

  // Regular floor 1 enemy previously dropped with 0.5 probability -> now ~0.15 probability
  let regSeedSum = 0;
  for (let i = 0; i < 400; i++) {
    regSeedSum += countSeeds(rollEnemyDrop(1, { isBoss: false, isMiniBoss: false }));
  }
  assert.ok(regSeedSum >= 25 && regSeedSum <= 100, `Floor 1 regular seed rate (${regSeedSum / 400}) should be ~0.15`);
});

test("Ground attack indicator hit geometry matches cone, line, and circle shapes for dodging", () => {
  const coneEnemy = { attackShape: "cone", attackLength: 2.2, attackArcDeg: 70 };
  // Directly in front (angle 0) at distance 1.5 -> hit
  assert.equal(isPointInAttackArea(11.5, 6.0, 10.0, 6.0, 0, coneEnemy), true);
  // Behind enemy (angle PI) at distance 1.5 -> dodged
  assert.equal(isPointInAttackArea(8.5, 6.0, 10.0, 6.0, 0, coneEnemy), false);
  // Outside range -> dodged
  assert.equal(isPointInAttackArea(13.0, 6.0, 10.0, 6.0, 0, coneEnemy), false);

  const lineEnemy = { attackShape: "line", attackLength: 2.8, attackWidth: 1.0 };
  // Along beam -> hit
  assert.equal(isPointInAttackArea(12.2, 6.1, 10.0, 6.0, 0, lineEnemy), true);
  // Stepped sideways out of lane -> dodged
  assert.equal(isPointInAttackArea(11.5, 7.2, 10.0, 6.0, 0, lineEnemy), false);

  const circleEnemy = { attackShape: "circle", attackRadius: 1.5 };
  assert.equal(isPointInAttackArea(11.2, 6.0, 10.0, 6.0, 0, circleEnemy), true);
  assert.equal(isPointInAttackArea(12.2, 6.0, 10.0, 6.0, 0, circleEnemy), false);
});

test("applyServerActiveRun prevents enemy position resets on same-floor server updates", () => {
  const initialRun = buildFloorRunState("forest_entrance", 1);
  const state = { activeRun: JSON.parse(JSON.stringify(initialRun)) };

  // Simulate monster having moved across the room during pursuit
  state.activeRun.enemies[0].x = 11.4;
  state.activeRun.enemies[0].y = 10.2;

  // Server sends fresh snapshot after /enemy-hit or /heal with spawn coordinates (8, 7)
  const serverReply = buildFloorRunState("forest_entrance", 1);
  serverReply.hp = 95;
  serverReply.springUsed = true;

  const merged = applyServerActiveRun(serverReply, state);
  assert.equal(merged.hp, 95);
  assert.equal(merged.springUsed, true);
  assert.equal(merged.enemies[0].x, 11.4, "Enemy X must NOT reset back to spawn");
  assert.equal(merged.enemies[0].y, 10.2, "Enemy Y must NOT reset back to spawn");
});

test("Dungeon routes enforce 5/10 shortcuts, floor-by-floor exit, pursuit lock, and monster respawn", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/dungeon", dungeonRouter);

  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api/dungeon`;

  const uid = `test_dun_${Date.now()}`;
  delete dbState.dungeonUsers?.[uid];

  try {
    // Give player progress up to Floor 10, not yet completed phase
    dbState.dungeonUsers = dbState.dungeonUsers || {};
    dbState.dungeonUsers[uid] = {
      uid,
      name: "Hero",
      highestFloorByPhase: { forest_entrance: 10 },
      clearsByPhase: { forest_entrance: 0 },
      completedFloorsByPhase: { forest_entrance: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
      totalKills: 0,
      totalChests: 0,
      totalDeaths: 0,
      activeRun: null,
      updatedAt: Date.now()
    };

    assert.equal(isValidStartShortcutFloor(1, 10, 10), true);
    assert.equal(isValidStartShortcutFloor(5, 10, 10), true);
    assert.equal(isValidStartShortcutFloor(10, 10, 10), true);
    assert.equal(isValidStartShortcutFloor(3, 10, 10), false);

    // Reject entry with less than 30 energy
    let lowEnRes = await fetch(`${base}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, phaseId: "forest_entrance", energyCurrent: 20 })
    });
    assert.equal(lowEnRes.status, 400);

    // Reject starting on non-shortcut Floor 3
    let r = await fetch(`${base}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, phaseId: "forest_entrance", startFloor: 3, energyCurrent: 100 })
    });
    assert.equal(r.status, 400);

    // Start on Floor 1
    r = await fetch(`${base}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, phaseId: "forest_entrance", startFloor: 1 })
    });
    let d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.activeRun.floor, 1);

    // Kill all enemies on Floor 1
    for (const e of d.activeRun.enemies) {
      const atkRes = await fetch(`${base}/attack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, enemyId: e.id, energyCurrent: 50, gearBonus: { swordPower: 16, attackDmgBonus: 60 } })
      });
      const atkData = await atkRes.json();
      assert.equal(atkData.allowed, true);
    }

    // Cannot advance if pursued
    r = await fetch(`${base}/next-floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: true })
    });
    assert.equal(r.status, 400);

    // Advance to Floor 2
    r = await fetch(`${base}/next-floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: false })
    });
    d = await r.json();
    assert.equal(d.activeRun.floor, 2);

    // Cannot /extract directly from Floor 2 (must return floor by floor)
    r = await fetch(`${base}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: false })
    });
    assert.equal(r.status, 400);

    // Cannot /prev-floor while pursued
    r = await fetch(`${base}/prev-floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: true })
    });
    assert.equal(r.status, 400);

    // Walk back Floor 2 -> Floor 1: annihilated enemies on Floor 1 MUST respawn!
    r = await fetch(`${base}/prev-floor`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: false })
    });
    d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.activeRun.floor, 1);
    assert.equal(d.respawned, true);
    assert.equal(d.activeRun.cleared, false);
    assert.ok(d.activeRun.enemies.every((e) => e.hp > 0), "Respawned enemies on cleared Floor 1 must be alive");

    // Extract safely from Floor 1
    r = await fetch(`${base}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, pursued: false })
    });
    assert.equal(r.status, 200);

    // Start via 5-floor shortcut on Floor 5
    r = await fetch(`${base}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, phaseId: "forest_entrance", startFloor: 5 })
    });
    d = await r.json();
    assert.equal(d.activeRun.floor, 5);
    assert.equal(d.activeRun.shortcut?.direction, "down");
    assert.equal(d.activeRun.shortcut?.unlocked, true);

    // Floor 5 MUST reject upward shortcut
    r = await fetch(`${base}/shortcut`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, direction: "up", pursued: false })
    });
    assert.equal(r.status, 400);

    // Floor 5 downward shortcut goes to Floor 10
    r = await fetch(`${base}/shortcut`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, direction: "down", pursued: false })
    });
    d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.activeRun.floor, 10);
    assert.equal(d.activeRun.shortcut?.direction, "up");
    assert.equal(d.activeRun.shortcut?.unlocked, false, "Floor 10 upward shortcut locked before completing Floor 10");

    // Upward shortcut rejected before Floor 10 completion
    r = await fetch(`${base}/shortcut`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, direction: "up", pursued: false })
    });
    assert.equal(r.status, 403);

    // Simulate phase clear -> upward 10-floor shortcut unlocks and exits safely
    dbState.dungeonUsers[uid].clearsByPhase.forest_entrance = 1;
    r = await fetch(`${base}/shortcut`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, direction: "up", pursued: false })
    });
    d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.exitedToSurface, true);
  } finally {
    delete dbState.dungeonUsers?.[uid];
    server.close();
  }
});
