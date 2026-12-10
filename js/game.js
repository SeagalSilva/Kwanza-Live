// Game loop: input → update → render, plus HUD and multiplayer ticks.
import { S } from "./state.js";
import { on } from "./bus.js";
import { $ } from "./utils.js";
import { resize, render, screenToWorld, clearUiSpeechBubbles } from "./world/renderer.js";
import { me, resetMe, updateMe } from "./world/player.js";
import { input, initInput, setInputActive } from "./world/input.js";
import { computeFocus, focusLabel, perform, handleTap, tickPending, handleLeaveDungeon, tickWorldPassages } from "./world/interactions.js";
import { triggerPlayerAction } from "./world/actionFx.js";
import { updateDungeon } from "./world/dungeonRoom.js";
import { tickForestAutoExit, stopForestSync } from "./world/forestRoom.js";
import { updateRestaurant, clearPlayerSeatState } from "./world/restaurantRoom.js";
import { mapSize } from "./world/map.js";
import { isMapEditMode, getDragState, startDrag, moveDrag, endDrag, exitMapEditMode } from "./world/editor.js";
import { startPresence, stopPresence, publishPosition, isFresh } from "./systems/presence.js";
import { startGroundDropsSync, stopGroundDropsSync } from "./systems/groundDrops.js";
import { startRestaurantSync, stopRestaurantSync, notifyRestaurantLeave } from "./systems/restaurantSync.js";
import { stopCasinoSync, releaseSlotMachine } from "./systems/casino.js";
import { drawPortrait, setInteractLabel, resetInteractLabel } from "./ui/hud.js";
import { closeModal } from "./ui/modal.js";
import { initGameAdSign, stopGameAdSign } from "./systems/ads.js";

let running = false;
let raf = 0;
let last = 0;
let focus = null;
let lastPublish = 0;
let lastPortrait = 0;
let listening = false;
let canvas, ctx;

const onResize = () => canvas && resize(canvas);

export function startGame() {
  canvas = $("#world");
  ctx = canvas.getContext("2d");
  resize(canvas);
  window.addEventListener("resize", onResize);

  resetMe();
  resetInteractLabel();

  initInput(canvas, {
    onInteract: () => perform(focus),
    onTap: (px, py) => { const w = screenToWorld(px, py); handleTap(w.x, w.y); },
    onPointerDown: (px, py) => {
      if (!isMapEditMode()) return false;
      const w = screenToWorld(px, py);
      return startDrag(w.x, w.y);
    },
    onPointerMove: (px, py) => {
      const w = screenToWorld(px, py);
      moveDrag(w.x, w.y);
    },
    onPointerUp: () => { endDrag(); }
  });
  if (!listening) {
    listening = true;
    on("interact", () => perform(focus));
    on("localChat", () => triggerPlayerAction(me, "talk"));
    on("modal", (open) => { if (open) { input.up = input.down = input.left = input.right = false; me.target = null; } });
    on("lang", () => resetInteractLabel());
    on("selected", () => resetInteractLabel());
    on("mapUpdated", () => {
      if (S.room === "world") {
        me.x = Math.max(2.5, Math.min(mapSize.w - 2.5, me.x));
        me.y = Math.max(2.5, Math.min(mapSize.h - 2.5, me.y));
      }
    });
  }

  setInputActive(true);
  startPresence(me);
  startGroundDropsSync();
  startRestaurantSync();
  initGameAdSign();
  running = true;
  last = performance.now();
  raf = requestAnimationFrame(loop);
}

export function stopGame() {
  running = false;
  cancelAnimationFrame(raf);
  clearUiSpeechBubbles();
  setInputActive(false);
  exitMapEditMode();
  stopCasinoSync();
  stopForestSync();
  releaseSlotMachine();
  stopGameAdSign();
  stopGroundDropsSync();
  if (S.uid && (S.room === "restaurant" || S.room === "kitchen" || S.diningSeat || S.restaurantOrder)) {
    notifyRestaurantLeave({ keepalive: true }).catch(() => {});
  }
  stopRestaurantSync();
  clearPlayerSeatState(me);
  S.restaurantOrder = null;
  S.room = "world";
  closeModal();
  stopPresence();
  window.removeEventListener("resize", onResize);
}

function loop(ts) {
  if (!running) return;
  raf = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (ts - last) / 1000 || 0);
  last = ts;
  const time = ts / 1000;

  updateMe(dt, input);
  tickPending();
  updateRestaurant(dt, me);
  if (S.room === "dungeon") updateDungeon(dt, me, handleLeaveDungeon);
  else if (S.room === "forest") tickForestAutoExit(me);
  else if (S.room === "world") tickWorldPassages(me);

  focus = computeFocus();
  S._currentFocus = focus;
  setInteractLabel(focusLabel(focus));

  // smooth other players in the same room and city
  const myRoom = S.room || "world";
  const myCity = S.currentCity || "kwanza_central";
  const others = [];
  for (const [id, p] of Object.entries(S.players)) {
    if (!isFresh(p) || (p.room || "world") !== myRoom || (p.city || "kwanza_central") !== myCity) continue;
    const k = Math.min(1, dt * 12);
    const px = p.dx, py = p.dy;
    p.dx += (p.x - p.dx) * k; p.dy += (p.y - p.dy) * k;
    if (Math.hypot(p.dx - px, p.dy - py) > 0.002) p.phase += dt * 11;
    p.m = Math.hypot(p.x - p.dx, p.y - p.dy) > 0.04 ? 1 : 0;
    others.push({ id, p });
  }

  if (ts - lastPublish > 110) { lastPublish = ts; publishPosition(me); }
  if (ts - lastPortrait > 120) { lastPortrait = ts; drawPortrait(time); }

  render(ctx, { me, others, focus, time, drag: getDragState() });
}
