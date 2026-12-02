// Pickaxes & Axes crafted or bought at the Blacksmith (Ferreiro).
// Valid RTDB inventory keys: "tool_pickaxe_<tier>" and "tool_axe_<tier>".

export const TOOLS = {
  // ── Picaretas (Pickaxes) ────────────────────────────────────
  tool_pickaxe_wood: {
    id: "tool_pickaxe_wood",
    category: "pickaxe",
    tier: "wood",
    rank: 1,
    emoji: "⛏️",
    badgeEmoji: "🪵",
    bladeColor: "#a67c52",
    bladeHi: "#d4b08c",
    i18nKey: "tool.pickaxe_wood",
    power: 2,
    energySave: 0,
    lootBonusPct: 10,
    buyBronze: 60,
    craftFeeBronze: 15,
    recipe: { wood_pine: 4 }
  },
  tool_pickaxe_iron: {
    id: "tool_pickaxe_iron",
    category: "pickaxe",
    tier: "iron",
    rank: 2,
    emoji: "⛏️",
    badgeEmoji: "⛓️",
    bladeColor: "#b0bec5",
    bladeHi: "#ffffff",
    i18nKey: "tool.pickaxe_iron",
    power: 3,
    energySave: 1,
    lootBonusPct: 25,
    buyBronze: 220,
    craftFeeBronze: 40,
    recipe: { ore_iron: 3, ore_coal: 3, wood_oak: 2 }
  },
  tool_pickaxe_gold: {
    id: "tool_pickaxe_gold",
    category: "pickaxe",
    tier: "gold",
    rank: 3,
    emoji: "⛏️",
    badgeEmoji: "🥇",
    bladeColor: "#f5c518",
    bladeHi: "#fff7b2",
    i18nKey: "tool.pickaxe_gold",
    power: 4,
    energySave: 2,
    lootBonusPct: 45,
    buyBronze: 650,
    craftFeeBronze: 90,
    recipe: { ore_gold: 3, ore_silver: 3, wood_mahogany: 2 }
  },
  tool_pickaxe_diamond: {
    id: "tool_pickaxe_diamond",
    category: "pickaxe",
    tier: "diamond",
    rank: 4,
    emoji: "⛏️",
    badgeEmoji: "💎",
    bladeColor: "#00e5ff",
    bladeHi: "#e0ffff",
    i18nKey: "tool.pickaxe_diamond",
    power: 5,
    energySave: 3,
    lootBonusPct: 75,
    buyBronze: 1500,
    craftFeeBronze: 180,
    recipe: { ore_diamond: 2, ore_gold: 3, wood_elder: 2 }
  },

  // ── Machados (Axes) ─────────────────────────────────────────
  tool_axe_wood: {
    id: "tool_axe_wood",
    category: "axe",
    tier: "wood",
    rank: 1,
    emoji: "🪓",
    badgeEmoji: "🪵",
    bladeColor: "#9c7a54",
    bladeHi: "#d4b08c",
    i18nKey: "tool.axe_wood",
    power: 2,
    energySave: 0,
    lootBonusPct: 10,
    buyBronze: 55,
    craftFeeBronze: 10,
    recipe: { wood_pine: 3, ore_copper: 2 }
  },
  tool_axe_iron: {
    id: "tool_axe_iron",
    category: "axe",
    tier: "iron",
    rank: 2,
    emoji: "🪓",
    badgeEmoji: "⛓️",
    bladeColor: "#cfd8dc",
    bladeHi: "#ffffff",
    i18nKey: "tool.axe_iron",
    power: 3,
    energySave: 1,
    lootBonusPct: 25,
    buyBronze: 210,
    craftFeeBronze: 35,
    recipe: { ore_iron: 3, wood_oak: 3, ore_coal: 2 }
  },
  tool_axe_gold: {
    id: "tool_axe_gold",
    category: "axe",
    tier: "gold",
    rank: 3,
    emoji: "🪓",
    badgeEmoji: "🥇",
    bladeColor: "#f5c518",
    bladeHi: "#fff7b2",
    i18nKey: "tool.axe_gold",
    power: 4,
    energySave: 2,
    lootBonusPct: 45,
    buyBronze: 620,
    craftFeeBronze: 85,
    recipe: { ore_gold: 3, wood_mahogany: 3, ore_silver: 2 }
  },
  tool_axe_diamond: {
    id: "tool_axe_diamond",
    category: "axe",
    tier: "diamond",
    rank: 4,
    emoji: "🪓",
    badgeEmoji: "💎",
    bladeColor: "#00e5ff",
    bladeHi: "#e0ffff",
    i18nKey: "tool.axe_diamond",
    power: 5,
    energySave: 3,
    lootBonusPct: 75,
    buyBronze: 1450,
    craftFeeBronze: 170,
    recipe: { ore_diamond: 2, wood_elder: 3, ore_gold: 2 }
  }
};

export const TOOL_IDS = Object.keys(TOOLS);
export const PICKAXE_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "pickaxe");
export const AXE_IDS = TOOL_IDS.filter((id) => TOOLS[id].category === "axe");

export function getToolSpec(toolId, expectedCategory = null) {
  if (!toolId || typeof toolId !== "string") return null;
  const spec = TOOLS[toolId] || null;
  if (!spec) return null;
  if (expectedCategory && spec.category !== expectedCategory) return null;
  return spec;
}

export function getBestOwnedTool(invMap = {}, category = "pickaxe") {
  const list = category === "axe" ? AXE_IDS : PICKAXE_IDS;
  let best = null;
  for (const id of list) {
    if ((Number(invMap?.[id]) || 0) > 0) {
      const spec = TOOLS[id];
      if (!best || spec.rank > best.rank) best = spec;
    }
  }
  return best;
}

export function getEffectiveActionStats(category, baseEnergyCost, toolId = null) {
  const spec = getToolSpec(toolId, category);
  const base = Math.max(1, Number(baseEnergyCost) || 1);
  if (!spec) {
    return {
      tool: null,
      power: 1,
      energyCost: base,
      energySave: 0,
      lootBonusPct: 0
    };
  }
  return {
    tool: spec,
    power: spec.power,
    energyCost: Math.max(1, base - spec.energySave),
    energySave: spec.energySave,
    lootBonusPct: spec.lootBonusPct
  };
}

export function canCraftTool(toolId, invMap = {}, bronzeBalance = 0) {
  const spec = getToolSpec(toolId);
  if (!spec) return false;
  if ((Number(bronzeBalance) || 0) < (Number(spec.craftFeeBronze) || 0)) return false;
  for (const [resId, reqQty] of Object.entries(spec.recipe || {})) {
    if ((Number(invMap?.[resId]) || 0) < (Number(reqQty) || 0)) return false;
  }
  return true;
}
