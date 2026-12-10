// ─────────────────────────────────────────────────────────────
//  Correio Central (Post Office) Modal
//  - View letters, shift rewards, and daily pool prizes
//  - Claim individual rewards or "Receber Tudo" in 1 click
//  - Send gifts with bronze coin tax fee to other online players
// ─────────────────────────────────────────────────────────────
import { openModal } from "../modal.js";
import { bal } from "../../state.js";
import { t, fmtNum, getLang } from "../../i18n.js";
import { esc } from "../../utils.js";
import { money } from "../../data/currencies.js";
import { getMailState, fetchInbox, claimMail, claimAllMail, markMailRead, sendGiftMail } from "../../systems/mail.js";
import { toast } from "../toast.js";

const GIFT_TAX_BRONZE = 10;

export function openPostOffice() {
  fetchInbox(); // Refresh fresh mail data from server
  let filter = "all"; // "all" | "rewards" | "unread" | "gift"
  let expandedMailId = null;
  const giftDraft = { recipient: "", bronze: "50", message: "" };

  openModal({
    title: () => t("place.postOffice"),
    events: ["mail", "save", "lang"],
    shouldRepaint: (evt) => evt === "lang" || filter !== "gift",
    render(body, api) {
      const prevListEl = body.querySelector(".mail-list-wrap");
      const prevListScroll = prevListEl ? prevListEl.scrollTop : 0;

      const state = getMailState();
      const allMails = state.mails || [];
      const totalClaimable = state.totalClaimableBronze || 0;
      const isClaiming = !!state.claiming;

      let filtered = allMails;
      if (filter === "rewards") {
        filtered = allMails.filter((m) => m.reward && !m.claimed);
      } else if (filter === "unread") {
        filtered = allMails.filter((m) => !m.read || (expandedMailId && m.id === expandedMailId));
      }

      const rewardCount = allMails.filter((m) => m.reward && !m.claimed).length;
      const unreadCount = allMails.filter((m) => !m.read).length;

      // Claim all banner
      let claimAllBanner = "";
      if (totalClaimable > 0 && filter !== "gift") {
        claimAllBanner = `
          <div class="mail-claim-all-box">
            <div class="mail-claim-info">
              <span class="mail-gift-icon">🎁</span>
              <div>
                <strong>${esc(t("mail.claimAllTitle", { n: fmtNum(totalClaimable) }))}</strong>
                <p>${esc(t("mail.claimAllDesc"))}</p>
              </div>
            </div>
            <button id="mail-claim-all-btn" class="btn good small" type="button" style="white-space: nowrap; font-weight: 700;" ${isClaiming ? "disabled" : ""}>
              📥 ${esc(t("mail.claimAllBtn", { n: fmtNum(totalClaimable) }))}
            </button>
          </div>
        `;
      }

      // Tabs
      const tabsHtml = `
        <div class="tabs mail-tabs">
          <button class="${filter === "all" ? "on" : ""}" data-tab="all" type="button">
            ${esc(t("mail.tabAll"))} (${allMails.length})
          </button>
          <button class="${filter === "rewards" ? "on" : ""}" data-tab="rewards" type="button">
            🎁 ${esc(t("mail.tabRewards"))} ${rewardCount > 0 ? `<span class="mail-badge-count">${rewardCount}</span>` : ""}
          </button>
          <button class="${filter === "unread" ? "on" : ""}" data-tab="unread" type="button">
            ✉️ ${esc(t("mail.tabUnread"))} ${unreadCount > 0 ? `<span class="mail-badge-count">${unreadCount}</span>` : ""}
          </button>
          <button class="${filter === "gift" ? "on" : ""}" data-tab="gift" type="button">
            🎁 ${esc(t("mail.tabGift"))}
          </button>
        </div>
      `;

      // Letters list or Gift form
      let listHtml = "";
      if (filter === "gift") {
        const myBronze = bal("bronze");
        const draftAmt = Math.max(0, Math.floor(Number(giftDraft.bronze) || 0));
        const totalCost = draftAmt + GIFT_TAX_BRONZE;
        listHtml = `
          <div class="mail-gift-form-wrap" style="padding: 12px; background: rgba(25,32,40,0.4); border-radius: 10px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; font-size:12.5px;">
              <span>💳 ${esc(t("gm.balance"))}:</span>
              <strong>${money(myBronze, "bronze")}</strong>
            </div>
            <div class="field-group">
              <label style="font-weight: 700; font-size: 13px; display: block; margin-bottom: 4px;">${esc(t("mail.giftRecipient"))}</label>
              <input id="gift-recipient-input" type="text" class="input-text" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.3); color: #fff;" placeholder="username..." value="${esc(giftDraft.recipient)}" />
            </div>
            <div class="field-group" style="margin-top: 12px;">
              <label style="font-weight: 700; font-size: 13px; display: block; margin-bottom: 4px;">${esc(t("mail.giftBronze"))}</label>
              <input id="gift-bronze-input" type="number" min="1" step="1" class="input-text" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.3); color: #fff;" value="${esc(giftDraft.bronze)}" />
            </div>
            <div class="field-group" style="margin-top: 12px;">
              <label style="font-weight: 700; font-size: 13px; display: block; margin-bottom: 4px;">${esc(t("mail.giftMessage"))}</label>
              <textarea id="gift-message-input" class="input-textarea" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.3); color: #fff;" placeholder="..." rows="3">${esc(giftDraft.message)}</textarea>
            </div>
            <p class="mail-gift-fee-notice" style="font-size: 12px; color: #f5c518; margin-top: 10px;">⚠️ ${esc(t("mail.giftFeeNote"))}</p>
            <p id="gift-total-preview" style="font-size: 12.5px; margin-top: 4px; color: ${myBronze >= totalCost && draftAmt >= 1 ? "var(--ok)" : "var(--bad)"}; font-weight: 700;">
              ${esc(t("mail.giftTotalCost", { amount: fmtNum(draftAmt), fee: GIFT_TAX_BRONZE, total: fmtNum(totalCost) }))}
            </p>
            <button id="mail-send-gift-btn" class="btn good" type="button" style="width: 100%; margin-top: 12px; font-weight: 700; padding: 10px;">
              🎁 ${esc(t("mail.btnSendGift"))}
            </button>
          </div>
        `;
      } else if (filtered.length === 0) {
        listHtml = `
          <div class="mail-empty-state" style="text-align: center; padding: 32px; color: rgba(255,255,255,0.6);">
            <span style="font-size: 38px;">📭</span>
            <p style="margin-top: 8px;">${esc(t("mail.empty"))}</p>
          </div>
        `;
      } else {
        listHtml = filtered.map((m) => {
          const isExpanded = expandedMailId === m.id;
          const hasReward = m.reward && (m.reward.bronze > 0 || m.reward.items);
          const isClaimed = !!m.claimed;
          const isVip = m.type === "vip_status";

          let rewardBadge = "";
          if (hasReward) {
            const b = m.reward.bronze || 0;
            rewardBadge = `
              <div class="mail-reward-row">
                <span class="mail-reward-chip">+${fmtNum(b)} 🥉</span>
                <button class="btn ${isClaimed ? "alt" : "good"} small mail-claim-one-btn" data-claim-id="${esc(m.id)}" type="button" ${isClaimed || isClaiming ? "disabled" : ""}>
                  ${isClaimed ? "✅ " + esc(t("mail.alreadyClaimed")) : "🎁 " + esc(t("mail.claimBtn"))}
                </button>
              </div>
            `;
          }

          const dateLocale = getLang() === "pt" ? "pt-PT" : "en-US";
          const dateStr = m.createdAt ? new Date(m.createdAt).toLocaleDateString(dateLocale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

          return `
            <div class="mail-card ${!m.read ? "unread" : ""} ${isVip ? "vip-letter" : ""}" data-mail-id="${esc(m.id)}">
              <div class="mail-header-row">
                <div class="mail-sender-group">
                  <span class="mail-sender-icon">${m.senderIcon || "📨"}</span>
                  <div>
                    <strong class="mail-sender-name">${esc(m.sender || t("mail.systemSender"))}</strong>
                    <div class="mail-subject">${esc(m.subject || "")}</div>
                  </div>
                </div>
                <div class="mail-date-meta">
                  <span class="mail-date">${dateStr}</span>
                  ${!m.read ? `<span class="mail-unread-pip"></span>` : ""}
                </div>
              </div>

              <div class="mail-body-content ${isExpanded ? "expanded" : ""}">
                <p>${esc(m.body || "")}</p>
              </div>

              ${rewardBadge}
            </div>
          `;
        }).join("");
      }

      body.innerHTML = `
        <div class="mail-modal-container">
          <div class="mail-banner-header">
            <span>📮</span>
            <div>
              <b>${esc(t("mail.bannerTitle"))}</b>
              <small>${esc(t("mail.bannerSub"))}</small>
            </div>
          </div>
          ${claimAllBanner}
          ${tabsHtml}
          <div class="mail-list-wrap">
            ${listHtml}
          </div>
        </div>
      `;

      const nextListEl = body.querySelector(".mail-list-wrap");
      if (nextListEl && prevListScroll > 0) {
        nextListEl.scrollTop = prevListScroll;
      }

      // Event bindings
      const claimAllBtn = body.querySelector("#mail-claim-all-btn");
      if (claimAllBtn) {
        claimAllBtn.onclick = async () => {
          if (getMailState().claiming) return;
          claimAllBtn.disabled = true;
          const ok = await claimAllMail();
          if (!ok && claimAllBtn.isConnected) {
            claimAllBtn.disabled = !!getMailState().claiming;
          }
        };
      }

      const recipientInput = body.querySelector("#gift-recipient-input");
      const bronzeInput = body.querySelector("#gift-bronze-input");
      const msgInput = body.querySelector("#gift-message-input");
      const totalPreview = body.querySelector("#gift-total-preview");
      if (recipientInput) {
        recipientInput.oninput = () => { giftDraft.recipient = recipientInput.value; };
      }
      if (bronzeInput) {
        bronzeInput.oninput = () => {
          giftDraft.bronze = bronzeInput.value;
          const amt = Math.max(0, Math.floor(Number(bronzeInput.value) || 0));
          const tot = amt + GIFT_TAX_BRONZE;
          if (totalPreview) {
            totalPreview.textContent = t("mail.giftTotalCost", { amount: fmtNum(amt), fee: GIFT_TAX_BRONZE, total: fmtNum(tot) });
            totalPreview.style.color = bal("bronze") >= tot && amt >= 1 ? "var(--ok)" : "var(--bad)";
          }
        };
      }
      if (msgInput) {
        msgInput.oninput = () => { giftDraft.message = msgInput.value; };
      }

      const sendBtn = body.querySelector("#mail-send-gift-btn");
      if (sendBtn) {
        sendBtn.onclick = async () => {
          const recipient = recipientInput?.value?.trim();
          const bronze = Math.floor(Number(bronzeInput?.value) || 0);
          const msg = msgInput?.value?.trim() || "";
          if (!recipient || bronze < 1) {
            toast(t("mail.giftError"), "bad");
            return;
          }
          sendBtn.disabled = true;
          const ok = await sendGiftMail(recipient, bronze, msg);
          if (ok) {
            giftDraft.recipient = "";
            giftDraft.bronze = "50";
            giftDraft.message = "";
            filter = "all";
            api.repaint();
          } else {
            sendBtn.disabled = false;
          }
        };
      }

      body.querySelectorAll("[data-tab]").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          filter = btn.dataset.tab;
          expandedMailId = null;
          api.repaint();
        };
      });

      body.querySelectorAll(".mail-claim-one-btn").forEach((btn) => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          if (getMailState().claiming) return;
          const mid = btn.dataset.claimId;
          if (mid) {
            btn.disabled = true;
            const ok = await claimMail(mid);
            if (!ok && btn.isConnected) {
              btn.disabled = !!getMailState().claiming;
            }
          }
        };
      });

      body.querySelectorAll(".mail-card").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("button")) return;
          const mid = card.dataset.mailId;
          expandedMailId = (expandedMailId === mid) ? null : mid;
          markMailRead(mid, { emitEvent: false });
          api.repaint();
        };
      });
    }
  });
}
