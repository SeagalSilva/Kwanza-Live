// Daily Rewards, Weekly Boost, and Monthly Boost modal.
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { money } from "../../data/currencies.js";
import { svgUiIcon } from "../../data/icons.js";
import { REWARD_ACTIVITY_WEIGHTS } from "../../data/rewards.js";
import {
  getRewardsState,
  syncRewardsState,
  claimReward
} from "../../systems/rewards.js";
import { openModal } from "../modal.js";
import { openPtcTasksModal } from "./ptcTasks.js";

function renderPayoutChips(item) {
  const chips = [];
  if (item.bronze > 0) chips.push(money(item.bronze, "bronze"));
  if (item.silver > 0) chips.push(money(item.silver, "silver"));
  if (item.gold > 0) chips.push(money(item.gold, "gold"));
  if (item.boostPts > 0) {
    chips.push(`<span class="rew-pts-chip">+${fmtNum(item.boostPts)} ${esc(t("rew.ptsShort"))}</span>`);
  }
  return chips.join("");
}

function renderWeightsLegend() {
  const items = [
    { key: "ptc", labelKey: "rew.actPtc", w: REWARD_ACTIVITY_WEIGHTS.ptc },
    { key: "bazaar_sell", labelKey: "rew.actBazaarSell", w: REWARD_ACTIVITY_WEIGHTS.bazaar_sell },
    { key: "bazaar_buy", labelKey: "rew.actBazaarBuy", w: REWARD_ACTIVITY_WEIGHTS.bazaar_buy },
    { key: "ad_click", labelKey: "rew.actAd", w: REWARD_ACTIVITY_WEIGHTS.ad_click },
    { key: "play", labelKey: "rew.actPlay", w: REWARD_ACTIVITY_WEIGHTS.play }
  ];
  return `
    <div class="rew-weights-box">
      <div class="rew-weights-head">
        <span>${esc(t("rew.howToEarnTitle"))}</span>
        <small>${esc(t("rew.ptcFastestNote"))}</small>
      </div>
      <div class="rew-weights-grid">
        ${items.map((it) => `
          <div class="rew-weight-pill ${it.w.priority ? "is-priority" : ""}">
            <span>${it.w.icon} ${esc(t(it.labelKey))}</span>
            <b>+${fmtNum(it.w.boostPts)} ${esc(t("rew.ptsShort"))}</b>
          </div>`).join("")}
      </div>
    </div>`;
}

function renderDailyTab(snap, claimingKey) {
  const daysHtml = (snap.streakRewards || []).map((d) => {
    const cls = d.claimed ? "is-claimed" : (d.current ? "is-current" : "");
    const rewardLabel = d.gold > 0
      ? `${fmtNum(d.gold)}🥇`
      : (d.silver > 0 ? `${fmtNum(d.silver)}🥈` : `${fmtNum(d.bronze)}🥉`);
    return `
      <div class="rew-streak-day ${cls}">
        <span class="rew-day-lbl">${esc(t("rew.dayShort", { n: d.day }))}</span>
        <strong class="rew-day-val">${rewardLabel}</strong>
        <small class="rew-day-pts">+${d.boostPts}⚡</small>
        ${d.claimed ? `<span class="rew-day-check">✓</span>` : ""}
      </div>`;
  }).join("");

  const streakBusy = claimingKey === "daily_streak:";
  const streakBtn = snap.streakClaimedToday
    ? `<button class="btn small alt" type="button" disabled>✓ ${esc(t("rew.claimedToday"))}</button>`
    : `<button class="btn small gold" type="button" data-rew-claim="daily_streak" ${streakBusy ? "disabled" : ""}>${streakBusy ? "..." : `🎁 ${esc(t("rew.claimToday"))}`}</button>`;

  // Keep PTC priority mission at the top
  const missions = [...(snap.missions || [])].sort((a, b) => Number(b.priority) - Number(a.priority));
  const missionsHtml = missions.map((m) => {
    const pct = Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100));
    const busy = claimingKey === `daily_mission:${m.id}`;
    let actionHtml = "";
    if (m.claimed) {
      actionHtml = `<span class="rew-done-tag">✓ ${esc(t("rew.claimed"))}</span>`;
    } else if (m.claimable) {
      actionHtml = `<button class="btn small gold" type="button" data-rew-claim="daily_mission" data-rew-id="${esc(m.id)}" ${busy ? "disabled" : ""}>${busy ? "..." : esc(t("rew.claimBtn"))}</button>`;
    } else if (m.metric === "ptc") {
      actionHtml = `<button class="btn small blue" type="button" data-rew-open-ptc="1">📋 ${esc(t("rew.openPtcBtn"))}</button>`;
    } else {
      actionHtml = `<span class="rew-prog-badge">${fmtNum(m.progress)} / ${fmtNum(m.target)}</span>`;
    }

    return `
      <div class="rew-card ${m.priority ? "is-priority" : ""} ${m.claimable ? "is-ready" : ""} ${m.claimed ? "is-claimed" : ""}">
        <div class="rew-card-ico">${m.icon}</div>
        <div class="rew-card-body">
          <div class="rew-card-head">
            <strong>${esc(t(m.titleKey))}</strong>
            ${m.priority ? `<span class="rew-prio-tag">⭐ ${esc(t("rew.priorityBadge"))}</span>` : ""}
          </div>
          <p class="rew-card-desc">${esc(t(m.descKey))}</p>
          <div class="rew-bar"><div class="rew-bar-fill ${m.priority ? "gold" : ""}" style="width:${pct}%"></div></div>
          <div class="rew-card-foot">
            <div class="rew-chips">${renderPayoutChips(m)}</div>
            <span class="rew-prog-txt">${fmtNum(m.progress)}/${fmtNum(m.target)}</span>
          </div>
        </div>
        <div class="rew-card-act">${actionHtml}</div>
      </div>`;
  }).join("");

  return `
    <div class="rew-hero streak">
      <div class="rew-hero-top">
        <div>
          <strong class="rew-hero-title">📅 ${esc(t("rew.streakTitle"))}</strong>
          <small class="rew-hero-sub">${esc(t("rew.streakSub", { n: snap.streakDay || 0 }))} · ${esc(t("rew.utcResetNote"))}</small>
        </div>
        ${streakBtn}
      </div>
      <div class="rew-streak-grid">${daysHtml}</div>
    </div>
    <div class="rew-section-head">
      <strong>🎯 ${esc(t("rew.dailyMissionsTitle"))}</strong>
      <small>${esc(t("rew.dailyMissionsSub"))}</small>
    </div>
    <div class="rew-list">${missionsHtml}</div>`;
}

function renderBoostTab(mode, snap, claimingKey) {
  const isMonthly = mode === "monthly";
  const data = isMonthly ? snap.monthly : snap.weekly;
  const pct = Math.min(100, Math.round(((data.boostPts || 0) / Math.max(1, data.maxPts || 1)) * 100));
  const buffText = data.activeBuffLabelKey
    ? t(data.activeBuffLabelKey)
    : t("rew.noActiveBuff");

  const statsHtml = isMonthly
    ? `
      <div class="rew-mini-stat"><span>📋 PTC</span><b>${fmtNum(data.ptcCount || 0)}</b></div>
      <div class="rew-mini-stat"><span>🏪 ${esc(t("rew.statBazaar"))}</span><b>${fmtNum(data.bazaarCount || 0)}</b></div>
      <div class="rew-mini-stat"><span>📢 ${esc(t("rew.statAds"))}</span><b>${fmtNum(data.adClickCount || 0)}</b></div>
      <div class="rew-mini-stat"><span>📆 ${esc(t("rew.statActiveDays"))}</span><b>${fmtNum(data.activeDaysCount || 0)}</b></div>`
    : `
      <div class="rew-mini-stat"><span>📋 PTC</span><b>${fmtNum(data.ptcCount || 0)}</b></div>
      <div class="rew-mini-stat"><span>🏪 ${esc(t("rew.statBazaar"))}</span><b>${fmtNum(data.bazaarCount || 0)}</b></div>
      <div class="rew-mini-stat"><span>📢 ${esc(t("rew.statAds"))}</span><b>${fmtNum(data.adClickCount || 0)}</b></div>
      <div class="rew-mini-stat"><span>🎮 ${esc(t("rew.statPlay"))}</span><b>${fmtNum(data.playCount || 0)}</b></div>`;

  const claimKind = isMonthly ? "monthly_tier" : "weekly_tier";
  const tiersHtml = (data.tiers || []).map((tier) => {
    const tierPct = Math.min(100, Math.round(((data.boostPts || 0) / Math.max(1, tier.ptsRequired)) * 100));
    const busy = claimingKey === `${claimKind}:${tier.id}`;
    let actHtml = "";
    if (tier.claimed) {
      actHtml = `<span class="rew-done-tag">✓ ${esc(t("rew.claimed"))}</span>`;
    } else if (tier.claimable) {
      actHtml = `<button class="btn small gold" type="button" data-rew-claim="${claimKind}" data-rew-id="${esc(tier.id)}" ${busy ? "disabled" : ""}>${busy ? "..." : esc(t("rew.claimBtn"))}</button>`;
    } else {
      actHtml = `<span class="rew-prog-badge">${fmtNum(Math.min(data.boostPts || 0, tier.ptsRequired))}/${fmtNum(tier.ptsRequired)}</span>`;
    }

    return `
      <div class="rew-card ${tier.claimable ? "is-ready" : ""} ${tier.claimed ? "is-claimed" : ""}">
        <div class="rew-card-ico">${tier.icon}</div>
        <div class="rew-card-body">
          <div class="rew-card-head">
            <strong>${esc(t("rew.tierLabel", { n: tier.tier }))} · ${esc(t(tier.buffLabelKey))}</strong>
          </div>
          <p class="rew-card-desc">${esc(t("rew.tierReqDesc", { pts: fmtNum(tier.ptsRequired) }))}</p>
          <div class="rew-bar"><div class="rew-bar-fill ${isMonthly ? "purple" : "gold"}" style="width:${tierPct}%"></div></div>
          <div class="rew-card-foot">
            <div class="rew-chips">${renderPayoutChips(tier)}</div>
          </div>
        </div>
        <div class="rew-card-act">${actHtml}</div>
      </div>`;
  }).join("");

  return `
    <div class="rew-hero ${isMonthly ? "monthly" : "weekly"}">
      <div class="rew-hero-top">
        <div>
          <strong class="rew-hero-title">${isMonthly ? `👑 ${esc(t("rew.monthlyHeroTitle"))}` : `⚡ ${esc(t("rew.weeklyHeroTitle"))}`}</strong>
          <small class="rew-hero-sub">${isMonthly ? esc(snap.monthKey) : esc(snap.weekKey)} · ${esc(buffText)}</small>
        </div>
        <div class="rew-pts-total">
          <b>${fmtNum(data.boostPts || 0)}</b>
          <span>/ ${fmtNum(data.maxPts || 0)} ${esc(t("rew.ptsShort"))}</span>
        </div>
      </div>
      <div class="rew-bar big"><div class="rew-bar-fill ${isMonthly ? "purple" : "gold"}" style="width:${pct}%"></div></div>
      <div class="rew-mini-stats">${statsHtml}</div>
    </div>
    <div class="rew-ptc-banner">
      <div class="rew-ptc-banner-txt">
        <strong>⭐ ${esc(t("rew.ptcBoostBannerTitle"))}</strong>
        <small>${esc(t("rew.ptcBoostBannerDesc"))}</small>
      </div>
      <button class="btn small gold" type="button" data-rew-open-ptc="1">📋 ${esc(t("rew.openPtcBtn"))}</button>
    </div>
    <div class="rew-list">${tiersHtml}</div>
    ${renderWeightsLegend()}`;
}

export function openRewardsModal(initialTab = "daily") {
  let activeTab = ["daily", "weekly", "monthly"].includes(initialTab) ? initialTab : "daily";
  let claimingKey = null;
  let initialFetchStarted = false;

  openModal({
    icon: () => svgUiIcon("rewards"),
    title: () => t("rew.modalTitle"),
    events: ["save", "lang", "rewardsUpdated"],
    shouldRepaint(evt) {
      if (evt === "lang") return true;
      return !claimingKey;
    },
    render(body, api) {
      const snap = getRewardsState();
      if (!snap) {
        body.innerHTML = `<div class="rew-loading">${esc(t("rew.loading"))}</div>`;
        if (!initialFetchStarted) {
          initialFetchStarted = true;
          syncRewardsState();
        }
        return;
      }

      const dBadge = snap.claimableDailyCount > 0 ? `<span class="rew-tab-badge">${snap.claimableDailyCount}</span>` : "";
      const wBadge = snap.claimableWeeklyCount > 0 ? `<span class="rew-tab-badge">${snap.claimableWeeklyCount}</span>` : "";
      const mBadge = snap.claimableMonthlyCount > 0 ? `<span class="rew-tab-badge">${snap.claimableMonthlyCount}</span>` : "";

      const tabsHtml = `
        <div class="rew-tabs">
          <button class="rew-tab ${activeTab === "daily" ? "active" : ""}" type="button" data-rew-tab="daily">
            🎁 ${esc(t("rew.tabDaily"))} ${dBadge}
          </button>
          <button class="rew-tab ${activeTab === "weekly" ? "active" : ""}" type="button" data-rew-tab="weekly">
            ⚡ ${esc(t("rew.tabWeekly"))} ${wBadge}
          </button>
          <button class="rew-tab ${activeTab === "monthly" ? "active" : ""}" type="button" data-rew-tab="monthly">
            👑 ${esc(t("rew.tabMonthly"))} ${mBadge}
          </button>
        </div>`;

      let contentHtml = "";
      if (activeTab === "daily") contentHtml = renderDailyTab(snap, claimingKey);
      else if (activeTab === "weekly") contentHtml = renderBoostTab("weekly", snap, claimingKey);
      else contentHtml = renderBoostTab("monthly", snap, claimingKey);

      body.innerHTML = `${tabsHtml}<div class="rew-body">${contentHtml}</div>`;

      body.onclick = async (e) => {
        const tabBtn = e.target.closest("[data-rew-tab]");
        if (tabBtn) {
          activeTab = tabBtn.dataset.rewTab || "daily";
          api.repaint();
          return;
        }

        const ptcBtn = e.target.closest("[data-rew-open-ptc]");
        if (ptcBtn) {
          openPtcTasksModal();
          return;
        }

        const claimBtn = e.target.closest("[data-rew-claim]");
        if (claimBtn && !claimBtn.disabled && !claimingKey) {
          const kind = claimBtn.dataset.rewClaim;
          const id = claimBtn.dataset.rewId || "";
          claimingKey = `${kind}:${id}`;
          claimBtn.disabled = true;
          try {
            await claimReward(kind, id);
          } finally {
            claimingKey = null;
            api.repaint();
          }
        }
      };
    }
  });

  // Always refresh server state in the background on open
  syncRewardsState();
}
