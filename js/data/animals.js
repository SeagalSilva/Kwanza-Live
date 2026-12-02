// Farm animals (chicken, goat, cow), feeding rules (10-min production window),
// 1-week real-time lifespan once fed, and admin-configurable market yields/prices.
import { RESOURCES } from "./resources.js";

export const ANIMAL_FEED_DURATION_MS = 10 * 60 * 1000; // 10 minutes of production per feed
export const ANIMAL_LIFESPAN_MS = 7 * 24 * 60 * 60 * 1000; // 1 real week after first feed

export const ANIMALS = {
  chicken: {
    id: "chicken",
    emoji: "🐔",
    costBronze: 250,
    yieldItem: "animal_egg",
    yieldQty: 2,
    sellPp: 6,
    feedCostBronze: 15,
    cooldownMs: 60_000
  },
  goat: {
    id: "goat",
    emoji: "🐐",
    costBronze: 600,
    yieldItem: "animal_goat_milk",
    yieldQty: 3,
    sellPp: 12,
    feedCostBronze: 35,
    cooldownMs: 90_000
  },
  cow: {
    id: "cow",
    emoji: "🐄",
    costBronze: 1500,
    yieldItem: "animal_cow_milk",
    yieldQty: 4,
    sellPp: 22,
    feedCostBronze: 75,
    cooldownMs: 120_000
  }
};

export const ANIMAL_IDS = Object.keys(ANIMALS);

export const ANIMAL_BY_PRODUCT = {
  animal_egg: "chicken",
  animal_goat_milk: "goat",
  animal_cow_milk: "cow"
};

export function applyAnimalMarketConfig(serverAnimals) {
  if (!serverAnimals || typeof serverAnimals !== "object") return false;
  let changed = false;
  for (const id of ANIMAL_IDS) {
    const incoming = serverAnimals[id];
    const target = ANIMALS[id];
    if (!incoming || !target) continue;

    const nextYieldQty = Math.max(1, Math.round(Number(incoming.yieldQty) || target.yieldQty));
    const nextSellPp = Math.max(1, Math.round(Number(incoming.sellPp) || target.sellPp));
    const nextFeedCost = Math.max(1, Math.round(Number(incoming.feedCostBronze) || target.feedCostBronze));

    if (
      target.yieldQty !== nextYieldQty ||
      target.sellPp !== nextSellPp ||
      target.feedCostBronze !== nextFeedCost
    ) {
      target.yieldQty = nextYieldQty;
      target.sellPp = nextSellPp;
      target.feedCostBronze = nextFeedCost;
      changed = true;
    }

    const res = RESOURCES[target.yieldItem];
    if (res && res.sellPp !== nextSellPp) {
      res.sellPp = nextSellPp;
      changed = true;
    }
  }
  return changed;
}

export function getAnimalStatus(animal, cfg, nowMs = Date.now()) {
  const cooldownMs = Math.max(1000, Number(cfg?.cooldownMs) || 60_000);
  const boughtAt = Number(animal?.boughtAt) || 0;
  const firstFedAt = Number(animal?.firstFedAt) || 0;
  const rawDeadAt = Number(animal?.deadAt) || 0;
  const deadAt = rawDeadAt > 0 ? rawDeadAt : (firstFedAt > 0 ? firstFedAt + ANIMAL_LIFESPAN_MS : 0);
  const fedUntil = Number(animal?.fedUntil) || 0;
  const lastAt = Number(animal?.lastAt) || 0;

  const isDead = deadAt > 0 && nowMs >= deadAt;
  const lifeRemainingMs = deadAt > 0 ? Math.max(0, deadAt - nowMs) : ANIMAL_LIFESPAN_MS;

  const effectiveFeedCap = deadAt > 0 ? Math.min(fedUntil, deadAt) : fedUntil;
  const fedRemainingMs = isDead ? 0 : Math.max(0, effectiveFeedCap - nowMs);
  const isFed = fedRemainingMs > 0;

  // Production progresses strictly during active fed & alive windows
  const effectiveProdEnd = isDead ? 0 : Math.min(nowMs, effectiveFeedCap);
  const prodElapsedMs = !isDead && lastAt > 0 && effectiveProdEnd > lastAt
    ? (effectiveProdEnd - lastAt)
    : 0;

  const canCollect = !isDead && prodElapsedMs >= cooldownMs;
  const enoughFeedForNext = !isDead && isFed && lastAt > 0 && (effectiveFeedCap - lastAt) >= cooldownMs;
  const prodLeftMs = !isDead && !canCollect && enoughFeedForNext
    ? Math.max(0, cooldownMs - (nowMs - lastAt))
    : 0;

  const canFeed = !isDead && (!isFed || (!canCollect && !enoughFeedForNext));
  const canRemove = isDead;

  return {
    isDead,
    deadAt,
    firstFedAt,
    boughtAt,
    lifeRemainingMs,
    fedUntil,
    fedRemainingMs,
    isFed,
    canCollect,
    prodLeftMs,
    enoughFeedForNext,
    canFeed,
    canRemove
  };
}
