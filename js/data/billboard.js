// Shared City Billboard & Bazaar Marquee advertising catalog, expiration, 2x priority weighting,
// 30-second rotation cadence, and visual theme/icon customization.
export const DAY_MS = 24 * 60 * 60 * 1000;
export const BILLBOARD_AD_ROTATION_SECONDS = 30;

export const BILLBOARD_PACKAGES = [
  { id: "1d_normal",    days: 1,  priority: false, priceBronze: 150 },
  { id: "1d_priority",  days: 1,  priority: true,  priceBronze: 240 },
  { id: "7d_normal",    days: 7,  priority: false, priceBronze: 700 },
  { id: "7d_priority",  days: 7,  priority: true,  priceBronze: 1300 },
  { id: "15d_normal",   days: 15, priority: false, priceBronze: 1450 },
  { id: "15d_priority", days: 15, priority: true,  priceBronze: 2800 },
  { id: "30d_normal",   days: 30, priority: false, priceBronze: 2750 },
  { id: "30d_priority", days: 30, priority: true,  priceBronze: 5500 }
];

export const BILLBOARD_PACKAGE_MAP = Object.fromEntries(
  BILLBOARD_PACKAGES.map((p) => [p.id, p])
);

export function getBillboardPackage(packageId) {
  return BILLBOARD_PACKAGE_MAP[String(packageId || "")] || null;
}

// ── Selectable Billboard Ad Designs with Tiered Additional Costs ─
export const BILLBOARD_DESIGNS = [
  {
    id: "bronze_classic",
    nameKey: "pm.designBronze",
    extraBronze: 10,
    border: "#c8773f",
    badge: "🥉 +10",
    color: "#e09e6f",
    accent: "#ffbe8a"
  },
  {
    id: "silver_neon",
    nameKey: "pm.designSilver",
    extraBronze: 20,
    border: "#38bdf8",
    badge: "🥈 +20",
    color: "#7dd3fc",
    accent: "#bae6fd"
  },
  {
    id: "gold_imperial",
    nameKey: "pm.designGold",
    extraBronze: 30,
    border: "#f5c518",
    badge: "🥇 +30",
    color: "#ffd84d",
    accent: "#fff3a8"
  }
];

export const BILLBOARD_DESIGN_MAP = Object.fromEntries(
  BILLBOARD_DESIGNS.map((d) => [d.id, d])
);

export function getBillboardDesign(designId) {
  return BILLBOARD_DESIGN_MAP[String(designId || "")] || BILLBOARD_DESIGNS[0];
}

export function formatBillboardReference(ref) {
  if (!ref || typeof ref !== "object" || !ref.item) return null;
  return {
    type: ref.type === "order" ? "order" : "listing",
    id: String(ref.id || "").slice(0, 64),
    item: String(ref.item || "").slice(0, 64),
    qty: Math.max(1, Math.min(1000, Number(ref.qty) || 1)),
    price: Math.max(1, Math.min(10_000_000, Number(ref.price) || 1)),
    currency: ["bronze", "silver", "gold"].includes(ref.currency) ? ref.currency : "bronze"
  };
}

// ── Pre-prepared Ad Styles & Banner Themes ──────────────────────
export const BILLBOARD_THEMES = [
  {
    id: "promo",
    tag: "🔥 PROMOÇÃO",
    badgeText: "PROMOÇÃO",
    labelKey: "pm.themePromo",
    color: "#ff3b30",
    badgeBg: "#c91a14",
    accent: "#ff948f",
    defaultIcon: "fire"
  },
  {
    id: "super_deal",
    tag: "⚡ SUPER OFERTA",
    badgeText: "SUPER OFERTA",
    labelKey: "pm.themeSuperDeal",
    color: "#ffd54f",
    badgeBg: "#b8860b",
    accent: "#fff5b8",
    defaultIcon: "star"
  },
  {
    id: "mining",
    tag: "⛏️ MINÉRIO & PICARETA",
    badgeText: "MINÉRIO & PICARETA",
    labelKey: "pm.themeMining",
    color: "#1ec7e6",
    badgeBg: "#0b667a",
    accent: "#a8f3ff",
    defaultIcon: "tool_pickaxe_gold"
  },
  {
    id: "blacksmith",
    tag: "⚔️ FORJA & COMBATE",
    badgeText: "FORJA & COMBATE",
    labelKey: "pm.themeBlacksmith",
    color: "#ff6a1a",
    badgeBg: "#a83503",
    accent: "#ffd0b8",
    defaultIcon: "tool_sword_gold"
  },
  {
    id: "farming",
    tag: "🌾 COLHEITAS & QUINTA",
    badgeText: "COLHEITAS & QUINTA",
    labelKey: "pm.themeFarming",
    color: "#59d17a",
    badgeBg: "#1b6935",
    accent: "#b8ffd0",
    defaultIcon: "crop_corn"
  },
  {
    id: "forest",
    tag: "🪓 MADEIRAS & FLORESTA",
    badgeText: "MADEIRAS & FLORESTA",
    labelKey: "pm.themeForest",
    color: "#c2884a",
    badgeBg: "#693d16",
    accent: "#edd3b9",
    defaultIcon: "tool_axe_gold"
  },
  {
    id: "fishing",
    tag: "🎣 PESCA & RARIDADES",
    badgeText: "PESCA & RARIDADES",
    labelKey: "pm.themeFishing",
    color: "#3a8bd9",
    badgeBg: "#124b82",
    accent: "#b8deff",
    defaultIcon: "tool_rod_gold"
  },
  {
    id: "exchange",
    tag: "💰 CÂMBIO & MOEDAS",
    badgeText: "CÂMBIO & MOEDAS",
    labelKey: "pm.themeExchange",
    color: "#f5c518",
    badgeBg: "#997300",
    accent: "#fffae0",
    defaultIcon: "gold"
  },
  {
    id: "general",
    tag: "🧺 BAZAR DOS JOGADORES",
    badgeText: "BAZAR DOS JOGADORES",
    labelKey: "pm.themeGeneral",
    color: "#80f0a4",
    badgeBg: "#1a5233",
    accent: "#d4ffe3",
    defaultIcon: "bag"
  }
];

export const BILLBOARD_THEME_MAP = Object.fromEntries(
  BILLBOARD_THEMES.map((t) => [t.id, t])
);

export function getBillboardTheme(themeId) {
  return BILLBOARD_THEME_MAP[String(themeId || "")] || BILLBOARD_THEMES[0];
}

// ── Selectable In-Game Icons ────────────────────────────────────
export const BILLBOARD_ICONS = [
  // Tools
  { id: "tool_pickaxe_gold", labelKey: "tool.pickaxe_gold", emoji: "⛏️", itemId: "tool_pickaxe_gold" },
  { id: "tool_pickaxe_diamond", labelKey: "tool.pickaxe_diamond", emoji: "💎⛏️", itemId: "tool_pickaxe_diamond" },
  { id: "tool_axe_gold", labelKey: "tool.axe_gold", emoji: "🪓", itemId: "tool_axe_gold" },
  { id: "tool_sword_gold", labelKey: "tool.sword_gold", emoji: "⚔️", itemId: "tool_sword_gold" },
  { id: "tool_rod_gold", labelKey: "tool.rod_gold", emoji: "🎣", itemId: "tool_rod_gold" },
  { id: "tool_armor_iron", labelKey: "tool.armor_iron", emoji: "🛡️", itemId: "tool_armor_iron" },

  // Minerals & Metals
  { id: "ore_diamond", labelKey: "res.ore_diamond", emoji: "💎", itemId: "ore_diamond" },
  { id: "ore_gold", labelKey: "res.ore_gold", emoji: "🥇", itemId: "ore_gold" },
  { id: "ore_silver", labelKey: "res.ore_silver", emoji: "🥈", itemId: "ore_silver" },
  { id: "ore_iron", labelKey: "res.ore_iron", emoji: "⛓️", itemId: "ore_iron" },
  { id: "ore_coal", labelKey: "res.ore_coal", emoji: "🪨", itemId: "ore_coal" },
  { id: "part_gold_ingot", labelKey: "part.gold_ingot", emoji: "🪙", itemId: "part_gold_ingot" },

  // Woods & Crops
  { id: "wood_mahogany", labelKey: "res.wood_mahogany", emoji: "🪵", itemId: "wood_mahogany" },
  { id: "wood_pine", labelKey: "res.wood_pine", emoji: "🌲", itemId: "wood_pine" },
  { id: "crop_corn", labelKey: "crop.corn", emoji: "🌽", itemId: "crop_corn" },
  { id: "crop_pineapple", labelKey: "crop.pineapple", emoji: "🍍", itemId: "crop_pineapple" },
  { id: "seed_corn", labelKey: "seed.corn", emoji: "🌱", itemId: "seed_corn" },
  { id: "fish_golden", labelKey: "res.fish_golden", emoji: "🐠", itemId: "fish_golden" },

  // Emblems & Symbols
  { id: "fire", labelKey: "pm.iconFire", emoji: "🔥" },
  { id: "star", labelKey: "pm.iconStar", emoji: "⭐" },
  { id: "gold", labelKey: "cur.gold", emoji: "👑", currency: "gold" },
  { id: "bronze", labelKey: "cur.bronze", emoji: "🥉", currency: "bronze" },
  { id: "bag", labelKey: "pm.iconBag", emoji: "🧺" }
];

export const BILLBOARD_ICON_MAP = Object.fromEntries(
  BILLBOARD_ICONS.map((i) => [i.id, i])
);

export function getBillboardIcon(iconId) {
  return BILLBOARD_ICON_MAP[String(iconId || "")] || BILLBOARD_ICONS[0];
}

export function getBillboardAdEmoji(iconId) {
  const icon = BILLBOARD_ICON_MAP[String(iconId || "")];
  return icon ? icon.emoji : "📢";
}

export function getBillboardAdExpiresAt(ad) {
  if (!ad || typeof ad !== "object") return 0;
  const exp = Number(ad.expiresAt);
  if (Number.isFinite(exp) && exp > 0) return exp;
  const createdAt = Number(ad.createdAt) || 0;
  const days = Number(ad.days) > 0 ? Number(ad.days) : 1;
  return createdAt > 0 ? createdAt + days * DAY_MS : 0;
}

export function isBillboardAdActive(ad, nowMs = Date.now()) {
  if (!ad || typeof ad !== "object") return false;
  if (typeof ad.text !== "string" || ad.text.trim().length < 3) return false;
  const exp = getBillboardAdExpiresAt(ad);
  return exp > nowMs;
}

export function getActiveBillboardAds(billboardAds, nowMs = Date.now()) {
  const list = Array.isArray(billboardAds)
    ? billboardAds
    : (billboardAds && typeof billboardAds === "object" ? Object.values(billboardAds) : []);
  return list
    .filter((ad) => isBillboardAdActive(ad, nowMs))
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

/**
 * Builds the display playlist for both the giant Town Billboard and the Bazaar Marquee.
 * Priority ads are scheduled 2x per rotation cycle vs 1x for non-priority ads.
 */
export function buildWeightedBillboardPlaylist(billboardAds, nowMs = Date.now()) {
  const active = getActiveBillboardAds(billboardAds, nowMs);
  if (active.length === 0) return [];
  const playlist = [];
  for (const ad of active) {
    playlist.push(ad);
  }
  for (const ad of active) {
    if (ad.priority) playlist.push(ad);
  }
  return playlist;
}

export function formatRemainingAdDuration(expiresAt, nowMs = Date.now()) {
  const remMs = Math.max(0, Number(expiresAt) - nowMs);
  if (remMs <= 0) return "0m";
  const totalMin = Math.ceil(remMs / 60000);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}
