// Player Skill Tree ("Árvore de Habilidades") Modal
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { SKILL_BRANCHES, SKILL_NODES, canUnlockSkill, getSkillUpgradeCost } from "../../data/skills.js";
import { S } from "../../state.js";
import { getPlayerSkillSummary, unlockSkillNode } from "../../systems/skills.js";
import { openModal } from "../modal.js";

export function openSkillTreeModal() {
  openModal({
    icon: () => svgUiIcon("skills"),
    title: () => t("skills.modalTitle"),
    events: ["save", "lang"],
    render(body) {
      const st = S.save?.skills || { xp: 0, level: 1, points: 1, unlocked: {} };
      const sum = getPlayerSkillSummary();
      const pct = Math.min(100, Math.round((sum.xp / Math.max(1, sum.nextXp)) * 100));

      const branchesHtml = SKILL_BRANCHES.map((branch) => {
        const nodes = Object.values(SKILL_NODES)
          .filter((n) => n.branch === branch.id)
          .sort((a, b) => a.tier - b.tier);

        const nodesHtml = nodes.map((node, idx) => {
          const curRank = sum.unlocked[node.id] || 0;
          const maxed = curRank >= node.maxRank;
          const canUp = canUnlockSkill(st, node.id);
          const cost = getSkillUpgradeCost(st, node.id);
          const reqMet = !node.requires || (sum.unlocked[node.requires.id] || 0) >= node.requires.rank;
          const stateCls = maxed ? "maxed" : (curRank > 0 ? "active" : (reqMet ? "ready" : "locked"));

          return `
            ${idx > 0 ? `<div class="sk-connector ${reqMet ? "lit" : ""}"></div>` : ""}
            <div class="sk-node ${stateCls}" style="--branch-col:${branch.color};">
              <div class="sk-node-ico">${node.emoji}</div>
              <div class="sk-node-body">
                <div class="sk-node-head">
                  <b>${esc(t(node.titleKey))}</b>
                  <span class="sk-rank">${curRank}/${node.maxRank}</span>
                </div>
                <small>${esc(t(node.descKey))}</small>
                ${!reqMet && node.requires
                  ? `<span class="sk-req">${esc(t("skills.requiresRank", {
                      name: t(SKILL_NODES[node.requires.id].titleKey),
                      rank: node.requires.rank
                    }))}</span>`
                  : ""}
              </div>
              <div class="sk-node-act">
                ${maxed
                  ? `<span class="sk-done">MAX</span>`
                  : `<button class="btn small ${canUp ? "gold" : "alt"}" data-skill-up="${node.id}" type="button" ${canUp ? "" : "disabled"}>-${cost} pt${cost > 1 ? "s" : ""}</button>`}
              </div>
            </div>`;
        }).join("");

        return `
          <div class="sk-branch">
            <div class="sk-branch-head" style="border-color:${branch.color};">
              <span class="sk-branch-ico">${svgUiIcon(branch.icon)}</span>
              <strong>${esc(t(branch.i18nKey))}</strong>
              <span class="sk-branch-cost">${esc(t("skills.branchCost", { cost: branch.pointCost }))}</span>
            </div>
            <div class="sk-branch-list">${nodesHtml}</div>
          </div>`;
      }).join("");

      body.innerHTML = `
        <div class="sk-hero">
          <div class="sk-hero-top">
            <div>
              <strong class="sk-lvl">${esc(t("skills.levelLabel", { level: sum.level }))}</strong>
              <small>${fmtNum(sum.xp)} / ${fmtNum(sum.nextXp)} XP</small>
            </div>
            <div class="sk-points-box ${sum.points > 0 ? "has-pts" : ""}">
              <span>${esc(t("skills.pointsAvail"))}</span>
              <b>${fmtNum(sum.points)}</b>
            </div>
          </div>
          <div class="sk-xp-bar"><div class="sk-xp-fill" style="width:${pct}%;"></div></div>
          <div class="sk-stats-grid">
            <div class="sk-stat"><span>🍀 ${esc(t("skills.luckShort"))}</span><b>${sum.luckPct}%</b></div>
            <div class="sk-stat"><span>🔥 ${esc(t("skills.forgeShort"))}</span><b>+${Math.round(sum.forgeSkillRank * 10) / 10}</b></div>
            <div class="sk-stat"><span>⚒️ ${esc(t("skills.craftShort"))}</span><b>+${Math.round(sum.craftSkillRank * 10) / 10}</b></div>
            <div class="sk-stat"><span>💎 ${esc(t("skills.lootExtraShort"))}</span><b>+${sum.extraToolLootPct}%</b></div>
            <div class="sk-stat"><span>⚡ ${esc(t("skills.energySaveShort"))}</span><b>-${sum.gatherEnergySave || 0}</b></div>
            <div class="sk-stat"><span>🎒 ${esc(t("skills.carryShort"))}</span><b>+${sum.carryCapacityBonusKg || 0} kg</b></div>
            <div class="sk-stat"><span>🌾 ${esc(t("skills.cropYieldShort"))}</span><b>+${sum.cropYieldBonus || 0}</b></div>
            <div class="sk-stat"><span>❤️ ${esc(t("skills.hpBonusShort"))}</span><b>+${sum.maxHpBonus}</b></div>
            <div class="sk-stat"><span>⚔️ ${esc(t("skills.atkBonusShort"))}</span><b>+${sum.attackDmgBonus}</b></div>
            <div class="sk-stat"><span>🎣 ${esc(t("skills.fishBonusShort"))}</span><b>+${sum.fishingBonusPct}%</b></div>
            <div class="sk-stat"><span>💥 ${esc(t("skills.critShort"))}</span><b>+${sum.critChancePct}%</b></div>
          </div>
        </div>
        <p class="muted" style="font-size:12px; padding:4px 2px 6px;">${esc(t("skills.xpHint"))}</p>
        <div class="sk-tree-grid">${branchesHtml}</div>`;

      body.onclick = async (e) => {
        const upBtn = e.target.closest("[data-skill-up]");
        if (upBtn && !upBtn.disabled) {
          upBtn.disabled = true;
          try { await unlockSkillNode(upBtn.dataset.skillUp); } finally { if (upBtn.isConnected) upBtn.disabled = false; }
        }
      };
    }
  });
}
