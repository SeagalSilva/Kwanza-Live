// Shared item weights, silver-only backpacks, carry capacity, and encumbrance math.
// Pure ES module (no DOM/browser globals) so both client and Node server can import it.
import { DISHES } from "./dishes.js";
import { FOOD_ITEMS } from "./consumables.js";

export const BASE_CARRY_CAPACITY_KG = 10;

export const BACKPACKS = {
  backpack_10: {
    id: "backpack_10",
    tier: 1,
    bonusKg: 10,
    priceSilver: 50,
    itemWeightKg: 1.2,
    packColor: "#9c6334",
    packHi: "#d49b66",
    strapColor: "#593518",
    trimColor: "#c8773f",
    i18nKey: "backpack.10"
  },
  backpack_20: {
    id: "backpack_20",
    tier: 2,
    bonusKg: 20,
    priceSilver: 140,
    itemWeightKg: 1.6,
    packColor: "#386b4d",
    packHi: "#64a87d",
    strapColor: "#1f3d2b",
    trimColor: "#c7d1dc",
    i18nKey: "backpack.20"
  },
  backpack_30: {
    id: "backpack_30",
    tier: 3,
    bonusKg: 30,
    priceSilver: 280,
    itemWeightKg: 2.0,
    packColor: "#2d598a",
    packHi: "#5c94d4",
    strapColor: "#1a3352",
    trimColor: "#f5c518",
    i18nKey: "backpack.30"
  },
  backpack_40: {
    id: "backpack_40",
    tier: 4,
    bonusKg: 40,
    priceSilver: 480,
    itemWeightKg: 2.5,
    packColor: "#5b2d7a",
    packHi: "#9a59c7",
    strapColor: "#2e1640",
    trimColor: "#00e5ff",
    i18nKey: "backpack.40"
  }
};

export const BACKPACK_IDS = Object.keys(BACKPACKS);

export function parseBackpackId(id) {
  if (!id || typeof id !== "string") return null;
  return BACKPACKS[id] || null;
}

export function getBackpackSpec(id) {
  return parseBackpackId(id);
}

const CROP_WEIGHTS_KG = {
  corn: 0.1,        // -75% of 0.4
  beans: 0.0875,    // -75% of 0.35
  peanut: 0.075,    // -75% of 0.3
  cassava: 0.175,   // -75% of 0.7
  banana: 0.1125,   // -75% of 0.45
  pineapple: 0.225  // -75% of 0.9
};

const RESOURCE_WEIGHTS_KG = {
  // Small ores (-75%)
  ore_coal: 0.225,    // -75% of 0.9
  ore_copper: 0.275,  // -75% of 1.1
  ore_iron: 0.35,     // -75% of 1.4
  ore_silver: 0.4,    // -75% of 1.6
  ore_gold: 0.475,    // -75% of 1.9
  ore_diamond: 0.25,  // -75% of 1.0
  // Woods (unchanged)
  wood_pine: 1.1,
  wood_oak: 1.4,
  wood_mahogany: 1.7,
  wood_elder: 1.3,
  // Animal food products (-75%)
  animal_egg: 0.0375,       // -75% of 0.15
  animal_goat_milk: 0.1625, // -75% of 0.65
  animal_cow_milk: 0.2125,  // -75% of 0.85
  // Fish foods (-75%)
  fish_sardine: 0.0875,     // -75% of 0.35
  fish_salmon: 0.225,       // -75% of 0.9
  fish_tuna: 0.375,         // -75% of 1.5
  fish_golden: 0.2          // -75% of 0.8
};

const PART_WEIGHTS_KG = {
  // Blacksmith forged parts (-25%)
  part_wood_handle: 0.525,     // -25% of 0.7
  part_hardwood_handle: 0.675, // -25% of 0.9
  part_elder_shaft: 0.6,       // -25% of 0.8
  part_copper_head: 0.975,     // -25% of 1.3
  part_iron_ingot: 1.2,        // -25% of 1.6
  part_gold_ingot: 1.5,        // -25% of 2.0
  part_diamond_core: 0.825     // -25% of 1.1
};

const TOOL_WEIGHTS_KG = {
  tool_pickaxe_wood: 2.2,
  tool_pickaxe_iron: 2.6,
  tool_pickaxe_gold: 2.8,
  tool_pickaxe_diamond: 2.1,
  tool_axe_wood: 2.0,
  tool_axe_iron: 2.4,
  tool_axe_gold: 2.6,
  tool_axe_diamond: 2.0,
  tool_rod_wood: 1.2,
  tool_rod_iron: 1.5,
  tool_rod_gold: 1.6,
  tool_rod_diamond: 1.2,
  tool_sword_improvised_iron: 1.8,
  tool_sword_iron: 2.1,
  tool_sword_gold: 2.6,
  tool_sword_diamond: 1.9,
  tool_armor_improvised_iron: 4.4,
  tool_armor_iron: 5.5,
  tool_armor_diamond: 4.5
};

const DEFAULT_ITEM_WEIGHT_KG = 0.5;
const SEED_WEIGHT_KG = 0.0375; // -25% of 0.05

export function getItemWeightKg(itemId) {
  const key = String(itemId || "");
  if (!key) return DEFAULT_ITEM_WEIGHT_KG;
  if (BACKPACKS[key]) return BACKPACKS[key].itemWeightKg;
  if (FOOD_ITEMS[key]) return FOOD_ITEMS[key].weightKg ?? 0.2;
  if (DISHES[key]) return DISHES[key].weightKg ?? 0.35;
  if (RESOURCE_WEIGHTS_KG[key] !== undefined) return RESOURCE_WEIGHTS_KG[key];

  const baseId = key.split("--")[0];
  if (PART_WEIGHTS_KG[baseId] !== undefined) return PART_WEIGHTS_KG[baseId];
  if (TOOL_WEIGHTS_KG[baseId] !== undefined) return TOOL_WEIGHTS_KG[baseId];

  if (key.startsWith("seed_")) return SEED_WEIGHT_KG;
  if (key.startsWith("crop_")) {
    const crop = key.slice(5);
    return CROP_WEIGHTS_KG[crop] ?? DEFAULT_ITEM_WEIGHT_KG;
  }
  return DEFAULT_ITEM_WEIGHT_KG;
}

export function formatWeightKg(kg) {
  const n = Math.max(0, Number(kg) || 0);
  const rounded = Math.round(n * 10000) / 10000;
  return `${rounded} kg`;
}

export function getCarryCapacityKg(invMap = {}, equippedBackpackId = null, extraBonusKg = 0) {
  const skillKg = Math.max(0, Number(extraBonusKg) || 0);
  const bp = getBackpackSpec(equippedBackpackId);
  if (bp && (Number(invMap?.[bp.id]) || 0) >= 1) {
    return Math.round((BASE_CARRY_CAPACITY_KG + bp.bonusKg + skillKg) * 100) / 100;
  }
  return Math.round((BASE_CARRY_CAPACITY_KG + skillKg) * 100) / 100;
}

export function computeInventoryWeightKg(invMap = {}, equippedBackpackId = null) {
  const bp = getBackpackSpec(equippedBackpackId);
  const wornBackpackId = bp && (Number(invMap?.[bp.id]) || 0) >= 1 ? bp.id : null;

  let total = 0;
  for (const [id, qtyRaw] of Object.entries(invMap || {})) {
    let qty = Math.max(0, Math.floor(Number(qtyRaw) || 0));
    if (qty <= 0) continue;
    // The currently worn backpack sits on the player's shoulders rather than taking up bag weight.
    if (wornBackpackId && id === wornBackpackId) {
      qty = Math.max(0, qty - 1);
      if (qty <= 0) continue;
    }
    total += getItemWeightKg(id) * qty;
  }
  return Math.round(total * 10000) / 10000;
}

export function getEncumbranceState(invMap = {}, equippedBackpackId = null, extraBonusKg = 0) {
  const totalKg = computeInventoryWeightKg(invMap, equippedBackpackId);
  const capacityKg = getCarryCapacityKg(invMap, equippedBackpackId, extraBonusKg);
  const ratio = capacityKg > 0 ? totalKg / capacityKg : 0;
  const percent = Math.round(ratio * 1000) / 10;

  let speedMultiplier = 1;
  let immobilized = false;
  let overweight = false;
  let status = "normal";

  if (ratio >= 3.0) {
    speedMultiplier = 0;
    immobilized = true;
    overweight = true;
    status = "immobilized";
  } else if (ratio > 1.0) {
    // Smooth progressive slowdown from 1.0 at 100% down to 0.16 just under 300%
    const t = (ratio - 1.0) / 2.0;
    speedMultiplier = Math.max(0.16, Math.round((1 - t * 0.84) * 1000) / 1000);
    overweight = true;
    status = "overweight";
  } else if (ratio >= 0.8) {
    status = "heavy";
  }

  return {
    totalKg,
    capacityKg,
    ratio,
    percent,
    speedMultiplier,
    overweight,
    immobilized,
    status
  };
}
