// Walkable Interior Kitchen Room ("Cozinha do Restaurante").
// Accessed via the swinging Kitchen Door inside the Restaurant dining hall.
// Houses:
// 1. Fogão / Stove Station (left): Cook raw crops, animal products & fish into prepared dishes
// 2. Despensa & Chef Mateus (center-right): Recipe guide & ingredient check
// 3. Passa-Pratos / Service Pass (right): Supply prepared dishes straight into Restaurant stock
// 4. Exit Door (bottom center): Walk right back into the Restaurant dining hall
import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { triggerPlayerAction, getActivePlayerAction, drawActionEffects } from "./actionFx.js";
import { RESTAURANT_KITCHEN_DOOR } from "./restaurantLayout.js";
import { forceRestaurantSyncNow } from "../systems/restaurantSync.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";

export const KITCHEN_W = 18;
export const KITCHEN_H = 14;
export const KITCHEN_SPAWN = { x: 9.0, y: 11.4 };
export const KITCHEN_EXIT = { x: 9.0, y: 12.9 };

export const KITCHEN_STATIONS = [
  {
    id: "stove",
    box: { x0: 2, y0: 2, x1: 7, y1: 4 },
    approach: { x: 4.8, y: 5.15 },
    tab: "cook",
    actionKey: "kitchen.openStove"
  },
  {
    id: "pass",
    box: { x0: 13, y0: 6, x1: 16, y1: 9 },
    approach: { x: 12.15, y: 7.8 },
    tab: "supply",
    actionKey: "kitchen.openSupplyPass"
  }
];

export const KITCHEN_CHEF = {
  id: "npc_kitchen_chef",
  nameKey: "kitchen.chefName",
  x: 11.5,
  y: 3.15,
  approach: { x: 11.5, y: 5.05 },
  dir: "down",
  look: { skin: 2, hairColor: 0, hairStyle: 0, shirt: 3 },
  emotions: ["happy", "food", "idea"],
  lines: ["kitchen.chefBubble1", "kitchen.chefBubble2", "kitchen.chefBubble3"]
};

const kitchenParticles = [];

export function spawnKitchenCookFx(me, dishEmoji = "🍲") {
  const px = (me?.x || 4.8) * TILE;
  const py = (me?.y || 4.8) * TILE;
  if (me) {
    me.dir = "up";
    triggerPlayerAction(me, "cook", { durationMs: 2200, dir: "up", emoji: dishEmoji }, Date.now());
  }
  const icons = [dishEmoji, "🔥", "💨", "✨"];
  for (let i = 0; i < 6; i++) {
    if (kitchenParticles.length > 60) kitchenParticles.shift();
    kitchenParticles.push({
      x: px + (Math.random() - 0.5) * 26,
      y: py - 18 + (Math.random() - 0.5) * 10,
      emoji: icons[i % icons.length],
      vy: -16 - Math.random() * 12,
      bornAt: Date.now() + i * 160,
      ttl: 1200
    });
  }
}

export function isKitchenBlocked(tx, ty) {
  if (tx < 1 || ty < 2 || tx >= KITCHEN_W - 1 || ty >= KITCHEN_H - 1) {
    if (ty === KITCHEN_H - 1 && (tx === 8 || tx === 9 || tx === 10)) return false;
    return true;
  }
  // Stove & Kitchen Prep Line along back wall (ty = 2..3, tx = 2..15)
  if (ty >= 2 && ty <= 3 && tx >= 2 && tx <= 15) return true;
  // Center wooden butcher-block island (tx = 7..9, ty = 7)
  if (ty === 7 && tx >= 7 && tx <= 9) return true;
  // Right service pass counter & hot lamps (tx = 13..16, ty = 6..9)
  if (tx >= 13 && tx <= 16 && ty >= 6 && ty <= 9) return true;
  // Bottom pantry barrels/sacks in corners
  if ((tx === 1 || tx === KITCHEN_W - 2) && (ty === 2 || ty === KITCHEN_H - 2)) return true;
  return false;
}

export function enterKitchenRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "kitchen";
  me.x = KITCHEN_SPAWN.x;
  me.y = KITCHEN_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  if (typeof document !== "undefined") toast(t("kitchen.welcomeRoom"), "good", 4400);
  checkAndTriggerRoomTutorial("kitchen");
}

export function exitKitchenToRestaurant(me) {
  S.room = "restaurant";
  me.x = RESTAURANT_KITCHEN_DOOR.x;
  me.y = RESTAURANT_KITCHEN_DOOR.approachY + 0.25;
  me.dir = "down";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  forceRestaurantSyncNow().catch(() => {});
}

export function computeKitchenFocus(me) {
  for (const st of KITCHEN_STATIONS) {
    if (Math.hypot(me.x - st.approach.x, me.y - st.approach.y) < 1.8) {
      return { kind: "kitchenStation", station: st };
    }
  }
  if (
    Math.hypot(me.x - KITCHEN_CHEF.approach.x, me.y - KITCHEN_CHEF.approach.y) < 1.8 ||
    Math.hypot(me.x - KITCHEN_CHEF.x, me.y - KITCHEN_CHEF.y) < 2.2
  ) {
    return { kind: "kitchenChef" };
  }
  if (Math.hypot(me.x - KITCHEN_EXIT.x, me.y - KITCHEN_EXIT.y) < 1.7) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelKitchen(f) {
  if (!f) return null;
  if (f.kind === "exit") return `🚪 ${t("kitchen.backToDining")}`;
  if (f.kind === "kitchenChef") return `👨‍🍳 ${t("kitchen.talkChef")}`;
  if (f.kind === "kitchenStation") {
    return f.station.id === "supply" || f.station.id === "pass"
      ? `🍽️ ${t("kitchen.openSupplyPass")}`
      : `🍳 ${t("kitchen.openStove")}`;
  }
  return null;
}

export function performKitchenAction(f, me, openKitchenModalFn) {
  if (!f) return;
  if (f.kind === "exit") {
    exitKitchenToRestaurant(me);
    return;
  }
  if (f.kind === "kitchenChef") {
    playEnterBuilding();
    if (openKitchenModalFn) openKitchenModalFn({ initialTab: "cook", me });
    return;
  }
  if (f.kind === "kitchenStation" && f.station) {
    playEnterBuilding();
    if (openKitchenModalFn) openKitchenModalFn({ initialTab: f.station.tab || "cook", me });
  }
}

export function handleKitchenTap(wx, wy, me) {
  // Bottom exit door back to restaurant dining hall
  if (wy >= KITCHEN_H - 1.8 && wx >= 7.3 && wx <= 10.7) {
    me.target = { x: KITCHEN_EXIT.x, y: KITCHEN_EXIT.y - 0.3 };
    me.pending = { kind: "exit" };
    return;
  }
  // Stove & Oven left-back line
  if (wx >= 1.8 && wx <= 8.2 && wy >= 1.5 && wy <= 4.9) {
    const st = KITCHEN_STATIONS[0];
    me.target = { ...st.approach };
    me.pending = { kind: "kitchenStation", station: st };
    return;
  }
  // Chef Mateus right-back pantry counter
  if (wx >= 9.6 && wx <= 15.2 && wy >= 1.5 && wy <= 4.9) {
    me.target = { ...KITCHEN_CHEF.approach };
    me.pending = { kind: "kitchenChef" };
    return;
  }
  // Right Passa-Pratos / Service Pass
  if (wx >= 12.2 && wx <= 16.8 && wy >= 5.5 && wy <= 9.6) {
    const st = KITCHEN_STATIONS[1];
    me.target = { ...st.approach };
    me.pending = { kind: "kitchenStation", station: st };
    return;
  }

  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickKitchenPending(me, openKitchenModalFn) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit") {
    if (Math.hypot(me.x - KITCHEN_EXIT.x, me.y - KITCHEN_EXIT.y) <= 1.2) {
      me.pending = null;
      me.target = null;
      exitKitchenToRestaurant(me);
    }
    return;
  }
  if (p.kind === "kitchenChef") {
    if (Math.hypot(me.x - KITCHEN_CHEF.approach.x, me.y - KITCHEN_CHEF.approach.y) <= 1.05) {
      me.pending = null;
      me.target = null;
      me.dir = "up";
      performKitchenAction(p, me, openKitchenModalFn);
    }
    return;
  }
  if (p.kind === "kitchenStation" && p.station) {
    if (Math.hypot(me.x - p.station.approach.x, me.y - p.station.approach.y) <= 1.05) {
      me.pending = null;
      me.target = null;
      me.dir = p.station.id === "pass" ? "right" : "up";
      performKitchenAction(p, me, openKitchenModalFn);
    }
  }
}

// ---------------------------------------------------------------------------
// Kitchen Renderer
// ---------------------------------------------------------------------------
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

const CHEF_CYCLE_MS = 16000;
const CHEF_SHOW_MS = 5200;

function getChefBubble(nowMs) {
  const cycleIdx = Math.floor(nowMs / CHEF_CYCLE_MS);
  const inCycle = nowMs % CHEF_CYCLE_MS;
  if (inCycle > CHEF_SHOW_MS) return null;
  const remaining = CHEF_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return {
    text: t(KITCHEN_CHEF.lines[cycleIdx % KITCHEN_CHEF.lines.length]),
    alpha
  };
}

export function renderKitchenRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom;
  const vh = ch / zoom;
  const roomW = KITCHEN_W * TILE_SIZE;
  const roomH = KITCHEN_H * TILE_SIZE;
  let cx = g.me.x * TILE_SIZE - vw / 2;
  let cy = g.me.y * TILE_SIZE - vh / 2;
  cx = roomW <= vw ? (roomW - vw) / 2 : Math.max(0, Math.min(roomW - vw, cx));
  cy = roomH <= vh ? (roomH - vh) / 2 : Math.max(0, Math.min(roomH - vh, cy));
  view.camX = cx;
  view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#16100d";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const time = g.time || 0;
  const nowMs = Date.now();

  // Ambient stove steam particle emission
  if (Math.random() < 0.06) {
    if (kitchenParticles.length > 60) kitchenParticles.shift();
    kitchenParticles.push({
      x: (3.2 + Math.random() * 3.8) * TILE_SIZE,
      y: 2.35 * TILE_SIZE,
      emoji: Math.random() < 0.6 ? "💨" : "🔥",
      vy: -12,
      bornAt: nowMs,
      ttl: 950
    });
  }

  // 1. Checkered Warm Kitchen Tile Floor
  for (let ty = 0; ty < KITCHEN_H; ty++) {
    for (let tx = 0; tx < KITCHEN_W; tx++) {
      const px = tx * TILE_SIZE;
      const py = ty * TILE_SIZE;
      if (ty < 2 || ty === KITCHEN_H - 1 || tx === 0 || tx === KITCHEN_W - 1) {
        if (ty === KITCHEN_H - 1 && (tx === 8 || tx === 9 || tx === 10)) {
          ctx.fillStyle = (tx + ty) % 2 === 0 ? "#e8d8c3" : "#d9c2a3";
        } else {
          ctx.fillStyle = ty < 2 ? "#422719" : "#261710";
        }
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        if (ty === 1) {
          // Terracotta brick & white tile backsplash
          ctx.fillStyle = tx % 2 === 0 ? "#8e3b24" : "#7c321d";
          ctx.fillRect(px + 1, py + 2, TILE_SIZE - 2, TILE_SIZE - 6);
          ctx.fillStyle = "#4d2717";
          ctx.fillRect(px, py + TILE_SIZE - 4, TILE_SIZE, 4);
        }
      } else {
        ctx.fillStyle = (tx + ty) % 2 === 0 ? "#e6d6c1" : "#cbb397";
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = "rgba(90, 58, 36, 0.14)";
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);
      }
    }
  }

  // Hanging Copper Pans Rack on Back Wall
  ctx.fillStyle = "#59331a";
  ctx.fillRect(2.3 * TILE_SIZE, 0.9 * TILE_SIZE, 5.2 * TILE_SIZE, 4);
  for (let i = 0; i < 4; i++) {
    drawEmoji(ctx, i % 2 === 0 ? "🍳" : "🥘", (2.9 + i * 1.3) * TILE_SIZE, 1.3 * TILE_SIZE, 14);
  }
  ctx.fillStyle = "#ffe082";
  ctx.font = `800 10px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.fillText(`🍳 ${t("kitchen.roomTitle").toUpperCase()}`, 9.0 * TILE_SIZE, 0.72 * TILE_SIZE);

  // Spice & Ingredient Pantry Shelves behind Chef
  ctx.fillStyle = "#5c3318";
  ctx.fillRect(10.2 * TILE_SIZE, 0.6 * TILE_SIZE, 4.6 * TILE_SIZE, 6);
  ctx.fillRect(10.2 * TILE_SIZE, 1.25 * TILE_SIZE, 4.6 * TILE_SIZE, 5);
  ["🍅", "🥕", "🧄", "🌿", "🧂", "🍯"].forEach((em, idx) => {
    drawEmoji(ctx, em, (10.7 + idx * 0.72) * TILE_SIZE, 0.95 * TILE_SIZE, 12);
  });

  // Exit Mat back to Restaurant Dining Hall
  ctx.fillStyle = "rgba(245,197,24,0.25)";
  ctx.fillRect(7.9 * TILE_SIZE, (KITCHEN_H - 1.15) * TILE_SIZE, 2.2 * TILE_SIZE, TILE_SIZE * 0.9);
  drawBadge(ctx, `🚪 ${t("kitchen.backToDining")}`, 9.0 * TILE_SIZE, (KITCHEN_H - 0.55) * TILE_SIZE, "rgba(18,12,10,0.9)", "#f5c518", "#f5c518");

  // 2. Depth-Sorted Entities
  const entities = [];

  // Chef Mateus standing naturally in front of the prep counter so he is fully visible
  const chefEmotion = getNpcEmotion(KITCHEN_CHEF, nowMs);
  entities.push({
    y: (KITCHEN_CHEF.y + 0.95) * TILE_SIZE,
    draw: () => drawCharacter(ctx, KITCHEN_CHEF.x * TILE_SIZE, KITCHEN_CHEF.y * TILE_SIZE, KITCHEN_CHEF.look, {
      dir: KITCHEN_CHEF.dir, phase: time * 0.7, moving: false, emotion: chefEmotion, npcRole: "chef"
    })
  });

  // Back Kitchen Line (Left: Glowing Industrial Wood-Fired Stove, Right: Pantry Prep Counter)
  entities.push({
    y: 3.7 * TILE_SIZE,
    draw: () => {
      // Industrial Stove & Simmering Pots (tx = 2..8, ty = 2.0..3.6)
      const sx = 2.0 * TILE_SIZE;
      const sy = 2.05 * TILE_SIZE;
      const sw = 6.0 * TILE_SIZE;
      const sh = 1.55 * TILE_SIZE;
      ctx.fillStyle = "#2d343d";
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = "#525e6b";
      ctx.fillRect(sx, sy, sw, TILE_SIZE * 0.65);
      ctx.strokeStyle = "#161a1f";
      ctx.lineWidth = 2;
      ctx.strokeRect(sx, sy, sw, sh);

      // Enhanced Oven Firebox Glow & Flickering Flames
      const firePulse = 0.78 + Math.sin(time * 9.5) * 0.22;
      ctx.fillStyle = `rgba(255, 100, 18, ${firePulse.toFixed(2)})`;
      ctx.fillRect(sx + 16, sy + TILE_SIZE * 0.82, 64, 18);
      ctx.strokeStyle = "#111";
      ctx.strokeRect(sx + 16, sy + TILE_SIZE * 0.82, 64, 18);
      drawEmoji(ctx, "🔥", sx + 36, sy + TILE_SIZE * 1.08, 15);
      drawEmoji(ctx, "🔥", sx + 64, sy + TILE_SIZE * 1.08, 15);

      // Simmering Copper Pots, Skillets, Whisks & Ladles on Stove Top
      drawEmoji(ctx, "🍲", sx + 52, sy + 10, 21);
      drawEmoji(ctx, "🍳", sx + 120, sy + 11, 20);
      drawEmoji(ctx, "🥄", sx + 90, sy + 12, 14);

      drawBadge(ctx, `🔥 ${t("kitchen.stoveLabel")}`, sx + sw / 2, sy - 9, "rgba(26,14,10,0.9)", "#ffb86c", "#f5c518");

      // Right Prep Counter in front of Chef Mateus (tx = 9.5..15.8)
      const px = 9.2 * TILE_SIZE;
      const pw = 6.6 * TILE_SIZE;
      ctx.fillStyle = "#8a5329";
      ctx.fillRect(px, sy + 4, pw, sh - 4);
      ctx.fillStyle = "#d9c8b4";
      ctx.fillRect(px, sy, pw, TILE_SIZE * 0.65);
      ctx.strokeStyle = "#3d220e";
      ctx.lineWidth = 1.8;
      ctx.strokeRect(px, sy, pw, sh);
      drawEmoji(ctx, "🥗", px + 36, sy + 12, 16);
      drawEmoji(ctx, "🔪", px + pw - 42, sy + 12, 15);
      drawEmoji(ctx, "🧄", px + pw / 2, sy + 12, 14);
    }
  });

  // Center Butcher-Block Prep Island (tx = 7..9, ty = 7)
  entities.push({
    y: 7.7 * TILE_SIZE,
    draw: () => {
      const ix = 7.0 * TILE_SIZE;
      const iy = 6.95 * TILE_SIZE;
      const iw = 3.0 * TILE_SIZE;
      const ih = 0.95 * TILE_SIZE;
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(ix + 4, iy + ih - 2, iw - 8, 8);
      ctx.fillStyle = "#704220";
      ctx.fillRect(ix, iy + 8, iw, ih - 4);
      ctx.fillStyle = "#c99563";
      ctx.fillRect(ix, iy, iw, ih - 10);
      ctx.strokeStyle = "#3d220e";
      ctx.lineWidth = 1.6;
      ctx.strokeRect(ix, iy, iw, ih);
      drawEmoji(ctx, "🥖", ix + 24, iy + 11, 14);
      drawEmoji(ctx, "🧀", ix + 68, iy + 11, 14);
    }
  });

  // Right Passa-Pratos / Service Pass Counter (to send cooked dishes to the Restaurant!)
  entities.push({
    y: 8.8 * TILE_SIZE,
    draw: () => {
      const rx = 13.05 * TILE_SIZE;
      const ry = 6.1 * TILE_SIZE;
      const rw = 3.8 * TILE_SIZE;
      const rh = 3.7 * TILE_SIZE;
      ctx.fillStyle = "#5c3318";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.fillStyle = "#e8d7c1";
      ctx.fillRect(rx, ry, rw * 0.45, rh);
      ctx.strokeStyle = "#3b1d0c";
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);

      // Glowing Dining Pass Hatch
      ctx.fillStyle = "rgba(255, 200, 96, 0.25)";
      ctx.fillRect(rx + rw * 0.48, ry + 18, rw * 0.44, rh - 36);
      ctx.strokeStyle = "#f5c518";
      ctx.strokeRect(rx + rw * 0.48, ry + 18, rw * 0.44, rh - 36);
      drawEmoji(ctx, "🍽️", rx + 26, ry + 34, 18);
      drawEmoji(ctx, "🍲", rx + 26, ry + 78, 18);
      drawBadge(ctx, `🍽️ ${t("kitchen.supplyPassLabel")}`, rx + rw * 0.45, ry - 10, "rgba(18,14,10,0.92)", "#f5c518", "#f5c518");
    }
  });

  // Remote players also cooking in kitchen
  for (const o of g.others) {
    if ((o.p.room || "world") !== "kitchen") continue;
    entities.push({
      y: o.p.dy * TILE_SIZE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE, o.p.look, {
        dir: o.p.d || "down",
        phase: o.p.phase,
        moving: !!o.p.m,
        action: getActivePlayerAction(o.p, nowMs),
        equipped: o.p.eq
      })
    });
  }

  // Local player
  const look = sanitizeLook(S.profile?.look);
  entities.push({
    y: g.me.y * TILE_SIZE,
    draw: () => drawCharacter(ctx, g.me.x * TILE_SIZE, g.me.y * TILE_SIZE, look, {
      dir: g.me.dir,
      phase: g.me.phase,
      moving: g.me.moving,
      action: getActivePlayerAction(g.me, nowMs),
      equipped: getLocalEquippedGear()
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "kitchen", TILE_SIZE, nowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "kitchen", nowMs);

  // Rising steam/sizzle particles
  for (let i = kitchenParticles.length - 1; i >= 0; i--) {
    const p = kitchenParticles[i];
    const age = (nowMs - p.bornAt) / p.ttl;
    if (age >= 1) {
      kitchenParticles.splice(i, 1);
      continue;
    }
    if (age < 0) continue;
    ctx.save();
    ctx.globalAlpha = 1 - age * age;
    drawEmoji(ctx, p.emoji, p.x, p.y + p.vy * age, 14);
    ctx.restore();
  }

  // Chef Mateus overlays & bubble
  drawNpcEmotionBadge(ctx, chefEmotion, KITCHEN_CHEF.x * TILE_SIZE, KITCHEN_CHEF.y * TILE_SIZE, nowMs, {
    dir: KITCHEN_CHEF.dir,
    seed: 1.2
  });
  drawBadge(
    ctx,
    t(KITCHEN_CHEF.nameKey),
    KITCHEN_CHEF.x * TILE_SIZE,
    KITCHEN_CHEF.y * TILE_SIZE - 54,
    "rgba(18,14,12,0.88)",
    "#ffffff",
    "#f5c518"
  );
  const bubble = getChefBubble(nowMs);
  if (bubble && drawSpeechBubble) {
    drawSpeechBubble(ctx, bubble.text, KITCHEN_CHEF.x * TILE_SIZE, KITCHEN_CHEF.y * TILE_SIZE - 68, bubble.alpha);
  }

  for (const o of g.others) {
    if ((o.p.room || "world") !== "kitchen") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }
}
