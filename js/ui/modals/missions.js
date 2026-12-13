// Missions Modal (Daily UTC & Career progression)
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { curIcon } from "../../data/currencies.js";
import { openModal } from "../modal.js";
import {
  getMissionsSnapshot,
  refreshMissionsState,
  claimMissionById
} from "../../systems/social.js";

export function openMissionsModal(initialTab = "daily") {
  let tab = initialTab === "career" ? "career" : "daily";
  let claimingId = null;
  let closed = false;

  const api = openModal({
    icon: () => svgUiIcon("missions"),
    title: () => t("mis.title"),
    events: ["missionsUpdated", "lang"],
    onClose: () => { closed = true; },
    render(body) {
      const snap = getMissionsSnapshot();
      if (!snap) {
        body.innerHTML = `<div class="dun-loading">${esc(t("loading"))}</div>`;
        return;
      }

      const dailyList = snap.missions.filter((m) => m.period === "daily");
      const careerList = snap.missions.filter((m) => m.period === "career");
      const dailyReady = dailyList.filter((m) => m.canClaim).length;
      const careerReady = careerList.filter((m) => m.canClaim).length;
      const list = tab === "daily" ? dailyList : careerList;

      const cardsHtml = list.map((m) => {
        const title = m.titleKey ? t(m.titleKey) : (m.titlePt || m.id);
        const desc = m.descKey ? t(m.descKey) : (m.descPt || "");
        const pct = Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100));
        const r = m.reward || {};
        const rewardParts = [];
        if (r.pp > 0) rewardParts.push(`${curIcon("pp")} <b>+${fmtNum(r.pp)} PP</b>`);

        let actionHtml;
        if (m.claimed) {
          actionHtml = `<span class="ws-status-tag claimed">✅ ${esc(t("mis.claimed"))}</span>`;
        } else if (m.canClaim) {
          actionHtml = `<button type="button" class="btn ok small" data-claim-mission="${esc(m.id)}" ${claimingId === m.id ? "disabled" : ""}>🎁 ${esc(t("mis.claim"))}</button>`;
        } else {
          actionHtml = `<span class="mis-prog-tag">${fmtNum(m.progress)} / ${fmtNum(m.target)}</span>`;
        }

        return `
          <div class="mis-card ${m.canClaim ? "ready" : ""} ${m.claimed ? "done" : ""}">
            <div class="mis-card-top">
              <div class="mis-ico">${m.icon || "🎯"}</div>
              <div class="mis-info">
                <strong>${esc(title)}</strong>
                <p>${esc(desc)}</p>
              </div>
              <div class="mis-action">${actionHtml}</div>
            </div>
            <div class="mis-bar-track">
              <div class="mis-bar-fill" style="width:${pct}%"></div>
            </div>
            <div class="mis-card-foot">
              <span class="mis-rewards">${rewardParts.join(" · ")}</span>
              <span class="mis-count">${fmtNum(m.progress)} / ${fmtNum(m.target)}</span>
            </div>
          </div>
        `;
      }).join("");

      body.innerHTML = `
        <div class="mis-wrap">
          <div class="tabs">
            <button type="button" class="${tab === "daily" ? "on" : ""}" data-mis-tab="daily">
              ☀️ ${esc(t("mis.tabDaily"))} ${dailyReady > 0 ? `<span class="ws-tab-badge">${dailyReady}</span>` : ""}
            </button>
            <button type="button" class="${tab === "career" ? "on" : ""}" data-mis-tab="career">
              🏆 ${esc(t("mis.tabCareer"))} ${careerReady > 0 ? `<span class="ws-tab-badge">${careerReady}</span>` : ""}
            </button>
          </div>
          <p class="mis-subtitle">${esc(tab === "daily" ? t("mis.dailyHint", { date: snap.utcDate }) : t("mis.careerHint"))}</p>
          <div class="mis-list">${cardsHtml}</div>
        </div>
      `;

      body.querySelectorAll("[data-mis-tab]").forEach((btn) => {
        btn.onclick = () => {
          tab = btn.dataset.misTab;
          api.repaint();
        };
      });

      body.querySelectorAll("[data-claim-mission]").forEach((btn) => {
        btn.onclick = async () => {
          const mid = btn.dataset.claimMission;
          claimingId = mid;
          api.repaint();
          await claimMissionById(mid);
          claimingId = null;
          if (!closed) api.repaint();
        };
      });
    }
  });

  refreshMissionsState().then(() => {
    if (!closed) api.repaint();
  });
}
