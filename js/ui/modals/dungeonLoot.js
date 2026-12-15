// Interactive Dungeon Chest & Secret Loot Reward Inspection Modal
import { t, fmtNum } from "../../i18n.js";
import { esc } from "../../utils.js";
import { svgUiIcon } from "../../data/icons.js";
import { itemIcon, itemName, parseItem } from "../../data/items.js";
import { RARITIES } from "../../data/skills.js";
import { openModal } from "../modal.js";

export function openDungeonLootModal(loot, { isSecret = false, isBoss = false, titleKey = "dun.lootModalTitle", subtitle = "" } = {}) {
  const safeLoot = loot || {};
  const pp = Number(safeLoot.pp) || 0;
  const silver = Number(safeLoot.silver) || 0;
  const seeds = safeLoot.seeds || {};
  const items = safeLoot.items || {};

  openModal({
    icon: () => svgUiIcon("rewards"),
    title: () => t(titleKey),
    wide: true,
    render(body) {
      const seedsEntries = Object.entries(seeds).filter(([_, q]) => Number(q) > 0);
      const itemsEntries = Object.entries(items).filter(([_, q]) => Number(q) > 0);

      const itemsHtml = [
        pp > 0 ? `
          <div class="dun-loot-card pp">
            <div class="dun-loot-ico">🌾</div>
            <div class="dun-loot-info">
              <strong>${fmtNum(pp)} PP</strong>
              <small>${esc(t("dun.poolPointsWord"))}</small>
            </div>
          </div>` : "",
        silver > 0 ? `
          <div class="dun-loot-card silver">
            <div class="dun-loot-ico">🪙</div>
            <div class="dun-loot-info">
              <strong>+${fmtNum(silver)} ${esc(t("dun.silverWord"))}</strong>
              <small>${esc(t("dun.silverVaultDesc"))}</small>
            </div>
          </div>` : "",
        ...seedsEntries.map(([sid, qty]) => `
          <div class="dun-loot-card seed">
            <div class="dun-loot-ico">${itemIcon(sid)}</div>
            <div class="dun-loot-info">
              <strong>+${fmtNum(qty)}× ${esc(itemName(sid))}</strong>
              <small>${esc(t("dun.seedWord"))}</small>
            </div>
          </div>`),
        ...itemsEntries.map(([iid, qty]) => {
          const parsed = parseItem(iid);
          const raritySpec = parsed?.rarity ? RARITIES[parsed.rarity] : null;
          const rColor = raritySpec ? raritySpec.color : "#f5c518";
          return `
            <div class="dun-loot-card item" style="--item-col:${rColor};">
              <div class="dun-loot-ico">${itemIcon(iid)}</div>
              <div class="dun-loot-info">
                <strong>+${fmtNum(qty)}× ${esc(itemName(iid))}</strong>
                <small>${raritySpec ? esc(t(raritySpec.i18nKey)) : esc(t("dun.itemFound"))}</small>
              </div>
            </div>`;
        })
      ].join("");

      body.innerHTML = `
        <div class="dun-loot-wrap">
          <div class="dun-loot-banner ${isBoss ? "boss" : (isSecret ? "secret" : "")}">
            <span class="dun-loot-banner-ico">${isBoss ? "👑" : (isSecret ? "🧱" : "🎁")}</span>
            <div>
              <h3>${esc(subtitle || t("dun.lootCongrats"))}</h3>
              <p>${esc(t("dun.lootStoredBag"))}</p>
            </div>
          </div>
          <div class="dun-loot-grid">
            ${itemsHtml || `<p class="muted center">${esc(t("dun.emptyLoot"))}</p>`}
          </div>
          <div class="row-btns" style="margin-top:14px;">
            <button class="btn gold big" type="button" data-modal-close>${esc(t("dun.claimAndContinue"))}</button>
          </div>
        </div>`;
    }
  });
}
