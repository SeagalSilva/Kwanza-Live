import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PARTS,
  PART_IDS,
  getPartSpec,
  canCraftPart,
  TOOLS,
  TOOL_IDS,
  PICKAXE_IDS,
  AXE_IDS,
  ROD_IDS,
  SWORD_IDS,
  ARMOR_IDS,
  BLACKSMITH_SHOP_TOOL_IDS,
  isBlacksmithBuyableTool,
  calcToolRepairCost,
  getToolSpec,
  getBestOwnedTool,
  getEffectiveActionStats,
  canCraftTool,
  getToolMaxDurability
} from "../js/data/tools.js";
import express from "express";
import { createEconomyRouter } from "../server/routes/economy.js";
import { createDurabilityRouter } from "../server/routes/durabilityRoutes.js";
import dungeonRouter from "../server/routes/dungeon.js";
import {
  getToolDurability,
  consumeToolDurability,
  repairToolDurability
} from "../server/services/durability.js";
import { dbState } from "../server/db.js";
import { parseItem, itemIcon, itemEmoji, ALL_ITEM_IDS, seedId, cropItemId } from "../js/data/items.js";
import { RESOURCES, RESOURCE_IDS } from "../js/data/resources.js";
import { CROP_IDS } from "../js/data/crops.js";
import { ALL_CURRENCIES, curIcon } from "../js/data/currencies.js";
import { svgUiIcon } from "../js/data/icons.js";
import { BUILDINGS } from "../js/world/map.js";
import {
  BLACKSMITH_SPAWN,
  BLACKSMITH_EXIT,
  BLACKSMITH_STATIONS,
  BLACKSMITH_NPC,
  isBlacksmithBlocked,
  computeBlacksmithFocus,
  handleBlacksmithTap,
  enterBlacksmithRoom,
  exitBlacksmithRoom
} from "../js/world/blacksmithRoom.js";
import { S } from "../js/state.js";
import { createDefaultCityMap } from "../server/db.js";

test("forged parts catalog transforms raw ores and woods with valid recipes and SVG icons", () => {
  assert.equal(PART_IDS.length, 7);
  for (const id of PART_IDS) {
    const spec = PARTS[id];
    assert.ok(spec);
    assert.ok(spec.craftFeeBronze >= 1);
    assert.ok(Object.keys(spec.recipe).length >= 1);
    for (const [resId, qty] of Object.entries(spec.recipe)) {
      assert.ok(RESOURCES[resId], `unknown raw resource ${resId} for ${id}`);
      assert.ok(qty >= 1);
    }
    assert.ok(ALL_ITEM_IDS.includes(id), `${id} must be in ALL_ITEM_IDS`);
    assert.deepEqual(parseItem(id), { kind: "part", category: spec.category, part: id });
    assert.match(itemIcon(id), /^<svg\b/);
    assert.ok(itemEmoji(id).length >= 1 && !itemEmoji(id).includes("<svg"));
  }

  assert.equal(canCraftPart("part_wood_handle", { wood_pine: 2 }, 10), false);
  assert.equal(canCraftPart("part_wood_handle", { wood_pine: 3 }, 4), false);
  assert.equal(canCraftPart("part_wood_handle", { wood_pine: 3 }, 5), true);
  assert.equal(canCraftPart("part_iron_ingot", { ore_iron: 2, ore_coal: 2 }, 15), false);
  assert.equal(canCraftPart("part_iron_ingot", { ore_iron: 3, ore_coal: 3 }, 15), true);
});

test("tool catalog defines pickaxes, axes, fishing rods, swords, and armors assembled from forged parts", () => {
  assert.equal(PICKAXE_IDS.length, 4);
  assert.equal(AXE_IDS.length, 4);
  assert.equal(ROD_IDS.length, 4);
  assert.equal(SWORD_IDS.length, 4);
  assert.equal(ARMOR_IDS.length, 3);
  assert.equal(TOOL_IDS.length, 19);
  assert.equal(TOOLS.tool_sword_improvised_iron.buyBronze, 200);
  assert.equal(TOOLS.tool_armor_improvised_iron.buyBronze, 500);

  for (const id of TOOL_IDS) {
    const spec = TOOLS[id];
    assert.ok(spec.power >= 2 && spec.power <= 6);
    assert.ok(spec.buyBronze > spec.craftFeeBronze);
    assert.ok(Object.keys(spec.recipe).length >= 1);
    for (const [partId, qty] of Object.entries(spec.recipe)) {
      assert.ok(PARTS[partId], `unknown forged part ${partId} for ${id}`);
      assert.ok(qty >= 1);
    }
    assert.ok(ALL_ITEM_IDS.includes(id), `${id} should be included in ALL_ITEM_IDS`);
    assert.deepEqual(parseItem(id), { kind: "tool", category: spec.category, tool: id });
    assert.match(itemIcon(id), /^<svg\b/);
    assert.ok(itemEmoji(id).length >= 2 && !itemEmoji(id).includes("<svg"));
  }
});

test("getToolSpec, getPartSpec, getBestOwnedTool, getEffectiveActionStats, and canCraftTool work accurately", () => {
  assert.equal(getPartSpec("part_iron_ingot")?.id, "part_iron_ingot");
  assert.equal(getToolSpec("tool_pickaxe_iron", "axe"), null);
  assert.equal(getToolSpec("tool_axe_gold", "axe")?.power, 4);

  const inv = { tool_pickaxe_wood: 1, tool_pickaxe_gold: 1, tool_axe_iron: 2 };
  assert.equal(getBestOwnedTool(inv, "pickaxe")?.id, "tool_pickaxe_gold");
  assert.equal(getBestOwnedTool(inv, "axe")?.id, "tool_axe_iron");
  assert.equal(getBestOwnedTool({}, "axe"), null);

  const bareStats = getEffectiveActionStats("pickaxe", 10, null);
  assert.equal(bareStats.power, 1);
  assert.equal(bareStats.energyCost, 10);
  assert.equal(bareStats.lootBonusPct, 0);

  const woodPick = getEffectiveActionStats("pickaxe", 10, "tool_pickaxe_wood");
  assert.equal(woodPick.energyCost, 7);
  assert.equal(woodPick.lootBonusPct, 12);

  const ironAxe = getEffectiveActionStats("axe", 10, "tool_axe_iron", { gatherEnergySave: 2 });
  assert.equal(ironAxe.energyCost, 3);
  assert.equal(ironAxe.lootBonusPct, 28);

  const diamondStats = getEffectiveActionStats("pickaxe", 10, "tool_pickaxe_diamond");
  assert.equal(diamondStats.power, 5);
  assert.equal(diamondStats.energyCost, 1);
  assert.equal(diamondStats.lootBonusPct, 80);

  // Two-step assembly check: Picareta de Madeira requires Ponta Afiada de Cobre + Cabos de Madeira
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_wood_handle: 3 }, 20), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_copper_head: 1, part_wood_handle: 1 }, 20), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_copper_head: 1, part_wood_handle: 2 }, 5), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_copper_head: 1, part_wood_handle: 2 }, 10), true);
  assert.equal(canCraftTool("tool_axe_iron", { part_iron_ingot: 2, part_hardwood_handle: 1 }, 20), false);
  assert.equal(canCraftTool("tool_axe_iron", { part_iron_ingot: 3, part_hardwood_handle: 2 }, 20), true);
});

test("custom SVG icon library renders valid SVG markup for all items, currencies, and HUD controls", () => {
  for (const rId of RESOURCE_IDS) {
    assert.match(itemIcon(rId), /^<svg\b/, `Resource ${rId} must render SVG`);
    assert.ok(!itemEmoji(rId).includes("<svg"), `itemEmoji(${rId}) must stay plain text`);
  }
  for (const cId of CROP_IDS) {
    assert.match(itemIcon(seedId(cId)), /^<svg\b/, `Seed ${cId} must render SVG packet`);
    assert.match(itemIcon(cropItemId(cId)), /^<svg\b/, `Crop ${cId} must render SVG`);
  }
  for (const cur of ALL_CURRENCIES) {
    assert.match(curIcon(cur), /<svg\b/, `Currency ${cur} must render SVG coin/emblem`);
  }
  for (const uiKey of ["inv", "wallet", "mail", "chat", "sound_on", "sound_off", "clock", "energy", "anvil", "forge"]) {
    assert.match(svgUiIcon(uiKey), /^<svg\b/, `UI icon ${uiKey} must render SVG`);
  }
});

test("walkable Blacksmith interior room handles entry, stations, Mestre Ferreiro NPC, collisions, and exit", () => {
  assert.equal(isBlacksmithBlocked(Math.floor(BLACKSMITH_SPAWN.x), Math.floor(BLACKSMITH_SPAWN.y)), false);
  assert.equal(isBlacksmithBlocked(Math.floor(BLACKSMITH_EXIT.x), Math.floor(BLACKSMITH_EXIT.y)), false);
  assert.equal(isBlacksmithBlocked(3, 3), true, "Left forge furnace must block player collision");
  assert.equal(isBlacksmithBlocked(14, 4), true, "Right assembly anvil must block player collision");
  assert.equal(isBlacksmithBlocked(10, 4), true, "NPC lectern must block player collision");

  const me = { x: 4, y: 16, dir: "down", target: null, pending: null };
  const bsBuilding = BUILDINGS.find((b) => b.id === "blacksmith");
  enterBlacksmithRoom(me);
  assert.equal(S.room, "blacksmith");
  assert.equal(me.x, BLACKSMITH_SPAWN.x);
  assert.equal(me.y, BLACKSMITH_SPAWN.y);

  // Tap left Parts Forge station
  handleBlacksmithTap(4.5, 4.0, me);
  assert.equal(me.pending?.kind, "smithStation");
  assert.equal(me.pending?.station?.id, "parts");
  me.x = BLACKSMITH_STATIONS[0].approach.x;
  me.y = BLACKSMITH_STATIONS[0].approach.y;
  assert.equal(computeBlacksmithFocus(me)?.station?.id, "parts");

  // Tap right Item Assembly station
  handleBlacksmithTap(15.0, 4.0, me);
  assert.equal(me.pending?.kind, "smithStation");
  assert.equal(me.pending?.station?.id, "assemble");
  me.x = BLACKSMITH_STATIONS[1].approach.x;
  me.y = BLACKSMITH_STATIONS[1].approach.y;
  assert.equal(computeBlacksmithFocus(me)?.station?.id, "assemble");

  // Tap Mestre Ferreiro NPC
  handleBlacksmithTap(10.0, 4.0, me);
  assert.equal(me.pending?.kind, "smithNpc");
  me.x = BLACKSMITH_NPC.approach.x;
  me.y = BLACKSMITH_NPC.approach.y;
  assert.equal(computeBlacksmithFocus(me)?.kind, "smithNpc");

  // Exit back to Town
  exitBlacksmithRoom(me, bsBuilding);
  assert.equal(S.room, "world");
  assert.equal(me.x, bsBuilding.front.x);
});

test("Blacksmith building is present in default world layout and server city map without overlapping existing buildings", () => {
  const bs = BUILDINGS.find((b) => b.id === "blacksmith");
  assert.ok(bs, "Blacksmith building must exist in town BUILDINGS");
  assert.equal(bs.w, 4);
  assert.equal(bs.h, 4);

  for (const other of BUILDINGS) {
    if (other.id === "blacksmith") continue;
    const overlaps =
      bs.x < other.x + other.w &&
      bs.x + bs.w > other.x &&
      bs.y < other.y + other.h &&
      bs.y + bs.h > other.y;
    assert.equal(overlaps, false, `Blacksmith overlaps ${other.id}`);
  }

  const city = createDefaultCityMap();
  assert.deepEqual(city.buildings.blacksmith, { x: 2, y: 12 });
});

async function startTestRouter(router, mountPath) {
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  return {
    url: `http://127.0.0.1:${srv.address().port}${mountPath}`,
    close: () => new Promise((r) => srv.close(r))
  };
}

test("Blacksmith shop restricts direct purchases to 5 allowed items and calculates rarity/class repair costs", () => {
  assert.deepEqual(BLACKSMITH_SHOP_TOOL_IDS, [
    "tool_pickaxe_wood",
    "tool_axe_wood",
    "tool_rod_wood",
    "tool_sword_improvised_iron",
    "tool_armor_improvised_iron"
  ]);
  for (const id of BLACKSMITH_SHOP_TOOL_IDS) {
    assert.equal(isBlacksmithBuyableTool(id), true, `${id} must be buyable`);
  }
  for (const blocked of ["tool_pickaxe_iron", "tool_axe_gold", "tool_rod_diamond", "tool_sword_iron", "tool_armor_iron"]) {
    assert.equal(isBlacksmithBuyableTool(blocked), false, `${blocked} must NOT be buyable`);
  }

  const adminBsCfg = {
    tools: {
      tool_sword_improvised_iron: { repairFeeBronze: 100 }
    }
  };
  const commonC = calcToolRepairCost("tool_sword_improvised_iron", adminBsCfg);
  assert.equal(commonC.baseFee, 100);
  assert.equal(commonC.totalPct, 0);
  assert.equal(commonC.cost, 100);

  const rareA = calcToolRepairCost("tool_sword_improvised_iron--rare--A", adminBsCfg);
  assert.equal(rareA.rarityPct, 12);
  assert.equal(rareA.classPct, 10);
  assert.equal(rareA.totalPct, 22);
  assert.equal(rareA.cost, 122);

  const legendarySS = calcToolRepairCost("tool_sword_improvised_iron--legendary--SS", adminBsCfg);
  assert.equal(legendarySS.rarityPct, 30);
  assert.equal(legendarySS.classPct, 25);
  assert.equal(legendarySS.totalPct, 55);
  assert.equal(legendarySS.cost, 155);
});

test("Blacksmith server endpoints enforce 5-item shop allowlist, Admin prices, and Blacksmith-only repair", async () => {
  const uid = `u_smith_test_${Date.now()}`;
  const prevBs = dbState.blacksmithConfig;
  const prevTs = dbState.marketUpdatedAt;
  const prevUser = dbState.users?.[uid];

  dbState.blacksmithConfig = {
    parts: {},
    tools: {
      tool_sword_improvised_iron: { buyBronze: 245, craftFeeBronze: 15, repairFeeBronze: 50 },
      tool_armor_improvised_iron: { buyBronze: 520, craftFeeBronze: 20, repairFeeBronze: 80 }
    }
  };
  dbState.marketUpdatedAt = Date.now();
  let bronze = 1000;
  const invMap = {};

  const economySrv = await startTestRouter(
    createEconomyRouter({
      resolveAuth: async (_req, raw) => ({ verified: true, uid: String(raw), idToken: "tok_test" }),
      adjustCurrency: async (_u, _tok, cur, delta) => {
        if (cur !== "bronze") return { ok: false, errorCode: "BAD_CURRENCY" };
        if (bronze + delta < 0) return { ok: false, errorCode: "INSUFFICIENT_FUNDS", current: bronze };
        bronze += delta;
        return { ok: true, current: bronze };
      },
      adjustInventory: async (_u, _tok, itemId, delta) => {
        invMap[itemId] = (invMap[itemId] || 0) + delta;
        return { ok: true, current: invMap[itemId] };
      }
    }),
    "/api/economy"
  );

  const durabilitySrv = await startTestRouter(
    createDurabilityRouter({
      resolveAuth: async (_req, raw) => ({ verified: true, uid: String(raw), idToken: "tok_test" }),
      adjustCurrency: async (_u, _tok, cur, delta) => {
        if (cur !== "bronze") return { ok: false, errorCode: "BAD_CURRENCY" };
        if (bronze + delta < 0) return { ok: false, errorCode: "INSUFFICIENT_FUNDS", current: bronze };
        bronze += delta;
        return { ok: true, current: bronze };
      },
      hydrateBlacksmith: async () => dbState.blacksmithConfig
    }),
    "/api/durability"
  );

  try {
    // 1. Non-buyable tool rejected
    const badBuy = await fetch(`${economySrv.url}/buy-tool`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_pickaxe_iron" })
    });
    assert.equal(badBuy.status, 400);
    assert.equal((await badBuy.json()).errorCode, "TOOL_NOT_BUYABLE");

    // 2. Allowed tool bought at Admin price (245 bronze) -> ALWAYS Common + Class F
    const okBuy = await fetch(`${economySrv.url}/buy-tool`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_sword_improvised_iron" })
    });
    assert.equal(okBuy.status, 200);
    const okBuyJson = await okBuy.json();
    assert.equal(okBuyJson.priceBronze, 245);
    assert.equal(okBuyJson.newBronze, 755);
    assert.equal(okBuyJson.toolId, "tool_sword_improvised_iron--common--F");
    assert.equal(invMap["tool_sword_improvised_iron--common--F"], 1);

    // 3. Repair outside Blacksmith blocked with 403 BLACKSMITH_ONLY
    const outRepair = await fetch(`${durabilitySrv.url}/repair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_sword_improvised_iron--rare--A", location: "world" })
    });
    assert.equal(outRepair.status, 403);
    assert.equal((await outRepair.json()).errorCode, "BLACKSMITH_ONLY");
    assert.equal(bronze, 755);

    // 4. Repair inside Blacksmith charges Admin fee (50) + Rare (+12%) + Class A (+10%) = 61 bronze
    const inRepair = await fetch(`${durabilitySrv.url}/repair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_sword_improvised_iron--rare--A", location: "blacksmith" })
    });
    assert.equal(inRepair.status, 200);
    const inRepairJson = await inRepair.json();
    assert.equal(inRepairJson.repairCost, 61);
    assert.equal(inRepairJson.newBronze, 694);
  } finally {
    await economySrv.close();
    await durabilitySrv.close();
    dbState.blacksmithConfig = prevBs;
    dbState.marketUpdatedAt = prevTs;
    if (prevUser === undefined && dbState.users) delete dbState.users[uid];
    else if (dbState.users) dbState.users[uid] = prevUser;
  }
});

test("item durability depletes to 0, stays broken without resetting, and restores on repair", async () => {
  const uid = `u_dur_zero_${Date.now()}`;
  const prevUser = dbState.users?.[uid];
  const prevBs = dbState.blacksmithConfig;

  dbState.blacksmithConfig = {
    parts: {},
    tools: {
      tool_rod_wood: { repairFeeBronze: 10 },
      tool_pickaxe_wood: { repairFeeBronze: 10 }
    }
  };
  if (!dbState.users) dbState.users = {};
  dbState.users[uid] = {
    inventory: { tool_rod_wood: 1 },
    wallet: { bronze: 500, silver: 0, gold: 0 },
    toolDurability: {}
  };

  const durabilitySrv = await startTestRouter(
    createDurabilityRouter({
      resolveAuth: async (_req, raw) => ({ verified: true, uid: String(raw), idToken: "tok_test" }),
      adjustCurrency: async (_u, _tok, cur, delta) => {
        if (cur !== "bronze") return { ok: false, errorCode: "BAD_CURRENCY" };
        const w = dbState.users[uid].wallet;
        if (w.bronze + delta < 0) return { ok: false, errorCode: "INSUFFICIENT_FUNDS", current: w.bronze };
        w.bronze += delta;
        return { ok: true, current: w.bronze };
      },
      hydrateBlacksmith: async () => dbState.blacksmithConfig
    }),
    "/api/durability"
  );

  try {
    const rodMax = getToolMaxDurability("tool_rod_wood");
    assert.equal(rodMax, 50);
    assert.equal(getToolMaxDurability("tool_pickaxe_diamond--epic--S"), 660);

    // Deplete durability via service down to 0
    const initial = getToolDurability(uid, "tool_rod_wood");
    assert.equal(initial.current, 50);
    assert.equal(initial.broken, false);

    const mid = consumeToolDurability(uid, "tool_rod_wood", 49);
    assert.equal(mid.current, 1);
    assert.equal(mid.broken, false);

    // Hit 0 via /api/durability/consume
    const breakRes = await fetch(`${durabilitySrv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_rod_wood", amount: 1 })
    });
    assert.equal(breakRes.status, 200);
    const breakJson = await breakRes.json();
    assert.equal(breakJson.allowed, true);
    assert.equal(breakJson.durability.current, 0);
    assert.equal(breakJson.durability.broken, true);

    // Calling consumeToolDurability again while at 0 must NOT reset to max - 1
    const afterZero = consumeToolDurability(uid, "tool_rod_wood", 1);
    assert.equal(afterZero.current, 0);
    assert.equal(afterZero.broken, true);
    assert.equal(getToolDurability(uid, "tool_rod_wood").current, 0);

    // POST /api/durability/consume rejects while broken
    const blockedRes = await fetch(`${durabilitySrv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_rod_wood", amount: 1 })
    });
    assert.equal(blockedRes.status, 400);
    const blockedJson = await blockedRes.json();
    assert.equal(blockedJson.allowed, false);
    assert.equal(blockedJson.toolBroken, true);
    assert.equal(blockedJson.durability.current, 0);

    // GET /api/durability/status includes both persisted 0 and requested un-touched tools
    const statusRes = await fetch(
      `${durabilitySrv.url}/status?uid=${encodeURIComponent(uid)}&tools=tool_rod_wood,tool_pickaxe_wood`
    );
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.durability.tool_rod_wood.current, 0);
    assert.equal(statusJson.durability.tool_rod_wood.broken, true);
    assert.equal(statusJson.durability.tool_pickaxe_wood.current, 50);
    assert.equal(statusJson.durability.tool_pickaxe_wood.broken, false);

    // Repair restores durability back to max
    const repRes = await fetch(`${durabilitySrv.url}/repair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, toolId: "tool_rod_wood", location: "blacksmith" })
    });
    assert.equal(repRes.status, 200);
    const repJson = await repRes.json();
    assert.equal(repJson.durability.current, 50);
    assert.equal(repJson.durability.broken, false);
  } finally {
    await durabilitySrv.close();
    dbState.blacksmithConfig = prevBs;
    if (prevUser === undefined) delete dbState.users[uid];
    else dbState.users[uid] = prevUser;
  }
});

test("dungeon combat consumes sword and armor durability and disables broken gear", async () => {
  const uid = `u_dun_dur_${Date.now()}`;
  const prevUser = dbState.users?.[uid];
  const prevDunUser = dbState.dungeonUsers?.[uid];

  if (!dbState.users) dbState.users = {};
  dbState.users[uid] = {
    inventory: { tool_sword_iron: 1, tool_armor_iron: 1 },
    wallet: { bronze: 100, silver: 0, gold: 0 },
    toolDurability: {
      tool_sword_iron: 1,
      tool_armor_iron: 1
    }
  };

  const dunSrv = await startTestRouter(dungeonRouter, "/api/dungeon");

  try {
    const startRes = await fetch(`${dunSrv.url}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid,
        name: "Tester",
        phaseId: "forest_entrance",
        energyCurrent: 100,
        gearBonus: {
          swordId: "tool_sword_iron",
          swordPower: 3,
          armorId: "tool_armor_iron",
          armorPower: 3
        }
      })
    });
    assert.equal(startRes.status, 200);
    const startJson = await startRes.json();
    const enemy = startJson.activeRun.enemies.find((e) => e.hp > 0);
    assert.ok(enemy);

    // First attack breaks sword (1 -> 0) and if enemy survives, breaks armor (1 -> 0)
    const atkRes = await fetch(`${dunSrv.url}/attack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid,
        name: "Tester",
        enemyId: enemy.id,
        energyCurrent: 90,
        gearBonus: {
          swordId: "tool_sword_iron",
          swordPower: 3,
          armorId: "tool_armor_iron",
          armorPower: 3
        }
      })
    });
    assert.equal(atkRes.status, 200);
    const atkJson = await atkRes.json();
    assert.equal(atkJson.toolDurability.sword.current, 0);
    assert.equal(atkJson.toolDurability.sword.broken, true);

    // Second attack with broken sword must be blocked with 400 swordBroken
    const targetAfter = atkJson.activeRun.enemies.find((e) => e.hp > 0);
    if (targetAfter) {
      const blockedAtk = await fetch(`${dunSrv.url}/attack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid,
          name: "Tester",
          enemyId: targetAfter.id,
          energyCurrent: 89,
          gearBonus: {
            swordId: "tool_sword_iron",
            swordPower: 3,
            armorId: "tool_armor_iron",
            armorPower: 3
          }
        })
      });
      assert.equal(blockedAtk.status, 400);
      const blockedJson = await blockedAtk.json();
      assert.equal(blockedJson.swordBroken, true);
      assert.equal(blockedJson.toolBroken, true);

      // Force enemy-hit if armor still has 1 durability
      if (getToolDurability(uid, "tool_armor_iron").current > 0) {
        targetAfter.lastHitAt = 0;
        const hitRes = await fetch(`${dunSrv.url}/enemy-hit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uid,
            name: "Tester",
            enemyId: targetAfter.id,
            gearBonus: {
              swordId: "tool_sword_iron",
              swordPower: 3,
              armorId: "tool_armor_iron",
              armorPower: 3
            }
          })
        });
        assert.equal(hitRes.status, 200);
        const hitJson = await hitRes.json();
        assert.equal(hitJson.toolDurability.armor.current, 0);
        assert.equal(hitJson.toolDurability.armor.broken, true);
      }
    }

    // Repairing sword restores durability and allows attacking again
    const rep = repairToolDurability(uid, "tool_sword_iron");
    assert.equal(rep.current, 120);
    assert.equal(getToolDurability(uid, "tool_sword_iron").broken, false);
  } finally {
    await dunSrv.close();
    if (prevUser === undefined) delete dbState.users[uid];
    else dbState.users[uid] = prevUser;
    if (prevDunUser === undefined && dbState.dungeonUsers) delete dbState.dungeonUsers[uid];
    else if (dbState.dungeonUsers) dbState.dungeonUsers[uid] = prevDunUser;
  }
});

