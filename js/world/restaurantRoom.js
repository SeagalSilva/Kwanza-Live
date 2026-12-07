// Walkable interior room for the Restaurant ("Restaurante").
// Houses counter, Manager NPC, Roaming Waiter NPC, and dining tables with chairs.
import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding, playDungeonHeal } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { drawGroundDrops } from "./groundDropVisuals.js";

export const RESTAURANT_W = 20;
export const RESTAURANT_H = 16;
export const RESTAURANT_SPAWN = { x: 10, y: 14.2 };
export const RESTAURANT_EXIT = { x: 10, y: 15.6 };

export const RESTAURANT_TABLES = [
  {
    id: "table_1",
    x: 5,
    y: 6,
    seats: [
      { x: 4, y: 6, dir: "right", occupied: false, occupant: null, plate: null },
      { x: 6, y: 6, dir: "left", occupied: false, occupant: null, plate: null }
    ]
  },
  {
    id: "table_2",
    x: 14,
    y: 6,
    seats: [
      { x: 13, y: 6, dir: "right", occupied: false, occupant: null, plate: null },
      { x: 15, y: 6, dir: "left", occupied: false, occupant: null, plate: null }
    ]
  },
  {
    id: "table_3",
    x: 5,
    y: 11,
    seats: [
      { x: 4, y: 11, dir: "right", occupied: false, occupant: null, plate: null },
      { x: 6, y: 11, dir: "left", occupied: false, occupant: null, plate: null }
    ]
  },
  {
    id: "table_4",
    x: 14,
    y: 11,
    seats: [
      { x: 13, y: 11, dir: "right", occupied: false, occupant: null, plate: null },
      { x: 15, y: 11, dir: "left", occupied: false, occupant: null, plate: null }
    ]
  }
];

export const RESTAURANT_MANAGER = {
  id: "npc_restaurant_manager",
  nameKey: "rest.managerName",
  x: 10.0,
  y: 2.2,
  approach: { x: 10.0, y: 4.2 },
  dir: "down",
  look: { skin: 1, hairColor: 2, hairStyle: 1, shirt: 2 },
  emotions: ["happy", "idea", "food"],
  lines: ["rest.managerBubble1", "rest.managerBubble2", "rest.managerBubble3"]
};

export const RESTAURANT_WAITER = {
  id: "npc_restaurant_waiter",
  nameKey: "rest.waiterName",
  x: 4.0,
  y: 8.0,
  dir: "right",
  look: { skin: 3, hairColor: 1, hairStyle: 2, shirt: 4 },
  state: "roaming",
  taskTarget: null,
  taskTimer: 0
};

const NPC_CYCLE_MS = 16000;
const NPC_SHOW_MS = 5200;

function getNpcBubble(nowMs) {
  const cycleIdx = Math.floor(nowMs / NPC_CYCLE_MS);
  const inCycle = nowMs % NPC_CYCLE_MS;
  if (inCycle > NPC_SHOW_MS) return null;
  const remaining = NPC_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return {
    text: t(RESTAURANT_MANAGER.lines[cycleIdx % RESTAURANT_MANAGER.lines.length]),
    alpha
  };
}

export function isRestaurantBlocked(tx, ty) {
  if (tx < 1 || ty < 2 || tx >= RESTAURANT_W - 1 || ty >= RESTAURANT_H - 1) {
    if (ty === RESTAURANT_H - 1 && (tx === 9 || tx === 10 || tx === 11)) return false;
    return true;
  }
  if (ty >= 2 && ty <= 4 && tx >= 4 && tx <= 16) return true;
  for (const tbl of RESTAURANT_TABLES) {
    if (Math.abs(tx - tbl.x) <= 0.8 && Math.abs(ty - tbl.y) <= 0.8) return true;
  }
  return false;
}

export function enterRestaurantRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "restaurant";
  me.x = RESTAURANT_SPAWN.x;
  me.y = RESTAURANT_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  if (typeof document !== "undefined") toast(t("rest.welcomeRoom"), "good", 4800);
}

export function exitRestaurantRoom(me, exitBuilding) {
  S.room = "world";
  if (exitBuilding) {
    me.x = exitBuilding.front.x;
    me.y = exitBuilding.front.y + 0.6;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
}

export function computeRestaurantFocus(me) {
  for (const tbl of RESTAURANT_TABLES) {
    for (const seat of tbl.seats) {
      if (Math.hypot(me.x - seat.x, me.y - seat.y) < 1.4) {
        return { kind: "seat", table: tbl, seat };
      }
    }
  }
  if (
    Math.hypot(me.x - RESTAURANT_MANAGER.approach.x, me.y - RESTAURANT_MANAGER.approach.y) < 1.8 ||
    Math.hypot(me.x - RESTAURANT_MANAGER.x, me.y - RESTAURANT_MANAGER.y) < 2.2
  ) {
    return { kind: "manager" };
  }
  if (Math.hypot(me.x - RESTAURANT_EXIT.x, me.y - RESTAURANT_EXIT.y) < 1.8) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelRestaurant(f) {
  if (!f) return null;
  if (f.kind === "exit") return t("cas.exitRoom");
  if (f.kind === "manager") return `🍳 ${t("rest.openCounter")}`;
  if (f.kind === "seat") {
    return f.seat.occupied ? `🍽️ ${t("rest.occupiedSeat")}` : `🪒 ${t("rest.sitSeat")}`;
  }
  return null;
}

export function performRestaurantAction(f, handleLeaveRestaurant, openRestaurantModalFn) {
  if (!f) return;
  if (f.kind === "exit") {
    handleLeaveRestaurant();
    return;
  }
  if (f.kind === "manager") {
    playEnterBuilding();
    if (openRestaurantModalFn) openRestaurantModalFn();
    return;
  }
  if (f.kind === "seat" && f.seat && !f.seat.occupied) {
    S.diningSeat = f.seat;
    S.diningTable = f.table;
    f.seat.occupied = true;
    f.seat.occupant = S.uid || "local";
    toast(t("rest.satDownMsg"), "good");
  }
}

export function handleRestaurantTap(wx, wy, me) {
  if (wy >= RESTAURANT_H - 1.8 && wx >= 8.2 && wx <= 11.8) {
    me.target = { x: RESTAURANT_EXIT.x, y: RESTAURANT_EXIT.y - 0.3 };
    me.pending = { kind: "exit" };
    return;
  }
  for (const tbl of RESTAURANT_TABLES) {
    for (const seat of tbl.seats) {
      if (Math.abs(wx - seat.x) <= 0.9 && Math.abs(wy - seat.y) <= 0.9) {
        me.target = { x: seat.x, y: seat.y };
        me.pending = { kind: "seat", table: tbl, seat };
        return;
      }
    }
  }
  if (wx >= 8.6 && wx <= 11.4 && wy >= 2.0 && wy <= 4.8) {
    me.target = { x: RESTAURANT_MANAGER.approach.x, y: RESTAURANT_MANAGER.approach.y };
    me.pending = { kind: "manager" };
    return;
  }

  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickRestaurantPending(me, handleLeaveRestaurant, openRestaurantModalFn) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit") {
    if (Math.hypot(me.x - RESTAURANT_EXIT.x, me.y - RESTAURANT_EXIT.y) <= 1.2) {
      me.pending = null;
      me.target = null;
      handleLeaveRestaurant();
    }
    return;
  }
  if (p.kind === "manager") {
    if (Math.hypot(me.x - RESTAURANT_MANAGER.approach.x, me.y - RESTAURANT_MANAGER.approach.y) <= 1.05) {
      me.pending = null;
      me.target = null;
      me.dir = "up";
      performRestaurantAction(p, handleLeaveRestaurant, openRestaurantModalFn);
    }
    return;
  }
  if (p.kind === "seat" && p.seat) {
    if (Math.hypot(me.x - p.seat.x, me.y - p.seat.y) <= 0.35) {
      me.pending = null;
      me.target = null;
      me.dir = p.seat.dir === "right" ? "left" : "right";
      performRestaurantAction(p, handleLeaveRestaurant, openRestaurantModalFn);
    }
  }
}

const TILE_SIZE = TILE;
const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

function drawEmoji(ctx, ch, x, y, size) {
  ctx.font = `${size}px ${EMOJI}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(ch, x, y);
}

function drawBadge(ctx, text, cx, y, bg, fg, border) {
  ctx.save();
  ctx.font = `700 11px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 14;
  const h = 20;
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - w / 2, y - h / 2, w, h, 8);
  else ctx.rect(cx - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.fillText(text, cx, y + 0.5);
  ctx.restore();
}

export function renderRestaurantRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const worldW = RESTAURANT_W * TILE_SIZE, worldH = RESTAURANT_H * TILE_SIZE;

  let cx = g.me.x * TILE_SIZE - vw / 2, cy = g.me.y * TILE_SIZE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#1a1310";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const time = g.time || 0;

  for (let ty = 0; ty < RESTAURANT_H; ty++) {
    for (let tx = 0; tx < RESTAURANT_W; tx++) {
      const x = tx * TILE_SIZE, y = ty * TILE_SIZE;
      const isDoor = ty === RESTAURANT_H - 1 && (tx === 9 || tx === 10 || tx === 11);
      const isWall = tx === 0 || RESTAURANT_W - 1 === tx || ty === 0 || ty === 1 || (ty === RESTAURANT_H - 1 && !isDoor);

      if (isWall) {
        ctx.fillStyle = ty <= 1 ? "#4a2d1d" : "#3b2214";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.fillRect(x, y + TILE_SIZE * 0.5, TILE_SIZE, 1.5);
      } else if (isDoor) {
        ctx.fillStyle = "#8a5229";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
      } else {
        ctx.fillStyle = (tx + ty) % 2 ? "#5e3a24" : "#52311d";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = "rgba(0,0,0,0.06)";
        ctx.fillRect(x, y + TILE_SIZE - 1, TILE_SIZE, 1);
      }
    }
  }

  const glowPulse = 0.25 + 0.05 * Math.sin(time * 5);
  const grad = ctx.createRadialGradient(10 * TILE_SIZE, 8 * TILE_SIZE, 20, 10 * TILE_SIZE, 8 * TILE_SIZE, 7 * TILE_SIZE);
  grad.addColorStop(0, `rgba(255, 200, 120, ${glowPulse})`);
  grad.addColorStop(1, "rgba(255, 200, 120, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(2 * TILE_SIZE, 3 * TILE_SIZE, 16 * TILE_SIZE, 10 * TILE_SIZE);

  ctx.fillStyle = "#362013";
  ctx.fillRect(4 * TILE_SIZE, 2 * TILE_SIZE, 12 * TILE_SIZE, 2 * TILE_SIZE);
  ctx.fillStyle = "#7a4a2b";
  ctx.fillRect(3.8 * TILE_SIZE, 2 * TILE_SIZE, 12.4 * TILE_SIZE, 0.6 * TILE_SIZE);
  drawBadge(ctx, `🍳 ${t("place.restaurant")} & Bar`, 10 * TILE_SIZE, 1.6 * TILE_SIZE, "rgba(26,16,12,0.92)", "#f5c518", "#d35400");

  ctx.fillStyle = "rgba(245,197,24,0.22)";
  ctx.fillRect(8.8 * TILE_SIZE, (RESTAURANT_H - 1.15) * TILE_SIZE, 2.4 * TILE_SIZE, TILE_SIZE * 0.9);
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 10 * TILE_SIZE, (RESTAURANT_H - 0.55) * TILE_SIZE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  const entities = [];

  for (const tbl of RESTAURANT_TABLES) {
    entities.push({
      y: tbl.y * TILE_SIZE,
      draw: () => {
        const tx = tbl.x * TILE_SIZE;
        const ty = tbl.y * TILE_SIZE;
        ctx.fillStyle = "#6e4220";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(tx - 36, ty - 26, 72, 52, 10);
        else ctx.rect(tx - 36, ty - 26, 72, 52);
        ctx.fill();
        ctx.strokeStyle = "#38200f";
        ctx.lineWidth = 2;
        ctx.stroke();

        for (const seat of tbl.seats) {
          ctx.fillStyle = seat.occupied ? "#8a3b22" : "#543319";
          ctx.beginPath();
          ctx.arc(seat.x * TILE_SIZE, seat.y * TILE_SIZE, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#2b1a0c";
          ctx.lineWidth = 1.5;
          ctx.stroke();

          if (seat.plate) {
            drawEmoji(ctx, seat.plate, seat.x * TILE_SIZE, seat.y * TILE_SIZE - 2, 16);
          }
        }
        drawEmoji(ctx, "🍞", tx, ty - 4, 18);
      }
    });
  }

  const nowMs = Date.now();
  const managerEmotion = getNpcEmotion(RESTAURANT_MANAGER, nowMs);
  entities.push({
    y: RESTAURANT_MANAGER.y * TILE_SIZE,
    draw: () => drawCharacter(ctx, RESTAURANT_MANAGER.x * TILE_SIZE, RESTAURANT_MANAGER.y * TILE_SIZE, RESTAURANT_MANAGER.look, {
      dir: RESTAURANT_MANAGER.dir, phase: time * 0.7, moving: false, emotion: managerEmotion, npcRole: "market"
    })
  });

  entities.push({
    y: RESTAURANT_WAITER.y * TILE_SIZE,
    draw: () => drawCharacter(ctx, RESTAURANT_WAITER.x * TILE_SIZE, RESTAURANT_WAITER.y * TILE_SIZE, RESTAURANT_WAITER.look, {
      dir: RESTAURANT_WAITER.dir, phase: time * 0.9, moving: true, equipped: { rightHand: "tray" }
    })
  });

  const look = sanitizeLook(S.profile?.look);
  for (const o of g.others) {
    if ((o.p.room || "world") !== "restaurant") continue;
    entities.push({
      y: o.p.dy * TILE_SIZE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE, o.p.look, {
        dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m, equipped: o.p.eq
      })
    });
  }
  entities.push({
    y: g.me.y * TILE_SIZE,
    draw: () => drawCharacter(ctx, g.me.x * TILE_SIZE, g.me.y * TILE_SIZE, look, {
      dir: g.me.dir, phase: g.me.phase, moving: g.me.moving, equipped: getLocalEquippedGear()
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "restaurant", TILE_SIZE, nowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);

  drawNpcEmotionBadge(ctx, managerEmotion, RESTAURANT_MANAGER.x * TILE_SIZE, RESTAURANT_MANAGER.y * TILE_SIZE, nowMs, {
    dir: RESTAURANT_MANAGER.dir,
    seed: 0.5
  });
  drawBadge(
    ctx,
    t(RESTAURANT_MANAGER.nameKey),
    RESTAURANT_MANAGER.x * TILE_SIZE,
    RESTAURANT_MANAGER.y * TILE_SIZE - 54,
    "rgba(18,14,12,0.88)",
    "#ffffff",
    "#d35400"
  );
  const bubble = getNpcBubble(nowMs);
  if (bubble && drawSpeechBubble) {
    drawSpeechBubble(ctx, bubble.text, RESTAURANT_MANAGER.x * TILE_SIZE, RESTAURANT_MANAGER.y * TILE_SIZE - 66, bubble.alpha);
  }

  for (const o of g.others) {
    if ((o.p.room || "world") !== "restaurant") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }
}
