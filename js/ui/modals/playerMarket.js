// The Bazaar: players trade with each other using bronze / silver / gold coins.
import { S, now, inv, bal } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc, fmtTime } from "../../utils.js";
import { COINS, money, curName } from "../../data/currencies.js";
import { ALL_ITEM_IDS, listSellableItems, itemIcon, itemName } from "../../data/items.js";
import { MAX_LISTING_PRICE, MAX_PLAYER_LISTINGS, LISTING_TTL_MS } from "../../config.js";
import { createListing, cancelListing, buyListing, isListingExpired, myActiveListingsCount } from "../../systems/market.js";
import { commit, savePath } from "../../systems/db.js";
import { toast } from "../toast.js";
import { playCoin } from "../../systems/audio.js";
import { openModal } from "../modal.js";

function remainingText(l) {
  const exp = typeof l.expiresAt === "number" ? l.expiresAt : (typeof l.createdAt === "number" ? l.createdAt + LISTING_TTL_MS : 0);
  if (!exp) return "";
  const leftSec = Math.max(0, Math.floor((exp - now()) / 1000));
  return leftSec <= 0 ? t("pm.expired") : fmtTime(leftSec);
}

export function openPlayerMarket() {
  let tab = "browse";
  let filter = "all";

  openModal({
    title: () => t("place.bazaar"),
    events: ["listings", "save", "lang"],
    shouldRepaint: (evt) => !(tab === "sell" || tab === "billboard" && evt !== "lang"),
    render(body, api) {
      const all = Object.entries(S.listings || {})
        .map(([id, l]) => ({ id, ...l }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const open = all.filter((l) => !l.soldTo && !isListingExpired(l));

      const card = (l, mine) => {
        const exp = isListingExpired(l);
        const rem = remainingText(l);
        return `
        <div class="row">
          <span class="ico-lg">${itemIcon(l.item)}</span>
          <div class="grow"><b>${esc(itemName(l.item))}</b> <span class="qty">×${fmtNum(l.qty)}</span>
            <small>${esc(t("pm.seller"))}: ${esc(l.sellerName || "?")}${rem ? ` · ⏱️ ${esc(rem)}` : ""}</small></div>
          <div class="btns col">
            ${money(l.price, l.currency)}
            ${mine
              ? `<button class="btn small alt" data-cancel="${l.id}" type="button">${esc(exp ? t("pm.reclaim") : t("act.cancel"))}</button>`
              : `<button class="btn small" data-buy="${l.id}" type="button" ${bal(l.currency) < l.price ? "disabled" : ""}>${esc(t("act.buy"))}</button>`}
          </div>
        </div>`;
      };

      let content = "";
      if (tab === "browse") {
        const list = open.filter((l) => filter === "all" || l.item === filter);
        const opts = [`<option value="all">${esc(t("pm.filterAll"))}</option>`]
          .concat(ALL_ITEM_IDS.map((id) => `<option value="${id}" ${filter === id ? "selected" : ""}>${esc(itemName(id))}</option>`)).join("");
        content = `<select id="pm-filter">${opts}</select>` +
          (list.length ? list.map((l) => card(l, l.seller === S.uid)).join("") : `<p class="muted">${esc(t("pm.empty"))}</p>`);
      } else if (tab === "mine") {
        const mine = all.filter((l) => l.seller === S.uid);
        const activeCount = myActiveListingsCount();
        content = `<p class="muted" style="font-size: 12px;">${esc(t("pm.activeSlots", { n: activeCount, max: MAX_PLAYER_LISTINGS }))}</p>` +
          (mine.length
            ? mine.map((l) => l.soldTo
                ? `<div class="row"><span class="ico-lg">${itemIcon(l.item)}</span><div class="grow"><b>${esc(itemName(l.item))}</b> <span class="qty">×${fmtNum(l.qty)}</span><small>✔ ${esc(t("pm.sold"))}</small></div>${money(l.price, l.currency)}</div>`
                : card(l, true)).join("")
            : `<p class="muted">${esc(t("pm.noneMine"))}</p>`);
      } else if (tab === "billboard") {
        const bronzeBal = bal("bronze");
        const canPay = bronzeBal >= 50;
        content = `
          <div style="display:grid; gap:8px;">
            <b>${esc(t("pm.billboardTitle"))}</b>
            <p class="muted" style="font-size:12px; line-height:1.4;">${esc(t("pm.billboardDesc"))}</p>
            <textarea id="pm-ad-msg" rows="3" placeholder="${esc(t("pm.billboardMsgPh"))}" style="width:100%; background:rgba(0,0,0,0.2); border:1px solid rgba(255,255,255,0.15); border-radius:6px; color:#fff; padding:8px; font-size:13px;"></textarea>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="qty">💳 ${esc(t("gm.balance"))} ${money(bronzeBal, "bronze")} (Tax: 50 🥉)</span>
              <button class="btn gold" id="pm-publish-ad" type="button" ${canPay ? "" : "disabled"}>${esc(t("pm.billboardBtn"))}</button>
            </div>
          </div>`;
      } else {
        const activeCount = myActiveListingsCount();
        const atLimit = activeCount >= MAX_PLAYER_LISTINGS;
        const items = listSellableItems(S.save?.inv || {});
        content = `
          <p class="muted" style="font-size: 12px;">${esc(t("pm.activeSlots", { n: activeCount, max: MAX_PLAYER_LISTINGS }))} · ${esc(t("pm.ttlNote"))}</p>
        ` + (items.length ? `
          <label>${esc(t("pm.item"))}</label>
          <select id="pm-item">${items.map((id) => `<option value="${id}">${esc(itemName(id))} (×${fmtNum(inv(id))})</option>`).join("")}</select>
          <div class="grid2">
            <div><label>${esc(t("pm.qty"))}</label><input id="pm-qty" type="number" min="1" step="1" value="1" inputmode="numeric"></div>
            <div><label>${esc(t("pm.price"))}</label><input id="pm-price" type="number" min="1" max="${MAX_LISTING_PRICE}" step="1" value="10" inputmode="numeric"></div>
          </div>
          <label>${esc(t("pm.currency"))}</label>
          <select id="pm-cur">${COINS.map((c) => `<option value="${c}">${esc(curName(c))}</option>`).join("")}</select>
          <button class="btn" id="pm-create" type="button" ${atLimit ? "disabled" : ""}>${esc(atLimit ? t("pm.limitReached", { n: MAX_PLAYER_LISTINGS }) : t("pm.create"))}</button>
          <p class="muted small-note">${esc(t("pm.escrow"))}</p>`
          : `<p class="muted">${esc(t("pm.noItems"))}</p>`);
      }

      body.innerHTML = `
        <div class="tabs">
          ${["browse", "sell", "mine", "billboard"].map((k) => `<button class="${tab === k ? "on" : ""}" data-tab="${k}" type="button">${esc(t(`pm.tab.${k}`))}</button>`).join("")}
        </div>${content}`;

      const filterEl = body.querySelector("#pm-filter");
      if (filterEl) filterEl.onchange = () => { filter = filterEl.value; api.repaint(); };

      body.onclick = async (e) => {
        const tabBtn = e.target.closest("[data-tab]");
        if (tabBtn) { tab = tabBtn.dataset.tab; api.repaint(); return; }
        const buy = e.target.closest("[data-buy]");
        if (buy && !buy.disabled) { buyListing(buy.dataset.buy); return; }
        const cancel = e.target.closest("[data-cancel]");
        if (cancel) { cancelListing(cancel.dataset.cancel); return; }
        if (e.target.id === "pm-create") {
          const ok = await createListing({
            item: body.querySelector("#pm-item").value,
            qty: +body.querySelector("#pm-qty").value,
            price: +body.querySelector("#pm-price").value,
            currency: body.querySelector("#pm-cur").value
          });
          if (ok) { tab = "mine"; api.repaint(); }
        }
        if (e.target.id === "pm-publish-ad") {
          const msgEl = body.querySelector("#pm-ad-msg");
          const msg = String(msgEl?.value || "").trim();
          if (!msg || msg.length < 3) {
            toast(t("msg.badPrice"), "bad");
            return;
          }
          if (bal("bronze") < 50) {
            toast(t("msg.notEnough"), "bad");
            return;
          }
          const adId = "ad_" + Date.now();
          const adPayload = {
            id: adId,
            seller: S.uid,
            sellerName: S.profile?.username || "Jogador",
            text: msg,
            createdAt: Date.now()
          };
          const ok = await commit({
            [savePath(S.uid, "wallet/bronze")]: increment(-50),
            [`world/govState/billboardAds/${adId}`]: adPayload
          });
          if (ok) {
            playCoin();
            toast(t("pm.billboardSuccess"), "good", 4500);
            if (msgEl) msgEl.value = "";
            tab = "browse";
            api.repaint();
          }
        }
      };
    }
  });
}
