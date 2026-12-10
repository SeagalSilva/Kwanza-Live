// Prepared Restaurant Dishes & Kitchen Cooking Recipes.
// Pure ES module shared by both client (Kitchen Room / UI / Inventory) and Node server (/deposit validation).

export const DISHES = {
  dish_grilled_corn: {
    id: "dish_grilled_corn",
    emoji: "🌽",
    tier: "starter",
    i18nKey: "dish.grilled_corn",
    descKey: "dish.grilled_corn_desc",
    energyGain: 30,
    suggestedPrice: 16,
    cookSeconds: 2.0,
    weightKg: 0.25,
    ingredients: [
      { itemId: "crop_corn", qty: 3 }
    ]
  },
  dish_funge_beans: {
    id: "dish_funge_beans",
    emoji: "🍲",
    tier: "classic",
    i18nKey: "dish.funge_beans",
    descKey: "dish.funge_beans_desc",
    energyGain: 38,
    suggestedPrice: 22,
    cookSeconds: 2.4,
    weightKg: 0.35,
    ingredients: [
      { itemId: "crop_cassava", qty: 2 },
      { itemId: "crop_beans", qty: 2 }
    ]
  },
  dish_muamba_peanut: {
    id: "dish_muamba_peanut",
    emoji: "🥣",
    tier: "classic",
    i18nKey: "dish.muamba_peanut",
    descKey: "dish.muamba_peanut_desc",
    energyGain: 46,
    suggestedPrice: 28,
    cookSeconds: 2.6,
    weightKg: 0.4,
    ingredients: [
      { itemId: "crop_peanut", qty: 2 },
      { itemId: "crop_corn", qty: 2 },
      { itemId: "crop_cassava", qty: 1 }
    ]
  },
  dish_omelet: {
    id: "dish_omelet",
    emoji: "🍳",
    tier: "bistro",
    i18nKey: "dish.omelet",
    descKey: "dish.omelet_desc",
    energyGain: 52,
    suggestedPrice: 34,
    cookSeconds: 2.5,
    weightKg: 0.3,
    ingredients: [
      { itemId: "animal_egg", qty: 2 },
      { itemId: "animal_goat_milk", qty: 1 },
      { itemId: "crop_corn", qty: 1 }
    ]
  },
  dish_sardine_cassava: {
    id: "dish_sardine_cassava",
    emoji: "🐟",
    tier: "bistro",
    i18nKey: "dish.sardine_cassava",
    descKey: "dish.sardine_cassava_desc",
    energyGain: 50,
    suggestedPrice: 32,
    cookSeconds: 2.6,
    weightKg: 0.38,
    ingredients: [
      { itemId: "fish_sardine", qty: 2 },
      { itemId: "crop_cassava", qty: 2 }
    ]
  },
  dish_banana_custard: {
    id: "dish_banana_custard",
    emoji: "🍮",
    tier: "gourmet",
    i18nKey: "dish.banana_custard",
    descKey: "dish.banana_custard_desc",
    energyGain: 62,
    suggestedPrice: 44,
    cookSeconds: 2.8,
    weightKg: 0.32,
    ingredients: [
      { itemId: "crop_banana", qty: 2 },
      { itemId: "animal_cow_milk", qty: 1 },
      { itemId: "animal_egg", qty: 1 }
    ]
  },
  dish_fish_caldeirada: {
    id: "dish_fish_caldeirada",
    emoji: "🥘",
    tier: "gourmet",
    i18nKey: "dish.fish_caldeirada",
    descKey: "dish.fish_caldeirada_desc",
    energyGain: 68,
    suggestedPrice: 48,
    cookSeconds: 3.0,
    weightKg: 0.48,
    ingredients: [
      { itemId: "fish_salmon", qty: 1 },
      { itemId: "crop_beans", qty: 2 },
      { itemId: "crop_cassava", qty: 1 }
    ]
  },
  dish_royal_feast: {
    id: "dish_royal_feast",
    emoji: "🍱",
    tier: "royal",
    i18nKey: "dish.royal_feast",
    descKey: "dish.royal_feast_desc",
    energyGain: 95,
    suggestedPrice: 75,
    cookSeconds: 3.4,
    weightKg: 0.55,
    ingredients: [
      { itemId: "fish_tuna", qty: 1 },
      { itemId: "crop_pineapple", qty: 2 },
      { itemId: "animal_cow_milk", qty: 1 }
    ]
  }
};

export const DISH_IDS = Object.keys(DISHES);

export function isPreparedDish(itemId) {
  return Boolean(itemId && DISHES[String(itemId)]);
}

export function getDishSpec(itemId) {
  return DISHES[String(itemId || "")] || null;
}

export function maxCookableQty(invMap = {}, dishId) {
  const spec = getDishSpec(dishId);
  if (!spec || !Array.isArray(spec.ingredients) || spec.ingredients.length === 0) return 0;
  let maxBatch = Infinity;
  for (const ing of spec.ingredients) {
    const have = Math.max(0, Math.floor(Number(invMap?.[ing.itemId]) || 0));
    const perDish = Math.max(1, Math.floor(Number(ing.qty) || 1));
    maxBatch = Math.min(maxBatch, Math.floor(have / perDish));
  }
  return Number.isFinite(maxBatch) ? Math.max(0, maxBatch) : 0;
}

export function canCookDish(invMap = {}, dishId, qty = 1) {
  const count = Math.floor(Number(qty) || 0);
  if (count < 1) return false;
  return maxCookableQty(invMap, dishId) >= count;
}

export function listOwnedPreparedDishes(invMap = {}) {
  const out = [];
  for (const id of DISH_IDS) {
    const qty = Math.max(0, Math.floor(Number(invMap?.[id]) || 0));
    if (qty > 0) out.push({ id, qty, spec: DISHES[id] });
  }
  return out;
}

export const KITCHEN_FEE_RATE = 0.01;

export function calcKitchenFee(grossPrice) {
  const p = Math.max(0, Math.floor(Number(grossPrice) || 0));
  if (p < 2) return 0;
  return Math.min(p - 1, Math.max(1, Math.floor(p * KITCHEN_FEE_RATE)));
}

export function calcRestaurantSalePayout(grossPrice) {
  const gross = Math.max(0, Math.floor(Number(grossPrice) || 0));
  const kitchenFee = calcKitchenFee(gross);
  const sellerEarnings = Math.max(0, gross - kitchenFee);
  return { grossPrice: gross, kitchenFee, sellerEarnings };
}
