import { bal, S, isAdExempt } from "../../state.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { ALL_CURRENCIES, EXCHANGES, curIcon, money } from "../../data/currencies.js";
import { exchange, fetchFaucetPayWithdrawState, withdrawUsdcFaucetPay } from "../../systems/economy.js";
import { buyAdExemption, formatExemptionTime } from "../../systems/ads.js";
import { AD_EXEMPTION_COST_GOLD } from "../../config.js";
import { requestNotificationPermission, getNotificationPermission, isNotificationSupported } from "../../systems/notifications.js";
import { openModal } from "../modal.js";

function fpStatusMeta(status) {
  if (status === "paid") return { cls: "ready", label: t("wal.fpStatusPaid") };
  if (status === "refunded") return { cls: "claimed", label: t("wal.fpStatusRefunded") };
  return { cls: "claimed", label: t("wal.fpStatusPending") };
}

function formatWithdrawDate(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch (_) {
    return "";
  }
}

export function openWallet() {
  const storageKey = `kwanza_fp_to_${S.uid || "anon"}`;
  let draftTo = "";
  try {
    draftTo = localStorage.getItem(storageKey) || "";
  } catch (_) {}
  let draftAmount = "1";
  let fpState = null;
  let fpLoaded = false;
  let withdrawing = false;
  let modalApi = null;

  const isTypingInForm = () => {
    const id = document.activeElement?.id;
    return id === "wal-fp-to" || id === "wal-fp-amount";
  };

  async function loadFpState() {
    const res = await fetchFaucetPayWithdrawState();
    fpLoaded = true;
    if (res) fpState = res;
    if (modalApi && !withdrawing && !isTypingInForm()) {
      modalApi.repaint();
    }
  }

  modalApi = openModal({
    title: () => t("wal.title"),
    events: ["save", "lang", "adExemptChanged", "notifications:changed"],
    shouldRepaint: () => !withdrawing && !isTypingInForm(),
    render(body, api) {
      modalApi = api;
      const balances = ALL_CURRENCIES.map((c) =>
        `<div class="row"><span class="ico-lg">${curIcon(c)}</span>
           <div class="grow"><b>${esc(t(`cur.${c}`))}</b><small>${esc(t(c === "pp" ? "wal.ppInfo" : "wal.coinInfo"))}</small></div>
           ${money(bal(c), c)}</div>`).join("");

      const ex = EXCHANGES.map((x) =>
        `<button class="btn alt" data-from="${x.from}" data-to="${x.to}" type="button" ${bal(x.from) < x.cost ? "disabled" : ""}>
           ${money(x.cost, x.from)} <span class="arrow">→</span> ${money(x.gain, x.to)}
         </button>`).join("");

      const goldBal = bal("gold");
      const maxGold = fpState?.maxGold || 100;
      const minGold = fpState?.minGold || 1;
      const rate = fpState?.rateGoldToUsdc || 1;
      const parsedAmt = Math.floor(Number(draftAmount) || 0);
      const usdcPreview = Math.max(0, parsedAmt) * rate;
      const configured = fpState ? Boolean(fpState.faucetPayConfigured) : true;
      const history = Array.isArray(fpState?.history) ? fpState.history : [];

      const historyRows = history.length
        ? history.slice(0, 5).map((item) => {
            const st = fpStatusMeta(item.status);
            return `<div class="ws-kv sep" style="font-size:12px;">
              <div>
                <b>-${Number(item.goldAmount)} 🥇 → ${Number(item.usdcAmount)} USDC</b>
                <div class="muted" style="font-size:11px;">${esc(item.to || "")}${item.createdAt ? ` · ${esc(formatWithdrawDate(item.createdAt))}` : ""}</div>
              </div>
              <span class="ws-status-tag ${st.cls}">${esc(st.label)}</span>
            </div>`;
          }).join("")
        : `<p class="muted" style="font-size:12px; margin:0;">${esc(t("wal.fpHistoryEmpty"))}</p>`;

      const faucetPayCard = `
        <h3 style="margin-top:16px;">${esc(t("wal.fpTitle"))}</h3>
        <div class="ws-card">
          <div class="ws-rule-banner">${esc(t("wal.fpRate"))}</div>
          ${fpLoaded && !configured ? `
            <div class="ws-kv" style="color:#ff8e8b; font-size:12px;">
              <span>⚠️ ${esc(t("wal.fpNotConfigured"))}</span>
            </div>
          ` : ""}
          <div class="ws-kv">
            <span class="muted">${esc(t("ad.yourGold"))}</span>
            <b>${goldBal.toLocaleString()} 🥇</b>
          </div>
          <label style="display:grid; gap:4px; font-size:12px;">
            <span class="muted">${esc(t("wal.fpToLabel"))}</span>
            <input id="wal-fp-to" type="text" maxlength="160" value="${esc(draftTo)}" placeholder="${esc(t("wal.fpToPlaceholder"))}" ${withdrawing ? "disabled" : ""}>
          </label>
          <div style="display:grid; grid-template-columns: 1fr auto; gap:8px; align-items:end;">
            <label style="display:grid; gap:4px; font-size:12px;">
              <span class="muted">${esc(t("wal.fpAmountLabel", { min: minGold, max: maxGold }))}</span>
              <input id="wal-fp-amount" type="number" min="${minGold}" max="${maxGold}" step="1" value="${esc(draftAmount)}" ${withdrawing ? "disabled" : ""}>
            </label>
            <div class="ws-status-tag ready" id="wal-fp-preview" style="padding:8px 10px; font-size:13px;">
              = ${usdcPreview} USDC
            </div>
          </div>
          <button id="wal-fp-withdraw-btn" type="button" class="btn gold" ${withdrawing || !configured || goldBal < minGold ? "disabled" : ""}>
            ${withdrawing ? esc(t("wal.fpSending")) : esc(t("wal.fpBtn"))}
          </button>
          ${isNotificationSupported() && getNotificationPermission() !== "granted" ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;background:rgba(245,197,24,0.08);border:1px solid rgba(245,197,24,0.3);border-radius:10px;font-size:12px;">
              <span class="muted" style="line-height:1.3;">${esc(t("notif.walletHint"))}</span>
              <button id="wal-notif-btn" type="button" class="btn alt small">${esc(t("notif.enableBtn"))}</button>
            </div>
          ` : ""}
          <div style="margin-top:4px; display:grid; gap:6px;">
            <div class="muted" style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:.04em;">
              ${esc(t("wal.fpHistoryTitle"))}
            </div>
            ${historyRows}
          </div>
        </div>
      `;

      const exempt = isAdExempt();
      const exemptInfo = formatExemptionTime(S.save?.adExemptUntil);
      const canBuy = goldBal >= AD_EXEMPTION_COST_GOLD;

      const vipBox = `
        <div class="ad-exempt-vip-card" style="margin-top: 14px;">
          <div class="ad-vip-header">
            <div class="ad-vip-title-group">
              <span class="ad-vip-crown">👑</span>
              <div>
                <strong class="ad-vip-title">${esc(t("ad.exemptTitle"))}</strong>
                <div class="ad-vip-subtitle">${esc(t("ad.exemptDesc"))}</div>
              </div>
            </div>
            <span class="ad-vip-tag ${exempt ? "active" : ""}">
              ${exempt ? esc(t("ad.statusActive")) : esc(t("ad.statusInactive"))}
            </span>
          </div>

          ${exempt && exemptInfo ? `
            <div class="ad-vip-active-info">
              ✨ ${esc(t("ad.activeUntil", { date: exemptInfo.dateStr, days: exemptInfo.diffDays }))}
            </div>
          ` : `
            <div class="ad-vip-inactive-info">
              📢 ${esc(t("ad.mandatoryNote"))}
            </div>
          `}

          <div class="ad-vip-footer">
            <div class="ad-vip-balance">
              <small>${esc(t("ad.yourGold"))}</small>
              <span>${goldBal} 🥇</span>
            </div>
            <button id="wal-buy-vip-btn" type="button" class="btn gold small" ${canBuy ? "" : "disabled"}>
              👑 ${exempt ? esc(t("ad.extendExemptBtn", { cost: AD_EXEMPTION_COST_GOLD })) : esc(t("ad.buyExemptBtn", { cost: AD_EXEMPTION_COST_GOLD }))}
            </button>
          </div>
        </div>
      `;

      body.innerHTML = `${balances}
        <h3>${esc(t("wal.exchange"))}</h3>
        <div class="grid2">${ex}</div>
        <p class="muted small-note">${esc(t("wal.rate"))}</p>
        ${faucetPayCard}
        ${vipBox}`;

      const toInput = body.querySelector("#wal-fp-to");
      const amtInput = body.querySelector("#wal-fp-amount");
      const previewEl = body.querySelector("#wal-fp-preview");

      if (toInput) {
        toInput.oninput = () => { draftTo = toInput.value; };
      }
      if (amtInput) {
        amtInput.oninput = () => {
          draftAmount = amtInput.value;
          const n = Math.max(0, Math.floor(Number(draftAmount) || 0));
          if (previewEl) previewEl.textContent = `= ${n * rate} USDC`;
        };
      }

      body.onclick = async (e) => {
        const walNotifBtn = e.target.closest("#wal-notif-btn");
        if (walNotifBtn) {
          await requestNotificationPermission();
          api.repaint();
          return;
        }
        const b = e.target.closest("[data-from]");
        if (b && !b.disabled) { exchange(b.dataset.from, b.dataset.to); return; }
        const vipBtn = e.target.closest("#wal-buy-vip-btn");
        if (vipBtn && !vipBtn.disabled) { buyAdExemption(); return; }
        const fpBtn = e.target.closest("#wal-fp-withdraw-btn");
        if (fpBtn && !fpBtn.disabled && !withdrawing) {
          withdrawing = true;
          api.repaint();
          const result = await withdrawUsdcFaucetPay(draftTo, draftAmount);
          if (result) {
            try { localStorage.setItem(storageKey, draftTo.trim()); } catch (_) {}
            await loadFpState();
          } else {
            await loadFpState();
          }
          withdrawing = false;
          api.repaint();
        }
      };
    }
  });

  loadFpState();
}
