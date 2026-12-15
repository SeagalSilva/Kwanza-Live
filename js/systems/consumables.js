// Consume edible items (dishes, bread, fruits/crops, milk/eggs, fish) from Inventory.
import { S, inv, energy } from "../state.js";
import { emit } from "../bus.js";
import { increment } from "../firebase.js";
import { getConsumableSpec } from "../data/consumables.js";
import { itemEmoji, itemName } from "../data/items.js";
import { getPlayerSkillSummary } from "./skills.js";
import { commit, savePath } from "./db.js";
import { playDungeonHeal, playHarvest } from "./audio.js";
import { triggerPlayerAction } from "../world/actionFx.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";

async function getAuthHeaders() {
  const headers = { "Content-Type": "application/json" };
  try {
    const token = await S.user?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export async function consumeInventoryItem(itemId, { me = null } = {}) {
  const spec = getConsumableSpec(itemId);
  if (!spec || !S.uid) return { ok: false };
  if (inv(itemId) < 1) {
    toast(t("msg.notEnough"), "bad");
    return { ok: false };
  }

  const en = energy();
  const curEnergy = Math.max(0, Number(en.current) || 0);
  const maxEnergy = Math.max(100, Number(en.max) || 100);
  const inActiveDungeon = S.room === "dungeon" && Number(S.dungeon?.activeRun?.hp) > 0;
  const curHp = inActiveDungeon ? Math.max(0, Number(S.dungeon.activeRun.hp) || 0) : 0;
  const maxHp = inActiveDungeon ? Math.max(1, Number(S.dungeon.activeRun.maxHp) || 100) : 0;

  const needsEnergy = curEnergy < maxEnergy;
  const needsHp = inActiveDungeon && curHp < maxHp;
  if (!needsEnergy && !needsHp) {
    toast(t("inv.alreadyFullStatus"), "info");
    return { ok: false, reason: "already_full" };
  }

  const skills = getPlayerSkillSummary();
  const cookBonus = spec.kind === "dish" ? Math.max(0, Number(skills.cookingHealBonus) || 0) : 0;
  const totalEnergyGain = spec.energyGain + cookBonus;
  const totalHpGain = spec.hpGain + cookBonus;

  let hpGained = 0;
  if (inActiveDungeon) {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch("/api/dungeon/consume-food", {
        method: "POST",
        headers,
        body: JSON.stringify({
          uid: S.uid,
          itemId,
          cookBonus,
          energyFull: !needsEnergy
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.allowed) {
        toast(data.error || t("msg.error"), "bad");
        return { ok: false };
      }
      hpGained = Math.max(0, Number(data.hpGained) || 0);
      if (data.activeRun) {
        S.dungeon.activeRun = data.activeRun;
        emit("dungeon", { activeRun: data.activeRun });
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
      return { ok: false };
    }
  }

  const nextEnergy = Math.min(maxEnergy, curEnergy + totalEnergyGain);
  const energyGained = Math.max(0, nextEnergy - curEnergy);
  const updates = {
    [savePath(S.uid, `inv/${itemId}`)]: increment(-1)
  };
  if (energyGained > 0) {
    updates[savePath(S.uid, "energy/current")] = nextEnergy;
  }

  const ok = await commit(updates);
  if (!ok) return { ok: false };

  if (!S.save) S.save = {};
  if (!S.save.inv) S.save.inv = {};
  const nextQty = Math.max(0, inv(itemId) - 1);
  if (nextQty > 0) S.save.inv[itemId] = nextQty;
  else delete S.save.inv[itemId];

  if (energyGained > 0) {
    if (!S.save.energy) S.save.energy = { current: nextEnergy, max: maxEnergy, lastRegen: Date.now() };
    else S.save.energy.current = nextEnergy;
  }

  const actor = me || S.players?.[S.uid] || null;
  if (actor) {
    triggerPlayerAction(actor, "eat", {
      emoji: itemEmoji(itemId),
      durationMs: 1100
    });
  }

  if (inActiveDungeon) playDungeonHeal();
  else playHarvest();

  const label = itemName(itemId);
  if (inActiveDungeon && hpGained > 0) {
    toast(t("inv.eatDungeonSuccess", { item: label, hp: hpGained, energy: energyGained }), "good", 3600);
  } else {
    toast(t("inv.eatSuccess", { item: label, energy: energyGained }), "good", 3400);
  }

  emit("save");
  return { ok: true, itemId, energyGained, hpGained };
}
