// What happens when the player presses E / taps the action button / taps the world.
import { S, equippedTool } from "../state.js";
import { t, fmtNum } from "../i18n.js";
import { itemName } from "../data/items.js";
import { pickupGroundDrop } from "../systems/groundDrops.js";
import { findNearbyGroundDrop, findGroundDropAtPoint } from "./groundDropVisuals.js";
import { me, DIRV, vectorToDir8 } from "./player.js";
import { farmIndex, BUILDINGS, LAND_META, AD_SIGNS, GRID, T, buildingAtTile, landAtTile, adSignAtTile, adSignAtWorld, getForestExit, isForestExitTile, getDungeonExit, isDungeonExitTile, DUNGEON_GUARDIAN, getDungeonGuardianPos, isBlockedStatic } from "./map.js";
import { triggerDungeonGuardianSpeak } from "./renderer.js";
import { isModalOpen } from "../ui/modal.js";
import { exitMapEditMode } from "./editor.js";
import {
  enterCasinoRoom,
  exitCasinoRoom,
  computeCasinoFocus,
  focusLabelCasino,
  performCasinoAction,
  handleCasinoTap,
  tickCasinoPending
} from "./casinoRoom.js";
import {
  enterMinesRoom,
  exitMinesRoom,
  computeMinesFocus,
  focusLabelMines,
  performMinesAction,
  handleMinesTap,
  tickMinesPending
} from "./minesRoom.js";
import {
  exitDungeonRoom,
  canAutoEnterDungeon,
  markDungeonModalClosed,
  computeDungeonFocus,
  focusLabelDungeon,
  performDungeonAction,
  handleDungeonTap,
  tickDungeonPending
} from "./dungeonRoom.js";
import {
  enterWorkstationRoom,
  exitWorkstationRoom,
  computeWorkstationFocus,
  focusLabelWorkstation,
  performWorkstationAction,
  handleWorkstationTap,
  tickWorkstationPending
} from "./workstationRoom.js";
import {
  enterForestRoom,
  exitForestRoom,
  canAutoEnterForest,
  computeForestFocus,
  focusLabelForest,
  performForestAction,
  handleForestTap,
  tickForestPending
} from "./forestRoom.js";
import {
  enterBlacksmithRoom,
  exitBlacksmithRoom,
  computeBlacksmithFocus,
  focusLabelBlacksmith,
  performBlacksmithAction,
  handleBlacksmithTap,
  tickBlacksmithPending
} from "./blacksmithRoom.js";
import {
  enterRestaurantRoom,
  exitRestaurantRoom,
  computeRestaurantFocus,
  focusLabelRestaurant,
  performRestaurantAction,
  handleRestaurantTap,
  tickRestaurantPending,
  isPlayerDiningLocked
} from "./restaurantRoom.js";
import {
  computeKitchenFocus,
  focusLabelKitchen,
  performKitchenAction,
  handleKitchenTap,
  tickKitchenPending
} from "./kitchenRoom.js";
import {
  enterMarketRoom,
  exitMarketRoom,
  computeMarketFocus,
  focusLabelMarket,
  performMarketAction,
  handleMarketTap,
  tickMarketPending
} from "./marketRoom.js";
import {
  enterGameMarketRoom,
  exitGameMarketRoom,
  computeGameMarketFocus,
  focusLabelGameMarket,
  performGameMarketAction,
  handleGameMarketTap,
  tickGameMarketPending
} from "./gameMarketRoom.js";
import {
  enterPostOfficeRoom,
  exitPostOfficeRoom,
  computePostOfficeFocus,
  focusLabelPostOffice,
  performPostOfficeAction,
  handlePostOfficeTap,
  tickPostOfficePending
} from "./postOfficeRoom.js";
import { interactTile, tileData, cropState, canUseScope, landModeOf } from "../systems/farming.js";
import { fishAtPond } from "../systems/fishing.js";
import { getEffectiveActionStats } from "../data/tools.js";
import { getPlayerSkillSummary } from "../systems/skills.js";
import { CROPS } from "../data/crops.js";
import { releaseSlotMachine, forfeitRouletteFreeSpins } from "../systems/casino.js";
import { openGameMarket } from "../ui/modals/gameMarket.js";
import { openPlayerMarket } from "../ui/modals/playerMarket.js";
import { openLand } from "../ui/modals/land.js";
import { openGovernment } from "../ui/modals/government.js";
import { openPostOffice } from "../ui/modals/postOffice.js";
import { openDungeonModal } from "../ui/modals/dungeon.js";
import { openRestaurantModal } from "../ui/modals/restaurant.js";
import { openKitchenModal } from "../ui/modals/kitchen.js";
import { openBlacksmithPartsModal, openBlacksmithAssembleModal, openBlacksmithGuideModal } from "../ui/modals/blacksmith.js";

const BLACKSMITH_MODALS = {
  parts: openBlacksmithPartsModal,
  assemble: openBlacksmithAssembleModal,
  guide: openBlacksmithGuideModal
};
import { playEnterBuilding } from "../systems/audio.js";
import { showAdCountdownAndTrigger } from "../systems/ads.js";
import { requestCaptchaVerification } from "../ui/modals/captchaModal.js";
import { toast } from "../ui/toast.js";

let casinoEntryPending = false;

async function enterCasinoWithConfirmation() {
  if (casinoEntryPending || S.room === "casino") return;
  casinoEntryPending = true;
  try {
    const captchaToken = await requestCaptchaVerification({
      title: t("captcha.casinoTitle"),
      confirmQuestion: t("captcha.casinoQuestion"),
      warningText: t("captcha.casinoRiskWarning"),
      confirmLabel: t("captcha.casinoConfirmCheck")
    });
    if (!captchaToken) return;

    try {
      const res = await fetch("/api/captcha/consume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid || undefined,
          captchaToken
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast(data.error || t("captcha.requiredError"), "bad");
        return;
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
      return;
    }

    enterCasinoRoom(me, exitMapEditMode);
  } finally {
    casinoEntryPending = false;
  }
}

let minesEntryPending = false;

async function enterMinesWithConfirmation(me, exitMapEditMode) {
  if (minesEntryPending || S.room === "mines") return;
  minesEntryPending = true;
  try {
    const captchaToken = await requestCaptchaVerification({
      title: t("captcha.minesTitle"),
      confirmQuestion: t("captcha.minesQuestion"),
      confirmLabel: t("captcha.minesConfirmCheck")
    });
    if (!captchaToken) return;

    try {
      const res = await fetch("/api/captcha/consume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid: S.uid || undefined,
          captchaToken
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast(data.error || t("captcha.requiredError"), "bad");
        return;
      }
    } catch (_) {
      toast(t("msg.error"), "bad");
      return;
    }

    enterMinesRoom(me, exitMapEditMode);
  } finally {
    minesEntryPending = false;
  }
}

function handleLeaveCasino() {
  releaseSlotMachine();
  if ((S.casino.roulette?.freeSpins || 0) > 0) {
    forfeitRouletteFreeSpins();
  }
  const b = BUILDINGS.find((x) => x.id === "casino");
  exitCasinoRoom(me, b);
}

function handleLeaveMines() {
  const b = BUILDINGS.find((x) => x.id === "mines");
  exitMinesRoom(me, b);
}

export function handleLeaveDungeon() {
  exitDungeonRoom(me);
}

function handleLeaveWorkstation() {
  const b = BUILDINGS.find((x) => x.id === "workstation");
  exitWorkstationRoom(me, b);
}

function handleLeaveForest() {
  exitForestRoom(me);
}

function handleLeaveBlacksmith() {
  const b = BUILDINGS.find((x) => x.id === "blacksmith");
  exitBlacksmithRoom(me, b);
}

function handleLeaveMarket() {
  const b = BUILDINGS.find((x) => x.id === "bazaar");
  exitMarketRoom(me, b);
}

function handleLeaveGameMarket() {
  const b = BUILDINGS.find((x) => x.id === "gameMarket");
  exitGameMarketRoom(me, b);
}

function handleLeavePostOffice() {
  const b = BUILDINGS.find((x) => x.id === "postOffice");
  exitPostOfficeRoom(me, b);
}

function handleLeaveRestaurant() {
  const b = BUILDINGS.find((x) => x.id === "restaurant");
  exitRestaurantRoom(me, b);
}

/** Best thing to interact with right now (or null). */
export function computeFocus() {
  const room = S.room || "world";
  const closeDrop = findNearbyGroundDrop(me.x, me.y, room, 0.85);
  if (closeDrop) {
    return { kind: "groundDrop", dropId: closeDrop.id, drop: closeDrop };
  }

  let roomFocus = null;
  if (room === "casino") roomFocus = computeCasinoFocus(me);
  else if (room === "mines") roomFocus = computeMinesFocus(me);
  else if (room === "dungeon") roomFocus = computeDungeonFocus(me);
  else if (room === "workstation") roomFocus = computeWorkstationFocus(me);
  else if (room === "forest") roomFocus = computeForestFocus(me);
  else if (room === "blacksmith") roomFocus = computeBlacksmithFocus(me);
  else if (room === "marketRoom") roomFocus = computeMarketFocus(me);
  else if (room === "gameMarket") roomFocus = computeGameMarketFocus(me);
  else if (room === "postOffice") roomFocus = computePostOfficeFocus(me);
  else if (room === "restaurant") roomFocus = computeRestaurantFocus(me);
  else if (room === "kitchen") roomFocus = computeKitchenFocus(me);

  if (room !== "world") {
    if (roomFocus) return roomFocus;
    const nearDrop = findNearbyGroundDrop(me.x, me.y, room, 1.35);
    return nearDrop ? { kind: "groundDrop", dropId: nearDrop.id, drop: nearDrop } : null;
  }

  const v = DIRV[me.dir];
  const probes = [[me.x + v[0] * 0.8, me.y + v[1] * 0.8], [me.x, me.y]];
  for (const [px, py] of probes) {
    const tx = Math.floor(px), ty = Math.floor(py), key = `${tx}_${ty}`;
    const f = farmIndex.get(key);
    if (f && canUseScope(f.scope)) {
      if (f.scope !== "public" && landModeOf(f.scope) !== "farm" && !tileData(f.scope, key)) {
        continue;
      }
      return { kind: "tile", scope: f.scope, tx, ty, key };
    }
  }
  for (const b of BUILDINGS) {
    if (Math.hypot(me.x - b.front.x, me.y - b.front.y) < 2.2) return { kind: "building", id: b.id };
  }
  for (const l of LAND_META) {
    if (Math.hypot(me.x - l.sign.x, me.y - l.sign.y) < 2.4) return { kind: "land", id: l.id };
  }
  for (const s of AD_SIGNS) {
    const gTile = GRID[s.y]?.[s.x];
    if (s.id === "sign_center" ? (gTile !== T.GRASS && gTile !== T.PATH) : gTile !== T.GRASS) continue;
    if (Math.hypot(me.x - (s.x + 0.5), me.y - (s.y + 0.5)) < 2.1) return { kind: "adSign", id: s.id, labelKey: s.labelKey };
  }
  {
    const fe = getForestExit();
    if (Math.hypot(me.x - fe.portalX, me.y - fe.portalY) < 2.3) {
      return { kind: "forestExit" };
    }
    const de = getDungeonExit();
    const gPos = getDungeonGuardianPos();
    const distExit = Math.hypot(me.x - de.portalX, me.y - de.portalY);
    const distGuardian = Math.hypot(me.x - gPos.x, me.y - gPos.y);
    if (distGuardian < 2.1 && (distGuardian <= distExit || distExit >= 2.3)) {
      return { kind: "dungeonGuardian", npc: DUNGEON_GUARDIAN };
    }
    if (distExit < 2.3) {
      return { kind: "dungeonExit" };
    }
  }
  {
    const waterProbes = [
      [Math.floor(me.x + v[0] * 0.95), Math.floor(me.y + v[1] * 0.95)],
      [Math.floor(me.x) + 1, Math.floor(me.y)],
      [Math.floor(me.x) - 1, Math.floor(me.y)],
      [Math.floor(me.x), Math.floor(me.y) + 1],
      [Math.floor(me.x), Math.floor(me.y) - 1]
    ];
    for (const [wx, wy] of waterProbes) {
      if (GRID[wy]?.[wx] === T.WATER) {
        return { kind: "water", tx: wx, ty: wy };
      }
    }
  }
  const nearDrop = findNearbyGroundDrop(me.x, me.y, "world", 1.35);
  if (nearDrop) {
    return { kind: "groundDrop", dropId: nearDrop.id, drop: nearDrop };
  }
  return null;
}

export function focusLabel(f) {
  if (!f) return null;
  if (f.kind === "groundDrop") {
    const qty = Number(f.drop?.qty) || 1;
    const label = `${itemName(f.drop?.itemId)}${qty > 1 ? ` ×${fmtNum(qty)}` : ""}`;
    return `📦 ${t("act.pickupDrop", { item: label })}`;
  }
  if (S.room === "casino") return focusLabelCasino(f);
  if (S.room === "mines") return focusLabelMines(f);
  if (S.room === "dungeon") return focusLabelDungeon(f);
  if (S.room === "workstation") return focusLabelWorkstation(f);
  if (S.room === "forest") return focusLabelForest(f);
  if (S.room === "blacksmith") return focusLabelBlacksmith(f);
  if (S.room === "marketRoom") return focusLabelMarket(f);
  if (S.room === "gameMarket") return focusLabelGameMarket(f);
  if (S.room === "postOffice") return focusLabelPostOffice(f);
  if (S.room === "restaurant") return focusLabelRestaurant(f);
  if (S.room === "kitchen") return focusLabelKitchen(f);
  if (f.kind === "building") return t("act.open", { place: t(`place.${f.id}`) });
  if (f.kind === "land") return t("act.viewLand", { id: f.id });
  if (f.kind === "adSign") return `🪧 ${t("ad.signInspect")}`;
  if (f.kind === "forestExit") return `🌲 ${t("forest.enterFromTown")}`;
  if (f.kind === "dungeonGuardian") return `${t("act.inspect")} ${DUNGEON_GUARDIAN.name}`;
  if (f.kind === "dungeonExit") return `⚔️ ${t("dun.enterFromTown")}`;
  if (f.kind === "water") {
    const rodStats = getEffectiveActionStats("rod", 2, equippedTool("rod"), getPlayerSkillSummary());
    return `🎣 ${t("fish.cast")} [⚡${rodStats.energyCost}]`;
  }
  const tile = tileData(f.scope, f.key);
  const st = cropState(tile);
  if (st.stage === "empty") {
    const c = CROPS[S.selectedSeed];
    return `${c.emoji} ${t("act.plant")}`;
  }
  if (st.stage === "growing") return `⏳ ${t("act.inspectPhase", { phase: st.phase, max: st.maxPhases })}`;
  if (st.stage === "withered") return `🧹 ${t("act.clear")}`;
  return tile.by === S.uid ? `🧺 ${t("act.harvest")}` : `👀 ${t("act.inspect")}`;
}

export function perform(f) {
  if (!f) return;
  if (f.kind === "groundDrop") {
    return pickupGroundDrop(f.dropId);
  }
  if (S.room === "casino") {
    return performCasinoAction(f, handleLeaveCasino);
  }
  if (S.room === "mines") {
    return performMinesAction(f, handleLeaveMines, me);
  }
  if (S.room === "dungeon") {
    return performDungeonAction(f, handleLeaveDungeon, me);
  }
  if (S.room === "workstation") {
    return performWorkstationAction(f, handleLeaveWorkstation);
  }
  if (S.room === "forest") {
    return performForestAction(f, handleLeaveForest, me);
  }
  if (S.room === "blacksmith") {
    return performBlacksmithAction(f, handleLeaveBlacksmith, BLACKSMITH_MODALS);
  }
  if (S.room === "marketRoom") {
    return performMarketAction(f, handleLeaveMarket);
  }
  if (S.room === "gameMarket") {
    return performGameMarketAction(f, handleLeaveGameMarket, openGameMarket);
  }
  if (S.room === "postOffice") {
    return performPostOfficeAction(f, handleLeavePostOffice, openPostOffice);
  }
  if (S.room === "restaurant") {
    return performRestaurantAction({ ...f, _me: me }, handleLeaveRestaurant, openRestaurantModal);
  }
  if (S.room === "kitchen") {
    return performKitchenAction(f, me, openKitchenModal);
  }
  if (f.kind === "forestExit") {
    enterForestRoom(me, exitMapEditMode);
    return;
  }
  if (f.kind === "dungeonGuardian") {
    const gPos = getDungeonGuardianPos();
    me.dir = vectorToDir8(gPos.x - me.x, gPos.y - me.y, me.dir);
    triggerDungeonGuardianSpeak();
    return;
  }
  if (f.kind === "dungeonExit") {
    markDungeonModalClosed();
    openDungeonModal({ me, exitEditFn: exitMapEditMode });
    return;
  }
  if (f.kind === "building") {
    if (f.id === "casino") return enterCasinoWithConfirmation();
    if (f.id === "mines") return enterMinesWithConfirmation(me, exitMapEditMode);
    playEnterBuilding();
    if (f.id === "gameMarket") return enterGameMarketRoom(me, exitMapEditMode);
    if (f.id === "bazaar") return enterMarketRoom(me, exitMapEditMode);
    if (f.id === "workstation") return enterWorkstationRoom(me, exitMapEditMode);
    if (f.id === "government") return openGovernment();
    if (f.id === "postOffice") return enterPostOfficeRoom(me, exitMapEditMode);
    if (f.id === "restaurant") return enterRestaurantRoom(me, exitMapEditMode);
    if (f.id === "blacksmith") return enterBlacksmithRoom(me, exitMapEditMode);
    return;
  }
  if (f.kind === "land") {
    playEnterBuilding();
    return openLand(f.id);
  }
  if (f.kind === "adSign") {
    const s = AD_SIGNS.find((x) => x.id === f.id);
    if (s?.id === "sign_center") {
      openPlayerMarket("billboard");
      return;
    }
    if (S._tutorialActive) return;
    const labelKey = s?.labelKey || "ad.signTitle";
    showAdCountdownAndTrigger(t(labelKey), { manual: true, labelKey });
    return;
  }
  if (f.kind === "water") {
    fishAtPond(f.tx, f.ty, me);
    return;
  }
  // face the tile
  const dx = f.tx + 0.5 - me.x, dy = f.ty + 0.5 - me.y;
  me.dir = vectorToDir8(dx, dy, me.dir);
  interactTile(f.scope, f.key, me);
}

/** Tap/click on the world at tile coords (wx, wy). */
export function handleTap(wx, wy) {
  if (S.room === "restaurant" && isPlayerDiningLocked()) {
    return handleRestaurantTap(wx, wy, me);
  }
  const dropHit = findGroundDropAtPoint(wx, wy, S.room || "world", 0.72);
  if (dropHit) {
    me.target = { x: dropHit.x, y: dropHit.y };
    me.pending = { kind: "groundDrop", dropId: dropHit.id };
    return;
  }

  if (S.room === "casino") return handleCasinoTap(wx, wy, me);
  if (S.room === "mines") return handleMinesTap(wx, wy, me);
  if (S.room === "dungeon") return handleDungeonTap(wx, wy, me);
  if (S.room === "workstation") return handleWorkstationTap(wx, wy, me);
  if (S.room === "forest") return handleForestTap(wx, wy, me);
  if (S.room === "blacksmith") return handleBlacksmithTap(wx, wy, me);
  if (S.room === "marketRoom") return handleMarketTap(wx, wy, me);
  if (S.room === "gameMarket") return handleGameMarketTap(wx, wy, me);
  if (S.room === "postOffice") return handlePostOfficeTap(wx, wy, me);
  if (S.room === "restaurant") return handleRestaurantTap(wx, wy, me);
  if (S.room === "kitchen") return handleKitchenTap(wx, wy, me);

  const tx = Math.floor(wx), ty = Math.floor(wy), key = `${tx}_${ty}`;

  const farm = farmIndex.get(key);
  if (farm && canUseScope(farm.scope)) {
    if (farm.scope === "public" || landModeOf(farm.scope) === "farm" || tileData(farm.scope, key)) {
      me.target = { x: tx + 0.5, y: ty + 0.5 };
      me.pending = { kind: "tile", scope: farm.scope, tx, ty, key };
      return;
    }
  }
  const b = buildingAtTile(tx, ty);
  if (b) { me.target = { ...b.front }; me.pending = { kind: "building", id: b.id }; return; }

  const land = landAtTile(tx, ty);
  if (land) { me.target = { ...land.sign }; me.pending = { kind: "land", id: land.id }; return; }

  const sign = adSignAtTile(tx, ty) || adSignAtWorld(wx, wy);
  if (sign) {
    me.target = null;
    me.pending = null;
    if (sign.id === "sign_center") {
      openPlayerMarket("billboard");
      return;
    }
    if (S._tutorialActive) return;
    showAdCountdownAndTrigger(t(sign.labelKey), { manual: true, labelKey: sign.labelKey });
    return;
  }

  {
    const fe = getForestExit();
    if (tx >= fe.tx0 - 0.5 && (ty === fe.ty0 || ty === fe.ty1)) {
      me.target = { x: fe.portalX, y: fe.portalY };
      me.pending = { kind: "forestExit" };
      return;
    }
    const gPos = getDungeonGuardianPos();
    if (
      Math.hypot(wx - gPos.x, wy - gPos.y) < 1.05 ||
      (wx >= 1.9 && wx <= 3.6 && wy >= gPos.y - 1.5 && wy <= gPos.y + 0.5)
    ) {
      me.target = { x: gPos.x, y: gPos.y + 1.1 };
      me.pending = { kind: "dungeonGuardian" };
      return;
    }
    const de = getDungeonExit();
    if (tx <= de.tx1 + 0.5 && (ty === de.ty0 || ty === de.ty1)) {
      me.target = { x: de.portalX, y: de.portalY };
      me.pending = { kind: "dungeonExit" };
      return;
    }
  }

  if (GRID[ty]?.[tx] === T.WATER) {
    let bestBank = null;
    let bestDist = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = tx + dx, ny = ty + dy;
        if (isBlockedStatic(nx, ny)) continue;
        const cx = nx + 0.5, cy = ny + 0.5;
        const d = Math.hypot(me.x - cx, me.y - cy);
        if (d < bestDist) {
          bestDist = d;
          bestBank = { x: cx, y: cy };
        }
      }
    }
    if (bestBank) {
      me.target = bestBank;
      me.pending = { kind: "water", tx, ty, standX: bestBank.x, standY: bestBank.y };
      return;
    }
  }

  me.target = { x: wx, y: wy };
  me.pending = null;
}

/** Run the pending tap action once the player is close enough. */
export function tickPending() {
  if (S.room === "restaurant" && isPlayerDiningLocked()) return;
  if (me.pending?.kind === "groundDrop") {
    const drop = S.groundDrops?.[me.pending.dropId];
    if (!drop) {
      me.pending = null;
      return;
    }
    if (Math.hypot(me.x - drop.x, me.y - drop.y) <= 1.25) {
      const dropId = drop.id;
      me.pending = null;
      me.target = null;
      pickupGroundDrop(dropId);
    }
    return;
  }

  if (S.room === "casino") return tickCasinoPending(me, handleLeaveCasino);
  if (S.room === "mines") return tickMinesPending(me, handleLeaveMines);
  if (S.room === "dungeon") return tickDungeonPending(me, handleLeaveDungeon);
  if (S.room === "workstation") return tickWorkstationPending(me, handleLeaveWorkstation);
  if (S.room === "forest") return tickForestPending(me, handleLeaveForest);
  if (S.room === "blacksmith") return tickBlacksmithPending(me, handleLeaveBlacksmith, BLACKSMITH_MODALS);
  if (S.room === "marketRoom") return tickMarketPending(me, handleLeaveMarket);
  if (S.room === "gameMarket") return tickGameMarketPending(me, handleLeaveGameMarket, openGameMarket);
  if (S.room === "postOffice") return tickPostOfficePending(me, handleLeavePostOffice, openPostOffice);
  if (S.room === "restaurant") return tickRestaurantPending(me, handleLeaveRestaurant, openRestaurantModal);
  if (S.room === "kitchen") return tickKitchenPending(me, openKitchenModal);

  const p = me.pending;
  if (!p) return;
  let px, py, range;
  if (p.kind === "tile") { px = p.tx + 0.5; py = p.ty + 0.5; range = 1.5; }
  else if (p.kind === "building") {
    const b = BUILDINGS.find((x) => x.id === p.id);
    if (!b) { me.pending = null; return; }
    px = b.front.x; py = b.front.y; range = 0.9;
  }
  else if (p.kind === "adSign") {
    me.pending = null;
    return;
  }
  else if (p.kind === "forestExit") { const fe = getForestExit(); px = fe.portalX; py = fe.portalY; range = 1.1; }
  else if (p.kind === "dungeonGuardian") { const gPos = getDungeonGuardianPos(); px = gPos.x; py = gPos.y; range = 1.65; }
  else if (p.kind === "dungeonExit") { const de = getDungeonExit(); px = de.portalX; py = de.portalY; range = 1.1; }
  else if (p.kind === "water") { px = p.standX ?? (p.tx + 0.5); py = p.standY ?? (p.ty + 0.5); range = 0.95; }
  else {
    const l = LAND_META.find((x) => x.id === p.id);
    if (!l) { me.pending = null; return; }
    px = l.sign.x; py = l.sign.y; range = 1.6;
  }
  if (Math.hypot(me.x - px, me.y - py) <= range) {
    me.pending = null; me.target = null;
    perform(p);
  }
}

export function tickWorldPassages(player) {
  if (S.room !== "world" || !player || isModalOpen()) return;
  const tx = Math.floor(player.x);
  const ty = Math.floor(player.y);
  const fe = getForestExit();
  if (isForestExitTile(tx, ty) && player.x >= fe.tx0 + 0.65 && canAutoEnterForest()) {
    player.target = null;
    player.pending = null;
    enterForestRoom(player, exitMapEditMode);
    return;
  }
  const de = getDungeonExit();
  if (isDungeonExitTile(tx, ty) && player.x <= de.tx1 + 0.25 && canAutoEnterDungeon()) {
    markDungeonModalClosed();
    player.target = null;
    player.pending = null;
    openDungeonModal({ me: player, exitEditFn: exitMapEditMode });
  }
}
