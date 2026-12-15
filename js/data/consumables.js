// Pure consumable definitions & helpers for edible items (dishes, bread, fruits/crops, milk/eggs, fish).
// Safe in both browser and Node unit tests.
import { DISHES, DISH_IDS } from "./dishes.js";

export const FOOD_ITEMS = {
  food_bread: {
    id: "food_bread",
    emoji: "🍞",
    i18nKey: "item.food_bread",
    category: "food",
    energyGain: 25,
    hpGain: 28,
    weightKg: 0.15
  }
};

export const FOOD_ITEM_IDS = Object.keys(FOOD_ITEMS);

const RAW_CONSUMABLE_STATS = {
  crop_pineapple: { energyGain: 14, hpGain: 14 },
  crop_banana: { energyGain: 11, hpGain: 11 },
  crop_cassava: { energyGain: 9, hpGain: 8 },
  crop_beans: { energyGain: 8, hpGain: 7 },
  crop_peanut: { energyGain: 8, hpGain: 8 },
  crop_corn: { energyGain: 7, hpGain: 6 },
  animal_cow_milk: { energyGain: 16, hpGain: 16 },
  animal_goat_milk: { energyGain: 12, hpGain: 12 },
  animal_egg: { energyGain: 6, hpGain: 6 },
  fish_sardine: { energyGain: 8, hpGain: 8 },
  fish_salmon: { energyGain: 14, hpGain: 14 },
  fish_tuna: { energyGain: 22, hpGain: 22 },
  fish_golden: { energyGain: 45, hpGain: 45 }
};

export function getConsumableSpec(itemId) {
  const key = String(itemId || "");
  if (!key) return null;

  if (FOOD_ITEMS[key]) {
    const f = FOOD_ITEMS[key];
    return {
      id: key,
      kind: "food",
      emoji: f.emoji,
      energyGain: f.energyGain,
      hpGain: f.hpGain
    };
  }

  if (DISHES[key]) {
    const d = DISHES[key];
    const energyGain = Math.max(1, Math.round(Number(d.energyGain) || 30));
    return {
      id: key,
      kind: "dish",
      emoji: d.emoji,
      energyGain,
      hpGain: Math.max(15, Math.round(energyGain * 0.9))
    };
  }

  if (RAW_CONSUMABLE_STATS[key]) {
    const raw = RAW_CONSUMABLE_STATS[key];
    return {
      id: key,
      kind: key.startsWith("crop_") ? "crop" : "resource",
      emoji: null,
      energyGain: raw.energyGain,
      hpGain: raw.hpGain
    };
  }

  return null;
}

export function isConsumableItem(itemId) {
  return Boolean(getConsumableSpec(itemId));
}

export function listConsumableIds() {
  return [...FOOD_ITEM_IDS, ...DISH_IDS, ...Object.keys(RAW_CONSUMABLE_STATS)];
}
