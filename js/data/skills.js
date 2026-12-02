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
  { id: "forge", i18nKey: "skills.branch.forge", color: "#ff7a29", icon: "forge" },
  { id: "craft", i18nKey: "skills.branch.craft", color: "#f5c518", icon: "anvil" },
  { id: "luck",  i18nKey: "skills.branch.luck",  color: "#59d17a", icon: "skills" }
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
    requires: { id: "forge_bellows", rank: 1 },
    emoji: "⚒️",
    titleKey: "skills.node.forge_temper.title",
    descKey: "skills.node.forge_temper.desc"
  },
  forge_economy: {
    id: "forge_economy",
    branch: "forge",
    tier: 3,
    maxRank: 2,
    requires: { id: "forge_temper", rank: 1 },
    emoji: "🪙",
    titleKey: "skills.node.forge_economy.title",
    descKey: "skills.node.forge_economy.desc"
  },

  // Branch 2: Assembly & Mastery (Minigame 2 - Tool Class)
  craft_precision: {
    id: "craft_precision",
    branch: "craft",
    tier: 1,
    maxRank: 3,
    requires: null,
    emoji: "🎯",
    titleKey: "skills.node.craft_precision.title",
    descKey: "skills.node.craft_precision.desc"
  },
  craft_ergonomics: {
    id: "craft_ergonomics",
    branch: "craft",
    tier: 2,
    maxRank: 3,
    requires: { id: "craft_precision", rank: 1 },
    emoji: "💎",
    titleKey: "skills.node.craft_ergonomics.title",
    descKey: "skills.node.craft_ergonomics.desc"
  },
  craft_masterwork: {
    id: "craft_masterwork",
    branch: "craft",
    tier: 3,
    maxRank: 2,
    requires: { id: "craft_ergonomics", rank: 1 },
    emoji: "👑",
    titleKey: "skills.node.craft_masterwork.title",
    descKey: "skills.node.craft_masterwork.desc"
  },

  // Branch 3: Luck & Gathering (Luck % + Skill XP)
  luck_clover: {
    id: "luck_clover",
    branch: "luck",
    tier: 1,
    maxRank: 5,
    requires: null,
    emoji: "🍀",
    titleKey: "skills.node.luck_clover.title",
    descKey: "skills.node.luck_clover.desc"
  },
  luck_prospector: {
    id: "luck_prospector",
    branch: "luck",
    tier: 2,
    maxRank: 3,
    requires: { id: "luck_clover", rank: 1 },
    emoji: "⛏️",
    titleKey: "skills.node.luck_prospector.title",
    descKey: "skills.node.luck_prospector.desc"
  },
  luck_fortune: {
    id: "luck_fortune",
    branch: "luck",
    tier: 3,
    maxRank: 2,
    requires: { id: "luck_prospector", rank: 1 },
    emoji: "🌟",
    titleKey: "skills.node.luck_fortune.title",
    descKey: "skills.node.luck_fortune.desc"
  }
};

export const SKILL_NODE_IDS = Object.keys(SKILL_NODES);

export function xpForLevel(level = 1) {
  const lvl = Math.max(1, Math.floor(Number(level) || 1));
  return 40 + (lvl - 1) * 35;
}

export function normalizeSkillsState(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const level = Math.max(1, Math.floor(Number(src.level) || 1));
  const xp = Math.max(0, Math.floor(Number(src.xp) || 0));
  // Default 1 starter skill point when skills object is freshly initialized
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

/**
 * Pure state transition for awarding Skill XP (supports multi-level-ups).
 */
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

  const craftPrecision = u.craft_precision || 0;
  const craftErgonomics = u.craft_ergonomics || 0;
  const craftMasterwork = u.craft_masterwork || 0;

  const luckClover = u.luck_clover || 0;
  const luckProspector = u.luck_prospector || 0;
  const luckFortune = u.luck_fortune || 0;

  const luckPct = 5 + (st.level - 1) * 2 + luckClover * 5 + luckFortune * 10;
  const forgeSkillRank = forgeBellows + forgeTemper * 1.4;
  const craftSkillRank = craftPrecision + craftMasterwork * 1.5;

  return {
    level: st.level,
    xp: st.xp,
    nextXp: xpForLevel(st.level),
    points: st.points,
    unlocked: st.unlocked,
    luckPct,
    forgeSkillRank,
    craftSkillRank,
    forgeZoneBonusPct: forgeBellows * 5,
    craftZoneBonusPct: craftPrecision * 5,
    forgeSaveChancePct: forgeEconomy * 15,
    extraToolLootPct: craftErgonomics * 8,
    extraToolPower: craftMasterwork >= 2 ? 1 : 0,
    gatherXpMult: 1 + luckProspector * 0.12
  };
}

/**
 * Compute Forged Part Rarity from the Parts Forging Minigame score (0..100),
 * player Luck %, and Forge Skill rank.
 */
export function computeForgedPartRarity({ minigameScore = 50, luckPct = 5, forgeSkillRank = 0, rng = Math.random } = {}) {
  const clamped = Math.max(0, Math.min(100, Number(minigameScore) || 0));
  const luckBonus = Math.min(28, (Number(luckPct) || 0) * 0.45);
  const skillBonus = Math.min(24, (Number(forgeSkillRank) || 0) * 4.5);
  const rollVariance = (typeof rng === "function" ? rng() : 0.5) * 18;
  const total = clamped * 0.72 + luckBonus + skillBonus + rollVariance;

  if (clamped >= 70 && total >= 98) return "legendary";
  if (clamped >= 55 && total >= 82) return "epic";
  if (clamped >= 40 && total >= 64) return "rare";
  if (total >= 45) return "uncommon";
  return "common";
}

/**
 * Compute Assembled Tool Rarity strictly from the rarities of the parts consumed.
 * Every part contributes its rarity rank (0..4); the resulting tool rarity is the
 * rounded average across all parts used.
 */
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

/**
 * Compute Assembled Tool Class ("D" .. "SS") from:
 * - Assembly minigame precision score (0..100)
 * - Player Luck (luckPct)
 * - Player Assembly Skill (craftSkillRank)
 */
export function computeAssembledToolClass({ minigameScore = 50, luckPct = 5, craftSkillRank = 0, rng = Math.random } = {}) {
  const clamped = Math.max(0, Math.min(100, Number(minigameScore) || 0));
  const luckBonus = Math.min(28, (Number(luckPct) || 0) * 0.42);
  const skillBonus = Math.min(28, (Number(craftSkillRank) || 0) * 5);
  const rollVariance = (typeof rng === "function" ? rng() : 0.5) * 14;
  const classScore = clamped * 0.68 + luckBonus + skillBonus + rollVariance;

  let itemClass = "D";
  if (clamped >= 72 && classScore >= 100) itemClass = "SS";
  else if (clamped >= 58 && classScore >= 85) itemClass = "S";
  else if (clamped >= 45 && classScore >= 70) itemClass = "A";
  else if (classScore >= 53) itemClass = "B";
  else if (classScore >= 36) itemClass = "C";

  return {
    itemClass,
    classScore: Math.round(classScore),
    minigameScore: Math.round(clamped),
    luckBonus: Math.round(luckBonus * 10) / 10,
    skillBonus: Math.round(skillBonus * 10) / 10
  };
}
