// Dedicated Single-Screen Bazar Counter Modals: Buy, Sell (Player Requests), Manage & Orders, and City Billboard.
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
  formatRemainingAdDuration,
  BILLBOARD_DESIGNS,
  getBillboardDesign,
  BILLBOARD_THEMES,
  getBillboardTheme,
  BILLBOARD_ICONS,
  getBillboardIcon,
  getBillboardAdEmoji
} from "../../data/billboard.js";
import {
  calcBazaarFee,
  createListing,
  cancelListing,
  buyListing,
  createBuyOrder,
  cancelBuyOrder,
  fulfillBuyOrder,
  collectSale,
  isListingExpired,
  myActiveListingsCount,
  syncBillboardAdsFromServer,
  publishBillboardAd
} from "../../systems/market.js";
import { toast } from "../toast.js";
import { openModal } from "../modal.js";

function curSymbol(c) {
  if (c === "gold") return "🥇";
  if (c === "silver") return "🥈";
  return "🥉";
}

function remainingText(l) {
  const exp = typeof l.expiresAt === "number" ? l.expiresAt : (typeof l.createdAt === "number" ? l.createdAt + LISTING_TTL_MS : 0);
  if (!exp) return "";
  const leftSec = Math.max(0, Math.floor((exp - now()) / 1000));
  return leftSec <= 0 ? t("pm.expired") : fmtTime(leftSec);
}

function normalizeStallId(id) {
  if (id === "sell") return "sell";
  if (id === "manage" || id === "orders" || id === "mine") return "manage";
  if (id === "billboard") return "billboard";
  return "buy";
}

export function openPlayerMarket(stallId = "buy") {
  const stall = normalizeStallId(stallId);
  let buyFilter = "all";

  // Manage stall local state
  let manageMode = "sell"; // "sell" | "buy"
  let sellItemId = "";
  let sellQty = 1;
  let sellPrice = 10;
  let sellCur = "bronze";

  let orderItemId = ALL_ITEM_IDS[0];
  let orderQty = 1;
  let orderPrice = 10;
  let orderCur = "bronze";
  let collectingInbox = false;

  // Billboard stall local state
  let selectedPackageId = BILLBOARD_PACKAGES[0].id;
  let selectedDesignId = BILLBOARD_DESIGNS[0].id;
  let selectedThemeId = BILLBOARD_THEMES[0].id;
  let selectedIconId = BILLBOARD_THEMES[0].defaultIcon || BILLBOARD_ICONS[0].id;
  let selectedRefKey = ""; // "listing_xxx" | "order_yyy" | ""
  let billboardDraft = "";
  let publishingAd = false;

  if (stall === "billboard") {
    syncBillboardAdsFromServer();
  }

  openModal({
    title: () => {
      if (stall === "sell") return t("market.stallSellTitle");
      if (stall === "manage") return t("market.stallManageTitle");
      if (stall === "billboard") return t("market.stallBillboardTitle");
      return t("market.stallBuyTitle");
    },
    events: ["listings", "buyOrders", "billboardAds", "save", "lang"],
    shouldRepaint: (evt) => evt === "lang" || stall === "buy" || stall === "manage",
    render(body, api) {
      const allListings = Object.entries(S.listings || {})
        .map(([id, l]) => ({ id, ...l }))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const openListings = allListings.filter((l) => !l.soldTo && !isListingExpired(l));

      const allBuyOrders = Object.entries(S.buyOrders || {})
        .map(([id, o]) => ({ id, ...o }))
        .filter((o) => o && !o.fulfilledBy && !isListingExpired(o))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      let content = "";

      // ─────────────────────────────────────────────────────────────
      // SCREEN 1: BALCÃO DE COMPRA (Browse open listings to buy)
      // ─────────────────────────────────────────────────────────────
      if (stall === "buy") {
        const filtered = openListings.filter((l) => buyFilter === "all" || l.item === buyFilter);
        const filterOpts = [`<option value="all">${esc(t("pm.filterAll"))}</option>`]
          .concat(ALL_ITEM_IDS.map((id) => `<option value="${id}" ${buyFilter === id ? "selected" : ""}>${esc(itemName(id))}</option>`))
          .join("");

        const cardsHtml = filtered.length
          ? filtered.map((l) => {
              const rem = remainingText(l);
              const isMine = l.seller === S.uid;
              const canAfford = bal(l.currency) >= l.price;
              return `
              <div class="row">
                <span class="ico-lg">${itemIcon(l.item)}</span>
                <div class="grow">
                  <b>${esc(itemName(l.item))}</b> <span class="qty">×${fmtNum(l.qty)}</span>
                  <small>${esc(t("pm.seller"))}: ${esc(l.sellerName || "?")}${rem ? ` · ⏱️ ${esc(rem)}` : ""}</small>
                </div>
                <div class="btns col" style="align-items:flex-end;">
                  ${money(l.price, l.currency)}
                  ${isMine
                    ? `<span style="font-size:11px; color:#ffd54f; font-weight:700;">★ ${esc(t("pm.tab.mine"))}</span>`
                    : `<button class="btn small gold" data-buy="${l.id}" type="button" ${canAfford ? "" : "disabled"}>${esc(t("act.buy"))}</button>`}
                </div>
              </div>`;
            }).join("")
          : `<p class="muted" style="text-align:center; padding:18px 0;">${esc(t("pm.empty"))}</p>`;

        content = `
          <div style="display:grid; gap:8px;">
            <p class="muted" style="font-size:12px; margin:0; line-height:1.4;">${esc(t("pm.buyDesc"))}</p>
            <div style="display:flex; align-items:center; gap:8px;">
              <label style="font-size:12px; font-weight:700; white-space:nowrap;">🔍 ${esc(t("inv.filter"))}:</label>
              <select id="pm-buy-filter" style="flex:1;">${filterOpts}</select>
            </div>
            <div style="margin-top:4px;">${cardsHtml}</div>
          </div>`;

      // ─────────────────────────────────────────────────────────────
      // SCREEN 2: BALCÃO DE VENDA (Fulfill buy requests of others)
      // ─────────────────────────────────────────────────────────────
      } else if (stall === "sell") {
        const otherOrders = allBuyOrders.filter((o) => o.buyer !== S.uid);
        const ordersHtml = otherOrders.length
          ? otherOrders.map((o) => {
              const rem = remainingText(o);
              const ownedQty = inv(o.item);
              const canFulfill = ownedQty >= o.qty;
              return `
              <div class="row">
                <span class="ico-lg">${itemIcon(o.item)}</span>
                <div class="grow">
                  <b>${esc(itemName(o.item))}</b> <span class="qty">×${fmtNum(o.qty)}</span>
                  <small>${esc(t("pm.reqBuyer", { name: o.buyerName || "?" }))}${rem ? ` · ⏱️ ${esc(rem)}` : ""}</small>
                  <small style="color:${canFulfill ? "#34d399" : "#f87171"};">📦 ${esc(t("inv.quantity"))}: ${fmtNum(ownedQty)} / ${fmtNum(o.qty)}</small>
                </div>
                <div class="btns col" style="align-items:flex-end;">
                  ${money(o.price, o.currency)}
                  <button class="btn small gold" data-fulfill-order="${o.id}" type="button" ${canFulfill ? "" : "disabled"}>
                    ${esc(canFulfill ? t("pm.reqFulfill") : t("pm.fulfillMissing"))}
                  </button>
                </div>
              </div>`;
            }).join("")
          : `<p class="muted" style="text-align:center; padding:18px 0;">${esc(t("pm.reqNone"))}</p>`;

        content = `
          <div style="display:grid; gap:8px;">
            <p class="muted" style="font-size:12px; margin:0; line-height:1.4;">${esc(t("pm.sellDesc"))}</p>
            <div style="margin-top:4px;">${ordersHtml}</div>
          </div>`;

      // ─────────────────────────────────────────────────────────────
      // SCREEN 3: BALCÃO GERIR & PEDIDOS (Manage, claim sales & create listings)
      // ─────────────────────────────────────────────────────────────
      } else if (stall === "manage") {
        const inboxEntries = Object.entries(S.save?.inbox || {});
        const pendingCoins = inboxEntries.reduce((sum, [, e]) => sum + (Number(e?.amount) || 0), 0);
        const pendingItems = inboxEntries.reduce((sum, [, e]) => sum + (e?.giveItem ? (Number(e?.qty) || 1) : 0), 0);

        // Find last 3 sold items
        const soldHistory = [];
        for (const [, v] of inboxEntries) {
          if (v && v.item && (v.amount > 0 || v.buyerName)) {
            soldHistory.push({ item: v.item, qty: v.qty || 1, price: v.amount || 0, currency: v.currency || "bronze", buyer: v.buyerName, at: v.at || 0 });
          }
        }
        for (const l of allListings) {
          if (l && l.seller === S.uid && l.soldTo) {
            soldHistory.push({ item: l.item, qty: l.qty || 1, price: l.price || 0, currency: l.currency || "bronze", buyer: l.buyerName || "?", at: l.createdAt || 0 });
          }
        }
        soldHistory.sort((a, b) => (b.at || 0) - (a.at || 0));
        const last3Sold = soldHistory.slice(0, 3);

        const myActiveListings = allListings.filter((l) => l.seller === S.uid && !l.soldTo && !isListingExpired(l));
        const myActiveOrders = allBuyOrders.filter((o) => o.buyer === S.uid);
        const activeCount = myActiveListings.length;
        const atLimit = activeCount >= MAX_PLAYER_LISTINGS;

        const sellableItems = listSellableItems(S.save?.inv || {});
        if (!sellItemId || !sellableItems.includes(sellItemId)) {
          sellItemId = sellableItems[0] || "";
        }

        // Live calculation for sell listing
        const feeAmount = calcBazaarFee(sellPrice);
        const netAmount = Math.max(1, sellPrice - feeAmount);

        // Claim panel
        const claimBoxHtml = inboxEntries.length > 0
          ? `
            <div style="background:rgba(245,197,24,0.12); border:1.5px solid rgba(245,197,24,0.45); border-radius:10px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <div>
                <strong style="color:#ffd84d; font-size:13px;">💰 ${esc(t("pm.claimEarningsTitle"))}</strong>
                <div style="font-size:12px; color:#fff; margin-top:2px;">
                  +${fmtNum(pendingCoins)} 🥉 · 📦 ${pendingItems} ${esc(t("market.itemsToReceive"))}
                </div>
              </div>
              <button class="btn gold small" id="pm-claim-all" type="button" ${collectingInbox ? "disabled" : ""}>
                ${esc(t("pm.claimAllBtn", { count: inboxEntries.length }))}
              </button>
            </div>`
          : `
            <div style="background:rgba(0,0,0,0.22); border:1px solid rgba(255,255,255,0.08); border-radius:10px; padding:8px 12px; font-size:12px; color:#94a3b8;">
              ✔ ${esc(t("pm.claimUpToDate"))}
            </div>`;

        // Last 3 sold items list
        const lastSoldHtml = last3Sold.length
          ? last3Sold.map((s) => `
              <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 0; border-bottom:1px solid rgba(255,255,255,0.06); font-size:12px;">
                <span>✔ ${itemIcon(s.item)} <b>${esc(itemName(s.item))}</b> <span class="qty">×${fmtNum(s.qty)}</span></span>
                <span style="color:#34d399; font-weight:700;">+${fmtNum(s.price)} ${curSymbol(s.currency)}</span>
              </div>`).join("")
          : `<p class="muted" style="font-size:11.5px; margin:2px 0;">${esc(t("pm.lastSoldEmpty"))}</p>`;

        // Creation form
        let createFormHtml = "";
        if (manageMode === "sell") {
          const itemOpts = sellableItems.length
            ? sellableItems.map((id) => `<option value="${id}" ${sellItemId === id ? "selected" : ""}>${esc(itemName(id))} (×${fmtNum(inv(id))})</option>`).join("")
            : "";

          createFormHtml = sellableItems.length
            ? `
              <div style="display:grid; gap:8px;">
                <label style="font-size:12px; font-weight:700;">${esc(t("pm.item"))}</label>
                <select id="pm-sell-item">${itemOpts}</select>
                <div class="grid2">
                  <div>
                    <label style="font-size:12px; font-weight:700;">${esc(t("pm.qty"))}</label>
                    <div style="display:flex; gap:4px; margin-bottom:4px;">
                      <button type="button" class="btn small alt" data-set-sell-qty="1">1</button>
                      <button type="button" class="btn small alt" data-set-sell-qty="5">5</button>
                      <button type="button" class="btn small alt" data-set-sell-qty="10">10</button>
                      <button type="button" class="btn small alt" data-set-sell-qty="max">${esc(t("act.max"))}</button>
                    </div>
                    <input id="pm-sell-qty" type="number" min="1" max="${inv(sellItemId) || 1}" value="${sellQty}" inputmode="numeric">
                  </div>
                  <div>
                    <label style="font-size:12px; font-weight:700;">${esc(t("pm.price"))}</label>
                    <input id="pm-sell-price" type="number" min="1" max="${MAX_LISTING_PRICE}" value="${sellPrice}" inputmode="numeric">
                  </div>
                </div>
                <label style="font-size:12px; font-weight:700;">${esc(t("pm.currency"))}</label>
                <select id="pm-sell-cur">${COINS.map((c) => `<option value="${c}" ${sellCur === c ? "selected" : ""}>${esc(curName(c))}</option>`).join("")}</select>
                <div style="background:rgba(0,0,0,0.28); border-radius:8px; padding:6px 10px; font-size:11.5px; color:#cbd5e1;">
                  ${esc(t("pm.calcBreakdown", { fee: `${fmtNum(feeAmount)} ${curSymbol(sellCur)}`, net: `${fmtNum(netAmount)} ${curSymbol(sellCur)}` }))}
                </div>
                <button class="btn gold" id="pm-create-sell" type="button" ${atLimit ? "disabled" : ""}>
                  ${esc(atLimit ? t("pm.limitReached", { n: MAX_PLAYER_LISTINGS }) : t("pm.create"))}
                </button>
              </div>`
            : `<p class="muted" style="font-size:12px;">${esc(t("pm.noItems"))}</p>`;
        } else {
          createFormHtml = `
            <div style="display:grid; gap:8px;">
              <label style="font-size:12px; font-weight:700;">${esc(t("pm.requestItem"))}</label>
              <select id="pm-order-item">${ALL_ITEM_IDS.map((id) => `<option value="${id}" ${orderItemId === id ? "selected" : ""}>${esc(itemName(id))}</option>`).join("")}</select>
              <div class="grid2">
                <div>
                  <label style="font-size:12px; font-weight:700;">${esc(t("pm.qty"))}</label>
                  <div style="display:flex; gap:4px; margin-bottom:4px;">
                    <button type="button" class="btn small alt" data-set-order-qty="1">1</button>
                    <button type="button" class="btn small alt" data-set-order-qty="5">5</button>
                    <button type="button" class="btn small alt" data-set-order-qty="10">10</button>
                    <button type="button" class="btn small alt" data-set-order-qty="50">50</button>
                  </div>
                  <input id="pm-order-qty" type="number" min="1" max="500" value="${orderQty}" inputmode="numeric">
                </div>
                <div>
                  <label style="font-size:12px; font-weight:700;">${esc(t("pm.reqMaxPrice"))}</label>
                  <input id="pm-order-price" type="number" min="1" max="${MAX_LISTING_PRICE}" value="${orderPrice}" inputmode="numeric">
                </div>
              </div>
              <label style="font-size:12px; font-weight:700;">${esc(t("pm.currency"))}</label>
              <select id="pm-order-cur">${COINS.map((c) => `<option value="${c}" ${orderCur === c ? "selected" : ""}>${esc(curName(c))}</option>`).join("")}</select>
              <p class="muted" style="font-size:11.5px; margin:0;">${esc(t("pm.reqFeeNote"))}</p>
              <button class="btn gold" id="pm-create-order" type="button">${esc(t("pm.reqCreate"))}</button>
            </div>`;
        }

        // Active listings
        const myListingsHtml = myActiveListings.length
          ? myActiveListings.map((l) => `
              <div class="row">
                <span class="ico-lg">${itemIcon(l.item)}</span>
                <div class="grow">
                  <b>${esc(itemName(l.item))}</b> <span class="qty">×${fmtNum(l.qty)}</span>
                  <small>⏱️ ${esc(remainingText(l))}</small>
                </div>
                <div class="btns col" style="align-items:flex-end;">
                  ${money(l.price, l.currency)}
                  <button class="btn small alt" data-cancel="${l.id}" type="button">${esc(t("act.cancel"))}</button>
                </div>
              </div>`).join("")
          : `<p class="muted" style="font-size:12px; margin:4px 0;">${esc(t("pm.noneMine"))}</p>`;

        // Active orders
        const myOrdersHtml = myActiveOrders.length
          ? myActiveOrders.map((o) => `
              <div class="row">
                <span class="ico-lg">${itemIcon(o.item)}</span>
                <div class="grow">
                  <b>${esc(itemName(o.item))}</b> <span class="qty">×${fmtNum(o.qty)}</span>
                  <small>⏱️ ${esc(remainingText(o))}</small>
                </div>
                <div class="btns col" style="align-items:flex-end;">
                  ${money(o.price, o.currency)}
                  <button class="btn small alt" data-cancel-order="${o.id}" type="button">${esc(t("act.cancel"))}</button>
                </div>
              </div>`).join("")
          : `<p class="muted" style="font-size:12px; margin:4px 0;">${esc(t("pm.reqNone"))}</p>`;

        content = `
          <div style="display:grid; gap:12px;">
            ${claimBoxHtml}

            <div>
              <strong style="font-size:12.5px; color:#ffd54f;">📋 ${esc(t("pm.lastSoldTitle"))}</strong>
              <div style="margin-top:4px;">${lastSoldHtml}</div>
            </div>

            <div style="background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.1); border-radius:12px; padding:10px 12px;">
              <div style="display:flex; gap:6px; margin-bottom:10px;">
                <button type="button" class="btn small ${manageMode === "sell" ? "gold" : "alt"}" data-manage-mode="sell" style="flex:1;">
                  📦 ${esc(t("pm.modeSell"))}
                </button>
                <button type="button" class="btn small ${manageMode === "buy" ? "gold" : "alt"}" data-manage-mode="buy" style="flex:1;">
                  📝 ${esc(t("pm.modeBuy"))}
                </button>
              </div>
              ${createFormHtml}
            </div>

            <div>
              <strong style="font-size:12.5px;">📦 ${esc(t("pm.activeMySell", { n: activeCount, max: MAX_PLAYER_LISTINGS }))}</strong>
              <div style="margin-top:4px;">${myListingsHtml}</div>
            </div>

            <div>
              <strong style="font-size:12.5px;">📝 ${esc(t("pm.activeMyBuy"))}</strong>
              <div style="margin-top:4px;">${myOrdersHtml}</div>
            </div>
          </div>`;

      // ─────────────────────────────────────────────────────────────
      // SCREEN 4: MESA DE ANÚNCIOS (Billboard Ad packages, designs & ref)
      // ─────────────────────────────────────────────────────────────
      } else if (stall === "billboard") {
        const nowMs = now();
        const bronzeBal = bal("bronze");
        const selectedPkg = getBillboardPackage(selectedPackageId) || BILLBOARD_PACKAGES[0];
        const selectedDesign = getBillboardDesign(selectedDesignId);
        const selectedTheme = getBillboardTheme(selectedThemeId);
        const selectedIcon = getBillboardIcon(selectedIconId);

        const totalBronzeCost = selectedPkg.priceBronze + selectedDesign.extraBronze;
        const canPay = bronzeBal >= totalBronzeCost;
        const activeAds = getActiveBillboardAds(S.billboardAds, nowMs).slice(0, 20);

        // Package cards
        const pkgCardsHtml = BILLBOARD_PACKAGES.map((pkg) => {
          const isSelected = pkg.id === selectedPkg.id;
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
                gap:2px;
              ">
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;">
                <strong>${esc(t("pm.adDaysLabel", { d: pkg.days }))}</strong>
                <span style="font-size:10.5px; color:${pkg.priority ? "#ffd84d" : "var(--mut)"}; font-weight:700;">${esc(tierLabel)}</span>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px;">
                <span style="color:#ffd84d; font-weight:700;">${fmtNum(pkg.priceBronze)} 🥉</span>
                ${isSelected ? `<span style="color:var(--gold); font-weight:800;">✔</span>` : ""}
              </div>
            </button>`;
        }).join("");

        // Design cards (10, 20, 30 bronze)
        const designCardsHtml = BILLBOARD_DESIGNS.map((d) => {
          const isSelected = d.id === selectedDesign.id;
          return `
            <button
              type="button"
              data-billboard-design="${d.id}"
              style="
                text-align:center;
                padding:8px 6px;
                border-radius:10px;
                border:2px solid ${isSelected ? d.border : "rgba(255,255,255,0.12)"};
                background:${isSelected ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.22)"};
                box-shadow:${isSelected ? `0 0 10px ${d.border}44` : "none"};
                color:#fff;
                cursor:pointer;
                display:flex;
                flex-direction:column;
                align-items:center;
                gap:4px;
              ">
              <span style="font-size:15px;">${d.badge}</span>
              <strong style="font-size:11.5px; color:${d.color};">${esc(t(d.nameKey))}</strong>
            </button>`;
        }).join("");

        // Theme selector
        const themeOptsHtml = BILLBOARD_THEMES.map((th) => `
          <button
            type="button"
            data-billboard-theme="${th.id}"
            class="btn small ${selectedThemeId === th.id ? "gold" : "alt"}"
            style="font-size:11px; white-space:nowrap; padding:4px 8px;">
            ${esc(th.tag)}
          </button>`).join("");

        // Icon selector
        const iconOptsHtml = BILLBOARD_ICONS.map((ic) => `
          <button
            type="button"
            data-billboard-icon="${ic.id}"
            style="
              width:34px; height:34px; border-radius:8px; cursor:pointer;
              border:1.5px solid ${selectedIconId === ic.id ? "var(--gold)" : "rgba(255,255,255,0.12)"};
              background:${selectedIconId === ic.id ? "rgba(245,197,24,0.22)" : "rgba(0,0,0,0.25)"};
              font-size:16px; display:inline-flex; align-items:center; justify-content:center;">
            ${ic.emoji}
          </button>`).join("");

        // Reference selector options (Player's sell listings or buy orders)
        const mySellListings = openListings.filter((l) => l.seller === S.uid);
        const myBuyRequests = allBuyOrders.filter((o) => o.buyer === S.uid);

        let refOptionsHtml = `<option value="">${esc(t("pm.adRefNone"))}</option>`;
        if (mySellListings.length) {
          refOptionsHtml += `<optgroup label="📦 ${esc(t("pm.refSelling"))}">` +
            mySellListings.map((l) => `<option value="listing_${l.id}" ${selectedRefKey === `listing_${l.id}` ? "selected" : ""}>📦 ${esc(itemName(l.item))} ×${fmtNum(l.qty)} · ${fmtNum(l.price)} ${curSymbol(l.currency)}</option>`).join("") +
            `</optgroup>`;
        }
        if (myBuyRequests.length) {
          refOptionsHtml += `<optgroup label="📝 ${esc(t("pm.refBuying"))}">` +
            myBuyRequests.map((o) => `<option value="order_${o.id}" ${selectedRefKey === `order_${o.id}` ? "selected" : ""}>📝 ${esc(itemName(o.item))} ×${fmtNum(o.qty)} · ${fmtNum(o.price)} ${curSymbol(o.currency)}</option>`).join("") +
            `</optgroup>`;
        }

        // Resolve current reference object for live preview
        let currentRefObj = null;
        if (selectedRefKey.startsWith("listing_")) {
          const lId = selectedRefKey.replace("listing_", "");
          const found = S.listings?.[lId];
          if (found) currentRefObj = { type: "listing", id: lId, item: found.item, qty: found.qty, price: found.price, currency: found.currency };
        } else if (selectedRefKey.startsWith("order_")) {
          const oId = selectedRefKey.replace("order_", "");
          const found = S.buyOrders?.[oId];
          if (found) currentRefObj = { type: "order", id: oId, item: found.item, qty: found.qty, price: found.price, currency: found.currency };
        }

        const previewRefHtml = currentRefObj
          ? `
            <div style="margin-top:6px; display:flex; align-items:center; gap:8px; background:rgba(0,0,0,0.45); border:1.2px solid ${selectedDesign.border}; border-radius:8px; padding:6px 10px;">
              <span style="font-size:22px;">${itemIcon(currentRefObj.item)}</span>
              <div style="flex:1;">
                <div style="font-size:12px; font-weight:800; color:#fff;">
                  ${esc(itemName(currentRefObj.item))} <span style="color:#ffd84d;">×${fmtNum(currentRefObj.qty)}</span>
                </div>
                <div style="font-size:11px; color:#cbd5e1;">
                  ${currentRefObj.type === "listing" ? esc(t("pm.refSelling")) : esc(t("pm.refBuying"))}:
                  <strong style="color:${selectedDesign.color}; font-weight:800;">${fmtNum(currentRefObj.price)} ${curSymbol(currentRefObj.currency)}</strong>
                </div>
              </div>
            </div>`
          : "";

        const adPreviewHtml = `
          <div style="
            border:2px solid ${selectedDesign.border};
            border-radius:12px;
            background:linear-gradient(135deg, rgba(20,28,32,0.95), rgba(10,14,16,0.95));
            box-shadow:0 0 14px ${selectedDesign.border}33;
            padding:12px;
            display:grid;
            gap:6px;
          ">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="background:${selectedTheme.badgeBg}; color:#fff; font-size:10px; font-weight:800; padding:2px 8px; border-radius:5px;">
                ${esc(selectedTheme.tag)}
              </span>
              <span style="font-size:11px; color:${selectedDesign.color}; font-weight:800;">
                ${selectedDesign.badge} · ${selectedPkg.priority ? "⭐ 2×" : "📢"}
              </span>
            </div>
            <div style="display:flex; align-items:flex-start; gap:8px; margin-top:2px;">
              <span style="font-size:20px;">${selectedIcon.emoji}</span>
              <div style="flex:1; font-size:13px; font-weight:700; color:#fff; line-height:1.35;">
                ${esc(billboardDraft.trim() || t("pm.billboardMsgPh"))}
              </div>
            </div>
            ${previewRefHtml}
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; color:#94a3b8; margin-top:4px;">
              <span>👤 ${esc(S.profile?.username || "Player")}</span>
              <span>⏱️ ${esc(t("pm.adDaysLabel", { d: selectedPkg.days }))}</span>
            </div>
          </div>`;

        // Active ads in town
        const adsListHtml = activeAds.length
          ? activeAds.map((a) => {
              const rem = formatRemainingAdDuration(a.expiresAt, nowMs);
              const aDesign = getBillboardDesign(a.design);
              const aTheme = getBillboardTheme(a.theme);
              const aEmoji = getBillboardAdEmoji(a.icon);

              const refSnippet = a.reference
                ? `
                  <div style="display:inline-flex; align-items:center; gap:6px; background:rgba(0,0,0,0.32); border:1px solid ${aDesign.border}; border-radius:6px; padding:3px 8px; margin-top:4px; font-size:11.5px;">
                    <span>${itemIcon(a.reference.item)}</span>
                    <b>${esc(itemName(a.reference.item))}</b> ×${fmtNum(a.reference.qty)} ·
                    <strong style="color:${aDesign.color};">${fmtNum(a.reference.price)} ${curSymbol(a.reference.currency)}</strong>
                  </div>`
                : "";

              return `
                <div class="row" style="align-items:flex-start; border-color:${aDesign.border}66; background:rgba(0,0,0,0.22); border-radius:10px; padding:8px 10px; margin-bottom:6px;">
                  <span style="font-size:18px;">${aEmoji}</span>
                  <div class="grow">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      <span style="font-size:10px; background:${aTheme.badgeBg}; color:#fff; padding:1px 6px; border-radius:4px; font-weight:800;">${esc(aTheme.badgeText || aTheme.tag)}</span>
                      <span style="font-size:11px; color:${aDesign.color}; font-weight:800;">${aDesign.badge}</span>
                      ${a.priority ? `<strong style="color:#ffd84d; font-size:11px;">⭐ 2×</strong>` : ""}
                    </div>
                    <div style="font-size:12.5px; font-weight:700; color:#fff; margin-top:3px;">${esc(a.text)}</div>
                    ${refSnippet}
                    <small style="margin-top:4px;">${esc(a.sellerName || "?")} · ⏱️ ${esc(t("pm.adTimeLeft", { time: rem }))}</small>
                  </div>
                </div>`;
            }).join("")
          : `<p class="muted" style="font-size:12px;">${esc(t("pm.noAds"))}</p>`;

        content = `
          <div style="display:grid; gap:12px;">
            <p class="muted" style="font-size:12px; margin:0; line-height:1.4;">${esc(t("pm.billboardDesc"))}</p>

            <div>
              <label style="font-size:12px; font-weight:700;">1. ${esc(t("pm.adChoosePlan"))}</label>
              <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px; margin-top:4px;">
                ${pkgCardsHtml}
              </div>
            </div>

            <div>
              <label style="font-size:12px; font-weight:700;">2. ${esc(t("pm.adChooseDesign"))}</label>
              <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; margin-top:4px;">
                ${designCardsHtml}
              </div>
            </div>

            <div>
              <label style="font-size:12px; font-weight:700;">3. ${esc(t("pm.adChooseTheme"))}</label>
              <div style="display:flex; gap:4px; overflow-x:auto; padding-bottom:4px; margin-top:4px;">
                ${themeOptsHtml}
              </div>
            </div>

            <div>
              <label style="font-size:12px; font-weight:700;">4. ${esc(t("pm.adChooseIcon"))}</label>
              <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;">
                ${iconOptsHtml}
              </div>
            </div>

            <div>
              <label style="font-size:12px; font-weight:700;">5. ${esc(t("pm.adReferenceLabel"))}</label>
              <select id="pm-ad-ref" style="width:100%; margin-top:4px;">
                ${refOptionsHtml}
              </select>
            </div>

            <div>
              <label style="font-size:12px; font-weight:700;">6. ${esc(t("pm.billboardTitle"))}</label>
              <textarea id="pm-ad-msg" rows="3" maxlength="140" placeholder="${esc(t("pm.billboardMsgPh"))}" style="width:100%; margin-top:4px; background:rgba(0,0,0,0.28); border:1px solid rgba(255,255,255,0.18); border-radius:8px; color:#fff; padding:8px; font-size:13px;">${esc(billboardDraft)}</textarea>
            </div>

            <div>
              <strong style="font-size:12px; color:#ffd54f;">👁️ ${esc(t("pm.adPreviewTitle"))}</strong>
              <div style="margin-top:6px;">${adPreviewHtml}</div>
            </div>

            <div style="background:rgba(0,0,0,0.3); border-radius:10px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
              <div>
                <div style="font-size:12px; color:#fff; font-weight:700;">
                  ${esc(t("pm.adTotalCostBreakdown", { plan: fmtNum(selectedPkg.priceBronze), design: fmtNum(selectedDesign.extraBronze), total: fmtNum(totalBronzeCost) }))}
                </div>
                <div style="font-size:11.5px; color:${canPay ? "#34d399" : "#f87171"}; margin-top:2px;">
                  💳 ${esc(t("gm.balance"))}: ${fmtNum(bronzeBal)} 🥉
                </div>
              </div>
              <button class="btn gold" id="pm-publish-ad" type="button" ${canPay && !publishingAd ? "" : "disabled"}>
                ${esc(t("pm.billboardBtn"))}
              </button>
            </div>

            <div style="margin-top:6px;">
              <strong style="font-size:12.5px;">📢 ${esc(t("pm.activeAds"))} (${activeAds.length})</strong>
              <div style="margin-top:6px;">${adsListHtml}</div>
            </div>
          </div>`;
      }

      body.innerHTML = content;

      // Event Listeners for controls
      const filterEl = body.querySelector("#pm-buy-filter");
      if (filterEl) {
        filterEl.onchange = () => { buyFilter = filterEl.value; api.repaint(); };
      }

      const adRefEl = body.querySelector("#pm-ad-ref");
      if (adRefEl) {
        adRefEl.onchange = () => { selectedRefKey = adRefEl.value; api.repaint(); };
      }

      const adMsgEl = body.querySelector("#pm-ad-msg");
      if (adMsgEl) {
        adMsgEl.oninput = () => { billboardDraft = adMsgEl.value; };
      }

      const sellItemEl = body.querySelector("#pm-sell-item");
      if (sellItemEl) {
        sellItemEl.onchange = () => { sellItemId = sellItemEl.value; api.repaint(); };
      }

      const sellQtyEl = body.querySelector("#pm-sell-qty");
      if (sellQtyEl) {
        sellQtyEl.oninput = () => { sellQty = Math.max(1, Math.floor(Number(sellQtyEl.value) || 1)); };
      }

      const sellPriceEl = body.querySelector("#pm-sell-price");
      if (sellPriceEl) {
        sellPriceEl.oninput = () => {
          sellPrice = Math.max(1, Math.floor(Number(sellPriceEl.value) || 1));
          api.repaint();
        };
      }

      const sellCurEl = body.querySelector("#pm-sell-cur");
      if (sellCurEl) {
        sellCurEl.onchange = () => { sellCur = sellCurEl.value; api.repaint(); };
      }

      const orderItemEl = body.querySelector("#pm-order-item");
      if (orderItemEl) {
        orderItemEl.onchange = () => { orderItemId = orderItemEl.value; };
      }

      const orderQtyEl = body.querySelector("#pm-order-qty");
      if (orderQtyEl) {
        orderQtyEl.oninput = () => { orderQty = Math.max(1, Math.floor(Number(orderQtyEl.value) || 1)); };
      }

      const orderPriceEl = body.querySelector("#pm-order-price");
      if (orderPriceEl) {
        orderPriceEl.oninput = () => { orderPrice = Math.max(1, Math.floor(Number(orderPriceEl.value) || 1)); };
      }

      const orderCurEl = body.querySelector("#pm-order-cur");
      if (orderCurEl) {
        orderCurEl.onchange = () => { orderCur = orderCurEl.value; };
      }

      body.onclick = async (e) => {
        // Manage mode switch
        const modeBtn = e.target.closest("[data-manage-mode]");
        if (modeBtn) {
          manageMode = modeBtn.dataset.manageMode;
          api.repaint();
          return;
        }

        // Stepper buttons for sell qty
        const setSellQtyBtn = e.target.closest("[data-set-sell-qty]");
        if (setSellQtyBtn) {
          const val = setSellQtyBtn.dataset.setSellQty;
          if (val === "max") {
            sellQty = Math.max(1, inv(sellItemId) || 1);
          } else {
            sellQty = Math.min(inv(sellItemId) || 1, Math.max(1, Number(val) || 1));
          }
          api.repaint();
          return;
        }

        // Stepper buttons for order qty
        const setOrderQtyBtn = e.target.closest("[data-set-order-qty]");
        if (setOrderQtyBtn) {
          orderQty = Math.max(1, Math.min(500, Number(setOrderQtyBtn.dataset.setOrderQty) || 1));
          api.repaint();
          return;
        }

        // Claim all button
        if (e.target.id === "pm-claim-all" && !collectingInbox) {
          collectingInbox = true;
          api.repaint();
          try {
            const entries = Object.entries(S.save?.inbox || {});
            for (const [key, sale] of entries) {
              await collectSale(key, sale);
            }
            toast(t("pm.claimAllSuccess"), "good");
          } finally {
            collectingInbox = false;
            api.repaint();
          }
          return;
        }

        // Billboard plan selection
        const pkgBtn = e.target.closest("[data-billboard-pkg]");
        if (pkgBtn) {
          selectedPackageId = pkgBtn.dataset.billboardPkg;
          api.repaint();
          return;
        }

        // Billboard design selection
        const designBtn = e.target.closest("[data-billboard-design]");
        if (designBtn) {
          selectedDesignId = designBtn.dataset.billboardDesign;
          api.repaint();
          return;
        }

        // Billboard theme selection
        const themeBtn = e.target.closest("[data-billboard-theme]");
        if (themeBtn) {
          selectedThemeId = themeBtn.dataset.billboardTheme;
          const th = getBillboardTheme(selectedThemeId);
          if (th?.defaultIcon) selectedIconId = th.defaultIcon;
          api.repaint();
          return;
        }

        // Billboard icon selection
        const iconBtn = e.target.closest("[data-billboard-icon]");
        if (iconBtn) {
          selectedIconId = iconBtn.dataset.billboardIcon;
          api.repaint();
          return;
        }

        // Buy button
        const buy = e.target.closest("[data-buy]");
        if (buy && !buy.disabled) {
          buy.disabled = true;
          try {
            await buyListing(buy.dataset.buy);
          } finally {
            api.repaint();
          }
          return;
        }

        // Cancel sell listing
        const cancel = e.target.closest("[data-cancel]");
        if (cancel) {
          await cancelListing(cancel.dataset.cancel);
          api.repaint();
          return;
        }

        // Cancel buy order
        const cancelOrder = e.target.closest("[data-cancel-order]");
        if (cancelOrder) {
          await cancelBuyOrder(cancelOrder.dataset.cancelOrder);
          api.repaint();
          return;
        }

        // Fulfill buy order
        const fulfillOrder = e.target.closest("[data-fulfill-order]");
        if (fulfillOrder && !fulfillOrder.disabled) {
          fulfillOrder.disabled = true;
          try {
            await fulfillBuyOrder(fulfillOrder.dataset.fulfillOrder);
          } finally {
            api.repaint();
          }
          return;
        }

        // Create sell listing
        if (e.target.id === "pm-create-sell" && !e.target.disabled) {
          e.target.disabled = true;
          try {
            const ok = await createListing({
              item: sellItemId,
              qty: sellQty,
              price: sellPrice,
              currency: sellCur
            });
            if (ok) {
              sellQty = 1;
            }
          } finally {
            api.repaint();
          }
          return;
        }

        // Create buy order
        if (e.target.id === "pm-create-order" && !e.target.disabled) {
          e.target.disabled = true;
          try {
            const ok = await createBuyOrder({
              item: orderItemId,
              qty: orderQty,
              price: orderPrice,
              currency: orderCur
            });
            if (ok) {
              orderQty = 1;
            }
          } finally {
            api.repaint();
          }
          return;
        }

        // Publish billboard ad
        if (e.target.id === "pm-publish-ad" && !publishingAd) {
          const msg = String(body.querySelector("#pm-ad-msg")?.value || billboardDraft).trim();
          if (msg.length < 3) {
            toast(t("pm.badAdMsg"), "bad");
            return;
          }
          const pkg = getBillboardPackage(selectedPackageId) || BILLBOARD_PACKAGES[0];
          const design = getBillboardDesign(selectedDesignId);
          const totalCost = pkg.priceBronze + design.extraBronze;
          if (bal("bronze") < totalCost) {
            toast(t("msg.notEnough"), "bad");
            return;
          }

          // Build reference object if one was selected
          let refPayload = null;
          if (selectedRefKey.startsWith("listing_")) {
            const lId = selectedRefKey.replace("listing_", "");
            const found = S.listings?.[lId];
            if (found) refPayload = { type: "listing", id: lId, item: found.item, qty: found.qty, price: found.price, currency: found.currency };
          } else if (selectedRefKey.startsWith("order_")) {
            const oId = selectedRefKey.replace("order_", "");
            const found = S.buyOrders?.[oId];
            if (found) refPayload = { type: "order", id: oId, item: found.item, qty: found.qty, price: found.price, currency: found.currency };
          }

          publishingAd = true;
          api.repaint();
          try {
            const res = await publishBillboardAd({
              packageId: pkg.id,
              text: msg,
              theme: selectedThemeId,
              icon: selectedIconId,
              designId: selectedDesignId,
              reference: refPayload
            });
            if (res.ok) {
              billboardDraft = "";
              selectedRefKey = "";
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
