// Inventory item helpers. Item ids:
// "seed_<crop>", "crop_<crop>", "ore_<name>", "wood_<name>", "animal_<name>",
// "part_<name>[--<rarity>]", "tool_<type>_<tier>[--<rarity>--<class>]".
import { CROPS, CROP_IDS } from "./crops.js";
import { RESOURCES, RESOURCE_IDS } from "./resources.js";
import { DISHES, DISH_IDS } from "./dishes.js";
import { FOOD_ITEMS, FOOD_ITEM_IDS } from "./consumables.js";
import { PARTS, PART_IDS, TOOLS, TOOL_IDS, parsePartId, parseToolId } from "./tools.js";
import { BACKPACKS, BACKPACK_IDS, getBackpackSpec } from "./weight.js";
import { RARITIES, TOOL_CLASSES } from "./skills.js";
import {
  svgResourceIcon,
  svgPartIcon,
  svgToolIcon,
  svgBackpackIcon,
  svgCropIcon,
  svgSeedIcon,
  svgDishIcon,
  svgFoodIcon,
  FALLBACK_BOX_SVG
} from "./icons.js";
import { t } from "../i18n.js";

export const seedId = (crop) => `seed_${crop}`;
export const cropItemId = (crop) => `crop_${crop}`;

export function parseItem(id) {
  const key = String(id || "");
  if (BACKPACKS[key]) {
    return { kind: "backpack", category: "backpack", backpack: key };
  }
  if (FOOD_ITEMS[key]) {
    return { kind: "food", category: "food", food: key };
  }
  if (DISHES[key]) {
    return { kind: "dish", category: "dish", dish: key };
  }
  if (RESOURCES[key]) {
    const r = RESOURCES[key];
    return { kind: "resource", category: r.category, resource: key };
  }
  const partParsed = parsePartId(key);
  if (partParsed) {
    const pt = PARTS[partParsed.baseId];
    if (!partParsed.isVariant) {
      return { kind: "part", category: pt.category, part: key };
    }
    return { kind: "part", category: pt.category, part: partParsed.baseId, rarity: partParsed.rarity, variantId: key };
  }
  const toolParsed = parseToolId(key);
  if (toolParsed) {
    const tl = TOOLS[toolParsed.baseId];
    if (!toolParsed.isVariant) {
      return { kind: "tool", category: tl.category, tool: key };
    }
    return {
      kind: "tool",
      category: tl.category,
      tool: toolParsed.baseId,
      rarity: toolParsed.rarity,
      itemClass: toolParsed.itemClass,
      variantId: key
    };
  }
  const [kind, crop] = key.split("_");
  return CROPS[crop] && (kind === "seed" || kind === "crop") ? { kind, crop } : null;
}

/** Rich inline SVG markup for HTML UI cards, slots, and badges. */
export function itemIcon(id) {
  const it = parseItem(id);
  if (!it) return FALLBACK_BOX_SVG;
  if (it.kind === "backpack") return svgBackpackIcon(it.backpack) || FALLBACK_BOX_SVG;
  if (it.kind === "food") return svgFoodIcon(it.food) || FALLBACK_BOX_SVG;
  if (it.kind === "dish") return svgDishIcon(it.dish) || FALLBACK_BOX_SVG;
  if (it.kind === "resource") return svgResourceIcon(it.resource) || FALLBACK_BOX_SVG;
  if (it.kind === "part") {
    const svg = svgPartIcon(it.part) || FALLBACK_BOX_SVG;
    if (it.rarity && it.rarity !== "common") {
      return `<span class="gi-wrap gi-rarity-${it.rarity}">${svg}</span>`;
    }
    return svg;
  }
  if (it.kind === "tool") {
    const tl = TOOLS[it.tool];
    const svg = svgToolIcon(tl.category, tl.tier) || FALLBACK_BOX_SVG;
    if (it.rarity && it.rarity !== "common") {
      return `<span class="gi-wrap gi-rarity-${it.rarity}">${svg}</span>`;
    }
    return svg;
  }
  return it.kind === "seed"
    ? (svgSeedIcon(it.crop) || FALLBACK_BOX_SVG)
    : (svgCropIcon(it.crop) || FALLBACK_BOX_SVG);
}

/** Plain-text Unicode emoji for canvas fillText, toast notifications, and <option> labels. */
export function itemEmoji(id) {
  const it = parseItem(id);
  if (!it) return "📦";
  if (it.kind === "backpack") return "🎒";
  if (it.kind === "food") return FOOD_ITEMS[it.food].emoji;
  if (it.kind === "dish") return DISHES[it.dish].emoji;
  if (it.kind === "resource") return RESOURCES[it.resource].emoji;
  if (it.kind === "part") return PARTS[it.part].emoji;
  if (it.kind === "tool") return `${TOOLS[it.tool].badgeEmoji}${TOOLS[it.tool].emoji}`;
  return it.kind === "seed" ? `🌱${CROPS[it.crop].emoji}` : CROPS[it.crop].emoji;
}

export function itemName(id) {
  const it = parseItem(id);
  if (!it) return id;
  if (it.kind === "backpack") {
    const bp = getBackpackSpec(it.backpack);
    return bp ? t(bp.i18nKey) : id;
  }
  if (it.kind === "food") return t(FOOD_ITEMS[it.food].i18nKey);
  if (it.kind === "dish") return t(DISHES[it.dish].i18nKey);
  if (it.kind === "resource") return t(RESOURCES[it.resource].i18nKey);
  if (it.kind === "part") {
    const baseName = t(PARTS[it.part].i18nKey);
    if (it.rarity && RARITIES[it.rarity]) {
      return `${baseName} (${t(RARITIES[it.rarity].i18nKey)})`;
    }
    return baseName;
  }
  if (it.kind === "tool") {
    const baseName = t(TOOLS[it.tool].i18nKey);
    if (it.variantId) {
      const rarLabel = t((RARITIES[it.rarity] || RARITIES.common).i18nKey);
      const clsLabel = t("smith.classShort", { cls: it.itemClass || "F" });
      return `${baseName} (${rarLabel} · ${clsLabel})`;
    }
    return baseName;
  }
  const name = t(`crop.${it.crop}`);
  return it.kind === "seed" ? t("item.seedOf", { name }) : name;
}

export const ALL_ITEM_IDS = [
  ...CROP_IDS.flatMap((c) => [seedId(c), cropItemId(c)]),
  ...RESOURCE_IDS,
  ...FOOD_ITEM_IDS,
  ...DISH_IDS,
  ...PART_IDS,
  ...TOOL_IDS,
  ...BACKPACK_IDS
];

export function listSellableItems(invMap = {}) {
  const baseSet = new Set(ALL_ITEM_IDS);
  const owned = [];
  for (const id of ALL_ITEM_IDS) {
    if ((Number(invMap?.[id]) || 0) > 0) owned.push(id);
  }
  for (const [id, qty] of Object.entries(invMap || {})) {
    if ((Number(qty) || 0) > 0 && !baseSet.has(id) && parseItem(id)) {
      owned.push(id);
    }
  }
  return owned;
}

