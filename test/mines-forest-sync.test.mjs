import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import express from "express";
import { dbState } from "../server/db.js";
import minesRouter, { ROCK_CONFIGS, generateTierForSeed, rollLoot } from "../server/routes/mines.js";
import forestRouter, { TREE_CONFIGS } from "../server/routes/forest.js";
import { resetGatherHydrateCacheForTests } from "../server/services/firebaseGatherSync.js";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/mines", minesRouter);
  app.use("/api/forest", forestRouter);
  return app;
}

async function withServer(fn) {
  dbState.mines = { byCity: {}, rocks: {} };
  dbState.forest = { byCity: {}, trees: {} };
  resetGatherHydrateCacheForTests();
  const app = createApp();
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("mining rollLoot never drops seeds across all rock tiers", () => {
  for (const tier of ["common", "uncommon", "rare", "epic", "legendary"]) {
    for (let i = 0; i < 400; i++) {
      const loot = rollLoot(tier);
      assert.equal(loot.seeds, undefined, `expected no seeds property for ${tier}`);
      assert.ok(loot.pp > 0, `expected pp > 0 for ${tier}`);
      const oreKeys = Object.keys(loot.ores || {});
      assert.ok(oreKeys.length >= 1, `expected at least one ore drop for ${tier}`);
      for (const k of oreKeys) {
        assert.ok(k.startsWith("ore_"), `unexpected item in ores loot: ${k}`);
      }
    }
  }
});

test("quality rock spawns and precious ores are harder and rarer", () => {
  const counts = { common: 0, uncommon: 0, rare: 0, epic: 0, legendary: 0 };
  const N = 2000;
  for (let i = 0; i < N; i++) {
    counts[generateTierForSeed(`sample:rock:${i}`)]++;
  }
  assert.ok(counts.common / N >= 0.70, `common ratio too low: ${counts.common / N}`);
  assert.ok((counts.rare + counts.epic + counts.legendary) / N <= 0.12, "high-tier rocks should be <= 12%");
  assert.ok(counts.legendary / N <= 0.015, `legendary ratio too high: ${counts.legendary / N}`);

  assert.equal(ROCK_CONFIGS.common.cost, 10, "Common stone bare-handed energy cost must be 10");
  assert.equal(TREE_CONFIGS.pine.cost, 10, "Common wood bare-handed energy cost must be 10");
  assert.ok(ROCK_CONFIGS.legendary.cost > ROCK_CONFIGS.epic.cost && ROCK_CONFIGS.epic.cost > ROCK_CONFIGS.common.cost);
  assert.ok(TREE_CONFIGS.elder.cost > TREE_CONFIGS.mahogany.cost && TREE_CONFIGS.mahogany.cost > TREE_CONFIGS.pine.cost);
  assert.ok(ROCK_CONFIGS.legendary.minHits > ROCK_CONFIGS.common.minHits);
  assert.ok(ROCK_CONFIGS.epic.respawnMs > ROCK_CONFIGS.common.respawnMs);

  let goldCount = 0;
  let diamondCount = 0;
  for (let i = 0; i < 500; i++) {
    const epicLoot = rollLoot("epic");
    if (epicLoot.ores.ore_gold) goldCount++;
    const legLoot = rollLoot("legendary");
    if (legLoot.ores.ore_diamond) diamondCount++;
  }
  assert.ok(goldCount > 100 && goldCount < 350, `expected probabilistic gold from epic (got ${goldCount}/500)`);
  assert.ok(diamondCount > 75 && diamondCount < 280, `expected probabilistic diamond from legendary (got ${diamondCount}/500)`);
});

test("mines and forest share identical positions/updates per city and isolate separate cities", async () => {
  await withServer(async (baseUrl) => {
    const mA1 = await fetch(`${baseUrl}/api/mines/state?cityId=kwanza_central`).then((r) => r.json());
    const mA2 = await fetch(`${baseUrl}/api/mines/state?cityId=kwanza_central`).then((r) => r.json());
    const mB = await fetch(`${baseUrl}/api/mines/state?cityId=nova_luanda`).then((r) => r.json());

    assert.equal(mA1.cityId, "kwanza_central");
    assert.deepEqual(mA1.rocks, mA2.rocks, "all players in same city must see identical rocks");

    // Verify no overlapping rock coordinates in a city
    const rockCoords = new Set(Object.values(mA1.rocks).map((r) => `${r.x}_${r.y}`));
    assert.equal(rockCoords.size, Object.keys(mA1.rocks).length);

    // Different cities should have distinct deterministic layouts
    const posA = Object.values(mA1.rocks).map((r) => `${r.x},${r.y}`).join("|");
    const posB = Object.values(mB.rocks).map((r) => `${r.x},${r.y}`).join("|");
    assert.notEqual(posA, posB);

    // Player 1 hits rock_1 in kwanza_central -> Player 2 in kwanza_central sees the update, nova_luanda does not
    const targetRock = mA1.rocks.rock_1;
    const hitRes = await fetch(`${baseUrl}/api/mines/hit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rockId: "rock_1",
        cityId: "kwanza_central",
        uid: "player_1",
        name: "P1",
        energyCurrent: 100
      })
    }).then((r) => r.json());
    assert.equal(hitRes.allowed, true);
    assert.equal(hitRes.rock.hp, targetRock.hp - 1);

    const mA3 = await fetch(`${baseUrl}/api/mines/state?cityId=kwanza_central`).then((r) => r.json());
    assert.equal(mA3.rocks.rock_1.hp, hitRes.rock.hp);
    const mB2 = await fetch(`${baseUrl}/api/mines/state?cityId=nova_luanda`).then((r) => r.json());
    assert.equal(mB2.rocks.rock_1.hp, mB.rocks.rock_1.hp);

    // Same parity and city isolation for Forest trees
    const fA1 = await fetch(`${baseUrl}/api/forest/state?cityId=kwanza_central`).then((r) => r.json());
    const fA2 = await fetch(`${baseUrl}/api/forest/state?cityId=kwanza_central`).then((r) => r.json());
    const fB = await fetch(`${baseUrl}/api/forest/state?cityId=nova_luanda`).then((r) => r.json());
    assert.deepEqual(fA1.trees, fA2.trees);
    assert.ok(TREE_CONFIGS[fA1.trees.tree_1.tier]);

    const treeCoords = new Set(Object.values(fA1.trees).map((t) => `${t.x}_${t.y}`));
    assert.equal(treeCoords.size, Object.keys(fA1.trees).length);

    const treePosA = Object.values(fA1.trees).map((t) => `${t.x},${t.y}`).join("|");
    const treePosB = Object.values(fB.trees).map((t) => `${t.x},${t.y}`).join("|");
    assert.notEqual(treePosA, treePosB);

    const chopRes = await fetch(`${baseUrl}/api/forest/chop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        treeId: "tree_1",
        cityId: "kwanza_central",
        uid: "player_1",
        name: "P1",
        energyCurrent: 100
      })
    }).then((r) => r.json());
    assert.equal(chopRes.allowed, true);

    const fA3 = await fetch(`${baseUrl}/api/forest/state?cityId=kwanza_central`).then((r) => r.json());
    assert.equal(fA3.trees.tree_1.hp, chopRes.tree.hp);
    const fB2 = await fetch(`${baseUrl}/api/forest/state?cityId=nova_luanda`).then((r) => r.json());
    assert.equal(fB2.trees.tree_1.hp, fB.trees.tree_1.hp);

    // Peer sync convergence endpoint accepts newer cycle/timestamp and rejects stale updates
    const newerRock = { ...hitRes.rock, hp: 0, respawnAt: Date.now() + 120_000, updatedAt: hitRes.rock.updatedAt + 500 };
    const syncRes = await fetch(`${baseUrl}/api/mines/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cityId: "kwanza_central", rock: newerRock })
    }).then((r) => r.json());
    assert.equal(syncRes.rocks.rock_1.hp, 0);

    const staleRock = { ...hitRes.rock, hp: hitRes.rock.maxHp, updatedAt: 1 };
    const staleRes = await fetch(`${baseUrl}/api/mines/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cityId: "kwanza_central", rock: staleRock })
    }).then((r) => r.json());
    assert.equal(staleRes.rocks.rock_1.hp, 0);
  });
});

test("client rooms filter players by city, sync via presence, and drop no seeds in mines", () => {
  const minesSrc = fs.readFileSync("js/world/minesRoom.js", "utf8");
  const forestSrc = fs.readFileSync("js/world/forestRoom.js", "utf8");
  const presenceSrc = fs.readFileSync("js/systems/presence.js", "utf8");
  const gameSrc = fs.readFileSync("js/game.js", "utf8");
  const ptSrc = fs.readFileSync("js/data/i18n/pt.js", "utf8");

  assert.doesNotMatch(minesSrc, /loot\.seeds/);
  assert.match(minesSrc, /publishGatherSync\("mines"/);
  assert.match(forestSrc, /publishGatherSync\("forest"/);
  assert.match(minesSrc, /p\.city \|\| "kwanza_central"/);
  assert.match(forestSrc, /p\.city \|\| "kwanza_central"/);
  assert.match(presenceSrc, /gatherSync/);
  assert.match(gameSrc, /p\.city \|\| "kwanza_central"/);
  assert.doesNotMatch(ptSrc, /"mines\.npc2":[^\n]*sementes/i);
});
