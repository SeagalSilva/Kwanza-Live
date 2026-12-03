// The Bazaar: players buy, sell, place buy orders, manage listings, and post City Billboard ads.
import { S, now, inv, bal } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc, fmtTime } from "../../utils.js";
import { COINS, money, curName } from "../../data/currencies.js";
import { ALL_ITEM_IDS, listSellableItems, itemIcon, itemName } from "../../data/items.js";
import { MAX_LISTING_PRICE, MAX_PLAYER_LISTINGS, LISTING_TTL_MS } from "../../config.js";
import {
  BILLBOARD_PACKAGES,
  getBillboardPackage,
  getActiveBillboardAds,
  formatRemainingAdDuration
} from "../../data/billboard.js";
import {
  calcBazaarFee,
  createListing,
  cancelListing,
  buyListing,
  createBuyOrder,
  cancelBuyOrder,
  fulfillBuyOrder,
  isListingExpired,
  myActiveListingsCount,
  syncBillboardAdsFromServer,
  publishBillboardAd
} from "../../systems/market.js";
import { toast } from "../toast.js";
import { openModal } from "../modal.js";

function remainingText(l) {
  const exp = typeof l.expiresAt === "number" ? l.expiresAt : (typeof l.createdAt === "number" ? l.createdAt + LISTING_TTL_MS : 0);
  if (!exp) return "";
  const leftSec = Math.max(0, Math.floor((exp - now()) / 1000));
  return leftSec <= 0 ? t("pm.expired") : fmtTime(leftSec);
}

export function openPlayerMarket(initialTab = "browse") {
  let tab = ["browse", "sell", "mine", "orders", "billboard"].includes(initialTab) ? initialTab : "browse";
  let filter = "all";
  let selectedPackageId = BILLBOARD_PACKAGES[0].id;
  let billboardDraft = "";
  let publishingAd = false;

  syncBillboardAdsFromServer();

  openModal({
    title: () => t("place.bazaar"),
    events: ["listings", "buyOrders", "billboardAds", "save", "lang"],
    shouldRepaint: (evt) => evt === "lang" || !(tab === "sell" || tab === "billboard" || tab === "orders"),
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
        content = `<p class="muted" style="font-size:11.5px; padding:0 0 6px;">${esc(t("pm.feeNote"))}</p>
          <select id="pm-filter">${opts}</select>` +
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
      } else if (tab === "orders") {
        const allOrders = Object.entries(S.buyOrders || {})
          .map(([id, o]) => ({ id, ...o }))
          .filter((o) => o && !o.fulfilledBy && !isListingExpired(o))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

        const ordersHtml = allOrders.length ? allOrders.map((o) => {
          const isMine = o.buyer === S.uid;
          const canFulfill = !isMine && inv(o.item) >= o.qty;
          const rem = remainingText(o);
          return `
            <div class="row">
              <span class="ico-lg">${itemIcon(o.item)}</span>
              <div class="grow">
                <b>${esc(itemName(o.item))}</b> <span class="qty">×${fmtNum(o.qty)}</span>
                <small>${esc(t("pm.reqBuyer"))}: ${esc(o.buyerName || "?")}${rem ? ` · ⏱️ ${esc(rem)}` : ""}</small>
              </div>
              <div class="btns col">
                ${money(o.price, o.currency)}
                ${isMine
                  ? `<button class="btn small alt" data-cancel-order="${o.id}" type="button">${esc(t("act.cancel"))}</button>`
                  : `<button class="btn small gold" data-fulfill-order="${o.id}" type="button" ${canFulfill ? "" : "disabled"}>${esc(t("pm.reqFulfill"))}</button>`}
              </div>
            </div>`;
        }).join("") : `<p class="muted">${esc(t("pm.reqNone"))}</p>`;

        content = `
          <div style="display:grid; gap:6px; margin-bottom:12px;">
            <label>${esc(t("pm.requestItem"))}</label>
            <select id="pm-req-item">${ALL_ITEM_IDS.map((id) => `<option value="${id}">${esc(itemName(id))}</option>`).join("")}</select>
            <div class="grid2">
              <div><label>${esc(t("pm.qty"))}</label><input id="pm-req-qty" type="number" min="1" max="500" step="1" value="1" inputmode="numeric"></div>
              <div><label>${esc(t("pm.reqMaxPrice"))}</label><input id="pm-req-price" type="number" min="1" max="${MAX_LISTING_PRICE}" step="1" value="10" inputmode="numeric"></div>
            </div>
            <label>${esc(t("pm.currency"))}</label>
            <select id="pm-req-cur">${COINS.map((c) => `<option value="${c}">${esc(curName(c))}</option>`).join("")}</select>
            <button class="btn gold" id="pm-req-create" type="button">${esc(t("pm.reqCreate"))}</button>
            <p class="muted small-note">${esc(t("pm.reqFeeNote"))}</p>
          </div>
          ${ordersHtml}`;
      } else if (tab === "billboard") {
        const nowMs = now();
        const bronzeBal = bal("bronze");
        const selectedPkg = getBillboardPackage(selectedPackageId) || BILLBOARD_PACKAGES[0];
        const canPay = bronzeBal >= selectedPkg.priceBronze;
        const activeAds = getActiveBillboardAds(S.billboardAds, nowMs).slice(0, 20);

        const pkgCardsHtml = BILLBOARD_PACKAGES.map((pkg) => {
          const isSelected = pkg.id === selectedPkg.id;
          const affordable = bronzeBal >= pkg.priceBronze;
          const tierLabel = pkg.priority ? `⭐ ${t("pm.adPriorityBadge")}` : t("pm.adNormalBadge");
          return `
            <button
              type="button"
              data-billboard-pkg="${pkg.id}"
              style="
                text-align:left;
                padding:8px 10px;
                border-radius:10px;
                border:1.5px solid ${isSelected ? "var(--gold)" : (pkg.priority ? "rgba(245,197,24,0.38)" : "rgba(255,255,255,0.14)")};
                background:${isSelected ? "rgba(245,197,24,0.16)" : (pkg.priority ? "rgba(245,197,24,0.06)" : "rgba(0,0,0,0.24)")};
                color:#fff;
                cursor:pointer;
                display:flex;
                flex-direction:column;
                gap:3px;
              ">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:12.5px;">
                <strong>${esc(t("pm.adDaysLabel", { d: pkg.days }))}</strong>
                <span style="font-size:11px; color:${pkg.priority ? "#ffd84d" : "var(--mut)"}; font-weight:700;">${esc(tierLabel)}</span>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;">
                <span style="color:${affordable ? "var(--ok)" : "var(--bad)"}; font-weight:700;">${fmtNum(pkg.priceBronze)} 🥉</span>
                ${isSelected ? `<span style="color:var(--gold); font-size:11px; font-weight:700;">✔</span>` : ""}
              </div>
            </button>`;
        }).join("");

        const adsListHtml = activeAds.length
          ? activeAds.map((a) => {
            const rem = formatRemainingAdDuration(a.expiresAt, nowMs);
            return `
            <div class="row" style="align-items:flex-start; ${a.priority ? "border-color:rgba(245,197,24,0.5); background:rgba(245,197,24,0.07);" : ""}">
              <span style="font-size:18px;">${a.priority ? "🌟" : "🪧"}</span>
              <div class="grow">
                <b>${esc(a.text)}</b>
                <small>
                  ${esc(a.sellerName || "?")}
                  ${a.priority ? ` · <strong style="color:#ffd84d;">⭐ 2×</strong>` : ""}
                  · ⏱️ ${esc(t("pm.adTimeLeft", { time: rem }))}
                </small>
              </div>
            </div>`;
          }).join("")
          : `<p class="muted">${esc(t("pm.noAds"))}</p>`;

        content = `
          <div style="display:grid; gap:10px;">
            <b>${esc(t("pm.billboardTitle"))}</b>
            <p class="muted" style="font-size:12px; line-height:1.4; margin:0;">${esc(t("pm.billboardDesc"))}</p>
            <label style="font-size:12px; margin:0;">${esc(t("pm.adChoosePlan"))}</label>
            <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px;">
              ${pkgCardsHtml}
            </div>
            <textarea id="pm-ad-msg" rows="3" maxlength="140" placeholder="${esc(t("pm.billboardMsgPh"))}" style="width:100%; background:rgba(0,0,0,0.24); border:1px solid rgba(255,255,255,0.18); border-radius:8px; color:#fff; padding:8px; font-size:13px;">${esc(billboardDraft)}</textarea>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="qty">💳 ${esc(t("gm.balance"))} ${money(bronzeBal, "bronze")} · ${esc(t("pm.adSelectedCost", { n: fmtNum(selectedPkg.priceBronze) }))}</span>
              <button class="btn gold" id="pm-publish-ad" type="button" ${canPay && !publishingAd ? "" : "disabled"}>${esc(t("pm.billboardBtn"))}</button>
            </div>
            <h3 style="margin-top:6px;">${esc(t("pm.activeAds"))} (${activeAds.length})</h3>
            ${adsListHtml}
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
          <p class="muted" id="pm-net-hint" style="font-size:12px;">${esc(t("pm.feeNote"))}</p>
          <button class="btn" id="pm-create" type="button" ${atLimit ? "disabled" : ""}>${esc(atLimit ? t("pm.limitReached", { n: MAX_PLAYER_LISTINGS }) : t("pm.create"))}</button>
          <p class="muted small-note">${esc(t("pm.escrow"))}</p>`
          : `<p class="muted">${esc(t("pm.noItems"))}</p>`);
      }

      body.innerHTML = `
        <div class="tabs">
          ${["browse", "sell", "mine", "orders", "billboard"].map((k) => `<button class="${tab === k ? "on" : ""}" data-tab="${k}" type="button">${esc(t(`pm.tab.${k}`))}</button>`).join("")}
        </div>${content}`;

      const filterEl = body.querySelector("#pm-filter");
      if (filterEl) filterEl.onchange = () => { filter = filterEl.value; api.repaint(); };

      const adMsgEl = body.querySelector("#pm-ad-msg");
      if (adMsgEl) {
        adMsgEl.oninput = () => { billboardDraft = adMsgEl.value; };
      }

      const priceEl = body.querySelector("#pm-price");
      const netHint = body.querySelector("#pm-net-hint");
      if (priceEl && netHint) {
        const updateNet = () => {
          const p = Math.max(0, Math.floor(Number(priceEl.value) || 0));
          const net = Math.max(0, p - calcBazaarFee(p));
          netHint.textContent = t("pm.netReceive", { net: fmtNum(net) });
        };
        priceEl.oninput = updateNet;
        updateNet();
      }

      body.onclick = async (e) => {
        const tabBtn = e.target.closest("[data-tab]");
        if (tabBtn) {
          tab = tabBtn.dataset.tab;
          if (tab === "billboard") syncBillboardAdsFromServer();
          api.repaint();
          return;
        }
        const pkgBtn = e.target.closest("[data-billboard-pkg]");
        if (pkgBtn) {
          selectedPackageId = pkgBtn.dataset.billboardPkg;
          api.repaint();
          return;
        }
        const buy = e.target.closest("[data-buy]");
        if (buy && !buy.disabled) {
          buy.disabled = true;
          try { await buyListing(buy.dataset.buy); } finally { api.repaint(); }
          return;
        }
        const cancel = e.target.closest("[data-cancel]");
        if (cancel) { await cancelListing(cancel.dataset.cancel); api.repaint(); return; }
        const cancelOrder = e.target.closest("[data-cancel-order]");
        if (cancelOrder) { await cancelBuyOrder(cancelOrder.dataset.cancelOrder); api.repaint(); return; }
        const fulfillOrder = e.target.closest("[data-fulfill-order]");
        if (fulfillOrder && !fulfillOrder.disabled) { await fulfillBuyOrder(fulfillOrder.dataset.fulfillOrder); api.repaint(); return; }
        if (e.target.id === "pm-create" && !e.target.disabled) {
          e.target.disabled = true;
          try {
            const ok = await createListing({
              item: body.querySelector("#pm-item").value,
              qty: +body.querySelector("#pm-qty").value,
              price: +body.querySelector("#pm-price").value,
              currency: body.querySelector("#pm-cur").value
            });
            if (ok) { tab = "mine"; }
          } finally {
            api.repaint();
          }
        }
        if (e.target.id === "pm-req-create") {
          const ok = await createBuyOrder({
            item: body.querySelector("#pm-req-item").value,
            qty: +body.querySelector("#pm-req-qty").value,
            price: +body.querySelector("#pm-req-price").value,
            currency: body.querySelector("#pm-req-cur").value
          });
          if (ok) { api.repaint(); }
        }
        if (e.target.id === "pm-publish-ad" && !publishingAd) {
          const msg = String(body.querySelector("#pm-ad-msg")?.value || billboardDraft).trim();
          if (msg.length < 3) {
            toast(t("pm.badAdMsg"), "bad");
            return;
          }
          const pkg = getBillboardPackage(selectedPackageId) || BILLBOARD_PACKAGES[0];
          if (bal("bronze") < pkg.priceBronze) {
            toast(t("msg.notEnough"), "bad");
            return;
          }
          publishingAd = true;
          api.repaint();
          try {
            const res = await publishBillboardAd({ packageId: pkg.id, text: msg });
            if (res.ok) {
              billboardDraft = "";
            }
          } finally {
            publishingAd = false;
            api.repaint();
          }
        }
      };
    }
  });
}
