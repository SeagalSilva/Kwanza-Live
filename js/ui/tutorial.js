// Real-time interactive tutorial engine:
// - Auto-starts once per player until finalized (persisted to Firebase + per-UID localStorage)
// - Starts by teaching how to buy seeds, then planting, harvesting, selling for PP, and joining the Shift Pool
// - Suppresses all ads while active via S._tutorialActive and emits "tutorial:activeChanged"
// - Highlights ONLY the exact DOM element / interact focus required by the current step
import { TILE } from "../config.js";
import { S, inv, bal, now, isTutorialDone } from "../state.js";
import { on, emit } from "../bus.js";
import { t, fmtNum } from "../i18n.js";
import { esc } from "../utils.js";
import { CROPS, CROP_IDS, evaluateCropState } from "../data/crops.js";
import { seedId, cropItemId } from "../data/items.js";
import { PUBLIC_FARM, BUILDINGS, farmIndex } from "../world/map.js";
import { openGuideModal } from "./modals/guide.js";

let trackedPlayer = null;
export function setTutorialPlayer(player) {
  trackedPlayer = player || null;
}
function currentPlayer() {
  return trackedPlayer || { x: PUBLIC_FARM.x0 - 2, y: PUBLIC_FARM.y0 };
}

export const TUTORIAL_STEP_IDS = [
  "buy_seeds",
  "plant",
  "harvest",
  "sell_pp",
  "join_pool",
  "complete"
];

const TOTAL_STEPS = TUTORIAL_STEP_IDS.length;

const ROOM_EXIT_COORDS = {
  casino: { x: 11, y: 13.8 },
  mines: { x: 11, y: 14.5 },
  dungeon: { x: 10, y: 12.8 },
  workstation: { x: 10, y: 13.0 },
  forest: { x: 1.5, y: 8.0 },
  blacksmith: { x: 9, y: 11.8 },
  marketRoom: { x: 11, y: 14.8 },
  gameMarket: { x: 11, y: 14.9 },
  postOffice: { x: 9, y: 11.8 }
};

let active = false;
let currentStep = 0;
let minimized = false;
let coachEl = null;
let spotlightEl = null;
let liveTimer = null;
let listenersBound = false;
let scrollWatcherBound = false;

function doneStorageKey(uid) {
  return uid ? `kwanza_tut_done_${uid}` : "";
}

function stepStorageKey(uid) {
  return uid ? `kwanza_tut_step_${uid}` : "";
}

function clampStep(step) {
  const n = Number(step);
  return Number.isFinite(n) ? Math.max(0, Math.min(TOTAL_STEPS - 1, Math.floor(n))) : 0;
}

function readLocalStep(uid) {
  if (!uid || typeof localStorage === "undefined") return 0;
  try {
    return clampStep(localStorage.getItem(stepStorageKey(uid)));
  } catch (_) {
    return 0;
  }
}

function writeLocalTutorial(uid, { completed, step }) {
  if (!uid || typeof localStorage === "undefined") return;
  try {
    if (completed) {
      localStorage.setItem(doneStorageKey(uid), "1");
    } else {
      localStorage.removeItem(doneStorageKey(uid));
    }
    localStorage.setItem(stepStorageKey(uid), String(clampStep(step)));
  } catch (_) {}
}

function isTutorialCompleted() {
  return isTutorialDone(S.uid);
}

function persistTutorialState({ completed, step }) {
  const safeStep = clampStep(step);
  const isDone = Boolean(completed);
  const updatedAt = Date.now();
  if (!S.save) S.save = {};
  S.save.tutorial = { completed: isDone, step: safeStep, updatedAt };
  writeLocalTutorial(S.uid, { completed: isDone, step: safeStep });
  if (S.uid) {
    emit("tutorial:persist", {
      uid: S.uid,
      payload: {
        completed: isDone,
        step: safeStep,
        updatedAt
      }
    });
  }
}

function findPlayerCrops() {
  const list = [];
  if (!S.uid) return list;
  const tNow = now();
  for (const [key, tile] of Object.entries(S.farm || {})) {
    if (!tile || tile.by !== S.uid) continue;
    const [txStr, tyStr] = key.split("_");
    const tx = Number(txStr), ty = Number(tyStr);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    list.push({ scope: "public", key, tx, ty, tile, st: evaluateCropState(tile, tNow) });
  }
  for (const [landId, tiles] of Object.entries(S.landTiles || {})) {
    if (!tiles || typeof tiles !== "object") continue;
    for (const [key, tile] of Object.entries(tiles)) {
      if (!tile || tile.by !== S.uid) continue;
      const [txStr, tyStr] = key.split("_");
      const tx = Number(txStr), ty = Number(tyStr);
      if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
      list.push({ scope: landId, key, tx, ty, tile, st: evaluateCropState(tile, tNow) });
    }
  }
  return list;
}

function findNearestEmptyPublicSoil(px, py) {
  let best = null;
  let bestDist = Infinity;
  for (const [key, info] of farmIndex.entries()) {
    if (info.scope !== "public") continue;
    if (S.farm?.[key]) continue;
    const [txStr, tyStr] = key.split("_");
    const tx = Number(txStr), ty = Number(tyStr);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) continue;
    const cx = tx + 0.5, cy = ty + 0.5;
    const d = Math.hypot(px - cx, py - cy);
    if (d < bestDist) {
      bestDist = d;
      best = { x: cx, y: cy };
    }
  }
  return best || {
    x: PUBLIC_FARM.x0 + PUBLIC_FARM.w / 2,
    y: PUBLIC_FARM.y0 + PUBLIC_FARM.h / 2
  };
}

function countTotalSeeds() {
  let sum = 0;
  for (const id of CROP_IDS) sum += inv(seedId(id));
  return sum;
}

function countSellableItems() {
  let sum = 0;
  for (const id of CROP_IDS) sum += inv(cropItemId(id));
  return sum;
}

function buildingDoor(id) {
  const b = BUILDINGS.find((item) => item.id === id);
  if (b?.front) return { x: b.front.x, y: b.front.y };
  if (b) return { x: b.x + Math.floor(b.w / 2) + 0.5, y: b.y + b.h + 0.6 };
  return { x: PUBLIC_FARM.x0 + PUBLIC_FARM.w / 2, y: PUBLIC_FARM.y0 + PUBLIC_FARM.h / 2 };
}

function getFocusTileData(focus) {
  if (!focus || focus.kind !== "tile" || !focus.key) return null;
  return focus.scope === "public"
    ? S.farm?.[focus.key] || null
    : S.landTiles?.[focus.scope]?.[focus.key] || null;
}

function getTopModalBackdrop() {
  if (typeof document === "undefined") return null;
  const list = Array.from(document.querySelectorAll(".modal-backdrop:not(.mac-closing)"));
  return list.length ? list[list.length - 1] : null;
}

function getTopModalBody() {
  const top = getTopModalBackdrop();
  return top ? top.querySelector(".modal-body") : null;
}

function visibleInteractBtn() {
  if (typeof document === "undefined") return null;
  const btn = document.querySelector("#btn-interact");
  return btn && !btn.hidden ? btn : null;
}

/** Pure resolver for canvas beacon + compass target based on current step & room. */
export function getTutorialCanvasTarget(player = currentPlayer(), room = S.room || "world") {
  if (!active) return null;
  const stepId = TUTORIAL_STEP_IDS[currentStep] || "complete";
  const px = Number(player?.x) || PUBLIC_FARM.x0;
  const py = Number(player?.y) || PUBLIC_FARM.y0;

  if (stepId === "complete") return null;

  // Step 0: Buy seeds at Game Market Buy Counter
  if (stepId === "buy_seeds") {
    if (room === "world") {
      const door = buildingDoor("gameMarket");
      return { x: door.x, y: door.y, labelKey: "tut.pinMarketDoor", color: "#f5c518" };
    }
    if (room === "gameMarket") {
      return { x: 4.25, y: 10.75, labelKey: "tut.pinBuyCounter", color: "#2ecc71" };
    }
    const ex = ROOM_EXIT_COORDS[room];
    return ex ? { x: ex.x, y: ex.y, labelKey: "tut.pinExit", color: "#f5c518" } : null;
  }

  // Steps 1 & 2: Plant & Harvest on the Public Farm outdoors
  if (stepId === "plant" || stepId === "harvest") {
    if (room !== "world") {
      const ex = ROOM_EXIT_COORDS[room];
      return ex ? { x: ex.x, y: ex.y, labelKey: "tut.pinExit", color: "#f5c518" } : null;
    }
    if (stepId === "plant") {
      const spot = findNearestEmptyPublicSoil(px, py);
      return { x: spot.x, y: spot.y, labelKey: "tut.pinPlant", color: "#59d17a" };
    }
    const myCrops = findPlayerCrops();
    if (myCrops.length > 0) {
      const ready = myCrops.find((c) => c.st.stage === "ripe") || myCrops[0];
      return {
        x: ready.tx + 0.5,
        y: ready.ty + 0.5,
        labelKey: ready.st.stage === "ripe" ? "tut.pinHarvestReady" : "tut.pinHarvestWait",
        color: ready.st.stage === "ripe" ? "#f5c518" : "#59d17a"
      };
    }
    const spot = findNearestEmptyPublicSoil(px, py);
    return { x: spot.x, y: spot.y, labelKey: "tut.pinFarm", color: "#59d17a" };
  }

  // Step 3: Sell crops/resources for PP at Game Market Sell Counter
  if (stepId === "sell_pp") {
    if (room === "world") {
      const door = buildingDoor("gameMarket");
      return { x: door.x, y: door.y, labelKey: "tut.pinMarketDoor", color: "#f5c518" };
    }
    if (room === "gameMarket") {
      return { x: 17.75, y: 10.75, labelKey: "tut.pinSellCounter", color: "#f5c518" };
    }
    const ex = ROOM_EXIT_COORDS[room];
    return ex ? { x: ex.x, y: ex.y, labelKey: "tut.pinExit", color: "#f5c518" } : null;
  }

  // Step 4: Exit Market, enter Workstation, deposit PP with Sr. Mateus
  if (stepId === "join_pool") {
    if (room === "workstation") {
      return { x: 5.5, y: 5.6, labelKey: "tut.pinPoolNpc", color: "#59d17a" };
    }
    if (room === "world") {
      const door = buildingDoor("workstation");
      return { x: door.x, y: door.y, labelKey: "tut.pinWorkstation", color: "#e67e22" };
    }
    const ex = ROOM_EXIT_COORDS[room];
    return ex ? { x: ex.x, y: ex.y, labelKey: "tut.pinExit", color: "#f5c518" } : null;
  }

  return null;
}

function getLiveStatusContext() {
  const stepId = TUTORIAL_STEP_IDS[currentStep] || "complete";
  const room = S.room || "world";
  const modalBody = getTopModalBody();
  const gmTab = modalBody?.dataset?.gmTab || "";
  const wsTab = modalBody?.dataset?.wsTab || "";

  if (stepId === "buy_seeds") {
    if (room !== "gameMarket" && room !== "world") {
      return { text: t("tut.liveExitBuilding"), wait: true };
    }
    if (room !== "gameMarket") {
      return { text: t("tut.liveGoMarket"), wait: true };
    }
    if (!modalBody) {
      return { text: t("tut.liveWalkBuyCounter"), wait: false };
    }
    if (gmTab !== "buy") {
      return { text: t("tut.liveWrongCounterBuy"), wait: true };
    }
    return { text: t("tut.liveClickBuySeed"), wait: false };
  }

  if (stepId === "plant") {
    if (room !== "world") {
      return { text: t("tut.liveExitBuilding"), wait: true };
    }
    const seeds = countTotalSeeds();
    if (seeds <= 0) {
      return { text: t("tut.liveNoSeeds"), wait: true };
    }
    const selectedQty = inv(seedId(S.selectedSeed));
    if (selectedQty < 1) {
      return { text: t("tut.livePickSeedHotbar"), wait: true };
    }
    const selCrop = t(`crop.${S.selectedSeed || "corn"}`);
    return { text: t("tut.livePlantReady", { crop: selCrop, n: fmtNum(seeds) }), wait: false };
  }

  if (stepId === "harvest") {
    if (room !== "world") {
      return { text: t("tut.liveExitBuilding"), wait: true };
    }
    const myCrops = findPlayerCrops();
    if (myCrops.length === 0) {
      return { text: t("tut.livePlantFirst"), wait: true };
    }
    const ready = myCrops.find((c) => c.st.stage === "ripe");
    if (ready) {
      return { text: t("tut.liveHarvestNow", { crop: t(`crop.${ready.tile.crop}`) }), wait: false };
    }
    const growing = myCrops[0];
    const growMs = (CROPS[growing.tile.crop]?.grow || 30) * 1000;
    const remSec = Math.max(1, Math.ceil(((growing.tile.at || now()) + growMs - now()) / 1000));
    return { text: t("tut.liveHarvestWait", { crop: t(`crop.${growing.tile.crop}`), sec: remSec }), wait: true };
  }

  if (stepId === "sell_pp") {
    if (room !== "gameMarket" && room !== "world") {
      return { text: t("tut.liveExitBuilding"), wait: true };
    }
    if (room !== "gameMarket") {
      return { text: t("tut.liveGoMarket"), wait: true };
    }
    if (!modalBody) {
      return { text: t("tut.liveWalkSellCounter"), wait: false };
    }
    if (gmTab !== "sell") {
      return { text: t("tut.liveWrongCounterSell"), wait: true };
    }
    if (countSellableItems() <= 0 && !modalBody.querySelector("[data-sell], [data-sell-res]")) {
      return { text: t("tut.liveNothingToSell"), wait: true };
    }
    return { text: t("tut.liveClickSellPP"), wait: false };
  }

  if (stepId === "join_pool") {
    if (room === "gameMarket") {
      return { text: t("tut.liveExitMarketForPool"), wait: true };
    }
    if (room !== "workstation" && room !== "world") {
      return { text: t("tut.liveExitBuilding"), wait: true };
    }
    if (room !== "workstation") {
      return { text: t("tut.liveGoWorkstation"), wait: true };
    }
    if (!modalBody) {
      return { text: t("tut.liveTalkPoolNpc"), wait: false };
    }
    if (wsTab !== "shift") {
      return { text: t("tut.liveSwitchShiftTab"), wait: true };
    }
    const myPp = bal("pp");
    if (myPp < 1) {
      return { text: t("tut.liveNeedPp"), wait: true };
    }
    return { text: t("tut.liveDepositPool", { pp: fmtNum(myPp) }), wait: false };
  }

  return { text: t("tut.liveComplete"), wait: false };
}

/**
 * Resolves the exact DOM element that should receive the spotlight ring
 * for the active step, room, topmost modal, and current interaction focus.
 */
export function resolveDomSpotlightTarget() {
  if (!active || minimized || typeof document === "undefined") return null;
  const stepId = TUTORIAL_STEP_IDS[currentStep] || "complete";
  if (stepId === "complete") return null;

  const topBackdrop = getTopModalBackdrop();
  if (topBackdrop) {
    // Always prioritize a verification/captcha modal stacked on top
    const captchaCb = topBackdrop.querySelector("#captcha-confirm-checkbox");
    if (captchaCb) {
      if (!captchaCb.checked) return captchaCb.closest("label") || captchaCb;
      return topBackdrop.querySelector("#captcha-confirm-btn:not([disabled])") || null;
    }
  }

  const modalBody = topBackdrop ? topBackdrop.querySelector(".modal-body") : null;
  const room = S.room || "world";
  const focus = S._currentFocus || null;

  if (stepId === "buy_seeds") {
    if (modalBody) {
      if (modalBody.dataset?.gmTab === "buy") {
        return modalBody.querySelector("[data-buy]:not([disabled])") || null;
      }
      if (modalBody.dataset?.gmTab || modalBody.dataset?.wsTab) {
        return topBackdrop.querySelector(".modal header .x") || null;
      }
      return null;
    }
    if (room === "world") {
      return focus?.kind === "building" && focus.id === "gameMarket" ? visibleInteractBtn() : null;
    }
    if (room === "gameMarket") {
      const atBuyCounter =
        (focus?.kind === "stall" && focus.stall?.id === "buy") ||
        (focus?.kind === "npc" && focus.npc?.stallId === "buy");
      return atBuyCounter ? visibleInteractBtn() : null;
    }
    return focus?.kind === "exit" ? visibleInteractBtn() : null;
  }

  if (stepId === "plant") {
    if (modalBody) {
      if (modalBody.dataset?.gmTab || modalBody.dataset?.wsTab) {
        return topBackdrop.querySelector(".modal header .x") || null;
      }
      return null;
    }
    if (room !== "world") {
      return focus?.kind === "exit" ? visibleInteractBtn() : null;
    }
    if (countTotalSeeds() > 0) {
      if (inv(seedId(S.selectedSeed)) < 1) {
        return document.querySelector("#hotbar .slot:not(.empty)") || null;
      }
      if (focus?.kind === "tile") {
        const tile = getFocusTileData(focus);
        if (evaluateCropState(tile, now()).stage === "empty") {
          return visibleInteractBtn();
        }
      }
    }
    return null;
  }

  if (stepId === "harvest") {
    if (modalBody) return null;
    if (room !== "world") {
      return focus?.kind === "exit" ? visibleInteractBtn() : null;
    }
    if (focus?.kind === "tile") {
      const tile = getFocusTileData(focus);
      if (tile && tile.by === S.uid && evaluateCropState(tile, now()).stage === "ripe") {
        return visibleInteractBtn();
      }
    }
    return null;
  }

  if (stepId === "sell_pp") {
    if (modalBody) {
      if (modalBody.dataset?.gmTab === "sell") {
        return (
          modalBody.querySelector("[data-sell]:not([disabled])") ||
          modalBody.querySelector("[data-sell-res]:not([disabled])") ||
          null
        );
      }
      if (modalBody.dataset?.gmTab || modalBody.dataset?.wsTab) {
        return topBackdrop.querySelector(".modal header .x") || null;
      }
      return null;
    }
    if (room === "world") {
      return focus?.kind === "building" && focus.id === "gameMarket" ? visibleInteractBtn() : null;
    }
    if (room === "gameMarket") {
      const atSellCounter =
        (focus?.kind === "stall" && focus.stall?.id === "sell") ||
        (focus?.kind === "npc" && focus.npc?.stallId === "sell");
      return atSellCounter ? visibleInteractBtn() : null;
    }
    return focus?.kind === "exit" ? visibleInteractBtn() : null;
  }

  if (stepId === "join_pool") {
    if (modalBody) {
      if (modalBody.dataset?.wsTab === "shift") {
        if (bal("pp") >= 1) {
          const inp = modalBody.querySelector("#ws-deposit-input");
          const val = Number(inp?.value || 0);
          if (val <= 0) {
            return (
              modalBody.querySelector('[data-pct="0.5"]') ||
              inp ||
              modalBody.querySelector("#ws-deposit-btn:not([disabled])") ||
              null
            );
          }
          return modalBody.querySelector("#ws-deposit-btn:not([disabled])") || null;
        }
        return null;
      }
      if (modalBody.dataset?.wsTab === "daily") {
        return modalBody.querySelector('[data-ws-tab="shift"]') || null;
      }
      if (modalBody.dataset?.gmTab) {
        return topBackdrop.querySelector(".modal header .x") || null;
      }
      return null;
    }
    if (room === "workstation") {
      return focus?.kind === "wsNpc" && focus.npc?.id === "npc_pool" ? visibleInteractBtn() : null;
    }
    if (room === "world") {
      return focus?.kind === "building" && focus.id === "workstation" ? visibleInteractBtn() : null;
    }
    return focus?.kind === "exit" ? visibleInteractBtn() : null;
  }

  return null;
}

function isModalTransformSettled(el) {
  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") return true;
  const modal = el.closest?.(".modal");
  if (!modal) return true;
  const tr = window.getComputedStyle(modal).transform;
  if (!tr || tr === "none") return true;
  const m = tr.match(/^matrix\(([^)]+)\)$/);
  if (!m) return false;
  const parts = m[1].split(",").map((v) => parseFloat(v.trim()));
  if (parts.length < 6 || parts.some((n) => !Number.isFinite(n))) return true;
  const [a, b, c, d, tx, ty] = parts;
  return (
    Math.abs(a - 1) <= 0.03 &&
    Math.abs(d - 1) <= 0.03 &&
    Math.abs(b) <= 0.03 &&
    Math.abs(c) <= 0.03 &&
    Math.abs(tx) <= 4 &&
    Math.abs(ty) <= 4
  );
}

function hideSpotlight() {
  if (spotlightEl) spotlightEl.hidden = true;
}

function updateSpotlightBox() {
  if (typeof document === "undefined") return;
  const el = resolveDomSpotlightTarget();
  if (!el || !el.getBoundingClientRect || !el.isConnected) {
    hideSpotlight();
    return;
  }
  if (!isModalTransformSettled(el)) {
    hideSpotlight();
    return;
  }
  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") {
      hideSpotlight();
      return;
    }
  }
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) {
    hideSpotlight();
    return;
  }
  const modalBody = el.closest?.(".modal-body");
  if (modalBody && typeof modalBody.getBoundingClientRect === "function") {
    const br = modalBody.getBoundingClientRect();
    if (rect.bottom <= br.top + 6 || rect.top >= br.bottom - 6 || rect.right <= br.left + 6 || rect.left >= br.right - 6) {
      hideSpotlight();
      return;
    }
  }

  if (!spotlightEl || !spotlightEl.isConnected) {
    spotlightEl = document.createElement("div");
    spotlightEl.className = "tut-spotlight";
    spotlightEl.setAttribute("aria-hidden", "true");
    document.body.appendChild(spotlightEl);
  }
  const topBackdrop = el.closest?.(".modal-backdrop");
  spotlightEl.style.zIndex = topBackdrop?.style?.zIndex === "110" ? "115" : "95";
  spotlightEl.hidden = false;
  spotlightEl.style.left = `${Math.round(rect.left - 4)}px`;
  spotlightEl.style.top = `${Math.round(rect.top - 4)}px`;
  spotlightEl.style.width = `${Math.round(rect.width + 8)}px`;
  spotlightEl.style.height = `${Math.round(rect.height + 8)}px`;
}

function evaluateRealtimeProgress() {
  if (!active) return;
  const stepId = TUTORIAL_STEP_IDS[currentStep];

  if (stepId === "plant") {
    // Only auto-advance plant -> harvest if the player already planted and has 0 seeds left
    const myCrops = findPlayerCrops();
    if (myCrops.length > 0 && countTotalSeeds() === 0) {
      advanceStepTo(2);
      return;
    }
  }

  refreshLiveCoachStatus();
  updateSpotlightBox();
}

function refreshLiveCoachStatus() {
  if (!coachEl || !coachEl.isConnected || minimized) return;
  const liveEl = coachEl.querySelector("#tut-live-box");
  if (!liveEl) return;
  const live = getLiveStatusContext();
  liveEl.textContent = live.text;
  liveEl.classList.toggle("is-wait", Boolean(live.wait));
}

function advanceStepTo(nextIndex) {
  const clamped = clampStep(nextIndex);
  if (clamped === currentStep) return;
  currentStep = clamped;
  minimized = false;
  hideSpotlight();
  // Progress never marks completed:true; only finishTutorial() on the final step locks completion
  persistTutorialState({ completed: false, step: currentStep });
  renderCoach();
  updateSpotlightBox();
}

export function finishTutorial() {
  if (!S.uid) {
    closeTutorial({ keepProgress: true });
    return;
  }
  currentStep = TOTAL_STEPS - 1;
  persistTutorialState({ completed: true, step: TOTAL_STEPS - 1 });
  closeTutorial({ keepProgress: true });
  emit("tutorial:stateChanged", { completed: true, step: TOTAL_STEPS - 1 });
}

function renderCoach() {
  if (!active || typeof document === "undefined") return;
  if (!coachEl || !coachEl.isConnected) {
    coachEl = document.createElement("aside");
    coachEl.className = "tut-coach";
    coachEl.setAttribute("role", "status");
    coachEl.setAttribute("aria-live", "polite");
    document.body.appendChild(coachEl);
  }

  const icons = ["🛒", "🌱", "🌾", "💰", "🏆", "🎉"];
  const titleKey = `tut.rtTitle${currentStep + 1}`;
  const descKey = `tut.rtDesc${currentStep + 1}`;

  if (minimized) {
    coachEl.classList.add("is-minimized");
    coachEl.innerHTML = `
      <button type="button" class="tut-mini-btn" id="tut-expand">
        <span>${icons[currentStep] || "✨"}</span>
        <span>${esc(t("tut.stepCount", { current: currentStep + 1, total: TOTAL_STEPS }))} · ${esc(t("tut.expand"))}</span>
      </button>`;
    coachEl.querySelector("#tut-expand").onclick = () => {
      minimized = false;
      renderCoach();
      updateSpotlightBox();
    };
    hideSpotlight();
    return;
  }

  coachEl.classList.remove("is-minimized");
  const pct = Math.round(((currentStep + 1) / TOTAL_STEPS) * 100);
  const live = getLiveStatusContext();
  const isLast = currentStep >= TOTAL_STEPS - 1;

  coachEl.innerHTML = `
    <div class="tut-coach-top">
      <span class="tut-coach-ico">${icons[currentStep] || "✨"}</span>
      <div class="tut-coach-titles">
        <span class="tut-coach-step">${esc(t("tut.stepCount", { current: currentStep + 1, total: TOTAL_STEPS }))}</span>
        <h4>${esc(t(titleKey))}</h4>
      </div>
      <div class="tut-coach-controls">
        <button class="tut-coach-iconbtn" id="tut-min" type="button" title="${esc(t("tut.minimize"))}" aria-label="${esc(t("tut.minimize"))}">—</button>
      </div>
    </div>
    <p class="tut-coach-desc">${esc(t(descKey))}</p>
    <div id="tut-live-box" class="tut-coach-live ${live.wait ? "is-wait" : ""}">${esc(live.text)}</div>
    <div class="tut-coach-foot">
      <div class="tut-progress-bar" aria-hidden="true">
        <div class="tut-progress-fill" style="width:${pct}%"></div>
      </div>
      <div class="tut-coach-btns">
        ${currentStep > 0 ? `<button class="btn small alt" id="tut-prev" type="button">◀</button>` : ""}
        ${isLast ? `<button class="btn small alt" id="tut-guide-btn" type="button">📖 ${esc(t("tut.openGuide"))}</button>` : ""}
        ${isLast
          ? `<button class="btn small gold" id="tut-finish" type="button">✨ ${esc(t("tut.finish"))}</button>`
          : `<button class="btn small alt" id="tut-next" type="button">${esc(t("tut.next"))} ▶</button>`}
      </div>
    </div>`;

  coachEl.querySelector("#tut-min").onclick = () => {
    minimized = true;
    renderCoach();
  };

  const prevBtn = coachEl.querySelector("#tut-prev");
  if (prevBtn) {
    prevBtn.onclick = () => advanceStepTo(currentStep - 1);
  }
  const nextBtn = coachEl.querySelector("#tut-next");
  if (nextBtn) {
    nextBtn.onclick = () => advanceStepTo(currentStep + 1);
  }
  const finishBtn = coachEl.querySelector("#tut-finish");
  if (finishBtn) {
    finishBtn.onclick = finishTutorial;
  }
  const guideBtn = coachEl.querySelector("#tut-guide-btn");
  if (guideBtn) {
    guideBtn.onclick = () => {
      finishTutorial();
      openGuideModal("farm");
    };
  }
}

function handleDocumentScroll() {
  if (active) updateSpotlightBox();
}

function bindListeners() {
  if (listenersBound) return;
  listenersBound = true;

  on("tutorial:start", (opts) => {
    startTutorial(opts);
  });

  on("tutorial:buySeeds", () => {
    if (!active) return;
    if (currentStep === 0) advanceStepTo(1);
    else evaluateRealtimeProgress();
  });

  on("tutorial:plant", () => {
    if (!active) return;
    if (currentStep === 1) advanceStepTo(2);
    else evaluateRealtimeProgress();
  });

  on("tutorial:harvest", () => {
    if (!active) return;
    if (currentStep === 2) advanceStepTo(3);
    else evaluateRealtimeProgress();
  });

  on("tutorial:sellPP", () => {
    if (!active) return;
    if (currentStep === 3) advanceStepTo(4);
    else evaluateRealtimeProgress();
  });

  on("tutorial:joinPool", () => {
    if (!active) return;
    if (currentStep === 4) advanceStepTo(5);
    else evaluateRealtimeProgress();
  });

  on("tutorial:modalPaint", () => {
    if (!active) return;
    refreshLiveCoachStatus();
    updateSpotlightBox();
  });

  on("modal", () => {
    if (!active) return;
    hideSpotlight();
    setTimeout(() => {
      if (!active) return;
      refreshLiveCoachStatus();
      updateSpotlightBox();
    }, 60);
    setTimeout(() => {
      if (!active) return;
      updateSpotlightBox();
    }, 430);
  });

  on("selected", () => {
    if (!active) return;
    refreshLiveCoachStatus();
    updateSpotlightBox();
  });

  on("save", () => {
    if (!S.uid) return;
    if (S.save?.tutorial?.completed) {
      writeLocalTutorial(S.uid, { completed: true, step: S.save?.tutorial?.step ?? TOTAL_STEPS - 1 });
      if (active) {
        closeTutorial({ keepProgress: true });
      }
      emit("tutorial:stateChanged", { completed: true, step: TOTAL_STEPS - 1 });
      return;
    }
    if (!active) return;
    const remoteStep = clampStep(S.save?.tutorial?.step);
    if (remoteStep > currentStep) {
      currentStep = remoteStep;
      renderCoach();
    }
    evaluateRealtimeProgress();
  });

  on("lang", () => {
    if (!active) return;
    renderCoach();
    updateSpotlightBox();
  });

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", () => {
      if (active && S.uid && !isTutorialCompleted()) {
        writeLocalTutorial(S.uid, { completed: false, step: currentStep });
      }
    });
  }
}

bindListeners();

/**
 * Starts or resumes the real-time tutorial if not already permanently completed.
 * Returns true if started/active, false if permanently locked as completed.
 */
export function startTutorial(stepOrOpts = undefined) {
  bindListeners();
  if (S.uid && isTutorialCompleted()) {
    closeTutorial({ keepProgress: true });
    return false;
  }

  let requestedStep;
  if (typeof stepOrOpts === "number") {
    requestedStep = stepOrOpts;
  } else if (stepOrOpts && typeof stepOrOpts === "object" && stepOrOpts.fromStep !== undefined) {
    requestedStep = stepOrOpts.fromStep;
  } else {
    requestedStep = Math.max(
      clampStep(S.save?.tutorial?.step),
      readLocalStep(S.uid)
    );
  }

  currentStep = clampStep(requestedStep);
  active = true;
  minimized = false;
  S._tutorialActive = true;
  emit("tutorial:activeChanged", true);

  if (S.uid) {
    writeLocalTutorial(S.uid, { completed: false, step: currentStep });
  }

  if (!scrollWatcherBound && typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("scroll", handleDocumentScroll, true);
    scrollWatcherBound = true;
  }

  renderCoach();
  evaluateRealtimeProgress();

  if (!liveTimer && typeof setInterval !== "undefined") {
    liveTimer = setInterval(() => {
      if (!active) return;
      evaluateRealtimeProgress();
    }, 150);
  }
  return true;
}

/** Auto-starts on login if the current account has not finalized the tutorial yet, resuming from saved step. */
export function maybeAutoStartTutorial() {
  bindListeners();
  if (!S.uid) return false;
  const completedRemote = Boolean(S.save?.tutorial?.completed);
  if (completedRemote || isTutorialCompleted()) {
    if (completedRemote) {
      writeLocalTutorial(S.uid, { completed: true, step: S.save?.tutorial?.step ?? TOTAL_STEPS - 1 });
    }
    S._tutorialActive = false;
    return false;
  }
  const resumeStep = Math.max(
    clampStep(S.save?.tutorial?.step),
    readLocalStep(S.uid)
  );
  return startTutorial({ fromStep: resumeStep });
}

/**
 * Closes the tutorial overlay cleanly. Defaults to keepProgress=true so leaving the game
 * or switching accounts NEVER marks an unfinished tutorial as completed.
 */
export function closeTutorial({ keepProgress = true } = {}) {
  const wasActive = active;
  active = false;
  S._tutorialActive = false;
  if (liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
  if (scrollWatcherBound && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
    document.removeEventListener("scroll", handleDocumentScroll, true);
    scrollWatcherBound = false;
  }
  if (coachEl && coachEl.isConnected) coachEl.remove();
  coachEl = null;
  if (spotlightEl && spotlightEl.isConnected) spotlightEl.remove();
  spotlightEl = null;

  if (!keepProgress && S.uid && currentStep === TOTAL_STEPS - 1 && !isTutorialCompleted()) {
    persistTutorialState({ completed: true, step: TOTAL_STEPS - 1 });
    emit("tutorial:stateChanged", { completed: true, step: TOTAL_STEPS - 1 });
  } else if (S.uid && !isTutorialCompleted() && wasActive) {
    writeLocalTutorial(S.uid, { completed: false, step: currentStep });
  }

  if (wasActive) {
    emit("tutorial:activeChanged", false);
  }
}

export const isTutorialActive = () => active;
export const getTutorialStep = () => currentStep;

/**
 * Draws the animated ground beacon + label + directional compass arrow on canvas.
 * Safe to invoke after any world or interior room render.
 */
export function drawTutorialCanvasGuidance(ctx, g, view) {
  if (g?.me) trackedPlayer = g.me;
  if (!active || !g?.me || !ctx) return;
  const target = getTutorialCanvasTarget(g.me, S.room || "world");
  if (!target) return;

  const time = g.time || Date.now() / 1000;
  const txPx = target.x * TILE;
  const tyPx = target.y * TILE;
  const mxPx = g.me.x * TILE;
  const myPx = g.me.y * TILE;
  const color = target.color || "#f5c518";
  const label = t(target.labelKey || "tut.pinTarget");

  ctx.save();
  if (view && view.dpr && view.zoom) {
    const s = view.dpr * view.zoom;
    ctx.setTransform(s, 0, 0, s, -view.camX * s, -view.camY * s);
  }

  // 1. Pulsing ground beacon ring at target tile
  const pulse = (time * 1.4) % 1;
  const ringR = TILE * (0.45 + pulse * 0.55);
  ctx.strokeStyle = color;
  ctx.globalAlpha = Math.max(0.12, 0.85 * (1 - pulse));
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(txPx, tyPx, ringR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.24;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(txPx, tyPx, TILE * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // 2. Bouncing vertical arrow above target
  const bob = Math.sin(time * 5.2) * 4;
  const ay = tyPx - TILE * 0.85 + bob;
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.strokeStyle = "#0e1712";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(txPx, ay + 11);
  ctx.lineTo(txPx - 9, ay - 3);
  ctx.lineTo(txPx + 9, ay - 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Compact floating target label
  ctx.font = "700 11px system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(label).width + 14;
  const bh = 20;
  const ly = ay - 16;
  ctx.fillStyle = "rgba(10, 18, 14, 0.9)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(txPx - tw / 2, ly - bh / 2, tw, bh, 8);
  else ctx.rect(txPx - tw / 2, ly - bh / 2, tw, bh);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(label, txPx, ly + 0.5);

  // 3. Orbiting directional compass arrow near the player when target is > 1.8 tiles away
  const dx = txPx - mxPx;
  const dy = tyPx - myPx;
  const distTiles = Math.hypot(dx, dy) / TILE;
  if (distTiles > 1.8) {
    const ang = Math.atan2(dy, dx);
    const orbit = TILE * 1.15;
    const ox = mxPx + Math.cos(ang) * orbit;
    const oy = myPx - 12 + Math.sin(ang) * orbit;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.strokeStyle = "#0e1712";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-3.5, 0);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}
