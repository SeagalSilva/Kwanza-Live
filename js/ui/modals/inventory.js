import { S, inv, selectSeed, equippedTool } from "../../state.js";
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { CROP_IDS } from "../../data/crops.js";
import { ORE_IDS, WOOD_IDS, ANIMAL_PRODUCT_IDS, FISH_IDS } from "../../data/resources.js";
import { listOwnedToolVariants, listOwnedPartVariants } from "../../data/tools.js";
import { RARITIES, TOOL_CLASSES } from "../../data/skills.js";
import { seedId, cropItemId, itemIcon, itemName } from "../../data/items.js";
import { svgUiIcon } from "../../data/icons.js";
import { equipTool, unequipTool, fetchToolDurabilityMap, repairToolAction } from "../../systems/blacksmith.js";
import { openModal } from "../modal.js";

export function openInventory() {
  openModal({
    icon: () => svgUiIcon("inv"),
    title: () => t("inv.title"),
    events: ["save", "lang", "selected"],
    async render(body, api) {
      const invMap = S.save?.inv || {};
      const durabilityMap = await fetchToolDurabilityMap().catch(() => ({}));
      if (!body.isConnected) return;

      const row = (id, isSeed) => {
        const n = inv(id);
        if (n < 1) return "";
        const crop = id.split("_")[1];
        const sel = isSeed && S.selectedSeed === crop;
        return `<div class="row">
          <span class="ico-lg">${itemIcon(id)}</span>
          <div class="grow"><b>${esc(itemName(id))}</b></div>
          <span class="qty">×${fmtNum(n)}</span>
          ${isSeed ? `<button class="btn small ${sel ? "gold" : ""}" data-sel="${crop}" type="button">${sel ? "✔" : esc(t("inv.use"))}</button>` : ""}
        </div>`;
      };

      const ownedTools = listOwnedToolVariants(invMap);
      const toolsHtml = ownedTools.map(({ itemId, qty, spec }) => {
        const isEq = equippedTool(spec.category) === itemId;
        const rar = RARITIES[spec.rarity] || RARITIES.common;
        const cls = TOOL_CLASSES[spec.itemClass] || TOOL_CLASSES.C;
        const dur = durabilityMap[itemId] || { current: 100, max: 100, broken: false };
        const pct = Math.max(0, Math.min(100, Math.round((dur.current / (dur.max || 100)) * 100)));
        const barColor = dur.broken ? "#ef4444" : pct < 30 ? "#f59e0b" : "#22c55e";

        return `<div class="row" style="flex-wrap: wrap; gap: 6px;">
          <span class="ico-lg">${itemIcon(itemId)}</span>
          <div class="grow" style="min-width: 160px;">
            <div>
              <b style="color:${rar.color};">${esc(t(spec.i18nKey))}</b>
              <span class="inv-tag" style="color:${rar.color}; border-color:${rar.border};">${esc(t(rar.i18nKey))}</span>
              <span class="inv-tag" style="color:${cls.color}; border-color:${cls.color};">${esc(t("smith.classShort", { cls: spec.itemClass }))}</span>
            </div>
            <small>${esc(t("smith.statsLine", { power: spec.power, save: spec.energySave, bonus: spec.lootBonusPct }))}</small>
            <div style="margin-top: 4px; display: flex; align-items: center; gap: 6px;">
              <div style="flex: 1; height: 6px; background: rgba(255,255,255,0.15); border-radius: 999px; overflow: hidden;">
                <div style="width: ${pct}%; height: 100%; background: ${barColor};"></div>
              </div>
              <span style="font-size: 11px; color: ${dur.broken ? "#ef4444" : "var(--mut)"}; font-weight: 700;">
                ${dur.broken ? "QUEBRADA ❌" : `${dur.current}/${dur.max}`}
              </span>
            </div>
          </div>
          <span class="qty">×${fmtNum(qty)}</span>
          <div style="display: flex; gap: 6px; align-items: center;">
            <button class="btn small alt" data-repair="${esc(itemId)}" type="button" title="Reparar ferramenta">🛠️</button>
            ${isEq
              ? `<button class="btn small gold" data-uneq="${spec.category}" type="button">★ ${esc(t("inv.equipped"))}</button>`
              : `<button class="btn small" data-eq="${esc(itemId)}" type="button">${esc(t("inv.equip"))}</button>`}
          </div>
        </div>`;
      }).join("");

      const ownedParts = listOwnedPartVariants(invMap);
      const parts = ownedParts.map(({ itemId, qty, spec }) => {
        const rar = RARITIES[spec.rarity] || RARITIES.common;
        return `<div class="row">
          <span class="ico-lg">${itemIcon(itemId)}</span>
          <div class="grow">
            <b style="color:${rar.color};">${esc(t(spec.i18nKey))}</b>
            <span class="inv-tag" style="color:${rar.color}; border-color:${rar.border};">${esc(t(rar.i18nKey))}</span>
          </div>
          <span class="qty">×${fmtNum(qty)}</span>
        </div>`;
      }).join("");

      const seeds = CROP_IDS.map((c) => row(seedId(c), true)).join("");
      const crops = CROP_IDS.map((c) => row(cropItemId(c), false)).join("");
      const animalProducts = ANIMAL_PRODUCT_IDS.map((id) => row(id, false)).join("");
      const ores = ORE_IDS.map((id) => row(id, false)).join("");
      const woods = WOOD_IDS.map((id) => row(id, false)).join("");
      const fishes = FISH_IDS.map((id) => row(id, false)).join("");

      body.innerHTML = `
        <h3>${esc(t("inv.tools"))}</h3>${toolsHtml || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.parts"))}</h3>${parts || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.seeds"))}</h3>${seeds || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.crops"))}</h3>${crops || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.animalProducts"))}</h3>${animalProducts || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.ores"))}</h3>${ores || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.woods"))}</h3>${woods || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <h3>${esc(t("inv.fishes"))}</h3>${fishes || `<p class="muted">${esc(t("inv.none"))}</p>`}
        <p class="muted small-note">${esc(t("inv.tip"))}</p>`;
      body.onclick = async (e) => {
        const b = e.target.closest("[data-sel]");
        if (b) { selectSeed(b.dataset.sel); return; }
        const repair = e.target.closest("[data-repair]");
        if (repair) {
          await repairToolAction(repair.dataset.repair);
          api.repaint();
          return;
        }
        const eq = e.target.closest("[data-eq]");
        if (eq) { await equipTool(eq.dataset.eq); return; }
        const uneq = e.target.closest("[data-uneq]");
        if (uneq) { await unequipTool(uneq.dataset.uneq); }
      };
    }
  });
}
