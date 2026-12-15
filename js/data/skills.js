// Player Skill Tree ("Árvore de Habilidades"), Item Rarity, and Tool Class computation.
// Pure module — safe in both browser and Node unit tests.

export const RARITY_ORDER = ["common", "uncommon", "rare", "epic", "legendary"];

export const RARITIES = {
  common: {
    id: "common",
    rank: 0,
    color: "#9fb0a4",
    border: "rgba(159, 176, 164, 0.45)",
    bg: "rgba(159, 176, 164, 0.10)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 0,
    i18nKey: "rarity.common"
  },
  uncommon: {
    id: "uncommon",
    rank: 1,
    color: "#59d17a",
    border: "rgba(89, 209, 122, 0.55)",
    bg: "rgba(89, 209, 122, 0.12)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 8,
    i18nKey: "rarity.uncommon"
  },
  rare: {
    id: "rare",
    rank: 2,
    color: "#3fa9f5",
    border: "rgba(63, 169, 245, 0.65)",
    bg: "rgba(63, 169, 245, 0.14)",
    powerBonus: 1,
    energySaveBonus: 0,
    lootBonusPct: 18,
    i18nKey: "rarity.rare"
  },
  epic: {
    id: "epic",
    rank: 3,
    color: "#c56cf0",
    border: "rgba(197, 108, 240, 0.72)",
    bg: "rgba(197, 108, 240, 0.16)",
    powerBonus: 1,
    energySaveBonus: 1,
    lootBonusPct: 30,
    i18nKey: "rarity.epic"
  },
  legendary: {
    id: "legendary",
    rank: 4,
    color: "#f5c518",
    border: "rgba(245, 197, 24, 0.85)",
    bg: "rgba(245, 197, 24, 0.18)",
    powerBonus: 2,
    energySaveBonus: 1,
    lootBonusPct: 50,
    i18nKey: "rarity.legendary"
  }
};

export const CLASS_ORDER = ["F", "D", "C", "B", "A", "S", "SS"];

export const TOOL_CLASSES = {
  F: {
    id: "F",
    rank: 0,
    color: "#8a929a",
    bg: "rgba(138, 146, 154, 0.12)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 0,
    i18nKey: "class.F"
  },
  D: {
    id: "D",
    rank: 1,
    color: "#9aa3ad",
    bg: "rgba(154, 163, 173, 0.12)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 0,
    i18nKey: "class.D"
  },
  C: {
    id: "C",
    rank: 2,
    color: "#d4dce6",
    bg: "rgba(212, 220, 230, 0.14)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 0,
    i18nKey: "class.C"
  },
  B: {
    id: "B",
    rank: 3,
    color: "#59d17a",
    bg: "rgba(89, 209, 122, 0.16)",
    powerBonus: 1,
    energySaveBonus: 0,
    lootBonusPct: 12,
    i18nKey: "class.B"
  },
  A: {
    id: "A",
    rank: 4,
    color: "#3fa9f5",
    bg: "rgba(63, 169, 245, 0.18)",
    powerBonus: 1,
    energySaveBonus: 1,
    lootBonusPct: 22,
    i18nKey: "class.A"
  },
  S: {
    id: "S",
    rank: 5,
    color: "#c56cf0",
    bg: "rgba(197, 108, 240, 0.20)",
    powerBonus: 2,
    energySaveBonus: 1,
    lootBonusPct: 35,
    i18nKey: "class.S"
  },
  SS: {
    id: "SS",
    rank: 6,
    color: "#f5c518",
    bg: "rgba(245, 197, 24, 0.24)",
    powerBonus: 3,
    energySaveBonus: 2,
    lootBonusPct: 55,
    i18nKey: "class.SS"
  }
};

export const SKILL_BRANCHES = [
  { id: "forge",  i18nKey: "skills.branch.forge",  color: "#ff7a29", icon: "forge",  pointCost: 2 },
  { id: "farm",   i18nKey: "skills.branch.farm",   color: "#5ad64f", icon: "inv",    pointCost: 1 },
  { id: "gather", i18nKey: "skills.branch.gather", color: "#3fa9f5", icon: "anvil",  pointCost: 2 },
  { id: "combat", i18nKey: "skills.branch.combat", color: "#e74c3c", icon: "wallet", pointCost: 2 },
  { id: "luck",   i18nKey: "skills.branch.luck",   color: "#f5c518", icon: "skills", pointCost: 3 }
];

export const SKILL_BRANCH_MAP = Object.fromEntries(SKILL_BRANCHES.map((b) => [b.id, b]));

export const SKILL_NODES = {
  // Branch 1: Forge & Metallurgy (Minigames 1 & 2, Cost Saving)
  forge_bellows: {
    id: "forge_bellows",
    branch: "forge",
    tier: 1,
    maxRank: 10,
    pointCost: 2,
    requires: null,
    emoji: "🔥",
    titleKey: "skills.node.forge_bellows.title",
    descKey: "skills.node.forge_bellows.desc"
  },
  forge_temper: {
    id: "forge_temper",
    branch: "forge",
    tier: 2,
    maxRank: 10,
    pointCost: 2,
    requires: { id: "forge_bellows", rank: 2 },
    emoji: "⚒️",
    titleKey: "skills.node.forge_temper.title",
    descKey: "skills.node.forge_temper.desc"
  },
  forge_economy: {
    id: "forge_economy",
    branch: "forge",
    tier: 3,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "forge_temper", rank: 2 },
    emoji: "🪙",
    titleKey: "skills.node.forge_economy.title",
    descKey: "skills.node.forge_economy.desc"
  },
  forge_anvil: {
    id: "forge_anvil",
    branch: "forge",
    tier: 4,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "forge_economy", rank: 2 },
    emoji: "🔨",
    titleKey: "skills.node.forge_anvil.title",
    descKey: "skills.node.forge_anvil.desc"
  },
  forge_grandmaster: {
    id: "forge_grandmaster",
    branch: "forge",
    tier: 5,
    maxRank: 12,
    pointCost: 4,
    requires: { id: "forge_anvil", rank: 3 },
    emoji: "🌋",
    titleKey: "skills.node.forge_grandmaster.title",
    descKey: "skills.node.forge_grandmaster.desc"
  },

  // Branch 2: Farming & Animal Care (Plantação & Animais)
  farm_greenthumb: {
    id: "farm_greenthumb",
    branch: "farm",
    tier: 1,
    maxRank: 10,
    pointCost: 1,
    requires: null,
    emoji: "🌾",
    titleKey: "skills.node.farm_greenthumb.title",
    descKey: "skills.node.farm_greenthumb.desc"
  },
  farm_irrigation: {
    id: "farm_irrigation",
    branch: "farm",
    tier: 2,
    maxRank: 10,
    pointCost: 1,
    requires: { id: "farm_greenthumb", rank: 2 },
    emoji: "💧",
    titleKey: "skills.node.farm_irrigation.title",
    descKey: "skills.node.farm_irrigation.desc"
  },
  farm_husbandry: {
    id: "farm_husbandry",
    branch: "farm",
    tier: 3,
    maxRank: 8,
    pointCost: 2,
    requires: { id: "farm_irrigation", rank: 2 },
    emoji: "🐄",
    titleKey: "skills.node.farm_husbandry.title",
    descKey: "skills.node.farm_husbandry.desc"
  },
  farm_bounty: {
    id: "farm_bounty",
    branch: "farm",
    tier: 4,
    maxRank: 10,
    pointCost: 2,
    requires: { id: "farm_husbandry", rank: 2 },
    emoji: "🧺",
    titleKey: "skills.node.farm_bounty.title",
    descKey: "skills.node.farm_bounty.desc"
  },
  farm_harvest_master: {
    id: "farm_harvest_master",
    branch: "farm",
    tier: 5,
    maxRank: 12,
    pointCost: 3,
    requires: { id: "farm_bounty", rank: 3 },
    emoji: "🌻",
    titleKey: "skills.node.farm_harvest_master.title",
    descKey: "skills.node.farm_harvest_master.desc"
  },

  // Branch 3: Gathering, Woodcutting, Fishing & Carrying
  gather_prospector: {
    id: "gather_prospector",
    branch: "gather",
    tier: 1,
    maxRank: 12,
    pointCost: 2,
    requires: null,
    emoji: "⛏️",
    titleKey: "skills.node.gather_prospector.title",
    descKey: "skills.node.gather_prospector.desc"
  },
  gather_endurance: {
    id: "gather_endurance",
    branch: "gather",
    tier: 2,
    maxRank: 8,
    pointCost: 2,
    requires: { id: "gather_prospector", rank: 2 },
    emoji: "⚡",
    titleKey: "skills.node.gather_endurance.title",
    descKey: "skills.node.gather_endurance.desc"
  },
  gather_lumber: {
    id: "gather_lumber",
    branch: "gather",
    tier: 3,
    maxRank: 10,
    pointCost: 2,
    requires: { id: "gather_endurance", rank: 2 },
    emoji: "🪓",
    titleKey: "skills.node.gather_lumber.title",
    descKey: "skills.node.gather_lumber.desc"
  },
  gather_fishing: {
    id: "gather_fishing",
    branch: "gather",
    tier: 4,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "gather_lumber", rank: 2 },
    emoji: "🎣",
    titleKey: "skills.node.gather_fishing.title",
    descKey: "skills.node.gather_fishing.desc"
  },
  gather_hauler: {
    id: "gather_hauler",
    branch: "gather",
    tier: 5,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "gather_fishing", rank: 3 },
    emoji: "🎒",
    titleKey: "skills.node.gather_hauler.title",
    descKey: "skills.node.gather_hauler.desc"
  },

  // Branch 4: Combat & Survival (Dungeon & Cooking)
  combat_vigor: {
    id: "combat_vigor",
    branch: "combat",
    tier: 1,
    maxRank: 12,
    pointCost: 2,
    requires: null,
    emoji: "❤️",
    titleKey: "skills.node.combat_vigor.title",
    descKey: "skills.node.combat_vigor.desc"
  },
  combat_striking: {
    id: "combat_striking",
    branch: "combat",
    tier: 2,
    maxRank: 12,
    pointCost: 2,
    requires: { id: "combat_vigor", rank: 2 },
    emoji: "⚔️",
    titleKey: "skills.node.combat_striking.title",
    descKey: "skills.node.combat_striking.desc"
  },
  combat_critical: {
    id: "combat_critical",
    branch: "combat",
    tier: 3,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "combat_striking", rank: 2 },
    emoji: "💥",
    titleKey: "skills.node.combat_critical.title",
    descKey: "skills.node.combat_critical.desc"
  },
  combat_cooking: {
    id: "combat_cooking",
    branch: "combat",
    tier: 4,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "combat_critical", rank: 2 },
    emoji: "🍳",
    titleKey: "skills.node.combat_cooking.title",
    descKey: "skills.node.combat_cooking.desc"
  },
  combat_warlord: {
    id: "combat_warlord",
    branch: "combat",
    tier: 5,
    maxRank: 10,
    pointCost: 4,
    requires: { id: "combat_cooking", rank: 3 },
    emoji: "🛡️",
    titleKey: "skills.node.combat_warlord.title",
    descKey: "skills.node.combat_warlord.desc"
  },

  // Branch 5: Luck & Fortune (Sorte & Fortuna)
  luck_clover: {
    id: "luck_clover",
    branch: "luck",
    tier: 1,
    maxRank: 15,
    pointCost: 3,
    requires: null,
    emoji: "🍀",
    titleKey: "skills.node.luck_clover.title",
    descKey: "skills.node.luck_clover.desc"
  },
  luck_prospector: {
    id: "luck_prospector",
    branch: "luck",
    tier: 2,
    maxRank: 10,
    pointCost: 3,
    requires: { id: "luck_clover", rank: 3 },
    emoji: "🧭",
    titleKey: "skills.node.luck_prospector.title",
    descKey: "skills.node.luck_prospector.desc"
  },
  luck_fortune: {
    id: "luck_fortune",
    branch: "luck",
    tier: 3,
    maxRank: 12,
    pointCost: 4,
    requires: { id: "luck_prospector", rank: 2 },
    emoji: "🌟",
    titleKey: "skills.node.luck_fortune.title",
    descKey: "skills.node.luck_fortune.desc"
  },
  luck_treasure: {
    id: "luck_treasure",
    branch: "luck",
    tier: 4,
    maxRank: 10,
    pointCost: 4,
    requires: { id: "luck_fortune", rank: 2 },
    emoji: "💎",
    titleKey: "skills.node.luck_treasure.title",
    descKey: "skills.node.luck_treasure.desc"
  },
  luck_master: {
    id: "luck_master",
    branch: "luck",
    tier: 5,
    maxRank: 15,
    pointCost: 5,
    requires: { id: "luck_treasure", rank: 3 },
    emoji: "👑",
    titleKey: "skills.node.luck_master.title",
    descKey: "skills.node.luck_master.desc"
  }
};

export const SKILL_NODE_IDS = Object.keys(SKILL_NODES);

/** Steep RPG progression curve requiring substantial grind per level. */
export function xpForLevel(level = 1) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  return Math.round(950 + (lvl - 1) * 780 + Math.pow(lvl, 1.85) * 220);
}

export function normalizeSkillsState(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const level = Math.max(1, Math.floor(Number(src.level) || 1));
  const xp = Math.max(0, Math.floor(Number(src.xp) || 0));
  const hasExplicitPoints = src.points !== undefined && src.points !== null;
  const points = hasExplicitPoints ? Math.max(0, Math.floor(Number(src.points) || 0)) : 1;
  const unlocked = {};
  if (src.unlocked && typeof src.unlocked === "object") {
    for (const id of SKILL_NODE_IDS) {
      const r = Math.max(0, Math.min(SKILL_NODES[id].maxRank, Math.floor(Number(src.unlocked[id]) || 0)));
      if (r > 0) unlocked[id] = r;
    }
  }
  return { xp, level, points, unlocked };
}

export function applySkillXp(skillsState, amount) {
  const st = normalizeSkillsState(skillsState);
  const gain = Math.max(0, Math.round(Number(amount) || 0));
  if (gain <= 0) return { next: st, levelsGained: 0, gainedXp: 0 };

  let xp = st.xp + gain;
  let level = st.level;
  let points = st.points;
  let levelsGained = 0;

  while (xp >= xpForLevel(level)) {
    xp -= xpForLevel(level);
    level += 1;
    points += 1;
    levelsGained += 1;
  }

  return {
    next: { xp, level, points, unlocked: { ...st.unlocked } },
    levelsGained,
    gainedXp: gain
  };
}

/**
 * Compute point cost to raise a skill node to its next rank.
 * Higher categories, deeper tiers, and higher ranks cost more skill points.
 */
export function getSkillUpgradeCost(skillsState, skillId) {
  const node = SKILL_NODES[skillId];
  if (!node) return Infinity;
  const st = normalizeSkillsState(skillsState);
  const curRank = st.unlocked[skillId] || 0;
  const branchCost = SKILL_BRANCH_MAP[node.branch]?.pointCost || 1;
  const baseCost = Math.max(branchCost, Number(node.pointCost) || branchCost);
  const rankStep = Math.floor(curRank / 5);
  return baseCost + rankStep;
}

export function canUnlockSkill(skillsState, skillId) {
  const node = SKILL_NODES[skillId];
  if (!node) return false;
  const st = normalizeSkillsState(skillsState);
  const curRank = st.unlocked[skillId] || 0;
  if (curRank >= node.maxRank) return false;
  if (node.requires) {
    const reqRank = st.unlocked[node.requires.id] || 0;
    if (reqRank < node.requires.rank) return false;
  }
  const cost = getSkillUpgradeCost(st, skillId);
  return st.points >= cost;
}

export function getSkillBonuses(skillsState) {
  const st = normalizeSkillsState(skillsState);
  const u = st.unlocked;

  // Forge ranks
  const forgeBellows = u.forge_bellows || 0;
  const forgeTemper = u.forge_temper || 0;
  const forgeEconomy = u.forge_economy || 0;
  const forgeAnvil = u.forge_anvil || 0;
  const forgeGrand = u.forge_grandmaster || 0;

  // Farm ranks
  const farmGreen = u.farm_greenthumb || 0;
  const farmIrrig = u.farm_irrigation || 0;
  const farmHus = u.farm_husbandry || 0;
  const farmBou = u.farm_bounty || 0;
  const farmMaster = u.farm_harvest_master || 0;

  // Gather ranks
  const gatherPros = u.gather_prospector || 0;
  const gatherEnd = u.gather_endurance || 0;
  const gatherLum = u.gather_lumber || 0;
  const gatherFish = u.gather_fishing || 0;
  const gatherHaul = u.gather_hauler || 0;

  // Combat ranks
  const combatVig = u.combat_vigor || 0;
  const combatStr = u.combat_striking || 0;
  const combatCrit = u.combat_critical || 0;
  const combatCook = u.combat_cooking || 0;
  const combatWar = u.combat_warlord || 0;

  // Luck ranks
  const luckClov = u.luck_clover || 0;
  const luckPros = u.luck_prospector || 0;
  const luckFort = u.luck_fortune || 0;
  const luckTreas = u.luck_treasure || 0;
  const luckMast = u.luck_master || 0;

  const luckPct =
    3 +
    (st.level - 1) * 0.5 +
    luckClov * 1.5 +
    luckFort * 2.0 +
    luckTreas * 1.5 +
    luckMast * 2.5 +
    farmMaster * 1.5;

  const forgeSkillRank =
    Math.round((forgeBellows * 0.45 + forgeTemper * 0.55 + forgeGrand * 0.6) * 10) / 10;
  const craftSkillRank =
    Math.round((farmIrrig * 0.5 + farmBou * 0.5 + forgeAnvil * 0.6 + forgeGrand * 0.6) * 10) / 10;

  const extraToolPower = Math.floor(gatherPros / 4); // +1 every 4 ranks (max +3)
  const extraToolLootPct =
    Math.round((gatherPros * 1.5 + gatherLum * 1.5 + luckFort * 1.5) * 10) / 10;
  const gatherEnergySave = Math.floor(gatherEnd / 2); // +1 every 2 ranks (max +4)
  const carryCapacityBonusKg = Math.round(gatherHaul * 1.5 * 10) / 10; // +1.5kg/rank (max +15kg)

  const gatherXpMult =
    Math.round(
      (1 + farmGreen * 0.02 + farmIrrig * 0.015 + gatherPros * 0.015 + luckPros * 0.025) * 1000
    ) / 1000;

  return {
    level: st.level,
    xp: st.xp,
    nextXp: Math.round(xpForLevel(st.level)),
    points: st.points,
    unlocked: st.unlocked,
    luckPct: Math.round(luckPct * 10) / 10,
    forgeSkillRank,
    craftSkillRank,
    forgeZoneBonusPct: forgeBellows * 1,
    craftZoneBonusPct: forgeAnvil * 1,
    forgeSaveChancePct: forgeEconomy * 4,
    cropYieldBonus: Math.floor(farmGreen / 4) + Math.floor(farmMaster / 4),
    animalYieldBonus: Math.floor(farmHus / 3),
    feedDiscountPct: farmBou * 4,
    extraToolPower,
    extraToolLootPct,
    gatherEnergySave,
    carryCapacityBonusKg,
    miningPowerBonus: extraToolPower,
    woodYieldBonus: Math.floor(gatherLum / 3),
    fishingBonusPct: Math.round(gatherFish * 2.5 * 10) / 10,
    rareGatherChancePct: Math.round((gatherFish * 2 + luckTreas * 2.5) * 10) / 10,
    maxHpBonus: combatVig * 10 + combatWar * 3,
    attackDmgBonus: combatStr * 2 + combatWar * 2,
    cookingHealBonus: combatCook * 3,
    critChancePct: Math.round((combatCrit * 2.5 + combatWar * 1) * 10) / 10,
    gatherXpMult
  };
}

export function computeForgedPartRarity({ minigameScore = 50, luckPct = 5, forgeSkillRank = 0, rng = Math.random } = {}) {
  const clamped = Math.max(0, Math.min(100, Number(minigameScore) || 0));
  const luckBonus = Math.min(24, (Number(luckPct) || 0) * 0.38);
  const skillBonus = Math.min(22, (Number(forgeSkillRank) || 0) * 4);
  const rollVariance = (typeof rng === "function" ? rng() : 0.5) * 18;
  const total = clamped * 0.72 + luckBonus + skillBonus + rollVariance;

  if (clamped >= 70 && total >= 96) return "legendary";
  if (clamped >= 55 && total >= 80) return "epic";
  if (clamped >= 40 && total >= 62) return "rare";
  if (total >= 44) return "uncommon";
  return "common";
}

export function computeAssembledToolRarity(partRarities = []) {
  if (!Array.isArray(partRarities) || partRarities.length === 0) return "common";
  let sum = 0;
  let count = 0;
  for (const r of partRarities) {
    const spec = RARITIES[r] || RARITIES.common;
    sum += spec.rank;
    count += 1;
  }
  if (count === 0) return "common";
  const avgIdx = Math.max(0, Math.min(RARITY_ORDER.length - 1, Math.round(sum / count)));
  return RARITY_ORDER[avgIdx];
}

export function computeAssembledToolClass({ minigameScore = 50, luckPct = 5, craftSkillRank = 0, rng = Math.random } = {}) {
  const clamped = Math.max(0, Math.min(100, Number(minigameScore) || 0));
  const luckBonus = Math.min(25, (Number(luckPct) || 0) * 0.38);
  const skillBonus = Math.min(25, (Number(craftSkillRank) || 0) * 4.5);
  const rollVariance = (typeof rng === "function" ? rng() : 0.5) * 14;
  const classScore = clamped * 0.68 + luckBonus + skillBonus + rollVariance;

  let itemClass = "F";
  if (clamped >= 72 && classScore >= 98) itemClass = "SS";
  else if (clamped >= 58 && classScore >= 83) itemClass = "S";
  else if (clamped >= 45 && classScore >= 68) itemClass = "A";
  else if (classScore >= 52) itemClass = "B";
  else if (classScore >= 38) itemClass = "C";
  else if (classScore >= 24) itemClass = "D";

  return {
    itemClass,
    classScore: Math.round(classScore),
    minigameScore: Math.round(clamped),
    luckBonus: Math.round(luckBonus * 10) / 10,
    skillBonus: Math.round(skillBonus * 10) / 10
  };
}
