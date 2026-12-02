import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { recordDailyPoints } from "../services/dailyPool.js";
import { resolveOptionalFirebaseUid, persistUserPoolToFirebase } from "../services/firebasePoolSync.js";
import { getEffectiveActionStats } from "../../js/data/tools.js";

const router = Router();

// Rock tiers configuration (Pool Points, named ores, and seeds):
// - common: cost 3 energy, 1-3 hits. Loot: 2-10 PP, 35% chance of 1 random seed + Carvão / Minério de Cobre.
// - uncommon: cost 5 energy, 1-4 hits. Loot: 8-22 PP, 1 random seed + Minério de Cobre / Carvão / Minério de Ferro.
// - rare: cost 7 energy, 2-5 hits. Loot: 25-55 PP, 2 random seeds + Minério de Ferro + Minério de Prata.
// - epic: cost 10 energy, 4-5 hits. Loot: 100-250 PP, 4 random seeds + Minério de Prata + Minério de Ouro.
// - legendary: cost 15 energy, 4-5 hits. Loot: 300-500 PP, 10 random seeds + Minério de Ouro + Diamante Bruto.

const CROP_IDS = ["corn", "beans", "peanut", "cassava", "banana", "pineapple"];
const SEED_MAP = {
  corn: "seed_corn",
  beans: "seed_beans",
  peanut: "seed_peanut",
  cassava: "seed_cassava",
  banana: "seed_banana",
  pineapple: "seed_pineapple"
};

const ROCK_CONFIGS = {
  common:    { name: "Comum", cost: 3, minHits: 1, maxHits: 3, emoji: "🪨" },
  uncommon:  { name: "Incomum", cost: 5, minHits: 1, maxHits: 4, emoji: "🗿" },
  rare:      { name: "Rara", cost: 7, minHits: 2, maxHits: 5, emoji: "💎" },
  epic:      { name: "Épica", cost: 10, minHits: 4, maxHits: 5, emoji: "🔮" },
  legendary: { name: "Lendária", cost: 15, minHits: 4, maxHits: 5, emoji: "🌟" }
};

const MAX_ROCKS = 20;

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateRandomTier() {
  const roll = Math.random();
  if (roll < 0.45) return "common";
  if (roll < 0.75) return "uncommon";
  if (roll < 0.92) return "rare";
  if (roll < 0.98) return "epic";
  return "legendary";
}

function createRock(id, index = 1) {
  const tier = generateRandomTier();
  const cfg = ROCK_CONFIGS[tier];
  const maxHp = randomInt(cfg.minHits, cfg.maxHits);
  // Fixed predictable positions so all players see identical rocks
  const fixedX = 2 + ((index * 5) % 21);
  const fixedY = 3 + (Math.floor((index - 1) / 3) * 2) % 11;
  return {
    id,
    tier,
    hp: maxHp,
    maxHp,
    x: fixedX,
    y: fixedY,
    respawnAt: 0,
    spawnedAt: 0
  };
}

function ensureMinesState() {
  if (!dbState.mines) dbState.mines = { rocks: {} };
  const rocks = dbState.mines.rocks;
  let changed = false;
  for (let i = 1; i <= MAX_ROCKS; i++) {
    const rockId = `rock_${i}`;
    if (!rocks[rockId]) {
      rocks[rockId] = createRock(rockId, i);
      changed = true;
    }
  }
  if (changed) saveDb();
}

function rollLoot(tier) {
  const loot = { pp: 0, seeds: {}, ores: {} };
  const addSeed = (count = 1) => {
    for (let i = 0; i < count; i++) {
      const cropId = CROP_IDS[Math.floor(Math.random() * CROP_IDS.length)];
      const seedId = SEED_MAP[cropId] || "seed_corn";
      loot.seeds[seedId] = (loot.seeds[seedId] || 0) + 1;
    }
  };
  const addOre = (oreId, count = 1) => {
    if (count > 0) {
      loot.ores[oreId] = (loot.ores[oreId] || 0) + count;
    }
  };

  if (tier === "common") {
    loot.pp = randomInt(2, 10);
    if (Math.random() < 0.35) addSeed(1);
    if (Math.random() < 0.62) {
      addOre("ore_coal", randomInt(1, 2));
    } else {
      addOre("ore_copper", 1);
    }
  } else if (tier === "uncommon") {
    loot.pp = randomInt(8, 22);
    addSeed(1);
    addOre("ore_copper", randomInt(1, 2));
    if (Math.random() < 0.5) addOre("ore_coal", 1);
    if (Math.random() < 0.45) addOre("ore_iron", 1);
  } else if (tier === "rare") {
    loot.pp = randomInt(25, 55);
    addSeed(2);
    addOre("ore_iron", randomInt(1, 2));
    addOre("ore_silver", 1);
  } else if (tier === "epic") {
    loot.pp = randomInt(100, 250);
    addSeed(4);
    addOre("ore_silver", 2);
    addOre("ore_gold", randomInt(1, 2));
  } else if (tier === "legendary") {
    loot.pp = randomInt(300, 500);
    addSeed(10);
    addOre("ore_gold", 2);
    addOre("ore_diamond", randomInt(1, 2));
  }
  return loot;
}

router.get("/state", (req, res) => {
  ensureMinesState();
  const now = Date.now();
  let changed = false;

  for (const rock of Object.values(dbState.mines.rocks)) {
    if (rock.hp <= 0 && rock.respawnAt > 0 && now >= rock.respawnAt) {
      const fresh = createRock(rock.id);
      rock.tier = fresh.tier;
      rock.hp = fresh.maxHp;
      rock.maxHp = fresh.maxHp;
      rock.respawnAt = 0;
      rock.spawnedAt = now;
      changed = true;
    }
  }
  if (changed) saveDb();

  res.json({
    rocks: dbState.mines.rocks,
    rockConfigs: ROCK_CONFIGS,
    serverNow: now
  });
});

router.post("/hit", async (req, res) => {
  const { rockId, uid: rawUid, name, energyCurrent, toolId, skillBonuses } = req.body || {};
  if (!rockId || !rawUid) return res.status(400).json({ error: "Missing rockId or uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  ensureMinesState();
  const now = Date.now();
  const rock = dbState.mines.rocks[rockId];
  if (!rock) return res.status(404).json({ error: "Rock not found" });
  if (rock.hp <= 0) return res.status(400).json({ error: "Rock already broken" });

  const cfg = ROCK_CONFIGS[rock.tier];
  const boundedSkill = skillBonuses && typeof skillBonuses === "object"
    ? {
        extraToolLootPct: Math.max(0, Math.min(30, Number(skillBonuses.extraToolLootPct) || 0)),
        extraToolPower: Math.max(0, Math.min(2, Number(skillBonuses.extraToolPower) || 0))
      }
    : null;
  const toolStats = getEffectiveActionStats("pickaxe", cfg.cost, toolId, boundedSkill);
  const energyCost = toolStats.energyCost;

  if (Number(energyCurrent) < energyCost) {
    return res.status(400).json({ allowed: false, error: "Insufficient energy", energyCost });
  }

  rock.hp = Math.max(0, rock.hp - toolStats.power);
  let loot = null;
  let dailyPoints = null;

  if (rock.hp <= 0) {
    rock.respawnAt = now + 180_000; // 3 minutes respawn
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

  res.json({
    allowed: true,
    energyCost,
    damage: toolStats.power,
    rock,
    broken: rock.hp <= 0,
    loot,
    dailyPoints
  });
});

export default router;
