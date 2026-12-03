import { S, inv, bal } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc, fmtTime } from "../../utils.js";
import { LAND_META } from "../../world/map.js";
import { COINS, money, curName } from "../../data/currencies.js";
import { ALL_ITEM_IDS, itemIcon, itemEmoji, itemName } from "../../data/items.js";
import { LAND_PRICE_GOLD, LAND_PRICE_BRONZE_EQUIV, LAND_MODE_COST_SILVER } from "../../data/lands.js";
import {
  ANIMAL_TYPES,
  LAND_MODES,
  MAX_ANIMALS_PER_LAND,
  totalCoinsInBronze,
  ensureLandOpSynced,
  getLandModeCooldown,
  getLandServerNow,
  getAnimalStatus,
  formatUtcDateTime,
  formatCooldownDuration,
  buyLand,
  landPriceBronze,
  setLandMode,
  buyAnimal,
  feedAnimal,
  removeDeadAnimal,
  collectAnimal,
  stockLandShop,
  removeLandStock,
  setLuckSpinConfig,
  buyFromBulkShop,
  spinLuckShop,
  claimLandShopEarnings
} from "../../systems/lands.js";
import { syncMarketConfigFromServer } from "../../systems/economy.js";
import { openModal } from "../modal.js";
import { createZerAdsConfirmationPopSession } from "./captchaModal.js";

function formatUtcClockOnly(ms) {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss} UTC`;
}

function formatLifeDuration(ms) {
  if (ms <= 0) return "0s";
  const totalSec = Math.ceil(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return fmtTime(totalSec);
}

export function openLand(id) {
  if (!LAND_META.find((l) => l.id === id)) return;

  if (S.lands[id]) {
    ensureLandOpSynced(id);
  }
  syncMarketConfigFromServer();

  let tickTimer = null;
  let pendingMode = null;
  let confirmingMode = false;
  let modePopSession = null;

  openModal({
    title: () => t("land.title", { id }),
    events: ["lands", "save", "lang", "mapUpdated", "marketConfig"],
    onClose() {
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
      if (modePopSession) { modePopSession.destroy(); modePopSession = null; }
    },
    render(body, api) {
      if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
      const meta = LAND_META.find((l) => l.id === id);
      if (!meta) return;

      const land = S.lands[id];
      if (!land) {
        const total = totalCoinsInBronze();
        const priceGold = meta.priceGold || LAND_PRICE_GOLD;
        const can = total >= landPriceBronze(meta);
        body.innerHTML = `
          <div class="land-card">
            <div class="big">🏡</div>
            <p>${esc(t("land.forSale"))}</p>
            <p class="price">${money(priceGold, "gold")}</p>
            <p class="muted" style="padding: 2px 0 6px; font-size: 13px;">${esc(t("land.coinPriceNote"))}</p>
            <div class="balance" style="justify-content: center; flex-wrap: wrap;">
              <span>${esc(t("land.yourCoins"))}:</span>
              ${money(bal("gold"), "gold")}
              ${money(bal("silver"), "silver")}
              ${money(bal("bronze"), "bronze")}
            </div>
            <p class="muted">${esc(t("land.perks"))}</p>
            <button class="btn gold big" id="land-buy" type="button" ${can ? "" : "disabled"}>${esc(t("act.buy"))}</button>
            ${can ? "" : `<p class="muted" style="color: var(--bad);">${esc(t("msg.notEnoughCoinsLand"))}</p>`}
          </div>`;
        body.querySelector("#land-buy").onclick = async () => { if (await buyLand(id)) api.close(); };
        return;
      }

      const mine = land.owner === S.uid;
      const op = S.landOps[id] || { mode: "farm", animals: {}, stock: {}, pendingEarnings: {} };
      const mode = op.mode || "farm";
      const cd = getLandModeCooldown(op);
      const stockEntries = Object.entries(op.stock || {}).filter(([, s]) => s && s.qty > 0);
      const animalEntries = Object.entries(op.animals || {});
      const pending = op.pendingEarnings || { bronze: 0, silver: 0, gold: 0 };
      const hasEarnings = (pending.bronze || 0) + (pending.silver || 0) + (pending.gold || 0) > 0;

      let html = `
        <div style="display: flex; flex-direction: column; gap: 12px;">
          <div class="land-card" style="padding: 12px;">
            <div class="big">${mode === "animals" ? "🐄" : mode === "bulkShop" ? "🏪" : mode === "luckShop" ? "🎲" : (mine ? "🌾" : "🔒")}</div>
            <p style="margin: 4px 0;">${esc(mine ? t("land.yours") : t("land.ownedBy", { name: land.ownerName || "?" }))}</p>
            <p class="muted" style="font-size: 12px; margin: 0;">${esc(t(`land.modeDesc.${mode}`))}</p>
          </div>`;

      if (mine) {
        if (pendingMode && pendingMode !== mode) {
          const silverBal = bal("silver") || 0;
          const canPaySilver = silverBal >= LAND_MODE_COST_SILVER;
          const nextIcon = pendingMode === "animals" ? "🐄" : pendingMode === "bulkShop" ? "🏪" : pendingMode === "luckShop" ? "🎲" : "🌾";
          html += `
            <div style="background: rgba(245, 197, 24, 0.08); border: 1px solid rgba(245, 197, 24, 0.55); border-radius: 12px; padding: 14px; display: grid; gap: 10px;">
              <div style="display:flex; align-items:center; gap:10px;">
                <span style="font-size:28px;">${nextIcon}</span>
                <div>
                  <strong style="font-size:15px;">${esc(t("land.modeConfirmTitle"))}</strong>
                  <div class="muted" style="font-size:12.5px;">${esc(t(`land.mode.${mode}`))} → <b>${esc(t(`land.mode.${pendingMode}`))}</b></div>
                </div>
              </div>
              <p style="margin:0; font-size:12.5px; line-height:1.45; color: var(--txt);">
                ${esc(t("land.modeConfirmExplain", {
                  target: t(`land.mode.${pendingMode}`),
                  cost: LAND_MODE_COST_SILVER
                }))}
              </p>
              <div style="background: rgba(0,0,0,0.22); border-radius: 8px; padding: 8px 10px; font-size: 12px; display:grid; gap:4px;">
                <div>🎯 <b>${esc(t(`land.mode.${pendingMode}`))}</b>: ${esc(t(`land.modeDesc.${pendingMode}`))}</div>
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                  <span>💰 ${esc(t("land.modeFeeLabel"))}: ${money(LAND_MODE_COST_SILVER, "silver")}</span>
                  <span>💳 ${esc(t("gm.balance"))}: ${money(silverBal, "silver")}</span>
                </div>
              </div>
              ${canPaySilver ? "" : `<p style="margin:0; font-size:12px; color: var(--bad); font-weight:700;">⚠️ ${esc(t("land.notEnoughSilverToast", { cost: LAND_MODE_COST_SILVER }))}</p>`}
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                <button id="land-cancel-mode" class="btn alt" type="button">${esc(t("act.cancel"))}</button>
                <button id="land-confirm-mode" class="btn gold" type="button" ${!canPaySilver || confirmingMode ? "disabled" : ""}>${esc(t("land.modeConfirmBtn", { cost: LAND_MODE_COST_SILVER }))}</button>
              </div>
            </div>`;
        } else {
          html += `
            <div class="tabs">
              ${LAND_MODES.map((m) => {
                const active = mode === m;
                const disabled = cd.locked && !active;
                return `<button class="${active ? "on" : ""}" data-mode="${m}" type="button" ${disabled ? "disabled" : ""}>${disabled ? "🔒 " : ""}${esc(t(`land.mode.${m}`))}</button>`;
              }).join("")}
            </div>`;
        }

        if (cd.locked) {
          html += `
            <div style="background: rgba(245, 197, 24, 0.1); border: 1px solid rgba(245, 197, 24, 0.45); border-radius: 12px; padding: 10px 12px; display: grid; gap: 4px; font-size: 12.5px;">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                <strong style="color: var(--gold);">⏳ ${esc(t("land.modeCooldownTitle"))}</strong>
                <span class="muted" id="land-utc-now" style="font-variant-numeric: tabular-nums;">🕒 ${formatUtcClockOnly(cd.serverNow)}</span>
              </div>
              <div>
                <span class="muted">${esc(t("land.modeCooldownRemaining"))}:</span>
                <strong id="land-cooldown-rem" style="color: var(--txt); font-variant-numeric: tabular-nums;">${formatCooldownDuration(cd.remainingMs)}</strong>
              </div>
              <div>
                <span class="muted">${esc(t("land.modeCooldownUntilUtc"))}:</span>
                <strong style="color: var(--ok); font-variant-numeric: tabular-nums;">${esc(formatUtcDateTime(cd.nextAllowedAt))}</strong>
              </div>
            </div>`;
        } else {
          html += `
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; padding: 2px 4px;">
              <span class="muted">ℹ️ ${esc(t("land.modeCooldownHint"))}</span>
              <span class="muted" id="land-utc-now" style="font-variant-numeric: tabular-nums;">🕒 ${formatUtcClockOnly(cd.serverNow)}</span>
            </div>`;
        }

        if (hasEarnings) {
          html += `
            <div style="background: rgba(89, 209, 122, 0.12); border: 1px solid var(--ok); border-radius: 12px; padding: 10px; text-align: center; display: grid; gap: 6px;">
              <strong style="font-size: 13px; color: var(--ok);">💰 ${esc(t("land.pendingEarnings"))}</strong>
              <div class="balance" style="justify-content: center; flex-wrap: wrap;">
                ${pending.gold > 0 ? money(pending.gold, "gold") : ""}
                ${pending.silver > 0 ? money(pending.silver, "silver") : ""}
                ${pending.bronze > 0 ? money(pending.bronze, "bronze") : ""}
              </div>
              <button id="land-claim-earnings" class="btn gold small" type="button">${esc(t("land.btnClaimEarnings"))}</button>
            </div>`;
        }

        if (mode === "farm") {
          html += `<p class="muted center">${esc(t("land.yoursInfo"))}</p>`;
        } else if (mode === "animals") {
          const nowServer = getLandServerNow();
          html += `
            <div style="display: grid; gap: 8px;">
              <p class="muted" style="font-size: 12px; margin: 0;">${esc(t("land.animalsCount", { n: animalEntries.length, max: MAX_ANIMALS_PER_LAND }))} · ${esc(t("land.animalsRulesHint"))}</p>
              <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;">
                ${Object.entries(ANIMAL_TYPES).map(([key, cfg]) => `
                  <button class="btn alt small" data-buy-animal="${key}" type="button" ${bal("bronze") < cfg.costBronze || animalEntries.length >= MAX_ANIMALS_PER_LAND ? "disabled" : ""}>
                    ${cfg.emoji} ${esc(t(`land.animal.${key}`))}<br>
                    <small>${fmtNum(cfg.costBronze)} 🥉 · ${itemIcon(cfg.yieldItem)} ×${cfg.yieldQty}</small><br>
                    <small>🍖 ${fmtNum(cfg.feedCostBronze)} 🥉/10m</small>
                  </button>
                `).join("")}
              </div>
              ${animalEntries.length ? animalEntries.map(([aKey, a]) => {
                const cfg = ANIMAL_TYPES[a.type];
                if (!cfg) return "";
                const st = getAnimalStatus(a, cfg, nowServer);
                if (st.isDead) {
                  return `
                    <div class="row" style="border-color: rgba(255, 107, 107, 0.45); background: rgba(255, 107, 107, 0.08);">
                      <span class="ico-lg">💀</span>
                      <div class="grow">
                        <b>${cfg.emoji} ${esc(t(`land.animal.${a.type}`))}</b>
                        <small style="color: var(--bad);">${esc(t("land.animalDeadStatus"))}</small>
                      </div>
                      <button class="btn small alt" data-remove-animal="${aKey}" type="button">
                        🗑️ ${esc(t("land.btnRemoveAnimal"))}
                      </button>
                    </div>`;
                }
                const lifeLine = st.firstFedAt > 0
                  ? t("land.animalLifeLeft", { time: formatLifeDuration(st.lifeRemainingMs) })
                  : t("land.animalUnfedLifeHint");
                const fedLine = st.isFed
                  ? `🍖 ${t("land.animalFedLeft", { time: fmtTime(st.fedRemainingMs / 1000) })}`
                  : `🍽️ ${t("land.animalNeedsFood")}`;
                const prodLine = st.canCollect
                  ? `✅ ${t("land.animalReady", { n: cfg.yieldQty, item: `${itemEmoji(cfg.yieldItem)} ${itemName(cfg.yieldItem)}` })}`
                  : (st.enoughFeedForNext
                    ? `⏱️ ${fmtTime(st.prodLeftMs / 1000)}`
                    : `⏸️ ${t("land.animalPausedFeed")}`);
                return `
                  <div class="row">
                    <span class="ico-lg">${cfg.emoji}</span>
                    <div class="grow">
                      <b>${esc(t(`land.animal.${a.type}`))}</b>
                      <small id="land-anim-prod-${aKey}">${esc(prodLine)}</small>
                      <small id="land-anim-fed-${aKey}" style="display: block; color: ${st.isFed ? "var(--ok)" : "var(--gold)"};">${esc(fedLine)}</small>
                      <small id="land-anim-life-${aKey}" style="display: block; color: var(--mut);">${esc(lifeLine)}</small>
                    </div>
                    <div class="btns col">
                      <button class="btn small ${st.canCollect ? "gold" : "alt"}" data-collect-animal="${aKey}" type="button" ${st.canCollect ? "" : "disabled"}>
                        ${esc(t("land.btnCollect"))}
                      </button>
                      <button class="btn small ${st.canFeed ? "" : "alt"}" data-feed-animal="${aKey}" type="button" ${!st.canFeed || bal("bronze") < cfg.feedCostBronze ? "disabled" : ""}>
                        🍖 ${esc(t("land.btnFeed", { cost: fmtNum(cfg.feedCostBronze) }))}
                      </button>
                    </div>
                  </div>`;
              }).join("") : `<p class="muted center">${esc(t("land.noAnimals"))}</p>`}
            </div>`;
        } else {
          const myItems = ALL_ITEM_IDS.filter((itemId) => inv(itemId) > 0);
          if (mode === "luckShop") {
            const lp = Math.max(1, Number(op.luckPrice) || 5);
            const lc = COINS.includes(op.luckCurrency) ? op.luckCurrency : "bronze";
            html += `
              <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px; display: grid; gap: 6px;">
                <label style="font-size: 12px; margin: 0;">${esc(t("land.luckTicketTitle"))}</label>
                <div style="display: flex; gap: 6px;">
                  <input id="land-luck-price" type="number" min="1" value="${lp}" style="width: 45%;" />
                  <select id="land-luck-cur" style="width: 55%;">${COINS.map((c) => `<option value="${c}" ${c === lc ? "selected" : ""}>${esc(curName(c))}</option>`).join("")}</select>
                </div>
                <button id="land-save-luck" class="btn alt small" type="button">${esc(t("land.btnSaveLuck"))}</button>
              </div>`;
          }
          html += `
            <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 10px; display: grid; gap: 6px;">
              <label style="font-size: 12px; margin: 0;">${esc(t("land.restockTitle"))}</label>
              ${myItems.length ? `
                <select id="land-stock-item">${myItems.map((iid) => `<option value="${iid}">${esc(itemName(iid))} (×${fmtNum(inv(iid))})</option>`).join("")}</select>
                <div class="grid2">
                  <div><label>${esc(t("pm.qty"))}</label><input id="land-stock-qty" type="number" min="1" value="1" /></div>
                  ${mode === "bulkShop" ? `<div><label>${esc(t("pm.price"))}</label><input id="land-stock-price" type="number" min="1" value="10" /></div>` : `<div></div>`}
                </div>
                ${mode === "bulkShop" ? `<select id="land-stock-cur">${COINS.map((c) => `<option value="${c}">${esc(curName(c))}</option>`).join("")}</select>` : ""}
                <button id="land-add-stock" class="btn gold small" type="button">${esc(t("land.btnAddStock"))}</button>
              ` : `<p class="muted" style="font-size: 12px;">${esc(t("pm.noItems"))}</p>`}
            </div>
            <div>
              <label style="font-size: 12px;">${esc(t("land.currentStock"))} (${stockEntries.length})</label>
              ${stockEntries.length ? stockEntries.map(([sk, s]) => `
                <div class="row">
                  <span class="ico-lg">${itemIcon(s.item)}</span>
                  <div class="grow"><b>${esc(itemName(s.item))}</b> <span class="qty">×${fmtNum(s.qty)}</span></div>
                  <div class="btns">
                    ${mode === "bulkShop" ? money(s.price, s.currency) : ""}
                    <button class="btn small alt" data-unstock="${sk}" type="button">${esc(t("act.cancel"))}</button>
                  </div>
                </div>`).join("") : `<p class="muted" style="font-size: 12px;">${esc(t("land.outOfStock"))}</p>`}
            </div>`;
        }
      } else {
        if (mode === "bulkShop") {
          html += stockEntries.length
            ? stockEntries.map(([sk, s]) => `
                <div class="row">
                  <span class="ico-lg">${itemIcon(s.item)}</span>
                  <div class="grow"><b>${esc(itemName(s.item))}</b> <span class="qty">×${fmtNum(s.qty)}</span></div>
                  <div class="btns col">
                    ${money(s.price, s.currency)}
                    <button class="btn small gold" data-buy-stock="${sk}" type="button" ${bal(s.currency) < s.price ? "disabled" : ""}>${esc(t("act.buy"))}</button>
                  </div>
                </div>`).join("")
            : `<p class="muted center">${esc(t("land.outOfStock"))}</p>`;
        } else if (mode === "luckShop") {
          const lp = Math.max(1, Number(op.luckPrice) || 5);
          const lc = COINS.includes(op.luckCurrency) ? op.luckCurrency : "bronze";
          html += `
            <div class="land-card">
              <p>${esc(t("land.luckPool", { n: stockEntries.length }))}</p>
              <p>${money(lp, lc)}</p>
              <button id="land-spin-luck" class="btn gold big" type="button" ${stockEntries.length === 0 || bal(lc) < lp ? "disabled" : ""}>
                🎲 ${esc(t("land.btnSpinLuck"))}
              </button>
              ${stockEntries.length === 0 ? `<p class="muted">${esc(t("land.outOfStock"))}</p>` : ""}
            </div>`;
        } else {
          html += `<p class="muted center">${esc(t("land.closed"))}</p>`;
        }
      }

      html += `</div>`;
      body.innerHTML = html;

      if (mine) {
        let wasLocked = cd.locked;
        const initServerNow = getLandServerNow();
        const prevAnimalSnapshot = {};
        if (mode === "animals") {
          for (const [aKey, a] of animalEntries) {
            const cfg = ANIMAL_TYPES[a.type];
            if (!cfg) continue;
            const st = getAnimalStatus(a, cfg, initServerNow);
            prevAnimalSnapshot[aKey] = {
              isDead: st.isDead,
              isFed: st.isFed,
              canCollect: st.canCollect,
              canFeed: st.canFeed,
              enoughFeedForNext: st.enoughFeedForNext
            };
          }
        }

        tickTimer = setInterval(() => {
          if (!body.isConnected) { clearInterval(tickTimer); tickTimer = null; return; }
          const serverNow = getLandServerNow();
          const utcEl = body.querySelector("#land-utc-now");
          if (utcEl) utcEl.textContent = `🕒 ${formatUtcClockOnly(serverNow)}`;

          const curOp = S.landOps[id] || op;
          const nextCd = getLandModeCooldown(curOp);
          const remEl = body.querySelector("#land-cooldown-rem");
          if (remEl) remEl.textContent = formatCooldownDuration(nextCd.remainingMs);

          if (wasLocked && !nextCd.locked) {
            wasLocked = false;
            api.repaint();
            return;
          }

          if ((curOp.mode || "farm") === "animals") {
            let needsRepaint = false;
            for (const [aKey, a] of Object.entries(curOp.animals || {})) {
              const cfg = ANIMAL_TYPES[a.type];
              if (!cfg) continue;
              const st = getAnimalStatus(a, cfg, serverNow);
              const prev = prevAnimalSnapshot[aKey];
              if (
                !prev ||
                prev.isDead !== st.isDead ||
                prev.isFed !== st.isFed ||
                prev.canCollect !== st.canCollect ||
                prev.canFeed !== st.canFeed ||
                prev.enoughFeedForNext !== st.enoughFeedForNext
              ) {
                needsRepaint = true;
                break;
              }
              const prodEl = body.querySelector(`#land-anim-prod-${aKey}`);
              if (prodEl && !st.canCollect && st.enoughFeedForNext) {
                prodEl.textContent = `⏱️ ${fmtTime(st.prodLeftMs / 1000)}`;
              }
              const fedEl = body.querySelector(`#land-anim-fed-${aKey}`);
              if (fedEl && st.isFed) {
                fedEl.textContent = `🍖 ${t("land.animalFedLeft", { time: fmtTime(st.fedRemainingMs / 1000) })}`;
              }
              const lifeEl = body.querySelector(`#land-anim-life-${aKey}`);
              if (lifeEl && st.firstFedAt > 0) {
                lifeEl.textContent = t("land.animalLifeLeft", { time: formatLifeDuration(st.lifeRemainingMs) });
              }
            }
            if (needsRepaint) {
              api.repaint();
            }
          }
        }, 1000);
      }

      body.onclick = async (e) => {
        if (e.target.id === "land-claim-earnings") { await claimLandShopEarnings(id); return; }

        if (e.target.id === "land-cancel-mode") {
          pendingMode = null;
          if (modePopSession) { modePopSession.destroy(); modePopSession = null; }
          api.repaint();
          return;
        }

        if (e.target.id === "land-confirm-mode") {
          if (!pendingMode || confirmingMode) return;
          if (modePopSession) {
            modePopSession.triggerOnConfirm();
            modePopSession = null;
          }
          confirmingMode = true;
          try {
            const ok = await setLandMode(id, pendingMode);
            if (ok) pendingMode = null;
          } finally {
            confirmingMode = false;
            api.repaint();
          }
          return;
        }

        const modeBtn = e.target.closest("[data-mode]");
        if (modeBtn && !modeBtn.disabled) {
          const next = modeBtn.dataset.mode;
          if (next && next !== mode) {
            pendingMode = next;
            if (modePopSession) modePopSession.destroy();
            modePopSession = createZerAdsConfirmationPopSession();
            api.repaint();
          }
          return;
        }

        const buyAnimBtn = e.target.closest("[data-buy-animal]");
        if (buyAnimBtn && !buyAnimBtn.disabled) {
          buyAnimBtn.disabled = true;
          try { await buyAnimal(id, buyAnimBtn.dataset.buyAnimal); } finally { if (buyAnimBtn.isConnected) buyAnimBtn.disabled = false; }
          return;
        }

        const feedAnimBtn = e.target.closest("[data-feed-animal]");
        if (feedAnimBtn && !feedAnimBtn.disabled) {
          feedAnimBtn.disabled = true;
          try { await feedAnimal(id, feedAnimBtn.dataset.feedAnimal); } finally { if (feedAnimBtn.isConnected) feedAnimBtn.disabled = false; }
          return;
        }

        const removeAnimBtn = e.target.closest("[data-remove-animal]");
        if (removeAnimBtn && !removeAnimBtn.disabled) {
          removeAnimBtn.disabled = true;
          try { await removeDeadAnimal(id, removeAnimBtn.dataset.removeAnimal); } finally { if (removeAnimBtn.isConnected) removeAnimBtn.disabled = false; }
          return;
        }

        const colAnimBtn = e.target.closest("[data-collect-animal]");
        if (colAnimBtn && !colAnimBtn.disabled) {
          colAnimBtn.disabled = true;
          try { await collectAnimal(id, colAnimBtn.dataset.collectAnimal); } finally { if (colAnimBtn.isConnected) colAnimBtn.disabled = false; }
          return;
        }

        if (e.target.id === "land-save-luck") {
          const p = +body.querySelector("#land-luck-price").value;
          const c = body.querySelector("#land-luck-cur").value;
          await setLuckSpinConfig(id, p, c);
          return;
        }

        if (e.target.id === "land-add-stock") {
          const item = body.querySelector("#land-stock-item").value;
          const qty = +body.querySelector("#land-stock-qty").value;
          const priceEl = body.querySelector("#land-stock-price");
          const curEl = body.querySelector("#land-stock-cur");
          await stockLandShop(id, {
            item,
            qty,
            price: priceEl ? +priceEl.value : 1,
            currency: curEl ? curEl.value : "bronze"
          });
          return;
        }

        const unstock = e.target.closest("[data-unstock]");
        if (unstock) { await removeLandStock(id, unstock.dataset.unstock); return; }

        const buyStock = e.target.closest("[data-buy-stock]");
        if (buyStock) { await buyFromBulkShop(id, buyStock.dataset.buyStock); return; }

        if (e.target.id === "land-spin-luck") { await spinLuckShop(id); }
      };
    }
  });
}
