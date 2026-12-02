// ─────────────────────────────────────────────────────────────
//  Correio Central (Post Office) Modal
//  - View letters, shift rewards, and daily pool prizes
//  - Claim individual rewards or "Receber Tudo" in 1 click
//  - Send gifts with bronze coin tax fee to other online players
// ─────────────────────────────────────────────────────────────
import { openModal } from "../modal.js";
import { t, fmtNum, getLang } from "../../i18n.js";
import { esc } from "../../utils.js";
import { getMailState, fetchInbox, claimMail, claimAllMail, markMailRead, sendGiftMail } from "../../systems/mail.js";
import { toast } from "../ui/toast.js";

export function openPostOffice() {
  fetchInbox(); // Refresh fresh mail data from server
  let filter = "all"; // "all" | "rewards" | "unread" | "gift"
  let expandedMailId = null;

  openModal({
    title: () => t("place.postOffice"),
    events: ["mail", "save", "lang"],
    render(body, api) {
      const state = getMailState();
      const allMails = state.mails || [];
      const totalClaimable = state.totalClaimableBronze || 0;
      const isClaiming = !!state.claiming;

      let filtered = allMails;
      if (filter === "rewards") {
        filtered = allMails.filter((m) => m.reward && !m.claimed);
      } else if (filter === "unread") {
        filtered = allMails.filter((m) => !m.read);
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
        listHtml = `
          <div class="mail-gift-form-wrap" style="padding: 12px; background: rgba(25,32,40,0.4); border-radius: 10px;">
            <div class="field-group">
              <label style="font-weight: 700; font-size: 13px; display: block; margin-bottom: 4px;">${esc(t("mail.giftRecipient"))}</label>
              <input id="gift-recipient-input" type="text" class="input-text" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.3); color: #fff;" placeholder="username..." />
            </div>
            <div class="field-group" style="margin-top: 12px;">
              <label style="font-weight: 700; font-size: 13px; display: block; margin-bottom: 4px;">${esc(t("mail.giftBronze"))}</label>
              <input id="gift-bronze-input" type="number" min="1" class="input-text" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.3); color: #fff;" value="50" />
            </div>
            <div class="field-group" style="margin-top: 12px;">
              <label style="font-weight: 700; font-size: 13px; display: block; margin-bottom: 4px;">${esc(t("mail.giftMessage"))}</label>
              <textarea id="gift-message-input" class="input-textarea" style="width: 100%; padding: 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(0,0,0,0.3); color: #fff;" placeholder="Mensagem para o amigo..." rows="3"></textarea>
            </div>
            <p class="mail-gift-fee-notice" style="font-size: 12px; color: #f5c518; margin-top: 10px;">⚠️ ${esc(t("mail.giftFeeNote"))}</p>
            <button id="mail-send-gift-btn" class="btn good" type="button" style="width: 100%; margin-top: 14px; font-weight: 700; padding: 10px;">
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

      // Event bindings
      const claimAllBtn = body.querySelector("#mail-claim-all-btn");
      if (claimAllBtn) {
        claimAllBtn.onclick = () => {
          if (getMailState().claiming) return;
          claimAllBtn.disabled = true;
          claimAllMail();
        };
      }

      const sendBtn = body.querySelector("#mail-send-gift-btn");
      if (sendBtn) {
        sendBtn.onclick = async () => {
          const recipient = body.querySelector("#gift-recipient-input")?.value?.trim();
          const bronze = Number(body.querySelector("#gift-bronze-input")?.value) || 0;
          const msg = body.querySelector("#gift-message-input")?.value?.trim() || "";
          if (!recipient || bronze <= 0) {
            toast(t("mail.giftError"), "bad");
            return;
          }
          sendBtn.disabled = true;
          const ok = await sendGiftMail(recipient, bronze, msg);
          if (ok) {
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
          api.repaint();
        };
      });

      body.querySelectorAll(".mail-claim-one-btn").forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          if (getMailState().claiming) return;
          const mid = btn.dataset.claimId;
          if (mid) {
            btn.disabled = true;
            claimMail(mid);
          }
        };
      });

      body.querySelectorAll(".mail-card").forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest("button")) return;
          const mid = card.dataset.mailId;
          expandedMailId = (expandedMailId === mid) ? null : mid;
          markMailRead(mid);
          api.repaint();
        };
      });
    }
  });
}
