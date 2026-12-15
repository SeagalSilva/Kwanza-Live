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

// Rock tiers configuration (Pool Points and named ores ONLY — no seeds):
// Quality rocks and precious ores (Prata, Ouro, Diamante) are significantly rarer and tougher.
export const ROCK_CONFIGS = {
  common:    { name: "Comum",    cost: 10, minHits: 2, maxHits: 3, respawnMs: 150_000, emoji: "🪨" },
  uncommon:  { name: "Incomum",  cost: 14, minHits: 3, maxHits: 5, respawnMs: 210_000, emoji: "🗿" },
  rare:      { name: "Rara",     cost: 19, minHits: 4, maxHits: 6, respawnMs: 300_000, emoji: "💎" },
  epic:      { name: "Épica",    cost: 25, minHits: 6, maxHits: 8, respawnMs: 480_000, emoji: "🔮" },
  legendary: { name: "Lendária", cost: 32, minHits: 8, maxHits: 10, respawnMs: 720_000, emoji: "🌟" }
};

export const MAX_ROCKS = 20;

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function generateTierForSeed(seedStr) {
  const roll = seededUnit(seedStr);
  if (roll < 0.75) return "common";
  if (roll < 0.91) return "uncommon";
  if (roll < 0.975) return "rare";
  if (roll < 0.995) return "epic";
  return "legendary";
}

function getCityMineSpots(cityId) {
  return buildDeterministicCitySpots(cityId, "mines", MAX_ROCKS, {
    minX: 2,
    maxX: 23,
    minY: 2,
    maxY: 13,
    minManhattanGap: 2,
    isExcluded: (x, y) => {
      // Keep NPC Miner & parked ore cart area clear
      if (x <= 6 && y <= 7) return true;
      // Keep south entrance/exit archway & center rail spawn corridor clear
      if (x >= 11 && x <= 15 && y >= 10) return true;
      return false;
    }
  });
}

function createRock(id, index, cityId, spot, cycle = 0, spawnedAt = 0) {
  const seedBase = `mines:${cityId}:${id}:c${cycle}`;
  const tier = generateTierForSeed(`${seedBase}:tier`);
  const cfg = ROCK_CONFIGS[tier];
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

export function ensureMinesCityState(rawCityId) {
  const cityId = resolveGatherCityId(rawCityId);
  if (!dbState.mines || typeof dbState.mines !== "object") dbState.mines = { byCity: {}, rocks: {} };
  if (!dbState.mines.byCity || typeof dbState.mines.byCity !== "object") dbState.mines.byCity = {};

  const spots = getCityMineSpots(cityId);
  let rocks = dbState.mines.byCity[cityId];
  let changed = false;

  if (!rocks || typeof rocks !== "object") {
    rocks = {};
    dbState.mines.byCity[cityId] = rocks;
    changed = true;
  }

  for (let i = 1; i <= MAX_ROCKS; i++) {
    const rockId = `rock_${i}`;
    const spot = spots[i - 1] || { x: 2 + ((i * 3) % 20), y: 2 + (i % 10) };
    const existing = rocks[rockId];
    if (!existing || typeof existing !== "object" || !ROCK_CONFIGS[existing.tier]) {
      rocks[rockId] = createRock(rockId, i, cityId, spot, 0, 0);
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
  return { cityId, rocks, spots };
}

export function rollLoot(tier) {
  const loot = { pp: 0, ores: {} };
  const addOre = (oreId, count = 1) => {
    if (count > 0) {
      loot.ores[oreId] = (loot.ores[oreId] || 0) + count;
    }
  };

  if (tier === "common") {
    loot.pp = randomInt(2, 8);
    if (Math.random() < 0.78) {
      addOre("ore_coal", randomInt(1, 2));
    } else {
      addOre("ore_copper", 1);
    }
  } else if (tier === "uncommon") {
    loot.pp = randomInt(7, 18);
    addOre("ore_copper", 1);
    if (Math.random() < 0.40) addOre("ore_coal", 1);
    if (Math.random() < 0.25) addOre("ore_iron", 1);
  } else if (tier === "rare") {
    loot.pp = randomInt(20, 45);
    addOre("ore_iron", 1);
    if (Math.random() < 0.35) addOre("ore_iron", 1);
    if (Math.random() < 0.55) {
      addOre("ore_silver", 1);
    } else {
      addOre("ore_copper", 1);
    }
  } else if (tier === "epic") {
    loot.pp = randomInt(80, 180);
    addOre("ore_silver", 1);
    if (Math.random() < 0.35) addOre("ore_silver", 1);
    if (Math.random() < 0.45) {
      addOre("ore_gold", 1);
    } else {
      addOre("ore_iron", 1);
    }
  } else if (tier === "legendary") {
    loot.pp = randomInt(220, 420);
    addOre("ore_gold", 1);
    if (Math.random() < 0.30) addOre("ore_gold", 1);
    if (Math.random() < 0.35) {
      addOre("ore_diamond", 1);
    } else {
      addOre("ore_silver", 1);
    }
  }
  return loot;
}

function processMineRespawns(cityId, rocks, spots, now) {
  let changed = false;
  for (let i = 1; i <= MAX_ROCKS; i++) {
    const rockId = `rock_${i}`;
    const rock = rocks[rockId];
    if (!rock) continue;
    if (rock.hp <= 0 && rock.respawnAt > 0 && now >= rock.respawnAt) {
      const nextCycle = (Number(rock.cycle) || 0) + 1;
      const spot = spots[i - 1] || { x: rock.x, y: rock.y };
      const fresh = createRock(rockId, i, cityId, spot, nextCycle, now);
      rocks[rockId] = fresh;
      changed = true;
    }
  }
  return changed;
}

router.get("/state", async (req, res) => {
  const { cityId, rocks, spots } = ensureMinesCityState(req.query?.cityId);
  await hydrateGatherFromRtdbIfNeeded(cityId, "mines", rocks);

  const now = Date.now();
  const respawned = processMineRespawns(cityId, rocks, spots, now);
  if (respawned) {
    saveDb();
    persistAllGatherNodesToRtdb(cityId, "mines", rocks).catch(() => {});
  }

  res.json({
    cityId,
    rocks,
    rockConfigs: ROCK_CONFIGS,
    serverNow: now
  });
});

router.post("/sync", (req, res) => {
  const { cityId: rawCityId, rock: singleRock, rocks: incomingRocks } = req.body || {};
  const { cityId, rocks, spots } = ensureMinesCityState(rawCityId);
  const now = Date.now();
  let changed = false;

  const list = [];
  if (singleRock && typeof singleRock === "object" && singleRock.id) list.push(singleRock);
  if (incomingRocks && typeof incomingRocks === "object") {
    for (const r of Object.values(incomingRocks)) {
      if (r && typeof r === "object" && r.id) list.push(r);
    }
  }

  for (const inc of list) {
    const existing = rocks[inc.id];
    if (!existing) continue;
    const idx = Number(String(inc.id).replace("rock_", "")) || 1;
    const spot = spots[idx - 1] || { x: existing.x, y: existing.y };
    const sanitized = {
      ...existing,
      tier: ROCK_CONFIGS[inc.tier] ? inc.tier : existing.tier,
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
      rocks[inc.id] = merged;
      changed = true;
    }
  }

  if (processMineRespawns(cityId, rocks, spots, now)) changed = true;
  if (changed) saveDb();

  res.json({ ok: true, cityId, rocks, serverNow: now });
});

router.post("/hit", async (req, res) => {
  const { rockId, cityId: rawCityId, uid: rawUid, name, energyCurrent, toolId, skillBonuses } = req.body || {};
  if (!rockId || !rawUid) return res.status(400).json({ error: "Missing rockId or uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  const { cityId, rocks, spots } = ensureMinesCityState(rawCityId);
  await hydrateGatherFromRtdbIfNeeded(cityId, "mines", rocks);

  const now = Date.now();
  processMineRespawns(cityId, rocks, spots, now);

  const rock = rocks[rockId];
  if (!rock) return res.status(404).json({ error: "Rock not found" });
  if (rock.hp <= 0) return res.status(400).json({ error: "Rock already broken", rock, cityId });

  const cfg = ROCK_CONFIGS[rock.tier] || ROCK_CONFIGS.common;
  const boundedSkill = skillBonuses && typeof skillBonuses === "object"
    ? {
        extraToolLootPct: Math.max(0, Math.min(45, Number(skillBonuses.extraToolLootPct) || 0)),
        extraToolPower: Math.max(0, Math.min(4, Number(skillBonuses.extraToolPower) || 0)),
        gatherEnergySave: Math.max(0, Math.min(4, Math.floor(Number(skillBonuses.gatherEnergySave) || 0)))
      }
    : null;
  const toolStats = getEffectiveActionStats("pickaxe", cfg.cost, toolId, boundedSkill);
  const energyCost = toolStats.energyCost;



  if (Number(energyCurrent) < energyCost) {
    return res.status(400).json({ allowed: false, error: "Insufficient energy", energyCost });
  }

  if (toolId) {
    const dur = getToolDurability(uid, toolId);
    if (dur.broken) {
      return res.status(400).json({ allowed: false, error: "Sua picareta quebrou! Repare-a no ferreiro.", toolBroken: true });
    }
  }

  rock.hp = Math.max(0, rock.hp - toolStats.power);
  rock.updatedAt = now;
  let durability = null;
  if (toolId) {
    durability = consumeToolDurability(uid, toolId, 1);
  }
  let loot = null;
  let dailyPoints = null;

  if (rock.hp <= 0) {
    rock.respawnAt = now + (cfg.respawnMs || 180_000);
    loot = rollLoot(rock.tier);
    if (toolStats.lootBonusPct > 0) {
      if (loot.pp > 0) {
        loot.pp += Math.max(1, Math.round((loot.pp * toolStats.lootBonusPct) / 100));
      }
      const oreEntries = Object.keys(loot.ores || {});
      if (oreEntries.length > 0 && Math.random() < toolStats.lootBonusPct / 100) {
        const bonusOre = oreEntries[Math.floor(Math.random() * oreEntries.length)];
        loot.ores[bonusOre] = (loot.ores[bonusOre] || 0) + 1;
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
  persistGatherNodeToRtdb(cityId, "mines", rock).catch(() => {});

  res.json({
    allowed: true,
    cityId,
    energyCost,
    damage: toolStats.power,
    rock,
    broken: rock.hp <= 0,
    loot,
    dailyPoints,
    durability
  });
});

export default router;
