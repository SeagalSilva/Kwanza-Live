import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { recordDailyPoints } from "../services/dailyPool.js";
import { resolveOptionalFirebaseUid, persistUserPoolToFirebase } from "../services/firebasePoolSync.js";
import {
  resolveGatherCityId,
  seededUnit,
  seededInt,
  buildDeterministicCitySpots,
  mergeGatherNode,
  persistGatherNodeToRtdb,
  persistAllGatherNodesToRtdb,
  hydrateGatherFromRtdbIfNeeded
} from "../services/firebaseGatherSync.js";
import { getEffectiveActionStats } from "../../js/data/tools.js";
import { getToolDurability, consumeToolDurability } from "../services/durability.js";

const router = Router();

// Tree tiers configuration for the Forest woodcutting area (bare-hand baseline = 10 energy for pine):
// - pine:     cost 10 energy, 2-3 hits. Drops 1-2 Madeira de Pinheiro + 3-9 PP
// - oak:      cost 14 energy, 2-4 hits. Drops 1-2 Madeira de Carvalho + 8-20 PP
// - mahogany: cost 19 energy, 3-5 hits. Drops 1-2 Madeira de Mogno + 22-48 PP (+25% random seed)
// - elder:    cost 25 energy, 4-5 hits. Drops 1-2 Madeira Anciã + 60-130 PP (+1-2 random seeds)

const CROP_IDS = ["corn", "beans", "peanut", "cassava", "banana", "pineapple"];
const SEED_MAP = {
  corn: "seed_corn",
  beans: "seed_beans",
  peanut: "seed_peanut",
  cassava: "seed_cassava",
  banana: "seed_banana",
  pineapple: "seed_pineapple"
};

export const TREE_CONFIGS = {
  pine:     { name: "Pinheiro",      cost: 10, minHits: 2, maxHits: 3, respawnMs: 35_000, woodId: "wood_pine" },
  oak:      { name: "Carvalho",      cost: 14, minHits: 2, maxHits: 4, respawnMs: 45_000, woodId: "wood_oak" },
  mahogany: { name: "Mogno",         cost: 19, minHits: 3, maxHits: 5, respawnMs: 65_000, woodId: "wood_mahogany" },
  elder:    { name: "Árvore Anciã",  cost: 25, minHits: 4, maxHits: 5, respawnMs: 90_000, woodId: "wood_elder" }
};

export const INITIAL_TREES_COUNT = 16;

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function generateTreeTierForSeed(seedStr) {
  const roll = seededUnit(seedStr);
  if (roll < 0.50) return "pine";
  if (roll < 0.80) return "oak";
  if (roll < 0.94) return "mahogany";
  return "elder";
}

function getCityForestSpots(cityId) {
  return buildDeterministicCitySpots(cityId, "forest", INITIAL_TREES_COUNT, {
    minX: 2,
    maxX: 23,
    minY: 2,
    maxY: 13,
    minManhattanGap: 2,
    isExcluded: (x, y) => {
      // Keep western arrival road & return trail clear
      if (x <= 6 && y >= 5 && y <= 10) return true;
      // Keep Lumberjack NPC & log pile/campfire clear
      if (x <= 6 && y <= 6) return true;
      return false;
    }
  });
}

function createTree(id, index, cityId, spot, cycle = 0, spawnedAt = 0) {
  const seedBase = `forest:${cityId}:${id}:c${cycle}`;
  const tier = generateTreeTierForSeed(`${seedBase}:tier`);
  const cfg = TREE_CONFIGS[tier];
  const maxHp = seededInt(`${seedBase}:hp`, cfg.minHits, cfg.maxHits);
  return {
    id,
    cityId,
    tier,
    hp: maxHp,
    maxHp,
    x: spot.x,
    y: spot.y,
    cycle,
    respawnAt: 0,
    spawnedAt,
    updatedAt: spawnedAt || 1
  };
}

export function ensureForestCityState(rawCityId) {
  const cityId = resolveGatherCityId(rawCityId);
  if (!dbState.forest || typeof dbState.forest !== "object") dbState.forest = { byCity: {}, trees: {} };
  if (!dbState.forest.byCity || typeof dbState.forest.byCity !== "object") dbState.forest.byCity = {};

  const spots = getCityForestSpots(cityId);
  let trees = dbState.forest.byCity[cityId];
  let changed = false;

  if (!trees || typeof trees !== "object") {
    trees = {};
    dbState.forest.byCity[cityId] = trees;
    changed = true;
  }

  for (let i = 1; i <= INITIAL_TREES_COUNT; i++) {
    const treeId = `tree_${i}`;
    const spot = spots[i - 1] || { x: 6 + ((i * 2) % 17), y: 2 + (i % 10) };
    const existing = trees[treeId];
    if (!existing || typeof existing !== "object" || !TREE_CONFIGS[existing.tier]) {
      trees[treeId] = createTree(treeId, i, cityId, spot, 0, 0);
      changed = true;
    } else {
      if (existing.cityId !== cityId) { existing.cityId = cityId; changed = true; }
      if (existing.x !== spot.x || existing.y !== spot.y) {
        existing.x = spot.x;
        existing.y = spot.y;
        changed = true;
      }
      if (!Number.isFinite(Number(existing.cycle))) { existing.cycle = 0; changed = true; }
      if (!Number.isFinite(Number(existing.updatedAt))) { existing.updatedAt = 1; changed = true; }
    }
  }

  if (changed) saveDb();
  return { cityId, trees, spots };
}

export function rollTreeLoot(tier) {
  const loot = { pp: 0, woods: {}, seeds: {} };
  const addWood = (woodId, count = 1) => {
    if (count > 0) loot.woods[woodId] = (loot.woods[woodId] || 0) + count;
  };
  const addSeed = (count = 1) => {
    for (let i = 0; i < count; i++) {
      const cropId = CROP_IDS[Math.floor(Math.random() * CROP_IDS.length)];
      const sid = SEED_MAP[cropId] || "seed_corn";
      loot.seeds[sid] = (loot.seeds[sid] || 0) + 1;
    }
  };

  if (tier === "pine") {
    loot.pp = randomInt(3, 9);
    addWood("wood_pine", randomInt(1, 2));
  } else if (tier === "oak") {
    loot.pp = randomInt(8, 20);
    addWood("wood_oak", randomInt(1, 2));
    if (Math.random() < 0.35) addWood("wood_pine", 1);
  } else if (tier === "mahogany") {
    loot.pp = randomInt(22, 48);
    addWood("wood_mahogany", randomInt(1, 2));
    if (Math.random() < 0.25) addSeed(1);
  } else if (tier === "elder") {
    loot.pp = randomInt(60, 130);
    addWood("wood_elder", randomInt(1, 2));
    addWood("wood_mahogany", 1);
    addSeed(randomInt(1, 2));
  }
  return loot;
}

function processForestRespawns(cityId, trees, spots, now) {
  let changed = false;
  for (let i = 1; i <= INITIAL_TREES_COUNT; i++) {
    const treeId = `tree_${i}`;
    const tree = trees[treeId];
    if (!tree) continue;
    if (tree.hp <= 0 && tree.respawnAt > 0 && now >= tree.respawnAt) {
      const nextCycle = (Number(tree.cycle) || 0) + 1;
      const spot = spots[i - 1] || { x: tree.x, y: tree.y };
      const fresh = createTree(treeId, i, cityId, spot, nextCycle, now);
      trees[treeId] = fresh;
      changed = true;
    }
  }
  return changed;
}

router.get("/state", async (req, res) => {
  const { cityId, trees, spots } = ensureForestCityState(req.query?.cityId);
  await hydrateGatherFromRtdbIfNeeded(cityId, "forest", trees);

  const now = Date.now();
  const respawned = processForestRespawns(cityId, trees, spots, now);
  if (respawned) {
    saveDb();
    persistAllGatherNodesToRtdb(cityId, "forest", trees).catch(() => {});
  }

  res.json({
    cityId,
    trees,
    treeConfigs: TREE_CONFIGS,
    serverNow: now
  });
});

router.post("/sync", (req, res) => {
  const { cityId: rawCityId, tree: singleTree, trees: incomingTrees } = req.body || {};
  const { cityId, trees, spots } = ensureForestCityState(rawCityId);
  const now = Date.now();
  let changed = false;

  const list = [];
  if (singleTree && typeof singleTree === "object" && singleTree.id) list.push(singleTree);
  if (incomingTrees && typeof incomingTrees === "object") {
    for (const t of Object.values(incomingTrees)) {
      if (t && typeof t === "object" && t.id) list.push(t);
    }
  }

  for (const inc of list) {
    const existing = trees[inc.id];
    if (!existing) continue;
    const idx = Number(String(inc.id).replace("tree_", "")) || 1;
    const spot = spots[idx - 1] || { x: existing.x, y: existing.y };
    const sanitized = {
      ...existing,
      tier: TREE_CONFIGS[inc.tier] ? inc.tier : existing.tier,
      hp: Math.max(0, Math.min(Number(inc.maxHp) || existing.maxHp, Number(inc.hp) || 0)),
      maxHp: Math.max(1, Math.min(20, Number(inc.maxHp) || existing.maxHp)),
      x: spot.x,
      y: spot.y,
      cityId,
      cycle: Math.max(0, Math.round(Number(inc.cycle) || 0)),
      respawnAt: Math.max(0, Number(inc.respawnAt) || 0),
      spawnedAt: Math.max(0, Number(inc.spawnedAt) || 0),
      updatedAt: Math.max(0, Number(inc.updatedAt) || 0)
    };
    const merged = mergeGatherNode(existing, sanitized);
    if (merged && merged !== existing) {
      trees[inc.id] = merged;
      changed = true;
    }
  }

  if (processForestRespawns(cityId, trees, spots, now)) changed = true;
  if (changed) saveDb();

  res.json({ ok: true, cityId, trees, serverNow: now });
});

router.post("/chop", async (req, res) => {
  const { treeId, cityId: rawCityId, uid: rawUid, name, energyCurrent, toolId, skillBonuses } = req.body || {};
  if (!treeId || !rawUid) return res.status(400).json({ error: "Missing treeId or uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  const { cityId, trees, spots } = ensureForestCityState(rawCityId);
  await hydrateGatherFromRtdbIfNeeded(cityId, "forest", trees);

  const now = Date.now();
  processForestRespawns(cityId, trees, spots, now);

  const tree = trees[treeId];
  if (!tree) return res.status(404).json({ error: "Tree not found" });
  if (tree.hp <= 0) return res.status(400).json({ error: "Tree already felled", tree, cityId });

  const cfg = TREE_CONFIGS[tree.tier] || TREE_CONFIGS.pine;
  const boundedSkill = skillBonuses && typeof skillBonuses === "object"
    ? {
        extraToolLootPct: Math.max(0, Math.min(45, Number(skillBonuses.extraToolLootPct) || 0)),
        extraToolPower: Math.max(0, Math.min(4, Number(skillBonuses.extraToolPower) || 0)),
        gatherEnergySave: Math.max(0, Math.min(4, Math.floor(Number(skillBonuses.gatherEnergySave) || 0)))
      }
    : null;
  const toolStats = getEffectiveActionStats("axe", cfg.cost, toolId, boundedSkill);
  const energyCost = toolStats.energyCost;



  if (Number(energyCurrent) < energyCost) {
    return res.status(400).json({ allowed: false, error: "Insufficient energy", energyCost });
  }

  if (toolId) {
    const dur = getToolDurability(uid, toolId);
    if (dur.broken) {
      return res.status(400).json({ allowed: false, error: "Seu machado quebrou! Repare-o no ferreiro.", toolBroken: true });
    }
  }

  tree.hp = Math.max(0, tree.hp - toolStats.power);
  tree.updatedAt = now;
  let durability = null;
  if (toolId) {
    durability = consumeToolDurability(uid, toolId, 1);
  }
  let loot = null;
  let dailyPoints = null;

  if (tree.hp <= 0) {
    tree.respawnAt = now + (cfg.respawnMs || 45_000);
    loot = rollTreeLoot(tree.tier);
    if (toolStats.lootBonusPct > 0) {
      if (loot.pp > 0) {
        loot.pp += Math.max(1, Math.round((loot.pp * toolStats.lootBonusPct) / 100));
      }
      const woodEntries = Object.keys(loot.woods || {});
      if (woodEntries.length > 0 && Math.random() < toolStats.lootBonusPct / 100) {
        const bonusWood = woodEntries[Math.floor(Math.random() * woodEntries.length)];
        loot.woods[bonusWood] = (loot.woods[bonusWood] || 0) + 1;
      }
    }
    if (loot.pp > 0) {
      const updated = recordDailyPoints(uid, name, loot.pp, now);
      dailyPoints = updated?.points ?? null;
      if (auth.idToken) {
        persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
      }
    }
  }

  saveDb();
  persistGatherNodeToRtdb(cityId, "forest", tree).catch(() => {});

  res.json({
    allowed: true,
    cityId,
    energyCost,
    damage: toolStats.power,
    tree,
    felled: tree.hp <= 0,
    loot,
    dailyPoints,
    durability
  });
});

export default router;
