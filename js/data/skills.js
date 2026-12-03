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

export const CLASS_ORDER = ["D", "C", "B", "A", "S", "SS"];

export const TOOL_CLASSES = {
  D: {
    id: "D",
    rank: 0,
    color: "#9aa3ad",
    bg: "rgba(154, 163, 173, 0.12)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 0,
    i18nKey: "class.D"
  },
  C: {
    id: "C",
    rank: 1,
    color: "#d4dce6",
    bg: "rgba(212, 220, 230, 0.14)",
    powerBonus: 0,
    energySaveBonus: 0,
    lootBonusPct: 0,
    i18nKey: "class.C"
  },
  B: {
    id: "B",
    rank: 2,
    color: "#59d17a",
    bg: "rgba(89, 209, 122, 0.16)",
    powerBonus: 1,
    energySaveBonus: 0,
    lootBonusPct: 12,
    i18nKey: "class.B"
  },
  A: {
    id: "A",
    rank: 3,
    color: "#3fa9f5",
    bg: "rgba(63, 169, 245, 0.18)",
    powerBonus: 1,
    energySaveBonus: 1,
    lootBonusPct: 22,
    i18nKey: "class.A"
  },
  S: {
    id: "S",
    rank: 4,
    color: "#c56cf0",
    bg: "rgba(197, 108, 240, 0.20)",
    powerBonus: 2,
    energySaveBonus: 1,
    lootBonusPct: 35,
    i18nKey: "class.S"
  },
  SS: {
    id: "SS",
    rank: 5,
    color: "#f5c518",
    bg: "rgba(245, 197, 24, 0.24)",
    powerBonus: 3,
    energySaveBonus: 2,
    lootBonusPct: 55,
    i18nKey: "class.SS"
  }
};

export const SKILL_BRANCHES = [
  { id: "forge",  i18nKey: "skills.branch.forge",  color: "#ff7a29", icon: "forge" },
  { id: "farm",   i18nKey: "skills.branch.farm",   color: "#5ad64f", icon: "inv" },
  { id: "gather", i18nKey: "skills.branch.gather", color: "#3fa9f5", icon: "anvil" },
  { id: "combat", i18nKey: "skills.branch.combat", color: "#e74c3c", icon: "wallet" },
  { id: "luck",   i18nKey: "skills.branch.luck",   color: "#f5c518", icon: "skills" }
];

export const SKILL_NODES = {
  // Branch 1: Forge & Metallurgy (Minigame 1 - Parts Rarity)
  forge_bellows: {
    id: "forge_bellows",
    branch: "forge",
    tier: 1,
    maxRank: 3,
    requires: null,
    emoji: "🔥",
    titleKey: "skills.node.forge_bellows.title",
    descKey: "skills.node.forge_bellows.desc"
  },
  forge_temper: {
    id: "forge_temper",
    branch: "forge",
    tier: 2,
    maxRank: 3,
    requires: { id: "forge_bellows", rank: 2 },
    emoji: "⚒️",
    titleKey: "skills.node.forge_temper.title",
    descKey: "skills.node.forge_temper.desc"
  },
  forge_economy: {
    id: "forge_economy",
    branch: "forge",
    tier: 3,
    maxRank: 3,
    requires: { id: "forge_temper", rank: 2 },
    emoji: "🪙",
    titleKey: "skills.node.forge_economy.title",
    descKey: "skills.node.forge_economy.desc"
  },

  // Branch 2: Farming & Animal Care (Plantação & Animais)
  farm_greenthumb: {
    id: "farm_greenthumb",
    branch: "farm",
    tier: 1,
    maxRank: 3,
    requires: null,
    emoji: "🌾",
    titleKey: "skills.node.farm_greenthumb.title",
    descKey: "skills.node.farm_greenthumb.desc"
  },
  farm_husbandry: {
    id: "farm_husbandry",
    branch: "farm",
    tier: 2,
    maxRank: 3,
    requires: { id: "farm_greenthumb", rank: 2 },
    emoji: "🐄",
    titleKey: "skills.node.farm_husbandry.title",
    descKey: "skills.node.farm_husbandry.desc"
  },
  farm_bounty: {
    id: "farm_bounty",
    branch: "farm",
    tier: 3,
    maxRank: 3,
    requires: { id: "farm_husbandry", rank: 2 },
    emoji: "🧺",
    titleKey: "skills.node.farm_bounty.title",
    descKey: "skills.node.farm_bounty.desc"
  },

  // Branch 3: Gathering, Woodcutting & Mining (Coleta, Mineração & Pesca)
  gather_prospector: {
    id: "gather_prospector",
    branch: "gather",
    tier: 1,
    maxRank: 3,
    requires: null,
    emoji: "⛏️",
    titleKey: "skills.node.gather_prospector.title",
    descKey: "skills.node.gather_prospector.desc"
  },
  gather_lumber: {
    id: "gather_lumber",
    branch: "gather",
    tier: 2,
    maxRank: 3,
    requires: { id: "gather_prospector", rank: 2 },
    emoji: "🪓",
    titleKey: "skills.node.gather_lumber.title",
    descKey: "skills.node.gather_lumber.desc"
  },
  gather_fishing: {
    id: "gather_fishing",
    branch: "gather",
    tier: 3,
    maxRank: 3,
    requires: { id: "gather_lumber", rank: 2 },
    emoji: "🎣",
    titleKey: "skills.node.gather_fishing.title",
    descKey: "skills.node.gather_fishing.desc"
  },

  // Branch 4: Combat & Cooking (Luta, Dungeon & Culinária)
  combat_vigor: {
    id: "combat_vigor",
    branch: "combat",
    tier: 1,
    maxRank: 3,
    requires: null,
    emoji: "❤️",
    titleKey: "skills.node.combat_vigor.title",
    descKey: "skills.node.combat_vigor.desc"
  },
  combat_striking: {
    id: "combat_striking",
    branch: "combat",
    tier: 2,
    maxRank: 3,
    requires: { id: "combat_vigor", rank: 2 },
    emoji: "⚔️",
    titleKey: "skills.node.combat_striking.title",
    descKey: "skills.node.combat_striking.desc"
  },
  combat_cooking: {
    id: "combat_cooking",
    branch: "combat",
    tier: 3,
    maxRank: 3,
    requires: { id: "combat_striking", rank: 2 },
    emoji: "🍳",
    titleKey: "skills.node.combat_cooking.title",
    descKey: "skills.node.combat_cooking.desc"
  },

  // Branch 5: Luck & Fortune (Sorte & Fortuna)
  luck_clover: {
    id: "luck_clover",
    branch: "luck",
    tier: 1,
    maxRank: 4,
    requires: null,
    emoji: "🍀",
    titleKey: "skills.node.luck_clover.title",
    descKey: "skills.node.luck_clover.desc"
  },
  luck_fortune: {
    id: "luck_fortune",
    branch: "luck",
    tier: 2,
    maxRank: 3,
    requires: { id: "luck_clover", rank: 2 },
    emoji: "🌟",
    titleKey: "skills.node.luck_fortune.title",
    descKey: "skills.node.luck_fortune.desc"
  },
  luck_master: {
    id: "luck_master",
    branch: "luck",
    tier: 3,
    maxRank: 3,
    requires: { id: "luck_fortune", rank: 2 },
    emoji: "👑",
    titleKey: "skills.node.luck_master.title",
    descKey: "skills.node.luck_master.desc"
  }
};

export const SKILL_NODE_IDS = Object.keys(SKILL_NODES);

/** 5x steeper difficulty curve for high-level progression */
export function xpForLevel(level = 1) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  return 350 + (lvl - 1) * 280 + Math.pow(lvl, 1.4) * 65;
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

export function canUnlockSkill(skillsState, skillId) {
  const node = SKILL_NODES[skillId];
  if (!node) return false;
  const st = normalizeSkillsState(skillsState);
  if (st.points < 1) return false;
  const curRank = st.unlocked[skillId] || 0;
  if (curRank >= node.maxRank) return false;
  if (node.requires) {
    const reqRank = st.unlocked[node.requires.id] || 0;
    if (reqRank < node.requires.rank) return false;
  }
  return true;
}

export function getSkillBonuses(skillsState) {
  const st = normalizeSkillsState(skillsState);
  const u = st.unlocked;

  const forgeBellows = u.forge_bellows || 0;
  const forgeTemper = u.forge_temper || 0;
  const forgeEconomy = u.forge_economy || 0;

  const farmGreen = u.farm_greenthumb || 0;
  const farmHus = u.farm_husbandry || 0;
  const farmBou = u.farm_bounty || 0;

  const gatherPros = u.gather_prospector || 0;
  const gatherLum = u.gather_lumber || 0;
  const gatherFish = u.gather_fishing || 0;

  const combatVig = u.combat_vigor || 0;
  const combatStr = u.combat_striking || 0;
  const combatCook = u.combat_cooking || 0;

  const luckClov = u.luck_clover || 0;
  const luckFort = u.luck_fortune || 0;
  const luckMast = u.luck_master || 0;

  const luckPct = 4 + (st.level - 1) * 1.5 + luckClov * 4 + luckFort * 7 + luckMast * 10;
  const forgeSkillRank = forgeBellows + forgeTemper * 1.3;
  const craftSkillRank = farmGreen + farmBou * 1.4;

  return {
    level: st.level,
    xp: st.xp,
    nextXp: Math.round(xpForLevel(st.level)),
    points: st.points,
    unlocked: st.unlocked,
    luckPct: Math.round(luckPct * 10) / 10,
    forgeSkillRank,
    craftSkillRank,
    forgeZoneBonusPct: forgeBellows * 4,
    forgeSaveChancePct: forgeEconomy * 12,
    cropYieldBonus: farmGreen * 1,
    animalYieldBonus: farmHus * 1,
    feedDiscountPct: farmBou * 10,
    extraToolPower: gatherPros * 1,
    extraToolLootPct: gatherPros * 4 + gatherFish * 5,
    miningPowerBonus: gatherPros * 1,
    woodYieldBonus: gatherLum * 1,
    fishingBonusPct: gatherFish * 6,
    rareGatherChancePct: gatherFish * 5,
    maxHpBonus: combatVig * 25,
    attackDmgBonus: combatStr * 4,
    cookingHealBonus: combatCook * 5,
    critChancePct: combatCook * 6,
    gatherXpMult: 1 + (gatherPros + farmGreen) * 0.05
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

  let itemClass = "D";
  if (clamped >= 72 && classScore >= 98) itemClass = "SS";
  else if (clamped >= 58 && classScore >= 83) itemClass = "S";
  else if (clamped >= 45 && classScore >= 68) itemClass = "A";
  else if (classScore >= 52) itemClass = "B";
  else if (classScore >= 35) itemClass = "C";

  return {
    itemClass,
    classScore: Math.round(classScore),
    minigameScore: Math.round(clamped),
    luckBonus: Math.round(luckBonus * 10) / 10,
    skillBonus: Math.round(skillBonus * 10) / 10
  };
}
