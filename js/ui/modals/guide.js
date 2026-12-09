// Comprehensive Game Guide Modal (100% localized via i18n keys)
import { isTutorialDone } from "../../state.js";
import { emit } from "../../bus.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { openModal } from "../modal.js";
import { openRoomTutorialModal } from "./roomTutorial.js";

export function openGuideModal(initialTab = "farm") {
  const TABS = [
    { id: "farm", labelKey: "guide.tabFarm", icon: "🌾" },
    { id: "restaurant", labelKey: "guide.tabRestaurant", icon: "🍽️" },
    { id: "mines", labelKey: "guide.tabMines", icon: "⛏️" },
    { id: "forest", labelKey: "guide.tabForest", icon: "🌲" },
    { id: "market", labelKey: "guide.tabMarket", icon: "🏪" },
    { id: "pools", labelKey: "guide.tabPools", icon: "🏆" },
    { id: "smith", labelKey: "guide.tabSmith", icon: "⚔️" },
    { id: "weight", labelKey: "guide.tabWeight", icon: "🎒" },
    { id: "wallet", labelKey: "guide.tabWallet", icon: "👛" }
  ];
  let tab = TABS.some((item) => item.id === initialTab) ? initialTab : "farm";

  openModal({
    title: () => t("guide.title"),
    icon: "📖",
    wide: true,
    events: ["lang"],
    render(body, api) {
      const renderContent = () => {
        switch (tab) {
          case "farm":
            return `
              <div class="guide-sect">
                <h4>🌾 ${esc(t("guide.farmHeading"))}</h4>
                <p>${esc(t("guide.farmDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("crop.corn"))}</b>: ${esc(t("guide.cropCorn"))}</li>
                  <li><b>${esc(t("crop.beans"))}</b>: ${esc(t("guide.cropBeans"))}</li>
                  <li><b>${esc(t("crop.peanut"))}</b>: ${esc(t("guide.cropPeanut"))}</li>
                  <li><b>${esc(t("crop.cassava"))}</b>: ${esc(t("guide.cropCassava"))}</li>
                  <li><b>${esc(t("crop.banana"))}</b>: ${esc(t("guide.cropBanana"))}</li>
                  <li><b>${esc(t("crop.pineapple"))}</b>: ${esc(t("guide.cropPineapple"))}</li>
                </ul>
                <p class="guide-tip">💡 ${esc(t("guide.farmTip"))}</p>
              </div>`;
          case "restaurant":
            return `
              <div class="guide-sect">
                <h4>🍽️ ${esc(t("guide.restaurantHeading"))}</h4>
                <p>${esc(t("guide.restaurantDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.restaurantSeatTitle"))}</b>: ${esc(t("guide.restaurantSeatDetail"))}</li>
                  <li><b>${esc(t("guide.restaurantEnergyTitle"))}</b>: ${esc(t("guide.restaurantEnergyDetail"))}</li>
                  <li><b>${esc(t("guide.restaurantKitchenTitle"))}</b>: ${esc(t("guide.restaurantKitchenDetail"))}</li>
                </ul>
                <p class="guide-tip">🏆 <b>${esc(t("guide.poolReceptorReminderTitle"))}</b>: ${esc(t("guide.restaurantPoolTip"))}</p>
              </div>`;
          case "mines":
            return `
              <div class="guide-sect">
                <h4>⛏️ ${esc(t("guide.minesHeading"))}</h4>
                <p>${esc(t("guide.minesDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.energyCost"))}</b>: ${esc(t("guide.minesEnergyDetail"))}</li>
                  <li><b>${esc(t("tool.pickaxe_wood"))} – ${esc(t("tool.pickaxe_diamond"))}</b>: ${esc(t("guide.minesPickaxesDetail"))}</li>
                  <li><b>${esc(t("tool.axe_wood"))} – ${esc(t("tool.axe_diamond"))}</b>: ${esc(t("guide.minesAxesDetail"))}</li>
                  <li><b>${esc(t("guide.minesWhereToSellTitle"))}</b>: ${esc(t("guide.minesWhereToSellDetail"))}</li>
                </ul>
                <p class="guide-tip">🏆 <b>${esc(t("guide.poolReceptorReminderTitle"))}</b>: ${esc(t("guide.minesTip"))}</p>
              </div>`;
          case "forest":
            return `
              <div class="guide-sect">
                <h4>🌲 ${esc(t("guide.forestHeading"))}</h4>
                <p>${esc(t("guide.forestDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.forestAxesTitle"))}</b>: ${esc(t("guide.forestAxesDetail"))}</li>
                  <li><b>${esc(t("guide.forestWoodTypesTitle"))}</b>: ${esc(t("guide.forestWoodTypesDetail"))}</li>
                  <li><b>${esc(t("guide.forestSellTitle"))}</b>: ${esc(t("guide.forestSellDetail"))}</li>
                </ul>
                <p class="guide-tip">🏆 <b>${esc(t("guide.poolReceptorReminderTitle"))}</b>: ${esc(t("guide.forestPoolTip"))}</p>
              </div>`;
          case "market":
            return `
              <div class="guide-sect">
                <h4>🏪 ${esc(t("guide.marketHeading"))}</h4>
                <p>${esc(t("guide.marketDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.marketBuy"))}</b>: ${esc(t("guide.marketBuyDetail"))}</li>
                  <li><b>${esc(t("guide.marketSell"))}</b>: ${esc(t("guide.marketSellDetail"))}</li>
                  <li><b>${esc(t("guide.marketStorage"))}</b>: ${esc(t("guide.marketStorageDetail"))}</li>
                </ul>
                <p class="guide-tip">💡 ${esc(t("guide.marketTip"))}</p>
              </div>`;
          case "pools":
            return `
              <div class="guide-sect">
                <h4>🏆 ${esc(t("guide.poolsHeading"))}</h4>
                <p>${esc(t("guide.poolsDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.poolReceptorTitle"))}</b>: ${esc(t("guide.poolReceptorDetail"))}</li>
                  <li><b>${esc(t("guide.poolShift"))}</b>: ${esc(t("guide.poolShiftDetail"))}</li>
                  <li><b>${esc(t("guide.poolDaily"))}</b>: ${esc(t("guide.poolDailyDetail"))}</li>
                  <li><b>${esc(t("guide.poolBoosts"))}</b>: ${esc(t("guide.poolBoostsDetail"))}</li>
                </ul>
                <p class="guide-tip">🏆 <b>${esc(t("guide.poolReceptorReminderTitle"))}</b>: ${esc(t("guide.poolsTip"))}</p>
              </div>`;
          case "smith":
            return `
              <div class="guide-sect">
                <h4>⚔️ ${esc(t("guide.smithHeading"))}</h4>
                <p>${esc(t("guide.smithDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.smithForge"))}</b>: ${esc(t("guide.smithForgeDetail"))}</li>
                  <li><b>${esc(t("guide.smithSkills"))}</b>: ${esc(t("guide.smithSkillsDetail"))}</li>
                </ul>
                <p class="guide-tip">💡 ${esc(t("guide.smithTip"))}</p>
              </div>`;
          case "weight":
            return `
              <div class="guide-sect">
                <h4>🎒 ${esc(t("guide.weightHeading"))}</h4>
                <p>${esc(t("guide.weightDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.weightBase"))}</b>: ${esc(t("guide.weightBaseDetail"))}</li>
                  <li><b>${esc(t("guide.weightBackpacks"))}</b>: ${esc(t("guide.weightBackpacksDetail"))}</li>
                  <li><b>${esc(t("guide.weightPenalty"))}</b>: ${esc(t("guide.weightPenaltyDetail"))}</li>
                </ul>
                <p class="guide-tip">💡 ${esc(t("guide.weightTip"))}</p>
              </div>`;
          case "wallet":
            return `
              <div class="guide-sect">
                <h4>👛 ${esc(t("guide.walletHeading"))}</h4>
                <p>${esc(t("guide.walletDesc1"))}</p>
                <ul>
                  <li><b>${esc(t("guide.walletConvertTitle"))}</b>: ${esc(t("guide.walletConvertDetail"))}</li>
                  <li><b>${esc(t("guide.walletWithdrawTitle"))}</b>: ${esc(t("guide.walletWithdrawDetail"))}</li>
                </ul>
                <p class="guide-tip">💡 ${esc(t("guide.walletTip"))}</p>
              </div>`;
          default:
            return "";
        }
      };

      const hasRoomTut = ["restaurant", "mines", "forest", "pools"].includes(tab);
      const tutRoomKey = tab === "pools" ? "workstation" : tab;

      const renderFootActions = () => `
        <div class="guide-foot-actions">
          ${hasRoomTut ? `<button class="btn small alt" data-room-tut="${tutRoomKey}" type="button">🎓 ${esc(t("guide.openInteractiveTut"))}</button>` : ""}
          ${isTutorialDone() ? "" : `<button id="guide-start-tut" class="btn small gold" type="button">✨ ${esc(t("guide.replayTutorial"))}</button>`}
        </div>`;

      body.innerHTML = `
        <div class="tabs gm-tabs" style="margin-bottom: 12px;">
          ${TABS.map((tb) => `
            <button class="${tab === tb.id ? "on" : ""}" data-guide-tab="${tb.id}" type="button">
              ${tb.icon} ${esc(t(tb.labelKey))}
            </button>
          `).join("")}
        </div>
        <div class="guide-content-box">
          ${renderContent()}
          ${renderFootActions()}
        </div>`;

      body.onclick = (e) => {
        const tutTrigger = e.target.closest("#guide-start-tut");
        if (tutTrigger) {
          api.close();
          emit("tutorial:start");
          return;
        }
        const roomTutBtn = e.target.closest("[data-room-tut]");
        if (roomTutBtn) {
          const roomToOpen = roomTutBtn.dataset.roomTut;
          api.close();
          openRoomTutorialModal(roomToOpen, { force: true });
          return;
        }
        const btn = e.target.closest("[data-guide-tab]");
        if (btn) {
          tab = btn.dataset.guideTab;
          const box = body.querySelector(".guide-content-box");
          if (box) {
            box.innerHTML = `
              ${renderContent()}
              ${renderFootActions()}`;
          }
          body.querySelectorAll("[data-guide-tab]").forEach((b) => b.classList.toggle("on", b.dataset.guideTab === tab));
        }
      };
    }
  });
}
