import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  RARITIES,
  RARITY_ORDER,
  TOOL_CLASSES,
  CLASS_ORDER,
  SKILL_BRANCHES,
  SKILL_NODES,
  SKILL_NODE_IDS,
  xpForLevel,
  normalizeSkillsState,
  applySkillXp,
  canUnlockSkill,
  getSkillUpgradeCost,
  getSkillBonuses,
  computeForgedPartRarity,
  computeAssembledToolRarity,
  computeAssembledToolClass
} from "../js/data/skills.js";
import {
  makePartVariantId,
  parsePartId,
  makeToolVariantId,
  parseToolId,
  getPartSpec,
  getToolSpec,
  getBestOwnedTool,
  getEffectiveActionStats,
  canCraftTool,
  countOwnedBaseItem,
  listOwnedToolVariants,
  listOwnedPartVariants,
  resolvePartConsumption
} from "../js/data/tools.js";
import { parseItem, itemIcon, itemName, listSellableItems } from "../js/data/items.js";
import { svgUiIcon } from "../js/data/icons.js";
import { performBlacksmithAction } from "../js/world/blacksmithRoom.js";

test("rarity and class variants parse cleanly and apply combat/gathering bonuses", () => {
  assert.deepEqual(RARITY_ORDER, ["common", "uncommon", "rare", "epic", "legendary"]);
  assert.deepEqual(CLASS_ORDER, ["F", "D", "C", "B", "A", "S", "SS"]);

  const partVar = makePartVariantId("part_iron_ingot", "epic");
  assert.equal(partVar, "part_iron_ingot--epic");
  assert.deepEqual(parsePartId(partVar), { baseId: "part_iron_ingot", rarity: "epic", isVariant: true });
  assert.equal(makePartVariantId("part_iron_ingot", "common"), "part_iron_ingot");
  assert.equal(getPartSpec(partVar)?.rarity, "epic");

  const toolVar = makeToolVariantId("tool_pickaxe_iron", "legendary", "SS");
  assert.equal(toolVar, "tool_pickaxe_iron--legendary--SS");
  assert.deepEqual(parseToolId(toolVar), {
    baseId: "tool_pickaxe_iron",
    rarity: "legendary",
    itemClass: "SS",
    isVariant: true
  });

  const baseSpec = getToolSpec("tool_pickaxe_iron");
  const maxSpec = getToolSpec(toolVar);
  assert.equal(baseSpec.rarity, "common");
  assert.equal(baseSpec.itemClass, "F");
  assert.equal(maxSpec.power, baseSpec.power + RARITIES.legendary.powerBonus + TOOL_CLASSES.SS.powerBonus);
  assert.equal(maxSpec.lootBonusPct, baseSpec.lootBonusPct + RARITIES.legendary.lootBonusPct + TOOL_CLASSES.SS.lootBonusPct);

  // Owned best tool & effective stats with skill overrides
  const invMap = {
    tool_pickaxe_iron: 1,
    [toolVar]: 1,
    [partVar]: 3,
    part_hardwood_handle: 2
  };
  assert.equal(getBestOwnedTool(invMap, "pickaxe")?.id, toolVar);
  assert.equal(countOwnedBaseItem(invMap, "part_iron_ingot"), 3);
  assert.equal(canCraftTool("tool_pickaxe_iron", invMap, 30), true);

  const eff = getEffectiveActionStats("pickaxe", 4, toolVar, { extraToolLootPct: 16, extraToolPower: 1 });
  assert.equal(eff.power, maxSpec.power + 1);
  assert.equal(eff.lootBonusPct, maxSpec.lootBonusPct + 16);
  assert.equal(eff.energyCost, 1);

  assert.equal(listOwnedToolVariants(invMap, "pickaxe").length, 2);
  assert.equal(listOwnedPartVariants(invMap, "part_iron_ingot").length, 1);
});

test("item catalog, icons, and bazaar sellables handle rarity & class variants", () => {
  const partVar = "part_gold_ingot--rare";
  const toolVar = "tool_axe_gold--epic--S";
  assert.deepEqual(parseItem(partVar), {
    kind: "part",
    category: "metal",
    part: "part_gold_ingot",
    rarity: "rare",
    variantId: partVar
  });
  assert.deepEqual(parseItem(toolVar), {
    kind: "tool",
    category: "axe",
    tool: "tool_axe_gold",
    rarity: "epic",
    itemClass: "S",
    variantId: toolVar
  });

  const iconHtml = itemIcon(toolVar);
  assert.match(iconHtml, /gi-rarity-epic/);
  assert.match(iconHtml, /<svg\b/);
  assert.match(itemName(toolVar), /\bS\b/);
  assert.match(itemName(partVar), /\(/);
  assert.match(svgUiIcon("skills"), /^<svg\b/);

  const sellables = listSellableItems({ [partVar]: 2, [toolVar]: 1, ore_iron: 3 });
  assert.equal(sellables.length, 3);
  assert.ok(sellables.includes(toolVar));
  assert.ok(sellables.includes(partVar));
});

test("tool rarity depends strictly on consumed part rarities, while class depends on assembly score + luck + skill", () => {
  // Part rarities -> Assembled Tool Rarity
  assert.equal(computeAssembledToolRarity(["common", "common"]), "common");
  assert.equal(computeAssembledToolRarity(["rare", "rare", "rare"]), "rare");
  assert.equal(computeAssembledToolRarity(["epic", "legendary", "epic"]), "epic");
  assert.equal(computeAssembledToolRarity(["legendary", "legendary"]), "legendary");

  // Forged part rarity scales with minigame score, luck, and forge skill
  const weakForge = computeForgedPartRarity({ minigameScore: 10, luckPct: 5, forgeSkillRank: 0, rng: () => 0 });
  const strongForge = computeForgedPartRarity({ minigameScore: 98, luckPct: 40, forgeSkillRank: 6, rng: () => 0.9 });
  assert.equal(weakForge, "common");
  assert.equal(strongForge, "legendary");

  // Assembly tool class scales with assembly minigame score, luck, and craft skill
  const lowClass = computeAssembledToolClass({ minigameScore: 15, luckPct: 5, craftSkillRank: 0, rng: () => 0 });
  const highClass = computeAssembledToolClass({ minigameScore: 98, luckPct: 45, craftSkillRank: 6, rng: () => 0.95 });
  assert.equal(lowClass.itemClass, "F");
  assert.equal(highClass.itemClass, "SS");
  assert.ok(highClass.classScore > lowClass.classScore);
});

test("resolvePartConsumption respects chosen variants and falls back to highest-rarity owned parts", () => {
  const invMap = {
    "part_iron_ingot": 1,
    "part_iron_ingot--epic": 1,
    "part_hardwood_handle--rare": 1
  };
  const res = resolvePartConsumption(
    { part_iron_ingot: 2, part_hardwood_handle: 1 },
    invMap,
    { part_iron_ingot: ["part_iron_ingot--epic"] }
  );
  assert.ok(res);
  assert.equal(res.deductions["part_iron_ingot--epic"], 1);
  assert.equal(res.deductions["part_iron_ingot"], 1);
  assert.equal(res.deductions["part_hardwood_handle--rare"], 1);
  assert.deepEqual(res.usedRarities.sort(), ["common", "epic", "rare"]);
});

test("player skill tree levels up with steeper XP curve, enforces multi-point costs & prerequisites, and grants balanced multi-rank bonuses", () => {
  const start = normalizeSkillsState(undefined);
  assert.equal(start.level, 1);
  assert.equal(start.points, 1);
  assert.equal(SKILL_BRANCHES.length, 5);
  assert.equal(SKILL_NODE_IDS.length, 25);
  assert.ok(xpForLevel(1) >= 1000, "Level 1 XP requirement should be significantly higher");
  assert.ok(xpForLevel(5) > xpForLevel(1) * 4, "Higher levels must scale steeply");

  // Multi-point cost per category/node: start has 1 pt -> farm (1 pt) unlockable, forge (2 pts) & luck (3 pts) require more points
  assert.equal(getSkillUpgradeCost(start, "farm_greenthumb"), 1);
  assert.equal(getSkillUpgradeCost(start, "forge_bellows"), 2);
  assert.equal(getSkillUpgradeCost(start, "luck_clover"), 3);
  assert.equal(canUnlockSkill(start, "farm_greenthumb"), true);
  assert.equal(canUnlockSkill(start, "forge_bellows"), false);
  assert.equal(canUnlockSkill(start, "luck_clover"), false);

  const richStart = normalizeSkillsState({ level: 1, xp: 0, points: 5, unlocked: {} });
  assert.equal(canUnlockSkill(richStart, "forge_temper"), false); // prerequisite rank missing
  assert.equal(canUnlockSkill(richStart, "forge_bellows"), true);
  // Rank >= 5 increases upgrade cost by +1
  assert.equal(getSkillUpgradeCost({ points: 10, unlocked: { forge_bellows: 5 } }, "forge_bellows"), 3);

  // Multi-level XP progression
  const xpNeeded = xpForLevel(1) + xpForLevel(2);
  const { next: nextSkills, levelsGained } = applySkillXp(start, xpNeeded);
  assert.equal(levelsGained, 2);
  assert.equal(nextSkills.level, 3);
  assert.equal(nextSkills.points, 3);

  // Unlock multi-rank nodes across all 5 branches
  const custom = normalizeSkillsState({
    level: 8,
    xp: 0,
    points: 4,
    unlocked: {
      forge_bellows: 6,
      forge_temper: 4,
      forge_anvil: 5,
      farm_greenthumb: 8,
      farm_husbandry: 6,
      farm_bounty: 4,
      gather_prospector: 8,
      gather_endurance: 6,
      gather_lumber: 6,
      gather_fishing: 4,
      gather_hauler: 6,
      combat_vigor: 5,
      combat_striking: 4,
      combat_critical: 4,
      combat_cooking: 4,
      luck_clover: 6,
      luck_fortune: 4,
      luck_master: 2
    }
  });
  assert.equal(SKILL_NODE_IDS.length, Object.keys(SKILL_NODES).length);
  const bonuses = getSkillBonuses(custom);
  assert.ok(bonuses.luckPct >= 25 && bonuses.luckPct < 40);
  assert.ok(bonuses.forgeSkillRank > 4);
  assert.ok(bonuses.craftSkillRank >= 5);
  assert.equal(bonuses.forgeZoneBonusPct, 6);
  assert.equal(bonuses.craftZoneBonusPct, 5);
  assert.equal(bonuses.cropYieldBonus, 2);
  assert.equal(bonuses.animalYieldBonus, 2);
  assert.equal(bonuses.extraToolPower, 2);
  assert.equal(bonuses.extraToolLootPct, 27);
  assert.equal(bonuses.gatherEnergySave, 3);
  assert.equal(bonuses.carryCapacityBonusKg, 9);
  assert.ok(bonuses.gatherXpMult >= 1.25);
  assert.equal(bonuses.maxHpBonus, 50);
  assert.equal(bonuses.attackDmgBonus, 8);
  assert.equal(bonuses.cookingHealBonus, 12);
  assert.equal(bonuses.fishingBonusPct, 10);
  assert.equal(bonuses.critChancePct, 10);
});

test("Blacksmith areas are strictly separated and modal header fixes literal <svg> rendering bug", () => {
  const called = [];
  const handlers = {
    parts: () => called.push("parts"),
    assemble: () => called.push("assemble"),
    guide: () => called.push("guide")
  };

  performBlacksmithAction({ kind: "smithStation", station: { id: "parts", tab: "parts" } }, () => called.push("exit"), handlers);
  performBlacksmithAction({ kind: "smithStation", station: { id: "assemble", tab: "assemble" } }, () => called.push("exit"), handlers);
  performBlacksmithAction({ kind: "smithNpc" }, () => called.push("exit"), handlers);
  performBlacksmithAction({ kind: "exit" }, () => called.push("exit"), handlers);
  assert.deepEqual(called, ["parts", "assemble", "guide", "exit"]);

  const modalSrc = fs.readFileSync(path.resolve("js/ui/modal.js"), "utf8");
  assert.match(modalSrc, /modal-title-ico/);
  assert.match(modalSrc, /textContent\s*=\s*titleStr/);
  assert.doesNotMatch(modalSrc, /h2\.innerHTML\s*=\s*esc\(/);

  const smithUiSrc = fs.readFileSync(path.resolve("js/ui/modals/blacksmith.js"), "utf8");
  assert.match(smithUiSrc, /export function openBlacksmithPartsModal/);
  assert.match(smithUiSrc, /export function openBlacksmithAssembleModal/);
  assert.match(smithUiSrc, /export function openBlacksmithGuideModal/);
  // No cross-area tabs or Equipar tab inside Blacksmith UI
  assert.doesNotMatch(smithUiSrc, /data-tab=/);
  assert.doesNotMatch(smithUiSrc, /smith\.tabTools/);
});
