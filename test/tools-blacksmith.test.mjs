import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOOLS,
  TOOL_IDS,
  PICKAXE_IDS,
  AXE_IDS,
  getToolSpec,
  getBestOwnedTool,
  getEffectiveActionStats,
  canCraftTool
} from "../js/data/tools.js";
import { parseItem, itemIcon, ALL_ITEM_IDS } from "../js/data/items.js";
import { RESOURCES } from "../js/data/resources.js";
import { BUILDINGS } from "../js/world/map.js";
import { createDefaultCityMap } from "../server/db.js";

test("tool catalog defines 4 pickaxes and 4 axes with valid crafting recipes and pricing", () => {
  assert.equal(PICKAXE_IDS.length, 4);
  assert.equal(AXE_IDS.length, 4);
  assert.equal(TOOL_IDS.length, 8);

  for (const id of TOOL_IDS) {
    const spec = TOOLS[id];
    assert.ok(spec.power >= 2 && spec.power <= 5);
    assert.ok(spec.buyBronze > spec.craftFeeBronze);
    assert.ok(Object.keys(spec.recipe).length >= 1);
    for (const [resId, qty] of Object.entries(spec.recipe)) {
      assert.ok(RESOURCES[resId], `unknown recipe resource ${resId} for ${id}`);
      assert.ok(qty >= 1);
    }
    assert.ok(ALL_ITEM_IDS.includes(id), `${id} should be included in ALL_ITEM_IDS`);
    assert.deepEqual(parseItem(id), { kind: "tool", category: spec.category, tool: id });
    assert.ok(itemIcon(id).length >= 2);
  }
});

test("getToolSpec, getBestOwnedTool, getEffectiveActionStats, and canCraftTool work accurately", () => {
  assert.equal(getToolSpec("tool_pickaxe_iron", "axe"), null);
  assert.equal(getToolSpec("tool_axe_gold", "axe")?.power, 4);

  const inv = { tool_pickaxe_wood: 1, tool_pickaxe_gold: 1, tool_axe_iron: 2 };
  assert.equal(getBestOwnedTool(inv, "pickaxe")?.id, "tool_pickaxe_gold");
  assert.equal(getBestOwnedTool(inv, "axe")?.id, "tool_axe_iron");
  assert.equal(getBestOwnedTool({}, "axe"), null);

  const bareStats = getEffectiveActionStats("pickaxe", 4, null);
  assert.equal(bareStats.power, 1);
  assert.equal(bareStats.energyCost, 4);
  assert.equal(bareStats.lootBonusPct, 0);

  const diamondStats = getEffectiveActionStats("pickaxe", 4, "tool_pickaxe_diamond");
  assert.equal(diamondStats.power, 5);
  assert.equal(diamondStats.energyCost, 1);
  assert.equal(diamondStats.lootBonusPct, 75);

  // Crafting check
  assert.equal(canCraftTool("tool_pickaxe_wood", { wood_pine: 3 }, 20), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { wood_pine: 4 }, 10), false);
  assert.equal(canCraftTool("tool_pickaxe_wood", { wood_pine: 4 }, 15), true);
  assert.equal(canCraftTool("tool_axe_iron", { ore_iron: 3, wood_oak: 3, ore_coal: 2 }, 35), true);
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
