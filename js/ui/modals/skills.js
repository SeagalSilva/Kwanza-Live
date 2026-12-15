// Player Skill Tree ("Árvore de Habilidades") Modal with interactive Node Inspector & Branch Tabs
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { SKILL_BRANCHES, SKILL_NODES, canUnlockSkill, getSkillUpgradeCost, getSkillBonuses } from "../../data/skills.js";
import { S } from "../../state.js";
import { unlockSkillNode } from "../../systems/skills.js";
import { openModal } from "../modal.js";

let activeBranchTab = "all";
let selectedNodeId = null;

export function openSkillTreeModal() {
  activeBranchTab = "all";
  selectedNodeId = null;

  openModal({
    icon: () => svgUiIcon("skills"),
    title: () => t("skills.modalTitle"),
    wide: true,
    events: ["save", "lang"],
    render(body, api) {
      const st = S.save?.skills || { xp: 0, level: 1, points: 1, unlocked: {} };
      const sum = getSkillBonuses(st);
      const pct = Math.min(100, Math.round((sum.xp / Math.max(1, sum.nextXp)) * 100));

      const branchesToDisplay = activeBranchTab === "all"
        ? SKILL_BRANCHES
        : SKILL_BRANCHES.filter((b) => b.id === activeBranchTab);

      if (!selectedNodeId) {
        // Default select first node of first displayed branch
        const firstBranch = branchesToDisplay[0] || SKILL_BRANCHES[0];
        const firstNode = Object.values(SKILL_NODES).find((n) => n.branch === firstBranch.id);
        if (firstNode) selectedNodeId = firstNode.id;
      }

      const selectedNode = SKILL_NODES[selectedNodeId] || Object.values(SKILL_NODES)[0];
      const selectedBranch = SKILL_BRANCHES.find((b) => b.id === selectedNode?.branch) || SKILL_BRANCHES[0];
      const curRank = st.unlocked[selectedNodeId] || 0;
      const maxed = curRank >= selectedNode.maxRank;
      const canUp = canUnlockSkill(st, selectedNode.id);
      const cost = getSkillUpgradeCost(st, selectedNode.id);
      const reqMet = !selectedNode.requires || (st.unlocked[selectedNode.requires.id] || 0) >= selectedNode.requires.rank;

      const tabsHtml = `
        <div class="sk-branch-tabs" role="tablist">
          <button class="sk-tab ${activeBranchTab === "all" ? "on" : ""}" data-sk-tab="all" type="button">🌟 ${esc(t("skills.tabAll"))}</button>
          ${SKILL_BRANCHES.map((b) => `
            <button class="sk-tab ${activeBranchTab === b.id ? "on" : ""}" data-sk-tab="${b.id}" type="button" style="--tab-col:${b.color};">
              ${svgUiIcon(b.icon)} ${esc(t(b.i18nKey))}
            </button>`).join("")}
        </div>`;

      const branchesHtml = branchesToDisplay.map((branch) => {
        const nodes = Object.values(SKILL_NODES)
          .filter((n) => n.branch === branch.id)
          .sort((a, b) => a.tier - b.tier);

        const nodesHtml = nodes.map((node) => {
          const r = st.unlocked[node.id] || 0;
          const isMax = r >= node.maxRank;
          const reqOk = !node.requires || (st.unlocked[node.requires.id] || 0) >= node.requires.rank;
          const isSelected = node.id === selectedNodeId;
          const stateCls = isMax ? "maxed" : (r > 0 ? "active" : (reqOk ? "ready" : "locked"));

          return `
            <div class="sk-node-card ${stateCls} ${isSelected ? "selected" : ""}" data-sk-select="${node.id}" style="--branch-col:${branch.color};">
              <div class="sk-node-ico">${node.emoji}</div>
              <div class="sk-node-content">
                <div class="sk-node-row">
                  <strong>${esc(t(node.titleKey))}</strong>
                  <span class="sk-rank-pill">${r}/${node.maxRank}</span>
                </div>
                <small>${esc(t(node.descKey))}</small>
              </div>
            </div>`;
        }).join("");

        return `
          <div class="sk-branch-section" style="--branch-col:${branch.color};">
            <div class="sk-branch-hdr">
              <span class="sk-branch-icon">${svgUiIcon(branch.icon)}</span>
              <strong>${esc(t(branch.i18nKey))}</strong>
              <span class="sk-cost-badge">${esc(t("skills.branchCost", { cost: branch.pointCost }))}</span>
            </div>
            <div class="sk-nodes-grid">${nodesHtml}</div>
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

        ${selectedNode ? `
          <div class="sk-inspector" style="--branch-col:${selectedBranch.color};">
            <div class="sk-insp-left">
              <div class="sk-insp-ico">${selectedNode.emoji}</div>
              <div class="sk-insp-meta">
                <span class="sk-insp-branch">${esc(t(selectedBranch.i18nKey))} · Tier ${selectedNode.tier}</span>
                <h4>${esc(t(selectedNode.titleKey))}</h4>
                <p>${esc(t(selectedNode.descKey))}</p>
                ${selectedNode.requires && !reqMet ? `
                  <span class="sk-req-warn">⚠️ ${esc(t("skills.requiresRank", {
                    name: t(SKILL_NODES[selectedNode.requires.id].titleKey),
                    rank: selectedNode.requires.rank
                  }))}</span>` : ""}
              </div>
            </div>
            <div class="sk-insp-right">
              <div class="sk-insp-rank-info">
                <span>${esc(t("skills.rankLabel"))} <b>${curRank}/${selectedNode.maxRank}</b></span>
              </div>
              ${maxed ? `
                <span class="sk-max-badge">MAXED</span>` : `
                <button class="btn gold ${canUp ? "" : "alt"}" data-skill-upgrade="${selectedNode.id}" type="button" ${canUp ? "" : "disabled"}>
                  ⚡ -${cost} pt${cost > 1 ? "s" : ""}
                </button>`}
            </div>
          </div>` : ""}

        ${tabsHtml}
        <p class="muted" style="font-size:12px; padding:2px 2px 8px;">${esc(t("skills.xpHint"))}</p>
        <div class="sk-tree-grid">${branchesHtml}</div>`;

      body.onclick = async (e) => {
        const tabBtn = e.target.closest("[data-sk-tab]");
        if (tabBtn) {
          activeBranchTab = tabBtn.dataset.skTab;
          api.repaint();
          return;
        }
        const selectCard = e.target.closest("[data-sk-select]");
        if (selectCard) {
          selectedNodeId = selectCard.dataset.skSelect;
          api.repaint();
          return;
        }
        const upBtn = e.target.closest("[data-skill-upgrade]");
        if (upBtn && !upBtn.disabled) {
          upBtn.disabled = true;
          try {
            await unlockSkillNode(upBtn.dataset.skillUpgrade);
            api.repaint();
          } finally {
            if (upBtn.isConnected) upBtn.disabled = false;
          }
        }
      };
    }
  });
}
