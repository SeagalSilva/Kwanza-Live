// Blacksmith crafting, buying, and equipping logic (Pickaxes & Axes) with Rarity & Class.
import { S, inv, bal } from "../state.js";
import { emit } from "../bus.js";
import { increment } from "../firebase.js";
import {
  PARTS,
  TOOLS,
  getPartSpec,
  canCraftPart,
  getToolSpec,
  canCraftTool,
  isBlacksmithBuyableTool,
  makePartVariantId,
  makeToolVariantId,
  resolvePartConsumption
} from "../data/tools.js";
import {
  RARITIES,
  computeForgedPartRarity,
  computeAssembledToolRarity,
  computeAssembledToolClass
} from "../data/skills.js";
import { itemName } from "../data/items.js";
import { getPlayerSkillSummary, buildSkillXpUpdate } from "./skills.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "./db.js";
import { playAnvilForge, playCoin, playEnterBuilding, playPreciousGem } from "./audio.js";

export { resolvePartConsumption };

export async function refinePart(partId, { minigameScore = 50 } = {}) {
  const spec = getPartSpec(partId);
  if (!spec || !S.uid) return { ok: false };

  const baseId = spec.baseId;
  if (!canCraftPart(baseId, S.save?.inv || {}, bal("bronze"))) {
    toast(t("msg.notEnough"), "bad");
    return { ok: false };
  }

  const skills = getPlayerSkillSummary();
  const rarity = computeForgedPartRarity({
    minigameScore,
    luckPct: skills.luckPct,
    forgeSkillRank: skills.forgeSkillRank
  });
  const variantId = makePartVariantId(baseId, rarity);
  const gain = Math.max(1, Number(spec.yieldQty) || 1);
  const savedFee = skills.forgeSaveChancePct > 0 && Math.random() * 100 < skills.forgeSaveChancePct;
  const feePaid = savedFee ? 0 : spec.craftFeeBronze;

  const xpAmount = 14 + ((RARITIES[rarity]?.rank || 0) * 5);
  const xpPlan = buildSkillXpUpdate(S.uid, xpAmount);

  const updates = {
    ...xpPlan.updates,
    [savePath(S.uid, `inv/${variantId}`)]: increment(gain)
  };
  if (feePaid > 0) {
    updates[savePath(S.uid, "wallet/bronze")] = increment(-feePaid);
  }
  for (const [resId, qty] of Object.entries(spec.recipe || {})) {
    if (qty > 0) {
      updates[savePath(S.uid, `inv/${resId}`)] = increment(-qty);
    }
  }

  const ok = await commit(updates);
  if (ok) {
    S.save.skills = xpPlan.nextSkills;
    emit("save");
    playAnvilForge();
    const rarName = t((RARITIES[rarity] || RARITIES.common).i18nKey);
    toast(t("smith.refinedRaritySuccess", {
      qty: gain,
      part: t(spec.i18nKey),
      rarity: rarName,
      xp: xpPlan.gainedXp
    }), "good", 4200);
    if (xpPlan.levelsGained > 0) {
      playPreciousGem();
      toast(t("skills.levelUpToast", { level: xpPlan.nextSkills.level, points: xpPlan.levelsGained }), "good", 4500);
    }
    return {
      ok: true,
      variantId,
      baseId,
      rarity,
      qty: gain,
      savedFee,
      gainedXp: xpPlan.gainedXp,
      levelsGained: xpPlan.levelsGained,
      minigameScore
    };
  }
  return { ok: false };
}

export async function craftTool(toolId, { minigameScore = 50, chosenVariants = null } = {}) {
  const baseSpec = TOOLS[toolId];
  if (!baseSpec || !S.uid) return { ok: false };

  const invMap = S.save?.inv || {};
  if (!canCraftTool(toolId, invMap, bal("bronze"))) {
    toast(t("msg.notEnough"), "bad");
    return { ok: false };
  }

  const consumption = resolvePartConsumption(baseSpec.recipe, invMap, chosenVariants);
  if (!consumption) {
    toast(t("msg.notEnough"), "bad");
    return { ok: false };
  }

  const skills = getPlayerSkillSummary();
  const rarity = computeAssembledToolRarity(consumption.usedRarities);
  const classRoll = computeAssembledToolClass({
    minigameScore,
    luckPct: skills.luckPct,
    craftSkillRank: skills.craftSkillRank
  });
  const itemClass = classRoll.itemClass;
  const variantId = makeToolVariantId(toolId, rarity, itemClass);
  const fullSpec = getToolSpec(variantId);

  const xpAmount = 26 + ((RARITIES[rarity]?.rank || 0) * 8) + (["A", "S", "SS"].includes(itemClass) ? 12 : 0);
  const xpPlan = buildSkillXpUpdate(S.uid, xpAmount);

  const updates = {
    ...xpPlan.updates,
    [savePath(S.uid, `inv/${variantId}`)]: increment(1)
  };
  if (baseSpec.craftFeeBronze > 0) {
    updates[savePath(S.uid, "wallet/bronze")] = increment(-baseSpec.craftFeeBronze);
  }
  for (const [partVarId, qty] of Object.entries(consumption.deductions)) {
    if (qty > 0) {
      updates[savePath(S.uid, `inv/${partVarId}`)] = increment(-qty);
    }
  }

  const ok = await commit(updates);
  if (ok) {
    S.save.skills = xpPlan.nextSkills;
    emit("save");
    playAnvilForge();
    const rarLabel = t((RARITIES[rarity] || RARITIES.common).i18nKey);
    toast(t("smith.forgedOutcomeToast", {
      tool: t(baseSpec.i18nKey),
      rarity: rarLabel,
      cls: itemClass,
      xp: xpPlan.gainedXp
    }), "good", 4800);
    if (xpPlan.levelsGained > 0) {
      playPreciousGem();
      toast(t("skills.levelUpToast", { level: xpPlan.nextSkills.level, points: xpPlan.levelsGained }), "good", 4500);
    }
    return {
      ok: true,
      variantId,
      baseId: toolId,
      spec: fullSpec,
      rarity,
      itemClass,
      classRoll,
      usedRarities: consumption.usedRarities,
      gainedXp: xpPlan.gainedXp,
      levelsGained: xpPlan.levelsGained
    };
  }
  return { ok: false };
}

async function getAuthHeaders(includeJson = true) {
  const headers = includeJson ? { "Content-Type": "application/json" } : {};
  try {
    const token = await S.user?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export async function buyTool(toolId) {
  const spec = getToolSpec(toolId);
  if (!spec || !S.uid) return false;
  if (!isBlacksmithBuyableTool(spec.baseId)) {
    toast(t("smith.shopItemUnavailable"), "bad");
    return false;
  }

  if (bal("bronze") < spec.buyBronze) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/economy/buy-tool", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid: S.uid, toolId: spec.baseId })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.allowed) {
      toast(data.error || t("msg.notEnough"), "bad");
      return false;
    }

    if (!S.save) S.save = {};
    if (!S.save.wallet) S.save.wallet = {};
    if (!S.save.inv) S.save.inv = {};
    if (Number.isFinite(Number(data.newBronze))) {
      S.save.wallet.bronze = Number(data.newBronze);
    } else {
      S.save.wallet.bronze = Math.max(0, bal("bronze") - spec.buyBronze);
    }
    const grantedId = data.toolId || makeToolVariantId(spec.baseId, "common", "F");
    if (Number.isFinite(Number(data.newQty))) {
      S.save.inv[grantedId] = Number(data.newQty);
    } else {
      S.save.inv[grantedId] = inv(grantedId) + 1;
    }
    emit("save");
    playCoin();
    toast(t("smith.boughtSuccess", { tool: itemName(grantedId) }), "good");
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}

const VALID_TOOL_CATEGORIES = new Set(["pickaxe", "axe", "rod", "sword", "armor", "backpack"]);
const emptyToolsState = () => ({ pickaxe: null, axe: null, rod: null, sword: null, armor: null, backpack: null });

export async function equipTool(toolId) {
  const { getBackpackSpec } = await import("../data/weight.js");
  const bpSpec = getBackpackSpec(toolId);
  if (bpSpec) {
    if (!S.uid) return false;
    if (inv(bpSpec.id) < 1) {
      toast(t("msg.notEnough"), "bad");
      return false;
    }
    const ok = await commit({
      [savePath(S.uid, "tools/backpack")]: bpSpec.id
    });
    if (ok) {
      if (!S.save.tools) S.save.tools = emptyToolsState();
      S.save.tools.backpack = bpSpec.id;
      emit("save");
      playEnterBuilding();
      toast(t("smith.equippedSuccess", { tool: t(bpSpec.i18nKey) }), "good");
    }
    return ok;
  }

  const spec = getToolSpec(toolId);
  if (!spec || !S.uid || !VALID_TOOL_CATEGORIES.has(spec.category)) return false;
  if (inv(spec.id) < 1) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, `tools/${spec.category}`)]: spec.id
  });
  if (ok) {
    if (!S.save.tools) S.save.tools = emptyToolsState();
    S.save.tools[spec.category] = spec.id;
    emit("save");
    playEnterBuilding();
    toast(t("smith.equippedSuccess", { tool: t(spec.i18nKey) }), "good");
  }
  return ok;
}

export async function unequipTool(category) {
  if (!S.uid || !VALID_TOOL_CATEGORIES.has(category)) return false;
  const ok = await commit({
    [savePath(S.uid, `tools/${category}`)]: null
  });
  if (ok) {
    if (!S.save.tools) S.save.tools = emptyToolsState();
    S.save.tools[category] = null;
    emit("save");
    toast(t("smith.unequippedSuccess"));
  }
  return ok;
}

const durabilityCache = new Map();

export function updateLocalToolDurability(toolId, dur) {
  if (!toolId || !dur || typeof dur !== "object") return;
  durabilityCache.set(toolId, {
    current: Math.max(0, Number(dur.current) || 0),
    max: Math.max(1, Number(dur.max) || 60),
    broken: Boolean(dur.broken || (Number(dur.current) || 0) <= 0)
  });
  emit("durability", { toolId, durability: durabilityCache.get(toolId) });
}

export function getCachedToolDurability(toolId) {
  return toolId ? (durabilityCache.get(toolId) || null) : null;
}

export async function fetchToolDurabilityMap(toolIds = []) {
  if (!S.uid) return {};
  try {
    const cleanIds = Array.isArray(toolIds) ? [...new Set(toolIds.filter(Boolean))] : [];
    const qs = new URLSearchParams({ uid: S.uid });
    if (cleanIds.length > 0) qs.set("tools", cleanIds.join(","));
    const res = await fetch(`/api/durability/status?${qs.toString()}`);
    const data = await res.json();
    const map = data.durability || {};
    for (const [tid, dur] of Object.entries(map)) {
      if (dur && typeof dur === "object") {
        durabilityCache.set(tid, dur);
      }
    }
    return map;
  } catch (_) {
    return {};
  }
}

export async function consumeToolDurabilityClient(toolId, amount = 1) {
  if (!S.uid || !toolId) return { allowed: true, durability: null };
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/durability/consume", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid: S.uid, toolId, amount })
    });
    const data = await res.json().catch(() => ({}));
    if (data?.durability) {
      updateLocalToolDurability(toolId, data.durability);
    }
    if (!res.ok || !data.allowed) {
      return {
        allowed: false,
        toolBroken: Boolean(data?.toolBroken),
        durability: data?.durability || null,
        error: data?.error || null
      };
    }
    return {
      allowed: true,
      toolBroken: false,
      durability: data.durability || null
    };
  } catch (_) {
    return { allowed: true, durability: null };
  }
}

export async function repairToolAction(toolId) {
  if (!S.uid || !toolId) return false;
  if (S.room !== "blacksmith") {
    toast(t("smith.repairMustVisitBlacksmith"), "bad");
    return false;
  }
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/durability/repair", {
      method: "POST",
      headers,
      body: JSON.stringify({ uid: S.uid, toolId, location: S.room })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.allowed) {
      toast(data.error || t("msg.notEnough"), "bad");
      return false;
    }
    if (!S.save) S.save = {};
    if (!S.save.wallet) S.save.wallet = {};
    if (Number.isFinite(Number(data.newBronze))) {
      S.save.wallet.bronze = Number(data.newBronze);
    } else if (Number.isFinite(Number(data.wallet?.bronze))) {
      S.save.wallet.bronze = Number(data.wallet.bronze);
    }
    if (data.durability) {
      updateLocalToolDurability(toolId, data.durability);
    }
    playAnvilForge();
    toast(t("smith.repairSuccess", { tool: itemName(toolId), cost: data.repairCost ?? 0 }), "good");
    emit("save");
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}
