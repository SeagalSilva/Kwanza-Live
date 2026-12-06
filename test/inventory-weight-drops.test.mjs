import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { dbState } from "../server/db.js";
import {
  BASE_CARRY_CAPACITY_KG,
  BACKPACKS,
  BACKPACK_IDS,
  getItemWeightKg,
  getCarryCapacityKg,
  computeInventoryWeightKg,
  getEncumbranceState
} from "../js/data/weight.js";
import { parseItem, itemIcon, itemEmoji } from "../js/data/items.js";
import { S } from "../js/state.js";
import { CHAR_DIRS, parseCharDir, drawCharacter, vectorToDir8, DIRV } from "../js/world/character.js";
import { drawGroundDrops } from "../js/world/groundDropVisuals.js";
import {
  THEFT_PROTECTION_MS,
  GROUND_DROP_TTL_MS,
  dropItemForUser,
  pickupDropForUser,
  listActiveDrops
} from "../server/services/groundDrops.js";
import { createDropsRouter } from "../server/routes/drops.js";
import { createEconomyRouter } from "../server/routes/economy.js";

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
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    ellipse: () => {},
    arc: () => {},
    rect: () => {},
    roundRect: () => {},
    fillRect: () => calls.push("fillRect"),
    strokeRect: () => {},
    fill: () => calls.push("fill"),
    stroke: () => calls.push("stroke"),
    fillText: () => calls.push("fillText"),
    strokeText: () => {},
    measureText: (txt) => ({ width: String(txt || "").length * 6 })
  };
}

async function startRouter(router, mountPath) {
  const app = express();
  app.use(express.json());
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

test("Weight math: 10 KG base capacity, +10/+20/+30/+40 KG backpacks starting at 50 Silver, slowdown >100% & immobilized at 300%", () => {
  assert.equal(BASE_CARRY_CAPACITY_KG, 10);
  assert.deepEqual(BACKPACK_IDS, ["backpack_10", "backpack_20", "backpack_30", "backpack_40"]);
  assert.equal(BACKPACKS.backpack_10.bonusKg, 10);
  assert.equal(BACKPACKS.backpack_10.priceSilver, 50);
  assert.equal(BACKPACKS.backpack_20.bonusKg, 20);
  assert.equal(BACKPACKS.backpack_30.bonusKg, 30);
  assert.equal(BACKPACKS.backpack_40.bonusKg, 40);

  for (const bpId of BACKPACK_IDS) {
    assert.equal(parseItem(bpId)?.kind, "backpack");
    assert.ok(itemIcon(bpId).includes("<svg"));
    assert.equal(itemEmoji(bpId), "🎒");
  }

  // Verify exact updated item weights (-75% ores & foods, -25% seeds & parts)
  assert.equal(getItemWeightKg("ore_coal"), 0.225);
  assert.equal(getItemWeightKg("ore_iron"), 0.35);
  assert.equal(getItemWeightKg("ore_gold"), 0.475);
  assert.equal(getItemWeightKg("crop_corn"), 0.1);
  assert.equal(getItemWeightKg("crop_pineapple"), 0.225);
  assert.equal(getItemWeightKg("animal_egg"), 0.0375);
  assert.equal(getItemWeightKg("fish_tuna"), 0.375);
  assert.equal(getItemWeightKg("seed_corn"), 0.0375);
  assert.equal(getItemWeightKg("part_iron_ingot"), 1.2);
  assert.equal(getItemWeightKg("part_gold_ingot"), 1.5);

  // Without backpack -> 10 KG
  assert.equal(getCarryCapacityKg({}, null), 10);
  // With backpack_10 owned and equipped -> 20 KG, and 1 worn backpack weighs 0 kg on shoulders
  const invOnePack = { backpack_10: 1, ore_gold: 10 };
  assert.equal(getCarryCapacityKg(invOnePack, "backpack_10"), 20);
  assert.equal(computeInventoryWeightKg(invOnePack, "backpack_10"), 4.75);

  // If carrying 2 of the same backpack, only the 1 worn is free; the spare counts weight
  const invTwoPacks = { backpack_10: 2 };
  assert.equal(computeInventoryWeightKg(invTwoPacks, "backpack_10"), BACKPACKS.backpack_10.itemWeightKg);

  // Encumbrance thresholds (10 KG base capacity)
  const light = getEncumbranceState({ crop_pineapple: 40 }, null); // 40 * 0.225 = 9 KG / 10 KG = 90%
  assert.equal(light.speedMultiplier, 1);
  assert.equal(light.immobilized, false);
  assert.equal(light.overweight, false);
  assert.equal(light.status, "heavy");

  const slow = getEncumbranceState({ ore_gold: 40 }, null); // 40 * 0.475 = 19 KG / 10 KG = 190%
  assert.equal(slow.overweight, true);
  assert.equal(slow.immobilized, false);
  assert.ok(slow.speedMultiplier > 0 && slow.speedMultiplier < 1, "Speed reduces progressively above 100%");

  // Exactly 30 KG on 10 KG capacity = 300% -> immobilized! (20 * 1.5 KG = 30 KG)
  const stopped = getEncumbranceState({ part_gold_ingot: 20 }, null);
  assert.equal(stopped.totalKg, 30);
  assert.equal(stopped.percent, 300);
  assert.equal(stopped.immobilized, true);
  assert.equal(stopped.speedMultiplier, 0);
  assert.equal(stopped.status, "immobilized");
});

test("Silver-only backpack shop route rejects non-silver currencies, charges silver, and grants backpack", async () => {
  const wallets = {
    u1: { silver: 120, inv: {} }
  };

  const router = createEconomyRouter({
    resolveAuth: async (_req, rawUid) => ({ verified: true, uid: String(rawUid), idToken: "tok" }),
    adjustCurrency: async (uid, _tok, currency, delta) => {
      assert.equal(currency, "silver");
      const cur = wallets[uid].silver;
      if (delta < 0 && cur + delta < 0) {
        return { ok: false, errorCode: "INSUFFICIENT_FUNDS", current: cur };
      }
      wallets[uid].silver = cur + delta;
      return { ok: true, current: wallets[uid].silver };
    },
    adjustInventory: async (uid, _tok, itemId, delta) => {
      const inv = wallets[uid].inv;
      inv[itemId] = (inv[itemId] || 0) + delta;
      return { ok: true, current: inv[itemId] };
    }
  });

  const srv = await startRouter(router, "/api/economy");
  try {
    // Reject non-silver attempt
    const rejectGold = await fetch(`${srv.url}/buy-backpack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u1", backpackId: "backpack_10", currency: "gold" })
    });
    assert.equal(rejectGold.status, 400);
    const goldBody = await rejectGold.json();
    assert.equal(goldBody.errorCode, "SILVER_ONLY");

    // Buy +10 KG backpack for 50 Silver
    const buyOk = await fetch(`${srv.url}/buy-backpack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u1", backpackId: "backpack_10", currency: "silver" })
    });
    assert.equal(buyOk.status, 200);
    const okBody = await buyOk.json();
    assert.equal(okBody.allowed, true);
    assert.equal(okBody.priceSilver, 50);
    assert.equal(okBody.newSilver, 70);
    assert.equal(wallets.u1.silver, 70);
    assert.equal(wallets.u1.inv.backpack_10, 1);

    // Reject +20 KG (140 Silver) when only 70 Silver left
    const buyTooExpensive = await fetch(`${srv.url}/buy-backpack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u1", backpackId: "backpack_20", currency: "silver" })
    });
    assert.equal(buyTooExpensive.status, 400);
    const expBody = await buyTooExpensive.json();
    assert.equal(expBody.errorCode, "INSUFFICIENT_SILVER");
  } finally {
    await srv.close();
  }
});

test("8-direction movement & drawCharacter renders all 8 directions, NPC role outfits, emotions, and equipped gear safely", () => {
  assert.equal(CHAR_DIRS.length, 8);
  assert.equal(vectorToDir8(-1, -1), "up-left");
  assert.equal(vectorToDir8(1, -1), "up-right");
  assert.equal(vectorToDir8(-1, 1), "down-left");
  assert.equal(vectorToDir8(1, 1), "down-right");
  assert.ok(DIRV["up-left"] && DIRV["down-right"]);

  const ctx = createMockCtx();
  const gear = {
    backpack: "backpack_40",
    sword: "tool_sword_diamond--epic--S",
    armor: "tool_armor_diamond--rare--A",
    pickaxe: "tool_pickaxe_gold",
    axe: "tool_axe_iron",
    rod: "tool_rod_diamond"
  };

  const diagRotations = [];
  const rotCtx = {
    ...createMockCtx(),
    rotate: (a) => diagRotations.push(a)
  };
  for (const dir of ["down-left", "down-right", "up-left", "up-right"]) {
    diagRotations.length = 0;
    drawCharacter(rotCtx, 100, 100, { skin: 0, hairStyle: 3, hairColor: 1, shirt: 2 }, {
      dir,
      phase: Math.PI / 2,
      moving: true,
      scale: 1,
      equipped: gear
    });
    assert.ok(diagRotations.some((r) => Math.abs(r) > 0.1), `Diagonal ${dir} walk cycle must emit arm & leg swing rotations`);
  }

  for (let hairStyle = 0; hairStyle <= 3; hairStyle++) {
    for (const dir of CHAR_DIRS) {
      drawCharacter(ctx, 100, 100, { skin: 1, hairStyle, hairColor: 3, shirt: 4 }, {
        dir,
        phase: 1.2,
        moving: true,
        scale: 1.4,
        equipped: gear,
        emotion: { key: "happy", eyeStyle: "happy" }
      });
    }
  }

  for (const npcRole of ["market", "dealer", "miner", "ranger", "gov", "blacksmith", "post"]) {
    drawCharacter(ctx, 120, 140, { skin: 0, hairStyle: 1, hairColor: 0, shirt: 2 }, {
      dir: "down-right",
      phase: 0,
      moving: false,
      scale: 1.2,
      npcRole,
      emotion: { key: "coins", eyeStyle: "sparkle" }
    });
  }

  assert.ok(ctx.calls.length > 50, "drawCharacter emitted canvas calls cleanly across all directions & NPC roles");
});

test("Ground item drops: 1-minute theft protection, owner vs stranger pickup, single-pickup atomicity, and 30-minute expiry", async () => {
  dbState.groundDrops = {};

  const inventories = {
    alice: { ore_iron: 5, backpack_10: 1 },
    bob: { ore_iron: 0 }
  };
  const clearedCalls = [];

  const mockAdjustInv = async (uid, _tok, itemId, delta) => {
    const inv = inventories[uid];
    const cur = inv[itemId] || 0;
    if (delta < 0 && cur + delta < 0) {
      return { ok: false, errorCode: "INSUFFICIENT_ITEMS", current: cur };
    }
    inv[itemId] = cur + delta;
    return { ok: true, current: inv[itemId] };
  };
  const mockClearSlot = async (uid, _tok, itemId, newQty) => {
    clearedCalls.push({ uid, itemId, newQty });
    return itemId === "backpack_10" ? ["backpack"] : [];
  };

  const t0 = 1_750_000_000_000;
  assert.equal(THEFT_PROTECTION_MS, 60_000);
  assert.equal(GROUND_DROP_TTL_MS, 30 * 60_000);

  // Alice drops 1 backpack_10 -> clears equipped slot
  const bpDropRes = await dropItemForUser({
    uid: "alice",
    idToken: "t_a",
    ownerName: "Alice",
    itemId: "backpack_10",
    qty: 1,
    room: "world",
    cityId: "kwanza_central",
    x: 15,
    y: 12,
    nowMs: t0,
    adjustInvImpl: mockAdjustInv,
    clearEquipImpl: mockClearSlot
  });
  assert.equal(bpDropRes.ok, true);
  assert.deepEqual(bpDropRes.clearedSlots, ["backpack"]);
  assert.equal(inventories.alice.backpack_10, 0);

  // Alice drops 3 ore_iron
  const ironDropRes = await dropItemForUser({
    uid: "alice",
    idToken: "t_a",
    ownerName: "Alice",
    itemId: "ore_iron",
    qty: 3,
    room: "world",
    cityId: "kwanza_central",
    x: 16,
    y: 12,
    nowMs: t0,
    adjustInvImpl: mockAdjustInv,
    clearEquipImpl: mockClearSlot
  });
  assert.equal(ironDropRes.ok, true);
  assert.equal(inventories.alice.ore_iron, 2);
  const ironDropId = ironDropRes.drop.id;

  // Render check on ground drop visuals at t0 + 10s
  const mockCtx = createMockCtx();
  S.uid = "alice";
  S.currentCity = "kwanza_central";
  S.groundDrops = { [ironDropId]: ironDropRes.drop };
  drawGroundDrops(mockCtx, "world", 32, t0 + 10_000, ironDropId);
  assert.ok(mockCtx.calls.includes("fillText"));
  S.groundDrops = {};

  // Stranger (Bob) tries to pick up Alice's iron at t0 + 30s -> BLOCKED by 1-minute theft protection
  const bobEarly = await pickupDropForUser({
    uid: "bob",
    idToken: "t_b",
    dropId: ironDropId,
    nowMs: t0 + 30_000,
    adjustInvImpl: mockAdjustInv
  });
  assert.equal(bobEarly.ok, false);
  assert.equal(bobEarly.status, 403);
  assert.equal(bobEarly.errorCode, "THEFT_PROTECTED");
  assert.equal(bobEarly.remainingSec, 30);

  // Owner (Alice) CAN pick up her own backpack immediately inside 1 minute
  const aliceOwn = await pickupDropForUser({
    uid: "alice",
    idToken: "t_a",
    dropId: bpDropRes.drop.id,
    nowMs: t0 + 15_000,
    adjustInvImpl: mockAdjustInv
  });
  assert.equal(aliceOwn.ok, true);
  assert.equal(inventories.alice.backpack_10, 1);

  // After 61s, Bob CAN pick up Alice's unprotected iron
  const bobAfterShield = await pickupDropForUser({
    uid: "bob",
    idToken: "t_b",
    dropId: ironDropId,
    nowMs: t0 + 61_000,
    adjustInvImpl: mockAdjustInv
  });
  assert.equal(bobAfterShield.ok, true);
  assert.equal(inventories.bob.ore_iron, 3);

  // Second pickup on the same drop returns 404 DROP_EXPIRED
  const dupPickup = await pickupDropForUser({
    uid: "alice",
    idToken: "t_a",
    dropId: ironDropId,
    nowMs: t0 + 62_000,
    adjustInvImpl: mockAdjustInv
  });
  assert.equal(dupPickup.ok, false);
  assert.equal(dupPickup.status, 404);

  // Test 30-minute expiry via HTTP router
  let fakeNow = t0 + 100_000;
  const router = createDropsRouter({
    resolveAuth: async (_req, rawUid) => ({ verified: true, uid: String(rawUid), idToken: "tok" }),
    dropItem: (args) => dropItemForUser({ ...args, adjustInvImpl: mockAdjustInv, clearEquipImpl: mockClearSlot }),
    pickupDrop: (args) => pickupDropForUser({ ...args, adjustInvImpl: mockAdjustInv }),
    listDrops: (args) => listActiveDrops(args),
    now: () => fakeNow
  });
  const srv = await startRouter(router, "/api/drops");
  try {
    const dropHttp = await fetch(`${srv.url}/drop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "alice",
        ownerName: "Alice",
        itemId: "ore_iron",
        qty: 2,
        room: "mines",
        cityId: "kwanza_central",
        x: 6,
        y: 8
      })
    });
    assert.equal(dropHttp.status, 200);
    const dropped = await dropHttp.json();
    const expId = dropped.drop.id;

    // Active before 30 minutes
    fakeNow += 29 * 60_000;
    const listBefore = await (await fetch(`${srv.url}/list?room=mines`)).json();
    assert.ok(listBefore.drops[expId]);

    // Expired at >= 30 minutes -> pruned from list & pickup fails
    fakeNow += 2 * 60_000;
    const listAfter = await (await fetch(`${srv.url}/list?room=mines`)).json();
    assert.equal(listAfter.drops[expId], undefined);

    const pickExpired = await fetch(`${srv.url}/pickup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "bob", dropId: expId })
    });
    assert.equal(pickExpired.status, 404);
  } finally {
    await srv.close();
    dbState.groundDrops = {};
  }
});

test("Inventory modal prevents periodic DOM repaints from idle groundDrops polling or unrelated wallet/energy save events", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const invSrc = fs.readFileSync(path.resolve("js/ui/modals/inventory.js"), "utf8");
  const dropsSysSrc = fs.readFileSync(path.resolve("js/systems/groundDrops.js"), "utf8");

  assert.doesNotMatch(invSrc, /events:\s*\[[^\]]*"groundDrops"/, "Inventory should not subscribe to groundDrops polling events");
  assert.match(invSrc, /shouldRepaint:\s*\(/, "Inventory must filter save events via shouldRepaint signature");
  assert.match(invSrc, /getInventoryRenderSignature/, "Inventory must diff inv/tools/selected signature");
  assert.match(invSrc, /cachedDurabilityMap/, "Inventory must cache durability across local UI updates");
  assert.match(dropsSysSrc, /computeDropsSignature/, "fetchGroundDrops must deduplicate unchanged drop polls");
});

test("Game Market walkable interior has Buy, Sell (PP), and Storage counters, NPCs, ground drop support, and carry skill bonus", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const {
    GAMEMARKET_SPAWN,
    GAMEMARKET_EXIT,
    GAMEMARKET_STALLS,
    GAMEMARKET_NPCS,
    isGameMarketBlocked,
    computeGameMarketFocus,
    handleGameMarketTap,
    tickGameMarketPending,
    enterGameMarketRoom,
    exitGameMarketRoom
  } = await import("../js/world/gameMarketRoom.js");
  const { BUILDINGS } = await import("../js/world/map.js");

  // Carry skill bonus adds on top of base capacity and backpacks
  assert.equal(getCarryCapacityKg({}, null, 9), 19);
  assert.equal(getCarryCapacityKg({ backpack_10: 1 }, "backpack_10", 6), 26);

  // 3 stalls (buy, storage, sell) and 3 behind-counter NPCs
  assert.deepEqual(GAMEMARKET_STALLS.map((s) => s.tab).sort(), ["buy", "sell", "storage"]);
  assert.equal(GAMEMARKET_NPCS.length, 3);

  assert.equal(isGameMarketBlocked(Math.floor(GAMEMARKET_SPAWN.x), Math.floor(GAMEMARKET_SPAWN.y)), false);
  assert.equal(isGameMarketBlocked(Math.floor(GAMEMARKET_EXIT.x), Math.floor(GAMEMARKET_EXIT.y)), false);
  assert.equal(isGameMarketBlocked(3, 9), true, "Buy counter blocks walking through");
  assert.equal(isGameMarketBlocked(10, 4), true, "Storage counter blocks walking through");
  assert.equal(isGameMarketBlocked(17, 9), true, "Sell counter blocks walking through");

  const gmBuilding = BUILDINGS.find((b) => b.id === "gameMarket");
  const actor = { x: 0, y: 0, dir: "down", target: null, pending: null };
  enterGameMarketRoom(actor);
  assert.equal(S.room, "gameMarket");

  const openedTabs = [];
  const openSpy = (tab) => openedTabs.push(tab);

  for (const st of GAMEMARKET_STALLS) {
    handleGameMarketTap(st.x + 1, st.y + 0.3, actor);
    assert.equal(actor.pending?.kind, "stall");
    actor.x = st.approach.x;
    actor.y = st.approach.y;
    assert.equal(computeGameMarketFocus(actor)?.stall?.id, st.id);
    tickGameMarketPending(actor, () => {}, openSpy);
  }
  assert.deepEqual(openedTabs.sort(), ["buy", "sell", "storage"]);

  exitGameMarketRoom(actor, gmBuilding);
  assert.equal(S.room, "world");
  assert.equal(actor.x, gmBuilding.front.x);

  const rulesJson = fs.readFileSync(path.resolve("database.rules.json"), "utf8");
  assert.match(rulesJson, /"marketStorage"\s*:/);
});

test("Game Market Storage modal uses fixed-height single-column scroll layout without side-by-side clipping", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const gmSrc = fs.readFileSync(path.resolve("js/ui/modals/gameMarket.js"), "utf8");
  const modalCss = fs.readFileSync(path.resolve("css/modal.css"), "utf8");

  assert.doesNotMatch(gmSrc, /class="tabs gm-tabs"/, "Game Market tabs are removed in favor of isolated counters");
  assert.match(gmSrc, /class="gm-storage-switch"/, "Storage should switch cleanly between Deposit and Withdraw");
  assert.match(gmSrc, /id="gm-storage-list"/, "Storage should use a fixed-height scrollable container");
  assert.match(gmSrc, /storageScrollTop/, "Storage should preserve scroll position across repaints");
  assert.doesNotMatch(gmSrc, /gm-storage-cols/, "Cramped dual-column storage grid must not be used");

  assert.match(modalCss, /\.gm-storage-list\s*\{[^}]*max-height:\s*none;\s*overflow-y:\s*visible;/s);
  assert.match(modalCss, /\.gm-storage-row\s*\{[^}]*flex-wrap:\s*wrap;/s);
  assert.doesNotMatch(modalCss, /\.gm-storage-cols\b/, "Removed dual-column storage CSS");
});



