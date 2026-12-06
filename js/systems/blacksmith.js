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

export async function buyTool(toolId) {
  const spec = getToolSpec(toolId);
  if (!spec || !S.uid) return false;

  if (bal("bronze") < spec.buyBronze) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const updates = {
    [savePath(S.uid, "wallet/bronze")]: increment(-spec.buyBronze),
    [savePath(S.uid, `inv/${spec.baseId}`)]: increment(1)
  };

  const ok = await commit(updates);
  if (ok) {
    emit("save");
    playCoin();
    toast(t("smith.boughtSuccess", { tool: t(spec.i18nKey) }), "good");
  }
  return ok;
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

export async function fetchToolDurabilityMap() {
  if (!S.uid) return {};
  try {
    const res = await fetch(`/api/durability/status?uid=${encodeURIComponent(S.uid)}`);
    const data = await res.json();
    return data.durability || {};
  } catch (_) {
    return {};
  }
}

export async function repairToolAction(toolId) {
  if (!S.uid || !toolId) return false;
  try {
    const res = await fetch("/api/durability/repair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, toolId })
    });
    const data = await res.json();
    if (!res.ok || !data.allowed) {
      toast(data.error || t("msg.notEnough"), "bad");
      return false;
    }
    toast("Ferramenta reparada com sucesso!", "good");
    emit("save");
    return true;
  } catch (_) {
    toast("Erro ao reparar ferramenta.", "bad");
    return false;
  }
}
