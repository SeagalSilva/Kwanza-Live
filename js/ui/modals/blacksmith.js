// Blacksmith Workshop ("Ferreiro") modal: Forge tools with ores & wood, Buy with bronze, or Equip owned tools.
import { S, inv, bal, equippedTool } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { TOOLS, TOOL_IDS, canCraftTool } from "../../data/tools.js";
import { itemIcon, itemName } from "../../data/items.js";
import { money } from "../../data/currencies.js";
import { craftTool, buyTool, equipTool, unequipTool } from "../../systems/blacksmith.js";
import { openModal } from "../modal.js";

export function openBlacksmithModal() {
  let tab = "forge";

  openModal({
    title: () => `⚒️ ${t("place.blacksmith")}`,
    events: ["save", "lang"],
    render(body, api) {
      const curPick = equippedTool("pickaxe");
      const curAxe = equippedTool("axe");
      const bronzeBal = bal("bronze");
      const invMap = S.save?.inv || {};

      const statText = (spec) =>
        esc(t("smith.statsLine", {
          power: spec.power,
          save: spec.energySave,
          bonus: spec.lootBonusPct
        }));

      const renderEquippedSummary = () => `
        <div class="balance" style="gap: 10px; flex-wrap: wrap; justify-content: space-between;">
          <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
            <span>${esc(t("gm.balance"))}</span>
            ${money(bronzeBal, "bronze")}
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; font-size:12px;">
            <span class="qty">⛏️ ${curPick ? `${itemIcon(curPick)} ${esc(t(TOOLS[curPick].i18nKey))}` : esc(t("smith.noTool"))}</span>
            <span class="qty">🪓 ${curAxe ? `${itemIcon(curAxe)} ${esc(t(TOOLS[curAxe].i18nKey))}` : esc(t("smith.noTool"))}</span>
          </div>
        </div>`;

      const renderForgeCard = (id) => {
        const spec = TOOLS[id];
        const owned = inv(id);
        const can = canCraftTool(id, invMap, bronzeBal);
        const isEq = curPick === id || curAxe === id;

        const ingBadges = Object.entries(spec.recipe).map(([resId, req]) => {
          const have = inv(resId);
          const okColor = have >= req ? "var(--ok)" : "var(--bad)";
          return `<span style="display:inline-flex; align-items:center; gap:3px; font-size:11.5px; padding:2px 6px; border-radius:6px; background:rgba(0,0,0,0.22); border:1px solid ${okColor}; color:${okColor};">
            ${itemIcon(resId)} ${esc(itemName(resId))}: ${fmtNum(have)}/${req}
          </span>`;
        }).join(" ");

        const feeOk = bronzeBal >= spec.craftFeeBronze;
        const feeColor = feeOk ? "var(--gold)" : "var(--bad)";

        return `
          <div class="row" style="align-items:flex-start;">
            <span class="ico-lg">${itemIcon(id)}</span>
            <div class="grow" style="display:grid; gap:4px;">
              <div>
                <b>${esc(t(spec.i18nKey))}</b>
                ${owned > 0 ? `<span class="qty">×${fmtNum(owned)}</span>` : ""}
                ${isEq ? `<span class="qty" style="color:var(--gold);">★ ${esc(t("smith.equippedBadge"))}</span>` : ""}
              </div>
              <small style="color:var(--ok);">${statText(spec)}</small>
              <div style="display:flex; flex-wrap:wrap; gap:4px; margin-top:2px;">
                ${ingBadges}
                <span style="display:inline-flex; align-items:center; gap:3px; font-size:11.5px; padding:2px 6px; border-radius:6px; background:rgba(0,0,0,0.22); border:1px solid ${feeColor}; color:${feeColor};">
                  🥉 ${fmtNum(spec.craftFeeBronze)}
                </span>
              </div>
            </div>
            <div class="btns col">
              <button class="btn small gold" data-forge="${id}" type="button" ${can ? "" : "disabled"}>🔥 ${esc(t("smith.btnForge"))}</button>
            </div>
          </div>`;
      };

      const renderBuyCard = (id) => {
        const spec = TOOLS[id];
        const owned = inv(id);
        const can = bronzeBal >= spec.buyBronze;
        const isEq = curPick === id || curAxe === id;

        return `
          <div class="row">
            <span class="ico-lg">${itemIcon(id)}</span>
            <div class="grow">
              <b>${esc(t(spec.i18nKey))}</b>
              ${owned > 0 ? `<span class="qty">×${fmtNum(owned)}</span>` : ""}
              ${isEq ? `<span class="qty" style="color:var(--gold);">★ ${esc(t("smith.equippedBadge"))}</span>` : ""}
              <small>${statText(spec)}</small>
            </div>
            <div class="btns">
              <button class="btn small" data-buy-tool="${id}" type="button" ${can ? "" : "disabled"}>${money(spec.buyBronze, "bronze")} · ${esc(t("smith.btnBuy"))}</button>
            </div>
          </div>`;
      };

      const renderOwnedTab = () => {
        const ownedTools = TOOL_IDS.filter((id) => inv(id) > 0);
        if (!ownedTools.length) {
          return `<p class="muted">${esc(t("smith.noToolsOwned"))}</p>`;
        }
        return ownedTools.map((id) => {
          const spec = TOOLS[id];
          const n = inv(id);
          const isEq = curPick === id || curAxe === id;
          return `
            <div class="row">
              <span class="ico-lg">${itemIcon(id)}</span>
              <div class="grow">
                <b>${esc(t(spec.i18nKey))}</b> <span class="qty">×${fmtNum(n)}</span>
                <small>${statText(spec)}</small>
              </div>
              <div class="btns">
                ${isEq
                  ? `<button class="btn small alt" data-unequip="${spec.category}" type="button">${esc(t("smith.btnUnequip"))}</button>`
                  : `<button class="btn small gold" data-equip="${id}" type="button">${esc(t("smith.btnEquip"))}</button>`}
              </div>
            </div>`;
        }).join("");
      };

      let content = "";
      if (tab === "forge") {
        content = TOOL_IDS.map(renderForgeCard).join("");
      } else if (tab === "buy") {
        content = TOOL_IDS.map(renderBuyCard).join("");
      } else {
        content = renderOwnedTab();
      }

      body.innerHTML = `
        <p class="muted" style="font-size:12.5px; line-height:1.4; padding:0 2px 8px;">${esc(t("smith.subtitle"))}</p>
        ${renderEquippedSummary()}
        <div class="tabs">
          <button class="${tab === "forge" ? "on" : ""}" data-tab="forge" type="button">🔥 ${esc(t("smith.tabForge"))}</button>
          <button class="${tab === "buy" ? "on" : ""}" data-tab="buy" type="button">🪙 ${esc(t("smith.tabBuy"))}</button>
          <button class="${tab === "tools" ? "on" : ""}" data-tab="tools" type="button">⚒️ ${esc(t("smith.tabEquip"))}</button>
        </div>
        ${content}`;

      body.onclick = async (e) => {
        const tabBtn = e.target.closest("[data-tab]");
        if (tabBtn) {
          tab = tabBtn.dataset.tab;
          api.repaint();
          return;
        }
        const forgeBtn = e.target.closest("[data-forge]");
        if (forgeBtn && !forgeBtn.disabled) {
          forgeBtn.disabled = true;
          try { await craftTool(forgeBtn.dataset.forge); } finally { if (forgeBtn.isConnected) forgeBtn.disabled = false; }
          return;
        }
        const buyBtn = e.target.closest("[data-buy-tool]");
        if (buyBtn && !buyBtn.disabled) {
          buyBtn.disabled = true;
          try { await buyTool(buyBtn.dataset.buyTool); } finally { if (buyBtn.isConnected) buyBtn.disabled = false; }
          return;
        }
        const equipBtn = e.target.closest("[data-equip]");
        if (equipBtn && !equipBtn.disabled) {
          equipBtn.disabled = true;
          try { await equipTool(equipBtn.dataset.equip); } finally { if (equipBtn.isConnected) equipBtn.disabled = false; }
          return;
        }
        const uneqBtn = e.target.closest("[data-unequip]");
        if (uneqBtn && !uneqBtn.disabled) {
          uneqBtn.disabled = true;
          try { await unequipTool(uneqBtn.dataset.unequip); } finally { if (uneqBtn.isConnected) uneqBtn.disabled = false; }
        }
      };
    }
  });
}
