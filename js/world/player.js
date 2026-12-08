// The local player: position, 8-direction movement, weight encumbrance, and collision.
import { SPEED } from "../config.js";
import { S, equippedTool } from "../state.js";
import { getEncumbranceState } from "../data/weight.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { SPAWN, isBlockedStatic, gateIndex } from "./map.js";
import { isCasinoBlocked } from "./casinoRoom.js";
import { isMinesBlocked } from "./minesRoom.js";
import { isDungeonBlocked } from "./dungeonRoom.js";
import { isWorkstationBlocked } from "./workstationRoom.js";
import { isForestBlocked } from "./forestRoom.js";
import { isBlacksmithBlocked } from "./blacksmithRoom.js";
import { isMarketRoomBlocked } from "./marketRoom.js";
import { isGameMarketBlocked } from "./gameMarketRoom.js";
import { isPostOfficeBlocked } from "./postOfficeRoom.js";
import { isRestaurantBlocked, isPlayerDiningLocked, clearPlayerSeatState } from "./restaurantRoom.js";
import { isKitchenBlocked } from "./kitchenRoom.js";
import { getSkillBonuses } from "../data/skills.js";
import { DIRV, vectorToDir8 } from "./character.js";

export { DIRV, vectorToDir8 };

export const me = {
  x: SPAWN.x, y: SPAWN.y, dir: "down", moving: false, phase: 0,
  target: null,   // { x, y } click-to-move destination
  pending: null   // action to run when the player arrives
};

export function resetMe() {
  S.room = "world";
  me.x = SPAWN.x; me.y = SPAWN.y; me.dir = "down"; me.moving = false;
  me.target = null; me.pending = null;
}

/** Gates of lands owned by someone else are closed for me. */
function gateClosed(tx, ty) {
  const id = gateIndex.get(`${tx}_${ty}`);
  if (!id) return false;
  const land = S.lands[id];
  return !!land && land.owner !== S.uid;
}

export const blocked = (tx, ty) =>
  S.room === "casino"
    ? isCasinoBlocked(tx, ty)
    : S.room === "mines"
      ? isMinesBlocked(tx, ty)
      : S.room === "dungeon"
        ? isDungeonBlocked(tx, ty)
        : S.room === "workstation"
          ? isWorkstationBlocked(tx, ty)
          : S.room === "forest"
            ? isForestBlocked(tx, ty)
            : S.room === "blacksmith"
              ? isBlacksmithBlocked(tx, ty)
              : S.room === "marketRoom"
                ? isMarketRoomBlocked(tx, ty)
                : S.room === "gameMarket"
                  ? isGameMarketBlocked(tx, ty)
                  : S.room === "postOffice"
                    ? isPostOfficeBlocked(tx, ty)
                    : S.room === "restaurant"
                      ? isRestaurantBlocked(tx, ty)
                      : S.room === "kitchen"
                        ? isKitchenBlocked(tx, ty)
                        : (isBlockedStatic(tx, ty) || gateClosed(tx, ty));

function hits(px, py) {
  const r = 0.26, h = 0.18;
  return blocked(Math.floor(px - r), Math.floor(py - h)) || blocked(Math.floor(px + r), Math.floor(py - h)) ||
         blocked(Math.floor(px - r), Math.floor(py + h)) || blocked(Math.floor(px + r), Math.floor(py + h));
}

let stuck = 0;
let lastOverweightWarnAt = 0;

export function getPlayerMovementWeight() {
  const bonusKg = getSkillBonuses(S.save?.skills).carryCapacityBonusKg || 0;
  return getEncumbranceState(S.save?.inv || {}, equippedTool("backpack"), bonusKg);
}

export function updateMe(dt, input) {
  if (isPlayerDiningLocked()) {
    me.moving = false;
    me.target = null;
    me.pending = null;
    return;
  }

  let vx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let vy = (input.down ? 1 : 0) - (input.up ? 1 : 0);

  if (vx || vy) {
    if (S.diningSeat && !S.restaurantOrder) clearPlayerSeatState(me);
    me.target = null; me.pending = null; stuck = 0;
  } else if (me.target) {
    const dx = me.target.x - me.x, dy = me.target.y - me.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.12) me.target = null;
    else { vx = dx / d; vy = dy / d; }
  }

  let moved = 0;
  let animScale = 1;
  if (vx || vy) {
    const len = Math.hypot(vx, vy);
    vx /= len; vy /= len;
    me.dir = vectorToDir8(vx, vy, me.dir);

    const enc = getPlayerMovementWeight();
    animScale = enc.speedMultiplier;
    if (enc.immobilized) {
      me.target = null;
      me.pending = null;
      const nowMs = Date.now();
      if (nowMs - lastOverweightWarnAt > 2800) {
        lastOverweightWarnAt = nowMs;
        toast(t("inv.immobilizedToast", { pct: Math.round(enc.percent) }), "bad", 3200);
      }
      me.moving = false;
      return;
    }

    if (enc.overweight) {
      const nowMs = Date.now();
      if (nowMs - lastOverweightWarnAt > 7500) {
        lastOverweightWarnAt = nowMs;
        toast(t("inv.overweightToast", {
          pct: Math.round(enc.percent),
          spd: Math.round(enc.speedMultiplier * 100)
        }), "bad", 2600);
      }
    }

    const step = SPEED * enc.speedMultiplier * dt;
    const ox = me.x, oy = me.y;
    if (!hits(me.x + vx * step, me.y)) me.x += vx * step;
    if (!hits(me.x, me.y + vy * step)) me.y += vy * step;
    moved = Math.hypot(me.x - ox, me.y - oy);

    if (me.target && moved < step * 0.2) {
      stuck += dt;
      if (stuck > 0.4) { me.target = null; me.pending = null; stuck = 0; }
    } else stuck = 0;
  }
  me.moving = moved > 0.0005;
  if (me.moving) me.phase += dt * (6 + 5 * animScale);
}
