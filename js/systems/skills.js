// Player Skill Tree progression, XP rewards, Luck calculation, and node unlocking.
import { S } from "../state.js";
import { emit } from "../bus.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "./db.js";
import { playPreciousGem, playEnterBuilding } from "./audio.js";
import {
  SKILL_NODES,
  normalizeSkillsState,
  applySkillXp,
  canUnlockSkill,
  getSkillUpgradeCost,
  getSkillBonuses
} from "../data/skills.js";

export { applySkillXp };

export function getPlayerSkillSummary() {
  return getSkillBonuses(S.save?.skills);
}

/**
 * Build Firebase update map for awarding XP cleanly alongside any other commit.
 */
export function buildSkillXpUpdate(uid, baseAmount) {
  const summary = getPlayerSkillSummary();
  const scaled = Math.max(1, Math.round(baseAmount * summary.gatherXpMult));
  const { next, levelsGained, gainedXp } = applySkillXp(S.save?.skills, scaled);
  return {
    updates: {
      [savePath(uid, "skills")]: next
    },
    nextSkills: next,
    levelsGained,
    gainedXp
  };
}

export async function grantSkillXp(baseAmount) {
  if (!S.uid) return false;
  const { updates, nextSkills, levelsGained, gainedXp } = buildSkillXpUpdate(S.uid, baseAmount);
  const ok = await commit(updates);
  if (ok) {
    S.save.skills = nextSkills;
    emit("save");
    if (levelsGained > 0) {
      playPreciousGem();
      toast(t("skills.levelUpToast", { level: nextSkills.level, points: levelsGained }), "good", 4500);
    }
  }
  return { ok, levelsGained, gainedXp };
}

export async function unlockSkillNode(skillId) {
  if (!S.uid) return false;
  const cur = normalizeSkillsState(S.save?.skills);
  if (!canUnlockSkill(cur, skillId)) {
    toast(t("skills.cannotUnlock"), "bad");
    return false;
  }
  const node = SKILL_NODES[skillId];
  const cost = getSkillUpgradeCost(cur, skillId);
  const next = {
    xp: cur.xp,
    level: cur.level,
    points: Math.max(0, cur.points - cost),
    unlocked: {
      ...cur.unlocked,
      [skillId]: (cur.unlocked[skillId] || 0) + 1
    }
  };
  const ok = await commit({
    [savePath(S.uid, "skills")]: next
  });
  if (ok) {
    S.save.skills = next;
    emit("save");
    playEnterBuilding();
    toast(t("skills.unlockedToast", {
      name: t(node.titleKey),
      rank: next.unlocked[skillId],
      max: node.maxRank
    }), "good");
  }
  return ok;
}
