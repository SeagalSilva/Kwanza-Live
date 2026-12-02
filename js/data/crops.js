// Crops of the game. Admin-configurable values (packPrice, packSize, yield, sell)
// are synced live from /api/economy/market-config.
//   grow      seconds until ripe
//   yield     items harvested per planted seed
//   packPrice bronze coins for one seed pack (buys packSize seeds automatically, min 5)
//   packSize  seeds included per pack (minimum 5)
//   sell      pool points paid by the Game Market for one harvested item
export const MIN_SEED_PACK = 5;

export const MAX_CROP_PHASES = 5;

export const CROPS = {
  corn:      { emoji: "🌽", grow: 30,  phases: 5, yield: 2, packPrice: 25,  packSize: 5, seedCost: 5,  sell: 4  },
  beans:     { emoji: "🫘", grow: 45,  phases: 5, yield: 2, packPrice: 40,  packSize: 5, seedCost: 8,  sell: 7  },
  peanut:    { emoji: "🥜", grow: 60,  phases: 5, yield: 3, packPrice: 60,  packSize: 5, seedCost: 12, sell: 6  },
  cassava:   { emoji: "🥔", grow: 90,  phases: 5, yield: 3, packPrice: 100, packSize: 5, seedCost: 20, sell: 12 },
  banana:    { emoji: "🍌", grow: 150, phases: 5, yield: 4, packPrice: 175, packSize: 5, seedCost: 35, sell: 15 },
  pineapple: { emoji: "🍍", grow: 240, phases: 5, yield: 4, packPrice: 300, packSize: 5, seedCost: 60, sell: 28 }
};

export const CROP_IDS = Object.keys(CROPS);

export function getCropPhase(cropId, progress = 0, stage = "growing") {
  const rawPhases = Number(CROPS[cropId]?.phases) || MAX_CROP_PHASES;
  const maxPhases = Math.max(2, Math.min(MAX_CROP_PHASES, Math.round(rawPhases)));
  if (stage === "ripe") return { phase: maxPhases, maxPhases, phaseProgress: 1 };
  if (stage === "withered" || stage !== "growing") return { phase: 0, maxPhases, phaseProgress: 0 };
  const growStages = maxPhases - 1;
  const clamped = Math.max(0, Math.min(0.999999, Number(progress) || 0));
  const scaled = clamped * growStages;
  const idx = Math.min(growStages - 1, Math.floor(scaled));
  return {
    phase: idx + 1,
    maxPhases,
    phaseProgress: Math.max(0, Math.min(1, scaled - idx))
  };
}

/** Pure lifecycle evaluation: empty | growing | ripe | withered (+ progress / phase / seconds left). */
export function evaluateCropState(tile, nowMs = Date.now()) {
  if (!tile || !CROPS[tile.crop]) {
    return { stage: "empty", phase: 0, maxPhases: MAX_CROP_PHASES, phaseProgress: 0 };
  }
  const grow = CROPS[tile.crop].grow * 1000;
  const at = typeof tile.at === "number" ? tile.at : nowMs;
  const elapsed = nowMs - at;
  if (elapsed < grow) {
    const progress = Math.max(0, elapsed / grow);
    const { phase, maxPhases, phaseProgress } = getCropPhase(tile.crop, progress, "growing");
    return { stage: "growing", progress, phase, maxPhases, phaseProgress, left: (grow - elapsed) / 1000 };
  }
  if (tile.ttl && elapsed > tile.ttl) {
    const { maxPhases } = getCropPhase(tile.crop, 1, "withered");
    return { stage: "withered", phase: 0, maxPhases, phaseProgress: 0 };
  }
  const { phase, maxPhases } = getCropPhase(tile.crop, 1, "ripe");
  return { stage: "ripe", progress: 1, phase, maxPhases, phaseProgress: 1 };
}

export function applyMarketConfig(serverCrops) {
  if (!serverCrops || typeof serverCrops !== "object") return false;
  let changed = false;
  for (const id of CROP_IDS) {
    const incoming = serverCrops[id];
    const target = CROPS[id];
    if (!incoming || !target) continue;

    const nextPackPrice = Math.max(1, Math.round(Number(incoming.packPrice) || target.packPrice));
    const nextPackSize = Math.max(MIN_SEED_PACK, Math.round(Number(incoming.packSize) || target.packSize));
    const nextYield = Math.max(1, Math.round(Number(incoming.yield) || target.yield));
    const nextSell = Math.max(1, Math.round(Number(incoming.sell) || target.sell));

    if (
      target.packPrice !== nextPackPrice ||
      target.packSize !== nextPackSize ||
      target.yield !== nextYield ||
      target.sell !== nextSell
    ) {
      target.packPrice = nextPackPrice;
      target.packSize = nextPackSize;
      target.seedCost = nextPackPrice / nextPackSize;
      target.yield = nextYield;
      target.sell = nextSell;
      changed = true;
    }
  }
  return changed;
}
