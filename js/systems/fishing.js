// Pond/Water Fishing System: uses equipped Fishing Rod (optional fallback by hand), Fishing skill, and Luck.
import { S, energy, equippedTool } from "../state.js";
import { emit } from "../bus.js";
import { increment } from "../firebase.js";
import { RESOURCES } from "../data/resources.js";
import { getEffectiveActionStats } from "../data/tools.js";
import { getPlayerSkillSummary, buildSkillXpUpdate } from "./skills.js";
import { GRID, T } from "../world/map.js";
import { triggerPlayerAction, spawnFishFx } from "../world/actionFx.js";
import { playWaterSplash, playFishCatch, playPreciousGem } from "./audio.js";
import { commit, savePath } from "./db.js";
import { consumeToolDurabilityClient } from "./blacksmith.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";

let lastFishAt = 0;

function rollCatch(rodStats, skills) {
  const rodPower = rodStats.tool ? rodStats.power : 0;
  const bonusPct = (rodStats.lootBonusPct || 0) + (skills.fishingBonusPct || 0) + (skills.luckPct || 0) * 0.6;
  const catchChance = Math.min(0.98, (rodStats.tool ? 0.88 : 0.62) + bonusPct * 0.0025);
  if (Math.random() > catchChance) return null;

  const roll = Math.random() * 100;
  const goldThresh = Math.min(12, 1.5 + rodPower * 1.1 + bonusPct * 0.04);
  const tunaThresh = goldThresh + Math.min(26, 7 + rodPower * 2.4 + bonusPct * 0.08);
  const salmonThresh = tunaThresh + Math.min(38, 22 + rodPower * 2.5 + bonusPct * 0.1);

  let fishId = "fish_sardine";
  if (roll < goldThresh) fishId = "fish_golden";
  else if (roll < tunaThresh) fishId = "fish_tuna";
  else if (roll < salmonThresh) fishId = "fish_salmon";

  const extraChance = Math.max(0, (bonusPct - 10) / 140);
  const qty = 1 + (Math.random() < extraChance ? 1 : 0);
  return { fishId, qty };
}

export async function fishAtPond(tx, ty, actor = null) {
  if (!S.uid) return false;
  if (GRID[ty]?.[tx] !== T.WATER) return false;

  const nowMs = Date.now();
  if (nowMs - lastFishAt < 450) return false;
  lastFishAt = nowMs;

  const rodId = equippedTool("rod");
  if (!rodId) {
    toast(t("fish.needRod"), "bad");
    return false;
  }
  const skills = getPlayerSkillSummary();
  const stats = getEffectiveActionStats("rod", 2, rodId, skills);
  const curEnergy = energy().current;

  if (curEnergy < stats.energyCost) {
    if (actor) triggerPlayerAction(actor, "exhausted");
    toast(t("mines.notEnoughEnergy"), "bad");
    return false;
  }

  const durRes = await consumeToolDurabilityClient(rodId, 1);
  if (!durRes.allowed) {
    toast(t("fish.rodBroken"), "bad", 4000);
    return false;
  }

  if (actor) {
    const dx = tx + 0.5 - actor.x;
    const dy = ty + 0.5 - actor.y;
    if (Math.abs(dx) > Math.abs(dy)) actor.dir = dx > 0 ? "right" : "left";
    else if (Math.abs(dy) > 0.15) actor.dir = dy > 0 ? "down" : "up";
    triggerPlayerAction(actor, "fish", { tx, ty, toolId: rodId });
  }

  playWaterSplash();

  const catchRes = rollCatch(stats, skills);
  const nextEnergy = Math.max(0, curEnergy - stats.energyCost);
  const xpAmt = catchRes ? (catchRes.fishId === "fish_golden" ? 28 : catchRes.fishId === "fish_tuna" ? 16 : 10) : 4;
  const xpPlan = buildSkillXpUpdate(S.uid, xpAmt);

  const updates = {
    ...xpPlan.updates,
    [savePath(S.uid, "energy/current")]: nextEnergy
  };
  if (catchRes) {
    updates[savePath(S.uid, `inv/${catchRes.fishId}`)] = increment(catchRes.qty);
  }

  const ok = await commit(updates);
  if (!ok) {
    toast(t("msg.error"), "bad");
    return false;
  }

  if (!S.save.energy) S.save.energy = { current: nextEnergy, max: 100, lastRegen: nowMs };
  else S.save.energy.current = nextEnergy;
  S.save.skills = xpPlan.nextSkills;
  emit("save");

  if (durRes.durability?.broken) {
    toast(t("fish.rodJustBroke"), "bad", 4500);
  }

  if (catchRes) {
    playFishCatch();
    spawnFishFx({
      room: "world",
      tx,
      ty,
      fishId: catchRes.fishId,
      qty: catchRes.qty,
      fromX: actor?.x,
      fromY: actor?.y,
      caught: true
    });
    const resSpec = RESOURCES[catchRes.fishId];
    toast(t("fish.caught", { qty: catchRes.qty, fish: t(resSpec.i18nKey), xp: xpPlan.gainedXp }), "good");
  } else {
    spawnFishFx({
      room: "world",
      tx,
      ty,
      fromX: actor?.x,
      fromY: actor?.y,
      caught: false
    });
    toast(rodId ? t("fish.nothing", { xp: xpPlan.gainedXp }) : t("fish.equipHint"), "info");
  }

  if (xpPlan.levelsGained > 0) {
    playPreciousGem();
    toast(t("skills.levelUpToast", { level: xpPlan.nextSkills.level, points: xpPlan.levelsGained }), "good", 4500);
  }
  return true;
}
