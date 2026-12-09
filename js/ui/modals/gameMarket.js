// The Game Market (NPC): buy seed packs (min 5 seeds) & backpacks, sell crops/resources for Pool Points,
// store/withdraw items in persistent Market Storage, and allow Admin configuration.
import { S, bal, inv, storedInv, equippedTool } from "../../state.js";
import { emit } from "../../bus.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { FREE_SEED_LINK } from "../../config.js";
import { CROPS, CROP_IDS, MIN_SEED_PACK } from "../../data/crops.js";
import { ANIMALS, ANIMAL_IDS } from "../../data/animals.js";
import { RESOURCES, RESOURCE_IDS } from "../../data/resources.js";
import {
  BACKPACKS,
  BACKPACK_IDS,
  BASE_CARRY_CAPACITY_KG,
  formatWeightKg,
  getItemWeightKg,
  getEncumbranceState
} from "../../data/weight.js";
import { seedId, cropItemId, itemIcon, itemName } from "../../data/items.js";
import { money } from "../../data/currencies.js";
import {
  buySeeds,
  buyBackpack,
  sellCrops,
  sellResource,
  depositMarketStorageItem,
  withdrawMarketStorageItem,
  startFreeSeedVisit,
  getFreeSeedStatus,
  syncMarketConfigFromServer,
  updateMarketConfigAdmin
} from "../../systems/economy.js";
import { getPlayerSkillSummary } from "../../systems/skills.js";
import { equipTool } from "../../systems/blacksmith.js";
import { isAdmin } from "../../systems/government.js";
import { toast } from "../toast.js";
import { openModal } from "../modal.js";

function buildAdminDraft() {
  const out = {};
  for (const id of CROP_IDS) {
    const c = CROPS[id];
    out[id] = {
      packPrice: String(Math.max(1, Math.round(Number(c.packPrice) || 1))),
      packSize: String(Math.max(MIN_SEED_PACK, Math.round(Number(c.packSize) || MIN_SEED_PACK))),
      yield: String(Math.max(1, Math.round(Number(c.yield) || 1))),
      sell: String(Math.max(1, Math.round(Number(c.sell) || 1)))
    };
  }
  return out;
}

function buildAnimalAdminDraft() {
  const out = {};
  for (const id of ANIMAL_IDS) {
    const a = ANIMALS[id];
    out[id] = {
      yieldQty: String(Math.max(1, Math.round(Number(a.yieldQty) || 1))),
      sellPp: String(Math.max(1, Math.round(Number(a.sellPp) || 1))),
      feedCostBronze: String(Math.max(1, Math.round(Number(a.feedCostBronze) || 1)))
    };
  }
  return out;
}

export function openGameMarket(initialTab = "buy") {
  const validTabs = ["buy", "sell", "storage", "backpacks", "admin"];
  let tab = validTabs.includes(initialTab) ? initialTab : "buy";
  let buyCategory = initialTab === "backpacks" ? "backpacks" : "seeds";
  let storageMode = "deposit";
  let storageScrollTop = 0;
  let savingAdmin = false;
  let adminDraft = buildAdminDraft();
  let adminAnimalDraft = buildAnimalAdminDraft();

  syncMarketConfigFromServer();

  openModal({
    title: () => t("place.gameMarket"),
    events: ["save", "lang", "freeSeedStatus", "marketConfig"],
    shouldRepaint: (evt) => tab !== "admin" || evt === "lang",
    render(body, api) {
      const admin = isAdmin();
      if (!admin && tab === "admin") tab = "buy";

      const status = getFreeSeedStatus();
      let statusHtml = "";
      if (status?.kind === "waiting") {
        statusHtml = `<p style="color: var(--gold); font-size: 12px; margin: 4px 0 0;">⏳ ${esc(t("gm.linkWaiting"))}</p>`;
      } else if (status?.kind === "tooEarly") {
        statusHtml = `<p style="color: var(--bad); font-size: 12px; margin: 4px 0 0;">⚠️ ${esc(t("gm.linkTooEarly", { s: status.sec }))}</p>`;
      } else if (status?.kind === "rewarded") {
        statusHtml = `<p style="color: var(--ok); font-size: 12px; margin: 4px 0 0;">🎉 ${esc(t("gm.linkRewardSuccess", { n: status.n, crop: t(`crop.${status.crop}`) }))}</p>`;
      }

      const freeSeedBox = `
        <div style="background: rgba(245, 197, 24, 0.08); border: 1px solid var(--gold); border-radius: 12px; padding: 12px; margin-bottom: 10px; display: grid; gap: 6px;">
          <strong style="color: var(--gold); font-size: 13px;">🎁 ${esc(t("gm.linkTitle"))}</strong>
          <p class="muted" style="font-size: 12px; padding: 0; line-height: 1.4;">${esc(t("gm.linkRule"))}</p>
          <a id="gm-free-seed-btn" class="btn gold small" href="${esc(FREE_SEED_LINK)}" target="_blank" rel="noopener noreferrer" style="text-decoration: none;">
            🌱 ${esc(t("gm.linkBtn"))}
          </a>
          ${statusHtml}
        </div>`;

      const buy = (S._tutorialActive ? "" : freeSeedBox) + CROP_IDS.map((id) => {
        const c = CROPS[id];
        const packSize = Math.max(MIN_SEED_PACK, Math.floor(Number(c.packSize) || MIN_SEED_PACK));
        const packPrice = Math.max(1, Math.floor(Number(c.packPrice) || 1));
        const can = (packs) => bal("bronze") >= packPrice * packs;
        return `<div class="row">
          <span class="ico-lg">${itemIcon(seedId(id))}</span>
          <div class="grow"><b>${esc(t(`crop.${id}`))}</b>
            <small>${esc(t("gm.packInfo", { time: c.grow, yield: c.yield, pack: packSize }))}</small></div>
          <div class="btns">
            <button class="btn small" data-buy="${id}" data-packs="1" type="button" ${can(1) ? "" : "disabled"}>${money(packPrice, "bronze")} · ${esc(t("gm.packBtn", { n: packSize }))}</button>
            <button class="btn small alt" data-buy="${id}" data-packs="2" type="button" ${can(2) ? "" : "disabled"}>×2 (${packSize * 2})</button>
          </div></div>`;
      }).join("");

      const owned = CROP_IDS.filter((id) => inv(cropItemId(id)) > 0);
      const ownedRes = RESOURCE_IDS.filter((id) => inv(id) > 0);
      const sellCropsHtml = owned.map((id) => {
        const c = CROPS[id], n = inv(cropItemId(id));
        return `<div class="row">
          <span class="ico-lg">${itemIcon(cropItemId(id))}</span>
          <div class="grow"><b>${esc(t(`crop.${id}`))}</b> <span class="qty">×${fmtNum(n)}</span>
            <small>${esc(t("gm.each"))} ${money(c.sell, "pp")}</small></div>
          <div class="btns">
            <button class="btn small" data-sell="${id}" data-n="1" type="button">${esc(t("act.sell"))}</button>
            <button class="btn small gold" data-sell="${id}" data-n="all" type="button">${esc(t("act.sellAll"))}</button>
          </div></div>`;
      }).join("");
      const sellResHtml = ownedRes.map((id) => {
        const r = RESOURCES[id], n = inv(id);
        return `<div class="row">
          <span class="ico-lg">${itemIcon(id)}</span>
          <div class="grow"><b>${esc(itemName(id))}</b> <span class="qty">×${fmtNum(n)}</span>
            <small>${esc(t("gm.each"))} ${money(r.sellPp, "pp")}</small></div>
          <div class="btns">
            <button class="btn small" data-sell-res="${id}" data-n="1" type="button">${esc(t("act.sell"))}</button>
            <button class="btn small gold" data-sell-res="${id}" data-n="all" type="button">${esc(t("act.sellAll"))}</button>
          </div></div>`;
      }).join("");
      const sell = `${sellCropsHtml}${sellResHtml}`;

      const adminHtml = admin ? `
        <p class="muted" style="padding: 4px 2px 10px; font-size: 12.5px; line-height: 1.45;">
          ${esc(t("gm.adminDesc", { min: MIN_SEED_PACK }))}
        </p>
        <div class="gm-admin-grid">
          ${CROP_IDS.map((id) => {
            const c = CROPS[id];
            const d = adminDraft[id] || {
              packPrice: String(c.packPrice),
              packSize: String(c.packSize),
              yield: String(c.yield),
              sell: String(c.sell)
            };
            return `
              <div class="gm-admin-card" data-crop-card="${id}">
                <div class="gm-admin-head">
                  <span class="ico-lg">${itemIcon(cropItemId(id))}</span>
                  <strong>${esc(t(`crop.${id}`))}</strong>
                  <span class="gm-admin-grow">${c.grow}s</span>
                </div>
                <div class="gm-admin-fields">
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminPackPrice"))}</span>
                    <input type="number" min="1" step="1" data-admin-crop="${id}" data-admin-field="packPrice" value="${esc(d.packPrice)}" />
                  </label>
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminPackSize", { min: MIN_SEED_PACK }))}</span>
                    <input type="number" min="${MIN_SEED_PACK}" step="1" data-admin-crop="${id}" data-admin-field="packSize" value="${esc(d.packSize)}" />
                  </label>
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminYield"))}</span>
                    <input type="number" min="1" step="1" data-admin-crop="${id}" data-admin-field="yield" value="${esc(d.yield)}" />
                  </label>
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminSellPp"))}</span>
                    <input type="number" min="1" step="1" data-admin-crop="${id}" data-admin-field="sell" value="${esc(d.sell)}" />
                  </label>
                </div>
              </div>`;
          }).join("")}
        </div>
        <h3 style="margin: 14px 0 4px;">${esc(t("gm.adminAnimalsTitle"))}</h3>
        <p class="muted" style="padding: 2px 2px 10px; font-size: 12.5px; line-height: 1.45;">
          ${esc(t("gm.adminAnimalsDesc"))}
        </p>
        <div class="gm-admin-grid">
          ${ANIMAL_IDS.map((id) => {
            const a = ANIMALS[id];
            const d = adminAnimalDraft[id] || {
              yieldQty: String(a.yieldQty),
              sellPp: String(a.sellPp),
              feedCostBronze: String(a.feedCostBronze)
            };
            return `
              <div class="gm-admin-card" data-animal-card="${id}">
                <div class="gm-admin-head">
                  <span class="ico-lg">${a.emoji}</span>
                  <strong>${esc(t(`land.animal.${id}`))} → ${itemIcon(a.yieldItem)} ${esc(itemName(a.yieldItem))}</strong>
                  <span class="gm-admin-grow">${Math.round(a.cooldownMs / 1000)}s</span>
                </div>
                <div class="gm-admin-fields">
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminAnimalYield"))}</span>
                    <input type="number" min="1" step="1" data-admin-animal="${id}" data-admin-field="yieldQty" value="${esc(d.yieldQty)}" />
                  </label>
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminAnimalSellPp"))}</span>
                    <input type="number" min="1" step="1" data-admin-animal="${id}" data-admin-field="sellPp" value="${esc(d.sellPp)}" />
                  </label>
                  <label class="gm-admin-field">
                    <span>${esc(t("gm.adminAnimalFeedCost"))}</span>
                    <input type="number" min="1" step="1" data-admin-animal="${id}" data-admin-field="feedCostBronze" value="${esc(d.feedCostBronze)}" />
                  </label>
                </div>
              </div>`;
          }).join("")}
        </div>
        <div class="gm-admin-actions">
          <button id="gm-admin-save" class="btn gold" type="button" ${savingAdmin ? "disabled" : ""}>💾 ${esc(t("gm.adminSave"))}</button>
        </div>` : "";

      const silverBal = bal("silver");
      const wornBp = equippedTool("backpack");
      const backpacksHtml = `
        <div class="gm-bp-banner">
          <strong>🎒 ${esc(t("gm.backpackTitle"))}</strong>
          <p class="muted">${esc(t("gm.backpackSub"))}</p>
        </div>
        <div class="gm-bp-grid">
          ${BACKPACK_IDS.map((id) => {
            const bp = BACKPACKS[id];
            const ownedCount = inv(id);
            const isEquipped = wornBp === id;
            const canBuy = silverBal >= bp.priceSilver;
            return `
              <div class="gm-bp-card ${isEquipped ? "is-eq" : ""}">
                <span class="ico-lg">${itemIcon(id)}</span>
                <div class="grow">
                  <div class="gm-bp-name">
                    <strong style="color:${bp.trimColor};">${esc(t(bp.i18nKey))}</strong>
                    ${ownedCount > 0 ? `<small class="gm-bp-owned">${esc(t("gm.backpackOwnedCount", { n: fmtNum(ownedCount) }))}</small>` : ""}
                  </div>
                  <small class="gm-bp-sub">${esc(t("gm.backpackCapacityLine", {
                    bonus: bp.bonusKg,
                    total: BASE_CARRY_CAPACITY_KG + bp.bonusKg,
                    packW: formatWeightKg(bp.itemWeightKg)
                  }))}</small>
                </div>
                <div class="btns">
                  ${ownedCount > 0 && !isEquipped ? `<button class="btn small alt" data-eq-bp="${esc(id)}" type="button">${esc(t("inv.equip"))}</button>` : ""}
                  ${isEquipped ? `<span class="gm-bp-active">★ ${esc(t("inv.equipped"))}</span>` : ""}
                  <button class="btn small ${canBuy ? "gold" : ""}" data-buy-bp="${esc(id)}" type="button" ${canBuy ? "" : "disabled"}>
                    ${money(bp.priceSilver, "silver")}
                  </button>
                </div>
              </div>`;
          }).join("")}
        </div>`;

      const invMap = S.save?.inv || {};
      const storageMap = S.save?.marketStorage || {};
      const skills = getPlayerSkillSummary();
      const enc = getEncumbranceState(invMap, wornBp, skills.carryCapacityBonusKg || 0);

      const storedEntries = Object.entries(storageMap)
        .filter(([, q]) => (Number(q) || 0) > 0)
        .sort(([a], [b]) => itemName(a).localeCompare(itemName(b)));
      const carriedEntries = Object.entries(invMap)
        .filter(([, q]) => (Number(q) || 0) > 0)
        .sort(([a], [b]) => itemName(a).localeCompare(itemName(b)));
      const storedCountTotal = storedEntries.reduce((sum, [, q]) => sum + Math.floor(Number(q) || 0), 0);
      const weightPct = Math.min(100, Math.round(enc.percent));
      const weightColor = enc.immobilized ? "#ff6b6b" : enc.overweight ? "#f59e0b" : "#59d17a";

      const activeStorageList = storageMode === "withdraw"
        ? (storedEntries.length === 0
            ? `<p class="muted" style="text-align:center; padding:24px 8px;">${esc(t("gm.storageEmptyStored"))}</p>`
            : storedEntries.map(([id, qty]) => {
                const q = Math.floor(Number(qty) || 0);
                const unitKg = getItemWeightKg(id);
                const totalKg = unitKg * q;
                return `
                  <div class="gm-storage-row">
                    <div class="gm-storage-item">
                      <span class="ico-lg">${itemIcon(id)}</span>
                      <div class="grow">
                        <b>${esc(itemName(id))}</b> <span class="qty">×${fmtNum(q)}</span>
                        <small>${esc(t("gm.storageWeightInfo", { unit: formatWeightKg(unitKg), total: formatWeightKg(totalKg) }))}</small>
                      </div>
                    </div>
                    <div class="gm-storage-actions">
                      <button class="btn small alt" data-st-out="${esc(id)}" data-qty="1" type="button">${esc(t("gm.storageWithdraw"))} 1</button>
                      ${q >= 5 ? `<button class="btn small alt" data-st-out="${esc(id)}" data-qty="5" type="button">×5</button>` : ""}
                      ${q >= 10 ? `<button class="btn small alt" data-st-out="${esc(id)}" data-qty="10" type="button">×10</button>` : ""}
                      <button class="btn small gold" data-st-out="${esc(id)}" data-qty="all" type="button">${esc(t("gm.storageAll"))}</button>
                    </div>
                  </div>`;
              }).join(""))
        : (carriedEntries.length === 0
            ? `<p class="muted" style="text-align:center; padding:24px 8px;">${esc(t("gm.storageEmptyInv"))}</p>`
            : carriedEntries.map(([id, qty]) => {
                const q = Math.floor(Number(qty) || 0);
                const unitKg = getItemWeightKg(id);
                const totalKg = unitKg * q;
                return `
                  <div class="gm-storage-row">
                    <div class="gm-storage-item">
                      <span class="ico-lg">${itemIcon(id)}</span>
                      <div class="grow">
                        <b>${esc(itemName(id))}</b> <span class="qty">×${fmtNum(q)}</span>
                        <small>${esc(t("gm.storageWeightInfo", { unit: formatWeightKg(unitKg), total: formatWeightKg(totalKg) }))}</small>
                      </div>
                    </div>
                    <div class="gm-storage-actions">
                      <button class="btn small alt" data-st-in="${esc(id)}" data-qty="1" type="button">${esc(t("gm.storageDeposit"))} 1</button>
                      ${q >= 5 ? `<button class="btn small alt" data-st-in="${esc(id)}" data-qty="5" type="button">×5</button>` : ""}
                      ${q >= 10 ? `<button class="btn small alt" data-st-in="${esc(id)}" data-qty="10" type="button">×10</button>` : ""}
                      <button class="btn small" data-st-in="${esc(id)}" data-qty="all" type="button">${esc(t("gm.storageAll"))}</button>
                    </div>
                  </div>`;
              }).join(""));

      const storageHtml = `
        <div class="gm-storage-wrap">
          <div class="gm-storage-banner">
            <div class="gm-storage-banner-top">
              <div>
                <strong>📦 ${esc(t("gm.storageTitle"))}</strong>
                <p class="muted">${esc(t("gm.storageSub"))}</p>
              </div>
              <div class="gm-storage-meta">
                <span>🎒 ${formatWeightKg(enc.totalWeightKg)} / ${formatWeightKg(enc.maxCapacityKg)} (${Math.round(enc.percent)}%)</span>
                <b>📦 ${fmtNum(storedCountTotal)}</b>
              </div>
            </div>
            <div class="gm-storage-bar">
              <div class="gm-storage-bar-fill" style="width:${weightPct}%; background:${weightColor};"></div>
            </div>
          </div>
          <div class="gm-storage-switch">
            <button class="${storageMode === "deposit" ? "on" : ""}" data-st-mode="deposit" type="button">
              📤 ${esc(t("gm.storageTabDeposit"))} (${fmtNum(carriedEntries.length)})
            </button>
            <button class="${storageMode === "withdraw" ? "on" : ""}" data-st-mode="withdraw" type="button">
              📥 ${esc(t("gm.storageTabWithdraw"))} (${fmtNum(storedEntries.length)})
            </button>
          </div>
          <div class="gm-storage-list" id="gm-storage-list">
            ${activeStorageList}
          </div>
        </div>`;

      const buySwitch = `
        <div class="gm-buy-switch">
          <button class="${buyCategory === "seeds" ? "on" : ""}" data-buy-cat="seeds" type="button">
            🌱 ${esc(t("gm.seedsTab"))}
          </button>
          <button class="${buyCategory === "backpacks" ? "on" : ""}" data-buy-cat="backpacks" type="button">
            🎒 ${esc(t("gm.tabBackpacks"))}
          </button>
        </div>`;

      const backpackShortcutBanner = `
        <div class="gm-bp-banner" style="margin-top: 14px; cursor: pointer;" data-buy-cat="backpacks" role="button" tabindex="0">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px;">
            <div>
              <strong>🎒 ${esc(t("gm.backpackTitle"))}</strong>
              <p class="muted" style="margin: 2px 0 0 0;">${esc(t("gm.backpackSub"))}</p>
            </div>
            <button class="btn gold small" type="button" data-buy-cat="backpacks">
              ${esc(t("gm.viewBackpacks"))} 🎒
            </button>
          </div>
        </div>`;

      let contentHtml = "";
      if (tab === "buy" || tab === "backpacks") {
        contentHtml = buySwitch + (buyCategory === "backpacks" ? backpacksHtml : (buy + backpackShortcutBanner));
      }
      else if (tab === "sell") contentHtml = sell || `<p class="muted">${esc(t("gm.nothing"))}</p>`;
      else if (tab === "storage") contentHtml = storageHtml;
      else if (tab === "admin" && admin) contentHtml = adminHtml;

      body.dataset.gmTab = tab;
      body.innerHTML = `
        <div class="balance" style="gap: 12px; flex-wrap: wrap; margin-bottom: 8px;">
          <span>${esc(t("gm.balance"))}</span>
          ${money(bal("bronze"), "bronze")}
          ${money(silverBal, "silver")}
          ${money(bal("pp"), "pp")}
        </div>
        ${contentHtml}`;
      emit("tutorial:modalPaint", { kind: "gameMarket", tab });


      const linkBtn = body.querySelector("#gm-free-seed-btn");
      if (linkBtn) {
        linkBtn.onclick = () => {
          startFreeSeedVisit();
        };
      }

      if (tab === "admin" && admin) {
        body.querySelectorAll("[data-admin-crop]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const cropId = inp.dataset.adminCrop;
            const field = inp.dataset.adminField;
            if (adminDraft[cropId]) adminDraft[cropId][field] = inp.value;
          });
        });

        body.querySelectorAll("[data-admin-animal]").forEach((inp) => {
          inp.addEventListener("input", () => {
            const animalId = inp.dataset.adminAnimal;
            const field = inp.dataset.adminField;
            if (adminAnimalDraft[animalId]) adminAnimalDraft[animalId][field] = inp.value;
          });
        });

        const saveBtn = body.querySelector("#gm-admin-save");
        if (saveBtn) {
          saveBtn.onclick = async () => {
            if (savingAdmin) return;
            const payload = {};
            for (const id of CROP_IDS) {
              const d = adminDraft[id] || {};
              const packPrice = Math.floor(Number(d.packPrice));
              const packSize = Math.floor(Number(d.packSize));
              const y = Math.floor(Number(d.yield));
              const sellVal = Math.floor(Number(d.sell));

              if (!Number.isFinite(packSize) || packSize < MIN_SEED_PACK) {
                toast(t("gm.adminMinPackErr", { min: MIN_SEED_PACK }), "bad");
                return;
              }
              if (!Number.isFinite(packPrice) || packPrice < 1 || !Number.isFinite(y) || y < 1 || !Number.isFinite(sellVal) || sellVal < 1) {
                toast(t("msg.badPrice"), "bad");
                return;
              }
              payload[id] = { packPrice, packSize, yield: y, sell: sellVal };
            }

            const animalsPayload = {};
            for (const id of ANIMAL_IDS) {
              const d = adminAnimalDraft[id] || {};
              const yieldQty = Math.floor(Number(d.yieldQty));
              const sellPp = Math.floor(Number(d.sellPp));
              const feedCostBronze = Math.floor(Number(d.feedCostBronze));
              if (!Number.isFinite(yieldQty) || yieldQty < 1 || !Number.isFinite(sellPp) || sellPp < 1 || !Number.isFinite(feedCostBronze) || feedCostBronze < 1) {
                toast(t("msg.badPrice"), "bad");
                return;
              }
              animalsPayload[id] = { yieldQty, sellPp, feedCostBronze };
            }

            savingAdmin = true;
            saveBtn.disabled = true;
            try {
              const ok = await updateMarketConfigAdmin(payload, animalsPayload);
              if (ok) {
                adminDraft = buildAdminDraft();
                adminAnimalDraft = buildAnimalAdminDraft();
                api.repaint();
              }
            } finally {
              savingAdmin = false;
              if (saveBtn.isConnected) saveBtn.disabled = false;
            }
          };
        }
      }

      body.onclick = async (e) => {
        const buyCatBtn = e.target.closest("[data-buy-cat]");
        if (buyCatBtn) {
          buyCategory = buyCatBtn.dataset.buyCat === "backpacks" ? "backpacks" : "seeds";
          tab = "buy";
          api.repaint();
          return;
        }
        const tabBtn = e.target.closest("[data-tab]");
        if (tabBtn) {
          tab = tabBtn.dataset.tab;
          if (tab === "admin") {
            adminDraft = buildAdminDraft();
            adminAnimalDraft = buildAnimalAdminDraft();
          }
          api.repaint();
          return;
        }
        const b = e.target.closest("[data-buy]");
        if (b && !b.disabled) {
          b.disabled = true;
          try { await buySeeds(b.dataset.buy, +b.dataset.packs); } finally { b.disabled = false; }
          return;
        }
        const s = e.target.closest("[data-sell]");
        if (s && !s.disabled) {
          s.disabled = true;
          try { await sellCrops(s.dataset.sell, s.dataset.n === "all" ? Infinity : +s.dataset.n); } finally { s.disabled = false; }
          return;
        }
        const sr = e.target.closest("[data-sell-res]");
        if (sr && !sr.disabled) {
          sr.disabled = true;
          try { await sellResource(sr.dataset.sellRes, sr.dataset.n === "all" ? Infinity : +sr.dataset.n); } finally { sr.disabled = false; }
          return;
        }
        const bpBuy = e.target.closest("[data-buy-bp]");
        if (bpBuy && !bpBuy.disabled) {
          bpBuy.disabled = true;
          try { await buyBackpack(bpBuy.dataset.buyBp); } finally { if (bpBuy.isConnected) bpBuy.disabled = false; }
          return;
        }
        const bpEq = e.target.closest("[data-eq-bp]");
        if (bpEq && !bpEq.disabled) {
          bpEq.disabled = true;
          try { await equipTool(bpEq.dataset.eqBp); } finally { if (bpEq.isConnected) bpEq.disabled = false; }
          return;
        }
        const stModeBtn = e.target.closest("[data-st-mode]");
        if (stModeBtn) {
          const nextMode = stModeBtn.dataset.stMode === "withdraw" ? "withdraw" : "deposit";
          if (nextMode !== storageMode) {
            storageMode = nextMode;
            storageScrollTop = 0;
            api.repaint();
          }
          return;
        }
        const stIn = e.target.closest("[data-st-in]");
        if (stIn && !stIn.disabled) {
          stIn.disabled = true;
          const id = stIn.dataset.stIn;
          const q = stIn.dataset.qty === "all" ? inv(id) : Number(stIn.dataset.qty || 1);
          try { await depositMarketStorageItem(id, q); } finally { if (stIn.isConnected) stIn.disabled = false; }
          return;
        }
        const stOut = e.target.closest("[data-st-out]");
        if (stOut && !stOut.disabled) {
          stOut.disabled = true;
          const id = stOut.dataset.stOut;
          const q = stOut.dataset.qty === "all" ? storedInv(id) : Number(stOut.dataset.qty || 1);
          try { await withdrawMarketStorageItem(id, q); } finally { if (stOut.isConnected) stOut.disabled = false; }
        }
      };
    }
  });
}
