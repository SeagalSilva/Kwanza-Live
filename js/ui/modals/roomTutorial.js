// Room & Activity Tutorials (Restaurant, Mines, Forest, and Workstation/Pool Receptor)
// Fully localized via i18n keys with persistent tracking and golden tip for the Pool Receptor.
import { S } from "../../state.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { openModal } from "../modal.js";
import { openGuideModal } from "./guide.js";

const SUPPORTED_ROOMS = [
  "restaurant",
  "mines",
  "forest",
  "workstation",
  "dungeon",
  "blacksmith",
  "gameMarket",
  "market",
  "postOffice",
  "casino",
  "kitchen"
];

function storageKey(roomKey, uid = S.uid) {
  const user = uid || "guest";
  return `kwanza_tut_seen_${roomKey}_${user}`;
}

export function hasSeenRoomTutorial(roomKey, uid = S.uid) {
  if (!roomKey || typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(storageKey(roomKey, uid)) === "1";
  } catch (_) {
    return false;
  }
}

export function markRoomTutorialSeen(roomKey, uid = S.uid) {
  if (!roomKey || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey(roomKey, uid), "1");
  } catch (_) {}
}

export function resetRoomTutorials(uid = S.uid) {
  if (typeof localStorage === "undefined") return;
  try {
    for (const r of SUPPORTED_ROOMS) {
      localStorage.removeItem(storageKey(r, uid));
    }
  } catch (_) {}
}

export function checkAndTriggerRoomTutorial(roomKey) {
  if (!SUPPORTED_ROOMS.includes(roomKey)) return false;
  if (S._tutorialActive) return false;
  if (hasSeenRoomTutorial(roomKey)) return false;

  // Trigger slightly delayed so the room finishes its entry transition
  setTimeout(() => {
    if (S.room !== roomKey && !(roomKey === "market" && S.room === "marketRoom")) return;
    openRoomTutorialModal(roomKey, { autoTriggered: true });
  }, 450);
  return true;
}

export function openRoomTutorialModal(roomKey = "restaurant", { force = false, autoTriggered = false } = {}) {
  const room = SUPPORTED_ROOMS.includes(roomKey) ? roomKey : "restaurant";
  markRoomTutorialSeen(room);

  const ROOM_CONFIG = {
    restaurant: {
      icon: "🍽️",
      titleKey: "tut.room.restaurantTitle",
      subKey: "tut.room.restaurantSub",
      guideTab: "restaurant",
      steps: [
        { icon: "🪑", titleKey: "tut.room.restStep1Title", descKey: "tut.room.restStep1Desc" },
        { icon: "⚡", titleKey: "tut.room.restStep2Title", descKey: "tut.room.restStep2Desc" },
        { icon: "🍳", titleKey: "tut.room.restStep3Title", descKey: "tut.room.restStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.restGoldenTitle",
      goldenTipDescKey: "tut.room.restGoldenDesc"
    },
    mines: {
      icon: "⛏️",
      titleKey: "tut.room.minesTitle",
      subKey: "tut.room.minesSub",
      guideTab: "mines",
      steps: [
        { icon: "⛏️", titleKey: "tut.room.minesStep1Title", descKey: "tut.room.minesStep1Desc" },
        { icon: "⚡", titleKey: "tut.room.minesStep2Title", descKey: "tut.room.minesStep2Desc" },
        { icon: "🏪", titleKey: "tut.room.minesStep3Title", descKey: "tut.room.minesStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.minesGoldenTitle",
      goldenTipDescKey: "tut.room.minesGoldenDesc"
    },
    forest: {
      icon: "🌲",
      titleKey: "tut.room.forestTitle",
      subKey: "tut.room.forestSub",
      guideTab: "forest",
      steps: [
        { icon: "🪓", titleKey: "tut.room.forestStep1Title", descKey: "tut.room.forestStep1Desc" },
        { icon: "⚡", titleKey: "tut.room.forestStep2Title", descKey: "tut.room.forestStep2Desc" },
        { icon: "🏪", titleKey: "tut.room.forestStep3Title", descKey: "tut.room.forestStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.forestGoldenTitle",
      goldenTipDescKey: "tut.room.forestGoldenDesc"
    },
    workstation: {
      icon: "🏆",
      titleKey: "tut.room.wsTitle",
      subKey: "tut.room.wsSub",
      guideTab: "pools",
      steps: [
        { icon: "📥", titleKey: "tut.room.wsStep1Title", descKey: "tut.room.wsStep1Desc" },
        { icon: "⏱️", titleKey: "tut.room.wsStep2Title", descKey: "tut.room.wsStep2Desc" },
        { icon: "📅", titleKey: "tut.room.wsStep3Title", descKey: "tut.room.wsStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.wsGoldenTitle",
      goldenTipDescKey: "tut.room.wsGoldenDesc"
    },
    dungeon: {
      icon: "⚔️",
      titleKey: "tut.room.dungeonTitle",
      subKey: "tut.room.dungeonSub",
      guideTab: "dungeon",
      steps: [
        { icon: "🛡️", titleKey: "tut.room.dungeonStep1Title", descKey: "tut.room.dungeonStep1Desc" },
        { icon: "⚔️", titleKey: "tut.room.dungeonStep2Title", descKey: "tut.room.dungeonStep2Desc" },
        { icon: "💎", titleKey: "tut.room.dungeonStep3Title", descKey: "tut.room.dungeonStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.dungeonGoldenTitle",
      goldenTipDescKey: "tut.room.dungeonGoldenDesc"
    },
    blacksmith: {
      icon: "🔨",
      titleKey: "tut.room.smithTitle",
      subKey: "tut.room.smithSub",
      guideTab: "blacksmith",
      steps: [
        { icon: "🔥", titleKey: "tut.room.smithStep1Title", descKey: "tut.room.smithStep1Desc" },
        { icon: "⚙️", titleKey: "tut.room.smithStep2Title", descKey: "tut.room.smithStep2Desc" },
        { icon: "✨", titleKey: "tut.room.smithStep3Title", descKey: "tut.room.smithStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.smithGoldenTitle",
      goldenTipDescKey: "tut.room.smithGoldenDesc"
    },
    gameMarket: {
      icon: "🛒",
      titleKey: "tut.room.marketTitle",
      subKey: "tut.room.marketSub",
      guideTab: "market",
      steps: [
        { icon: "🌱", titleKey: "tut.room.marketStep1Title", descKey: "tut.room.marketStep1Desc" },
        { icon: "💰", titleKey: "tut.room.marketStep2Title", descKey: "tut.room.marketStep2Desc" },
        { icon: "📦", titleKey: "tut.room.marketStep3Title", descKey: "tut.room.marketStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.marketGoldenTitle",
      goldenTipDescKey: "tut.room.marketGoldenDesc"
    },
    market: {
      icon: "🏪",
      titleKey: "tut.room.marketTitle",
      subKey: "tut.room.marketSub",
      guideTab: "market",
      steps: [
        { icon: "🌱", titleKey: "tut.room.marketStep1Title", descKey: "tut.room.marketStep1Desc" },
        { icon: "💰", titleKey: "tut.room.marketStep2Title", descKey: "tut.room.marketStep2Desc" },
        { icon: "📦", titleKey: "tut.room.marketStep3Title", descKey: "tut.room.marketStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.marketGoldenTitle",
      goldenTipDescKey: "tut.room.marketGoldenDesc"
    },
    postOffice: {
      icon: "📦",
      titleKey: "tut.room.postTitle",
      subKey: "tut.room.postSub",
      guideTab: "postOffice",
      steps: [
        { icon: "✉️", titleKey: "tut.room.postStep1Title", descKey: "tut.room.postStep1Desc" },
        { icon: "📤", titleKey: "tut.room.postStep2Title", descKey: "tut.room.postStep2Desc" },
        { icon: "🔒", titleKey: "tut.room.postStep3Title", descKey: "tut.room.postStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.postGoldenTitle",
      goldenTipDescKey: "tut.room.postGoldenDesc"
    },
    casino: {
      icon: "🎰",
      titleKey: "tut.room.casinoTitle",
      subKey: "tut.room.casinoSub",
      guideTab: "casino",
      steps: [
        { icon: "🪙", titleKey: "tut.room.casinoStep1Title", descKey: "tut.room.casinoStep1Desc" },
        { icon: "🎯", titleKey: "tut.room.casinoStep2Title", descKey: "tut.room.casinoStep2Desc" },
        { icon: "🎲", titleKey: "tut.room.casinoStep3Title", descKey: "tut.room.casinoStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.casinoGoldenTitle",
      goldenTipDescKey: "tut.room.casinoGoldenDesc"
    },
    kitchen: {
      icon: "🍳",
      titleKey: "tut.room.kitchenTitle",
      subKey: "tut.room.kitchenSub",
      guideTab: "restaurant",
      steps: [
        { icon: "🔥", titleKey: "tut.room.kitchenStep1Title", descKey: "tut.room.kitchenStep1Desc" },
        { icon: "👨‍🍳", titleKey: "tut.room.kitchenStep2Title", descKey: "tut.room.kitchenStep2Desc" },
        { icon: "🍲", titleKey: "tut.room.kitchenStep3Title", descKey: "tut.room.kitchenStep3Desc" }
      ],
      goldenTipTitleKey: "tut.room.kitchenGoldenTitle",
      goldenTipDescKey: "tut.room.kitchenGoldenDesc"
    }
  };

  const cfg = ROOM_CONFIG[room];

  openModal({
    title: () => t(cfg.titleKey),
    icon: cfg.icon,
    wide: true,
    events: ["lang"],
    render(body, api) {
      const stepsHtml = cfg.steps.map((st, i) => `
        <div class="room-tut-card">
          <div class="room-tut-card-head">
            <span class="room-tut-ico">${st.icon}</span>
            <span class="room-tut-num">${i + 1}</span>
            <strong>${esc(t(st.titleKey))}</strong>
          </div>
          <p class="room-tut-desc">${esc(t(st.descKey))}</p>
        </div>
      `).join("");

      const goldenTipHtml = `
        <div class="room-tut-card golden-tip">
          <div class="room-tut-card-head">
            <span class="room-tut-ico">🏆</span>
            <span class="room-tut-badge">${esc(t("tut.room.goldenBadge"))}</span>
            <strong style="color: var(--gold);">${esc(t(cfg.goldenTipTitleKey))}</strong>
          </div>
          <p class="room-tut-desc golden-txt">${esc(t(cfg.goldenTipDescKey))}</p>
        </div>
      `;

      body.innerHTML = `
        <div class="room-tut-wrap">
          <div class="room-tut-intro">
            <p class="room-tut-sub">${esc(t(cfg.subKey))}</p>
          </div>
          <div class="room-tut-grid">
            ${stepsHtml}
            ${goldenTipHtml}
          </div>
          <div class="room-tut-foot">
            <label class="room-tut-remember">
              <input type="checkbox" id="room-tut-dont-show" ${hasSeenRoomTutorial(room) ? "checked" : ""}>
              <span>${esc(t("tut.room.dontShowAgain"))}</span>
            </label>
            <div class="room-tut-btns">
              <button id="room-tut-guide-btn" class="btn alt small" type="button">
                📖 ${esc(t("tut.room.openGuide"))}
              </button>
              <button id="room-tut-close-btn" class="btn gold" type="button">
                ✨ ${esc(t("tut.room.gotIt"))}
              </button>
            </div>
          </div>
        </div>
      `;

      const closeBtn = body.querySelector("#room-tut-close-btn");
      if (closeBtn) {
        closeBtn.onclick = () => {
          const chk = body.querySelector("#room-tut-dont-show");
          if (chk && !chk.checked) {
            try { localStorage.removeItem(storageKey(room)); } catch (_) {}
          } else {
            markRoomTutorialSeen(room);
          }
          api.close();
        };
      }

      const guideBtn = body.querySelector("#room-tut-guide-btn");
      if (guideBtn) {
        guideBtn.onclick = () => {
          api.close();
          openGuideModal(cfg.guideTab);
        };
      }
    }
  });
}
