// Blacksmith Forged Parts (Peças) & Assembled Pickaxes/Axes (Ferramentas).
// Valid RTDB inventory keys:
//   Parts: "part_<name>" (common) or "part_<name>--<rarity>"
//   Tools: "tool_<type>_<tier>" (common · F) or "tool_<type>_<tier>--<rarity>--<class>"
import { RARITIES, TOOL_CLASSES } from "./skills.js";

export const PARTS = {
  part_wood_handle: {
    id: "part_wood_handle",
    category: "handle",
    tier: "wood",
    emoji: "🪵",
    i18nKey: "part.wood_handle",
    yieldQty: 1,
    craftFeeBronze: 5,
    recipe: { wood_pine: 3 }
  },
  part_hardwood_handle: {
    id: "part_hardwood_handle",
    category: "handle",
    tier: "hardwood",
    emoji: "🌳",
    i18nKey: "part.hardwood_handle",
    yieldQty: 1,
    craftFeeBronze: 12,
    recipe: { wood_oak: 3, wood_mahogany: 2 }
  },
  part_elder_shaft: {
    id: "part_elder_shaft",
    category: "handle",
    tier: "elder",
    emoji: "✨",
    i18nKey: "part.elder_shaft",
    yieldQty: 1,
    craftFeeBronze: 25,
    recipe: { wood_elder: 3, wood_mahogany: 2 }
  },
  part_copper_head: {
    id: "part_copper_head",
    category: "metal",
    tier: "copper",
    emoji: "🟠",
    i18nKey: "part.copper_head",
    yieldQty: 1,
    craftFeeBronze: 8,
    recipe: { ore_copper: 3, ore_coal: 2 }
  },
  part_iron_ingot: {
    id: "part_iron_ingot",
    category: "metal",
    tier: "iron",
    emoji: "⛓️",
    i18nKey: "part.iron_ingot",
    yieldQty: 1,
    craftFeeBronze: 15,
    recipe: { ore_iron: 3, ore_coal: 3 }
  },
  part_gold_ingot: {
    id: "part_gold_ingot",
    category: "metal",
    tier: "gold",
    emoji: "🥇",
    i18nKey: "part.gold_ingot",
    yieldQty: 1,
    craftFeeBronze: 30,
    recipe: { ore_gold: 3, ore_silver: 3, ore_coal: 2 }
  },
  part_diamond_core: {
    id: "part_diamond_core",
    category: "core",
    tier: "diamond",
    emoji: "💎",
    i18nKey: "part.diamond_core",
    yieldQty: 1,
    craftFeeBronze: 60,
    recipe: { ore_diamond: 3, ore_gold: 2 }
  }
};

export const PART_IDS = Object.keys(PARTS);

export function makePartVariantId(baseId, rarity = "common") {
  if (!PARTS[baseId]) return baseId;
  const r = RARITIES[rarity] ? rarity : "common";
  return r === "common" ? baseId : `${baseId}--${r}`;
}

export function parsePartId(partId) {
  if (!partId || typeof partId !== "string") return null;
  if (PARTS[partId]) {
    return { baseId: partId, rarity: "common", isVariant: false };
  }
  const [baseId, rarity] = partId.split("--");
  if (!PARTS[baseId] || !RARITIES[rarity]) return null;
  return { baseId, rarity, isVariant: true };
}

export function getPartSpec(partId) {
  const parsed = parsePartId(partId);
  if (!parsed) return null;
  const base = PARTS[parsed.baseId];
  return {
    ...base,
    id: partId,
    baseId: parsed.baseId,
    rarity: parsed.rarity,
    isVariant: parsed.isVariant
  };
}

export function canCraftPart(partId, invMap = {}, bronzeBalance = 0) {
  const parsed = parsePartId(partId);
  const spec = parsed ? PARTS[parsed.baseId] : null;
  if (!spec) return false;
  if ((Number(bronzeBalance) || 0) < (Number(spec.craftFeeBronze) || 0)) return false;
  for (const [resId, reqQty] of Object.entries(spec.recipe || {})) {
    if ((Number(invMap?.[resId]) || 0) < (Number(reqQty) || 0)) return false;
  }
  return true;
}

export const TOOLS = {
  // ── Picaretas (Pickaxes) ────────────────────────────────────
  tool_pickaxe_wood: {
    id: "tool_pickaxe_wood",
    category: "pickaxe",
    tier: "wood",
    rank: 1,
    emoji: "⛏️",
    badgeEmoji: "🪵",
    bladeColor: "#a67c52",
    bladeHi: "#d4b08c",
    i18nKey: "tool.pickaxe_wood",
    power: 2,
    energySave: 3,
    lootBonusPct: 12,
    buyBronze: 60,
    craftFeeBronze: 10,
    repairFeeBronze: 10,
    recipe: { part_copper_head: 1, part_wood_handle: 2 }
  },
  tool_pickaxe_iron: {
    id: "tool_pickaxe_iron",
    category: "pickaxe",
    tier: "iron",
    rank: 2,
    emoji: "⛏️",
    badgeEmoji: "⛓️",
    bladeColor: "#b0bec5",
    bladeHi: "#ffffff",
    i18nKey: "tool.pickaxe_iron",
    power: 3,
    energySave: 5,
    lootBonusPct: 28,
    buyBronze: 220,
    craftFeeBronze: 25,
    repairFeeBronze: 25,
    recipe: { part_iron_ingot: 3, part_hardwood_handle: 2 }
  },
  tool_pickaxe_gold: {
    id: "tool_pickaxe_gold",
    category: "pickaxe",
    tier: "gold",
    rank: 3,
    emoji: "⛏️",
    badgeEmoji: "🥇",
    bladeColor: "#f5c518",
    bladeHi: "#fff7b2",
    i18nKey: "tool.pickaxe_gold",
    power: 4,
    energySave: 7,
    lootBonusPct: 50,
    buyBronze: 650,
    craftFeeBronze: 55,
    repairFeeBronze: 50,
    recipe: { part_gold_ingot: 3, part_hardwood_handle: 2 }
  },
  tool_pickaxe_diamond: {
    id: "tool_pickaxe_diamond",
    category: "pickaxe",
    tier: "diamond",
    rank: 4,
    emoji: "⛏️",
    badgeEmoji: "💎",
    bladeColor: "#00e5ff",
    bladeHi: "#e0ffff",
    i18nKey: "tool.pickaxe_diamond",
    power: 5,
    energySave: 9,
    lootBonusPct: 80,
    buyBronze: 1500,
    craftFeeBronze: 110,
    repairFeeBronze: 100,
    recipe: { part_diamond_core: 2, part_gold_ingot: 2, part_elder_shaft: 2 }
  },

  // ── Machados (Axes) ─────────────────────────────────────────
  tool_axe_wood: {
    id: "tool_axe_wood",
    category: "axe",
    tier: "wood",
    rank: 1,
    emoji: "🪓",
    badgeEmoji: "🪵",
    bladeColor: "#9c7a54",
    bladeHi: "#d4b08c",
    i18nKey: "tool.axe_wood",
    power: 2,
    energySave: 3,
    lootBonusPct: 12,
    buyBronze: 55,
    craftFeeBronze: 10,
    repairFeeBronze: 10,
    recipe: { part_wood_handle: 2, part_copper_head: 2 }
  },
  tool_axe_iron: {
    id: "tool_axe_iron",
    category: "axe",
    tier: "iron",
    rank: 2,
    emoji: "🪓",
    badgeEmoji: "⛓️",
    bladeColor: "#cfd8dc",
    bladeHi: "#ffffff",
    i18nKey: "tool.axe_iron",
    power: 3,
    energySave: 5,
    lootBonusPct: 28,
    buyBronze: 210,
    craftFeeBronze: 20,
    repairFeeBronze: 22,
    recipe: { part_iron_ingot: 3, part_hardwood_handle: 2 }
  },
  tool_axe_gold: {
    id: "tool_axe_gold",
    category: "axe",
    tier: "gold",
    rank: 3,
    emoji: "🪓",
    badgeEmoji: "🥇",
    bladeColor: "#f5c518",
    bladeHi: "#fff7b2",
    i18nKey: "tool.axe_gold",
    power: 4,
    energySave: 7,
    lootBonusPct: 50,
    buyBronze: 620,
    craftFeeBronze: 50,
    repairFeeBronze: 48,
    recipe: { part_gold_ingot: 3, part_hardwood_handle: 2 }
  },
  tool_axe_diamond: {
    id: "tool_axe_diamond",
    category: "axe",
    tier: "diamond",
    rank: 4,
    emoji: "🪓",
    badgeEmoji: "💎",
    bladeColor: "#00e5ff",
    bladeHi: "#e0ffff",
    i18nKey: "tool.axe_diamond",
    power: 5,
    energySave: 9,
    lootBonusPct: 80,
    buyBronze: 1450,
    craftFeeBronze: 100,
    repairFeeBronze: 95,
    recipe: { part_diamond_core: 2, part_gold_ingot: 2, part_elder_shaft: 2 }
  },

  // ── Canas de Pesca (Fishing Rods) ───────────────────────────
  tool_rod_wood: {
    id: "tool_rod_wood",
    category: "rod",
    tier: "wood",
    rank: 1,
    emoji: "🎣",
    badgeEmoji: "🪵",
    bladeColor: "#a67c52",
    bladeHi: "#d4b08c",
    i18nKey: "tool.rod_wood",
    power: 2,
    energySave: 0,
    lootBonusPct: 10,
    buyBronze: 50,
    craftFeeBronze: 8,
    repairFeeBronze: 8,
    recipe: { part_wood_handle: 3 }
  },
  tool_rod_iron: {
    id: "tool_rod_iron",
    category: "rod",
    tier: "iron",
    rank: 2,
    emoji: "🎣",
    badgeEmoji: "⛓️",
    bladeColor: "#b0bec5",
    bladeHi: "#ffffff",
    i18nKey: "tool.rod_iron",
    power: 3,
    energySave: 1,
    lootBonusPct: 25,
    buyBronze: 190,
    craftFeeBronze: 20,
    repairFeeBronze: 20,
    recipe: { part_iron_ingot: 2, part_hardwood_handle: 2 }
  },
  tool_rod_gold: {
    id: "tool_rod_gold",
    category: "rod",
    tier: "gold",
    rank: 3,
    emoji: "🎣",
    badgeEmoji: "🥇",
    bladeColor: "#f5c518",
    bladeHi: "#fff7b2",
    i18nKey: "tool.rod_gold",
    power: 4,
    energySave: 2,
    lootBonusPct: 45,
    buyBronze: 580,
    craftFeeBronze: 45,
    repairFeeBronze: 42,
    recipe: { part_gold_ingot: 2, part_elder_shaft: 2 }
  },
  tool_rod_diamond: {
    id: "tool_rod_diamond",
    category: "rod",
    tier: "diamond",
    rank: 4,
    emoji: "🎣",
    badgeEmoji: "💎",
    bladeColor: "#00e5ff",
    bladeHi: "#e0ffff",
    i18nKey: "tool.rod_diamond",
    power: 5,
    energySave: 3,
    lootBonusPct: 75,
    buyBronze: 1350,
    craftFeeBronze: 95,
    repairFeeBronze: 85,
    recipe: { part_diamond_core: 2, part_elder_shaft: 2 }
  },

  // ── Espadas (Swords) ────────────────────────────────────────
  tool_sword_improvised_iron: {
    id: "tool_sword_improvised_iron",
    category: "sword",
    tier: "improvised_iron",
    rank: 1,
    emoji: "🗡️",
    badgeEmoji: "🔩",
    bladeColor: "#788491",
    bladeHi: "#b0bec5",
    i18nKey: "tool.sword_improvised_iron",
    power: 2,
    energySave: 0,
    lootBonusPct: 10,
    buyBronze: 200,
    craftFeeBronze: 15,
    repairFeeBronze: 25,
    recipe: { part_iron_ingot: 1, part_wood_handle: 2 }
  },
  tool_sword_iron: {
    id: "tool_sword_iron",
    category: "sword",
    tier: "iron",
    rank: 2,
    emoji: "⚔️",
    badgeEmoji: "⛓️",
    bladeColor: "#b0bec5",
    bladeHi: "#ffffff",
    i18nKey: "tool.sword_iron",
    power: 3,
    energySave: 1,
    lootBonusPct: 20,
    buyBronze: 250,
    craftFeeBronze: 30,
    repairFeeBronze: 35,
    recipe: { part_iron_ingot: 3, part_hardwood_handle: 2 }
  },
  tool_sword_gold: {
    id: "tool_sword_gold",
    category: "sword",
    tier: "gold",
    rank: 3,
    emoji: "⚔️",
    badgeEmoji: "🥇",
    bladeColor: "#f5c518",
    bladeHi: "#fff7b2",
    i18nKey: "tool.sword_gold",
    power: 4,
    energySave: 2,
    lootBonusPct: 40,
    buyBronze: 700,
    craftFeeBronze: 60,
    repairFeeBronze: 65,
    recipe: { part_gold_ingot: 3, part_hardwood_handle: 2 }
  },
  tool_sword_diamond: {
    id: "tool_sword_diamond",
    category: "sword",
    tier: "diamond",
    rank: 4,
    emoji: "⚔️",
    badgeEmoji: "💎",
    bladeColor: "#00e5ff",
    bladeHi: "#e0ffff",
    i18nKey: "tool.sword_diamond",
    power: 6,
    energySave: 3,
    lootBonusPct: 70,
    buyBronze: 1600,
    craftFeeBronze: 120,
    repairFeeBronze: 125,
    recipe: { part_diamond_core: 2, part_gold_ingot: 2, part_elder_shaft: 2 }
  },

  // ── Armaduras (Armor) ───────────────────────────────────────
  tool_armor_improvised_iron: {
    id: "tool_armor_improvised_iron",
    category: "armor",
    tier: "improvised_iron",
    rank: 1,
    emoji: "🛡️",
    badgeEmoji: "🔩",
    bladeColor: "#636e78",
    bladeHi: "#9aa8b5",
    i18nKey: "tool.armor_improvised_iron",
    power: 2,
    energySave: 1,
    lootBonusPct: 8,
    buyBronze: 500,
    craftFeeBronze: 20,
    repairFeeBronze: 45,
    recipe: { part_iron_ingot: 2, part_copper_head: 1 }
  },
  tool_armor_iron: {
    id: "tool_armor_iron",
    category: "armor",
    tier: "iron",
    rank: 2,
    emoji: "🛡️",
    badgeEmoji: "⛓️",
    bladeColor: "#78909c",
    bladeHi: "#cfd8dc",
    i18nKey: "tool.armor_iron",
    power: 3,
    energySave: 2,
    lootBonusPct: 15,
    buyBronze: 300,
    craftFeeBronze: 35,
    repairFeeBronze: 55,
    recipe: { part_iron_ingot: 5 }
  },
  tool_armor_diamond: {
    id: "tool_armor_diamond",
    category: "armor",
    tier: "diamond",
    rank: 4,
    emoji: "🛡️",
    badgeEmoji: "💎",
    bladeColor: "#00bcd4",
    bladeHi: "#80f3ff",
    i18nKey: "tool.armor_diamond",
    power: 6,
    energySave: 4,
    lootBonusPct: 50,
    buyBronze: 1800,
    craftFeeBronze: 140,
    repairFeeBronze: 150,
    recipe: { part_diamond_core: 3, part_gold_ingot: 3 }
  }
};

export const TOOL_IDS = Object.keys(TOOLS);
export const PICKAXE_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "pickaxe");
export const AXE_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "axe");
export const ROD_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "rod");
export const SWORD_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "sword");
export const ARMOR_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "armor");

export const BLACKSMITH_SHOP_TOOL_IDS = [
  "tool_pickaxe_wood",
  "tool_axe_wood",
  "tool_rod_wood",
  "tool_sword_improvised_iron",
  "tool_armor_improvised_iron"
];

export function isBlacksmithBuyableTool(toolId) {
  if (!toolId || typeof toolId !== "string") return false;
  const baseId = toolId.split("--")[0];
  return BLACKSMITH_SHOP_TOOL_IDS.includes(baseId);
}

export const REPAIR_RARITY_PCT = {
  common: 0,
  uncommon: 5,
  rare: 12,
  epic: 20,
  legendary: 30
};

export const REPAIR_CLASS_PCT = {
  F: 0,
  D: 0,
  C: 0,
  B: 5,
  A: 10,
  S: 18,
  SS: 25
};

export function calcToolRepairCost(toolId, blacksmithConfig = null) {
  const parsed = parseToolId(toolId);
  if (!parsed) return null;
  const baseSpec = TOOLS[parsed.baseId];
  if (!baseSpec) return null;
  const cfgRow = blacksmithConfig?.tools?.[parsed.baseId];
  const rawBase = cfgRow?.repairFeeBronze !== undefined ? cfgRow.repairFeeBronze : baseSpec.repairFeeBronze;
  const baseFee = Math.max(1, Math.round(Number(rawBase) || 10));
  const rarityPct = REPAIR_RARITY_PCT[parsed.rarity] ?? 0;
  const classPct = REPAIR_CLASS_PCT[parsed.itemClass] ?? 0;
  const totalPct = rarityPct + classPct;
  const cost = Math.max(1, Math.round(baseFee * (1 + totalPct / 100)));
  return {
    baseId: parsed.baseId,
    rarity: parsed.rarity,
    itemClass: parsed.itemClass,
    baseFee,
    rarityPct,
    classPct,
    totalPct,
    cost
  };
}

export function makeToolVariantId(baseId, rarity = "common", itemClass = "F") {
  if (!TOOLS[baseId]) return baseId;
  const r = RARITIES[rarity] ? rarity : "common";
  const c = TOOL_CLASSES[itemClass] ? itemClass : "F";
  return `${baseId}--${r}--${c}`;
}

export function parseToolId(toolId) {
  if (!toolId || typeof toolId !== "string") return null;
  if (TOOLS[toolId]) {
    return { baseId: toolId, rarity: "common", itemClass: "F", isVariant: false };
  }
  const [baseId, rarity, itemClass] = toolId.split("--");
  if (!TOOLS[baseId] || !RARITIES[rarity] || !TOOL_CLASSES[itemClass]) return null;
  return { baseId, rarity, itemClass, isVariant: true };
}

export function getToolRankScore(toolId) {
  const parsed = parseToolId(toolId);
  if (!parsed) return 0;
  const base = TOOLS[parsed.baseId];
  const r = RARITIES[parsed.rarity] || RARITIES.common;
  const c = TOOL_CLASSES[parsed.itemClass] || TOOL_CLASSES.F;
  return base.rank * 100 + r.rank * 12 + c.rank * 2;
}

export function getToolSpec(toolId, expectedCategory = null) {
  const parsed = parseToolId(toolId);
  if (!parsed) return null;
  const base = TOOLS[parsed.baseId];
  if (expectedCategory && base.category !== expectedCategory) return null;
  const rar = RARITIES[parsed.rarity] || RARITIES.common;
  const cls = TOOL_CLASSES[parsed.itemClass] || TOOL_CLASSES.F;
  return {
    ...base,
    id: toolId,
    baseId: parsed.baseId,
    rarity: parsed.rarity,
    itemClass: parsed.itemClass,
    isVariant: parsed.isVariant,
    power: base.power + rar.powerBonus + cls.powerBonus,
    energySave: base.energySave + rar.energySaveBonus + cls.energySaveBonus,
    lootBonusPct: base.lootBonusPct + rar.lootBonusPct + cls.lootBonusPct,
    scoreRank: getToolRankScore(toolId)
  };
}

const TIER_BASE_DURABILITY = {
  wood: 50,
  improvised_iron: 85,
  iron: 120,
  gold: 180,
  diamond: 300
};

const DURABILITY_RARITY_MULTIPLIERS = {
  common: 1.0,
  uncommon: 1.25,
  rare: 1.6,
  epic: 2.2,
  legendary: 3.2
};

export function getToolMaxDurability(toolId) {
  const spec = getToolSpec(toolId);
  if (!spec) return 60;
  const base = TIER_BASE_DURABILITY[spec.tier] || 60;
  const mult = DURABILITY_RARITY_MULTIPLIERS[spec.rarity] || 1.0;
  return Math.round(base * mult);
}

export function listOwnedToolVariants(invMap = {}, category = null) {
  const rows = [];
  for (const [id, qtyRaw] of Object.entries(invMap || {})) {
    const qty = Number(qtyRaw) || 0;
    if (qty < 1) continue;
    const spec = getToolSpec(id, category);
    if (!spec) continue;
    rows.push({ itemId: id, qty, spec });
  }
  rows.sort((a, b) => b.spec.scoreRank - a.spec.scoreRank || a.itemId.localeCompare(b.itemId));
  return rows;
}

export function listOwnedPartVariants(invMap = {}, basePartId = null) {
  const rows = [];
  for (const [id, qtyRaw] of Object.entries(invMap || {})) {
    const qty = Number(qtyRaw) || 0;
    if (qty < 1) continue;
    const spec = getPartSpec(id);
    if (!spec) continue;
    if (basePartId && spec.baseId !== basePartId) continue;
    const rRank = (RARITIES[spec.rarity] || RARITIES.common).rank;
    rows.push({ itemId: id, qty, spec, rarityRank: rRank });
  }
  rows.sort((a, b) => b.rarityRank - a.rarityRank || a.itemId.localeCompare(b.itemId));
  return rows;
}

export function countOwnedBaseItem(invMap = {}, baseId) {
  if (!invMap || !baseId) return 0;
  let total = 0;
  for (const [id, qtyRaw] of Object.entries(invMap)) {
    const qty = Number(qtyRaw) || 0;
    if (qty < 1) continue;
    const parsedPart = parsePartId(id);
    if (parsedPart && parsedPart.baseId === baseId) {
      total += qty;
      continue;
    }
    const parsedTool = parseToolId(id);
    if (parsedTool && parsedTool.baseId === baseId) {
      total += qty;
    }
  }
  return total;
}

export function getBestOwnedTool(invMap = {}, category = "pickaxe") {
  const owned = listOwnedToolVariants(invMap, category);
  return owned.length > 0 ? owned[0].spec : null;
}

export function getEffectiveActionStats(category, baseEnergyCost, toolId = null, bonusOverrides = null) {
  const spec = getToolSpec(toolId, category);
  const base = Math.max(1, Number(baseEnergyCost) || 1);
  const extraLoot = Math.max(0, Number(bonusOverrides?.extraToolLootPct) || 0);
  const extraPower = Math.max(0, Number(bonusOverrides?.extraToolPower) || 0);
  const skillEnergySave = Math.max(0, Math.floor(Number(bonusOverrides?.gatherEnergySave) || 0));
  if (!spec) {
    return {
      tool: null,
      power: 1,
      energyCost: Math.max(1, base - skillEnergySave),
      energySave: skillEnergySave,
      lootBonusPct: 0
    };
  }
  const totalSave = spec.energySave + skillEnergySave;
  return {
    tool: spec,
    power: spec.power + extraPower,
    energyCost: Math.max(1, base - totalSave),
    energySave: totalSave,
    lootBonusPct: spec.lootBonusPct + extraLoot
  };
}

export function canCraftTool(toolId, invMap = {}, bronzeBalance = 0) {
  const parsed = parseToolId(toolId);
  const base = parsed ? TOOLS[parsed.baseId] : null;
  if (!base) return false;
  if ((Number(bronzeBalance) || 0) < (Number(base.craftFeeBronze) || 0)) return false;
  for (const [partId, reqQty] of Object.entries(base.recipe || {})) {
    if (countOwnedBaseItem(invMap, partId) < (Number(reqQty) || 0)) return false;
  }
  return true;
}

/**
 * Resolve exact inventory deductions for a tool recipe when player may own
 * multiple rarity variants of a required part (e.g. part_iron_ingot--rare).
 */
export function resolvePartConsumption(recipe, invMap = {}, chosenVariants = null) {
  const deductions = {};
  const usedRarities = [];

  for (const [reqPartId, reqQtyRaw] of Object.entries(recipe || {})) {
    let remaining = Math.max(0, Math.floor(Number(reqQtyRaw) || 0));
    if (remaining === 0) continue;

    // 1. Honor explicit chosen variant ids first if valid and available
    const explicitList = Array.isArray(chosenVariants?.[reqPartId])
      ? chosenVariants[reqPartId]
      : (chosenVariants?.[reqPartId] ? [chosenVariants[reqPartId]] : []);

    for (const candidateId of explicitList) {
      if (remaining <= 0) break;
      const parsed = parsePartId(candidateId);
      if (!parsed || parsed.baseId !== reqPartId) continue;
      const avail = Math.max(0, (Number(invMap?.[candidateId]) || 0) - (deductions[candidateId] || 0));
      if (avail <= 0) continue;
      const take = Math.min(remaining, avail);
      deductions[candidateId] = (deductions[candidateId] || 0) + take;
      for (let i = 0; i < take; i++) usedRarities.push(parsed.rarity);
      remaining -= take;
    }

    // 2. Fill any remaining units from owned variants (highest rarity first)
    if (remaining > 0) {
      const variants = listOwnedPartVariants(invMap, reqPartId);
      for (const v of variants) {
        if (remaining <= 0) break;
        const avail = Math.max(0, v.qty - (deductions[v.itemId] || 0));
        if (avail <= 0) continue;
        const take = Math.min(remaining, avail);
        deductions[v.itemId] = (deductions[v.itemId] || 0) + take;
        for (let i = 0; i < take; i++) usedRarities.push(v.spec.rarity);
        remaining -= take;
      }
    }

    if (remaining > 0) {
      return null;
    }
  }

  return { deductions, usedRarities };
}

export function applyBlacksmithConfig(cfg) {
  if (!cfg || typeof cfg !== "object") return false;
  let changed = false;
  if (cfg.tools && typeof cfg.tools === "object") {
    for (const [id, row] of Object.entries(cfg.tools)) {
      const target = TOOLS[id];
      if (!target || !row || typeof row !== "object") continue;
      if (row.buyBronze !== undefined) {
        const val = Math.max(1, Math.round(Number(row.buyBronze)));
        if (Number.isFinite(val) && target.buyBronze !== val) {
          target.buyBronze = val;
          changed = true;
        }
      }
      if (row.craftFeeBronze !== undefined) {
        const val = Math.max(0, Math.round(Number(row.craftFeeBronze)));
        if (Number.isFinite(val) && target.craftFeeBronze !== val) {
          target.craftFeeBronze = val;
          changed = true;
        }
      }
      if (row.repairFeeBronze !== undefined) {
        const val = Math.max(1, Math.round(Number(row.repairFeeBronze)));
        if (Number.isFinite(val) && target.repairFeeBronze !== val) {
          target.repairFeeBronze = val;
          changed = true;
        }
      }
    }
  }
  if (cfg.parts && typeof cfg.parts === "object") {
    for (const [id, row] of Object.entries(cfg.parts)) {
      const target = PARTS[id];
      if (!target || !row || typeof row !== "object") continue;
      if (row.craftFeeBronze !== undefined) {
        const val = Math.max(0, Math.round(Number(row.craftFeeBronze)));
        if (Number.isFinite(val) && target.craftFeeBronze !== val) {
          target.craftFeeBronze = val;
          changed = true;
        }
      }
    }
  }
  return changed;
}
