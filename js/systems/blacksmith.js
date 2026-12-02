// Blacksmith crafting, buying, and equipping logic (Pickaxes & Axes).
import { S, inv, bal, equippedTool } from "../state.js";
import { emit } from "../bus.js";
import { increment } from "../firebase.js";
import { TOOLS, getToolSpec, canCraftTool } from "../data/tools.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "./db.js";
import { playAnvilForge, playCoin, playEnterBuilding } from "./audio.js";

export async function craftTool(toolId) {
  const spec = getToolSpec(toolId);
  if (!spec || !S.uid) return false;

  if (!canCraftTool(toolId, S.save?.inv || {}, bal("bronze"))) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const updates = {
    [savePath(S.uid, `inv/${spec.id}`)]: increment(1)
  };
  if (spec.craftFeeBronze > 0) {
    updates[savePath(S.uid, "wallet/bronze")] = increment(-spec.craftFeeBronze);
  }
  for (const [resId, qty] of Object.entries(spec.recipe || {})) {
    if (qty > 0) {
      updates[savePath(S.uid, `inv/${resId}`)] = increment(-qty);
    }
  }

  const curEq = equippedTool(spec.category);
  const curRank = curEq && TOOLS[curEq] ? TOOLS[curEq].rank : 0;
  if (spec.rank > curRank) {
    updates[savePath(S.uid, `tools/${spec.category}`)] = spec.id;
  }

  const ok = await commit(updates);
  if (ok) {
    if (!S.save.tools) S.save.tools = { pickaxe: null, axe: null };
    if (spec.rank > curRank) S.save.tools[spec.category] = spec.id;
    emit("save");
    playAnvilForge();
    toast(t("smith.forgedSuccess", { tool: t(spec.i18nKey) }), "good");
  }
  return ok;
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
    [savePath(S.uid, `inv/${spec.id}`)]: increment(1)
  };

  const curEq = equippedTool(spec.category);
  const curRank = curEq && TOOLS[curEq] ? TOOLS[curEq].rank : 0;
  if (spec.rank > curRank) {
    updates[savePath(S.uid, `tools/${spec.category}`)] = spec.id;
  }

  const ok = await commit(updates);
  if (ok) {
    if (!S.save.tools) S.save.tools = { pickaxe: null, axe: null };
    if (spec.rank > curRank) S.save.tools[spec.category] = spec.id;
    emit("save");
    playCoin();
    toast(t("smith.boughtSuccess", { tool: t(spec.i18nKey) }), "good");
  }
  return ok;
}

export async function equipTool(toolId) {
  const spec = getToolSpec(toolId);
  if (!spec || !S.uid) return false;
  if (inv(spec.id) < 1) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, `tools/${spec.category}`)]: spec.id
  });
  if (ok) {
    if (!S.save.tools) S.save.tools = { pickaxe: null, axe: null };
    S.save.tools[spec.category] = spec.id;
    emit("save");
    playEnterBuilding();
    toast(t("smith.equippedSuccess", { tool: t(spec.i18nKey) }), "good");
  }
  return ok;
}

export async function unequipTool(category) {
  if (!S.uid || (category !== "pickaxe" && category !== "axe")) return false;
  const ok = await commit({
    [savePath(S.uid, `tools/${category}`)]: null
  });
  if (ok) {
    if (!S.save.tools) S.save.tools = { pickaxe: null, axe: null };
    S.save.tools[category] = null;
    emit("save");
    toast(t("smith.unequippedSuccess"));
  }
  return ok;
}
