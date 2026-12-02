import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTION_DURATIONS,
  triggerPlayerAction,
  getActivePlayerAction,
  spawnPlantFx,
  spawnHarvestFx,
  spawnClearFx,
  spawnMineHitFx,
  drawActionEffects,
  clearActionEffects,
  getEffectCount
} from "../js/world/actionFx.js";
import { drawCharacter } from "../js/world/character.js";

function createMockCtx() {
  const calls = [];
  return {
    calls,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    globalAlpha: 1,
    save: () => calls.push("save"),
    restore: () => calls.push("restore"),
    translate: () => calls.push("translate"),
    rotate: () => calls.push("rotate"),
    scale: () => calls.push("scale"),
    beginPath: () => calls.push("beginPath"),
    closePath: () => calls.push("closePath"),
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    ellipse: () => calls.push("ellipse"),
    arc: () => calls.push("arc"),
    rect: () => {},
    roundRect: () => {},
    fillRect: () => calls.push("fillRect"),
    strokeRect: () => calls.push("strokeRect"),
    fill: () => calls.push("fill"),
    stroke: () => calls.push("stroke"),
    fillText: () => calls.push("fillText"),
    strokeText: () => calls.push("strokeText")
  };
}

test("triggerPlayerAction and getActivePlayerAction track plant, harvest, and mine durations and remote snapshots", () => {
  const me = { x: 10, y: 10, dir: "down" };
  const t0 = 10_000;

  triggerPlayerAction(me, "plant", { tx: 10, ty: 11, cropId: "corn" }, t0);
  const midPlant = getActivePlayerAction(me, t0 + Math.floor(ACTION_DURATIONS.plant / 2));
  assert.equal(midPlant.kind, "plant");
  assert.ok(midPlant.t > 0.3 && midPlant.t < 0.7);

  const donePlant = getActivePlayerAction(me, t0 + ACTION_DURATIONS.plant + 10);
  assert.equal(donePlant, null);
  assert.equal(me.action, null);

  triggerPlayerAction(me, "harvest", { tx: 10, ty: 11, cropId: "banana" }, t0);
  assert.equal(getActivePlayerAction(me, t0 + 100).kind, "harvest");

  triggerPlayerAction(me, "mine", { tx: 4, ty: 5, tier: "legendary" }, t0);
  assert.equal(getActivePlayerAction(me, t0 + 100).kind, "mine");

  const remotePlayer = { d: "left", act: { k: "mine", at: t0, d: "left", tx: 4, ty: 5 } };
  const remoteActive = getActivePlayerAction(remotePlayer, t0 + 120);
  assert.equal(remoteActive.kind, "mine");
  assert.equal(remoteActive.dir, "left");
  assert.equal(getActivePlayerAction(remotePlayer, t0 + 1000), null);
});

test("plant, harvest, clear, and mining FX render cleanly and prune expired effects", () => {
  clearActionEffects();
  const t0 = 50_000;

  spawnPlantFx({ room: "world", tx: 12, ty: 13, cropId: "corn", fromX: 12.2, fromY: 13.8, nowMs: t0 });
  spawnHarvestFx({ room: "world", tx: 12, ty: 13, cropId: "pineapple", yieldQty: 4, toX: 12.2, toY: 13.8, nowMs: t0 });
  spawnClearFx({ room: "world", tx: 13, ty: 13, nowMs: t0 });
  assert.ok(getEffectCount("world") > 15);

  spawnMineHitFx({
    room: "mines",
    rock: { id: "r1", x: 8, y: 6, tier: "rare" },
    broken: false,
    tier: "rare",
    fromX: 7.2,
    fromY: 6.4,
    nowMs: t0
  });
  spawnMineHitFx({
    room: "mines",
    rock: { id: "r2", x: 9, y: 6, tier: "legendary" },
    broken: true,
    tier: "legendary",
    fromX: 8.2,
    fromY: 6.4,
    loot: { pp: 45, ores: { ore_diamond: 2 } },
    nowMs: t0
  });
  assert.ok(getEffectCount("mines") > 20);

  const worldCtx = createMockCtx();
  drawActionEffects(worldCtx, "world", t0 + 180);
  assert.ok(worldCtx.calls.includes("fill"));
  assert.ok(worldCtx.calls.includes("fillText"));

  const minesCtx = createMockCtx();
  drawActionEffects(minesCtx, "mines", t0 + 120);
  assert.ok(minesCtx.calls.includes("rotate"));
  assert.ok(minesCtx.calls.includes("fillText"));

  drawActionEffects(worldCtx, "world", t0 + 5000);
  drawActionEffects(minesCtx, "mines", t0 + 5000);
  assert.equal(getEffectCount("world"), 0);
  assert.equal(getEffectCount("mines"), 0);
});

test("drawCharacter renders plant, harvest, and mine poses across all facing directions", () => {
  const look = { skin: 1, hairColor: 2, hairStyle: 3, shirt: 4 };
  const dirs = ["down", "up", "left", "right"];
  const actions = [
    { kind: "plant", t: 0.45 },
    { kind: "harvest", t: 0.65 },
    { kind: "mine", t: 0.25 },
    { kind: "mine", t: 0.52 },
    { kind: "mine", t: 0.85 }
  ];

  for (const dir of dirs) {
    for (const action of actions) {
      const ctx = createMockCtx();
      drawCharacter(ctx, 160, 160, look, { dir, phase: 1.2, moving: false, action });
      assert.ok(ctx.calls.includes("fill"), `expected fills for ${action.kind} facing ${dir}`);
      if (action.kind === "mine") {
        assert.ok(ctx.calls.includes("rotate"), `expected pickaxe rotation facing ${dir}`);
        assert.ok(ctx.calls.includes("stroke"), `expected pickaxe stroke facing ${dir}`);
      }
    }
  }
});
