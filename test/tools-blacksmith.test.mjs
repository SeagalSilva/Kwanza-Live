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
  getToolSpec,
  getBestOwnedTool,
  getEffectiveActionStats,
  canCraftTool
} from "../js/data/tools.js";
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
  assert.equal(SWORD_IDS.length, 3);
  assert.equal(ARMOR_IDS.length, 2);
  assert.equal(TOOL_IDS.length, 17);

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

  // Two-step assembly check using forged parts (+50% crafting quantities)
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_wood_handle: 2 }, 20), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_wood_handle: 3 }, 5), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { part_wood_handle: 3 }, 10), true);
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
