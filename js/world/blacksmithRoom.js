// Walkable interior room for the Blacksmith ("Ferreiro").
// Houses two crafting stations & a guiding NPC ("Mestre Ferreiro"):
// 1. Left Forge Area ("parts"): Smelt ores & carve timber into intermediate parts
// 2. Right Assembly Bench ("assemble"): Assemble Pickaxes & Axes from forged parts + equip
// 3. Center NPC ("Mestre Ferreiro"): Explains the 2-step forging -> assembly -> equip workflow
import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";

export const BLACKSMITH_W = 20;
export const BLACKSMITH_H = 14;
export const BLACKSMITH_SPAWN = { x: 10, y: 10.6 };
export const BLACKSMITH_EXIT = { x: 10, y: 13.0 };

export const BLACKSMITH_STATIONS = [
  {
    id: "parts",
    box: { x0: 2, y0: 2, x1: 7, y1: 5 },
    approach: { x: 4.8, y: 6.2 },
    bannerKey: "smith.stationParts",
    actionKey: "smith.openParts",
    tab: "parts"
  },
  {
    id: "assemble",
    box: { x0: 12, y0: 2, x1: 17, y1: 5 },
    approach: { x: 15.2, y: 6.2 },
    bannerKey: "smith.stationAssemble",
    actionKey: "smith.openAssemble",
    tab: "assemble"
  }
];

export const BLACKSMITH_NPC = {
  id: "npc_blacksmith",
  nameKey: "smith.npcName",
  x: 10.0,
  y: 4.2,
  approach: { x: 10.0, y: 6.2 },
  dir: "down",
  look: { skin: 2, hairColor: 0, hairStyle: 3, shirt: 0 },
  emotions: ["craft", "idea", "happy"],
  lines: ["smith.npcBubble1", "smith.npcBubble2", "smith.npcBubble3"]
};

const NPC_CYCLE_MS = 18000;
const NPC_SHOW_MS = 5600;

function getNpcBubble(nowMs) {
  const cycleIdx = Math.floor(nowMs / NPC_CYCLE_MS);
  const inCycle = nowMs % NPC_CYCLE_MS;
  if (inCycle > NPC_SHOW_MS) return null;
  const remaining = NPC_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return {
    text: t(BLACKSMITH_NPC.lines[cycleIdx % BLACKSMITH_NPC.lines.length]),
    alpha
  };
}

export function isBlacksmithBlocked(tx, ty) {
  if (tx < 1 || ty < 2 || tx >= BLACKSMITH_W - 1 || ty >= BLACKSMITH_H - 1) {
    if (ty === BLACKSMITH_H - 1 && (tx === 9 || tx === 10 || tx === 11)) return false;
    return true;
  }
  // Left Forge Furnace & Timber Bench
  if (ty <= 5 && tx >= 2 && tx <= 7) return true;
  // Center NPC Lectern / Display
  if (ty <= 5 && tx >= 9 && tx <= 11) return true;
  // Right Anvil & Assembly Workbench
  if (ty <= 5 && tx >= 12 && tx <= 17) return true;
  // Decorative barrels / coal crates in bottom corners
  if ((tx === 1 || tx === BLACKSMITH_W - 2) && (ty === 2 || ty === BLACKSMITH_H - 2)) {
    return true;
  }
  return false;
}

export function enterBlacksmithRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "blacksmith";
  me.x = BLACKSMITH_SPAWN.x;
  me.y = BLACKSMITH_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  if (typeof document !== "undefined") {
    toast(t("smith.welcomeRoom"), "good", 4800);
    checkAndTriggerRoomTutorial("blacksmith");
  }
}

export function exitBlacksmithRoom(me, exitBuilding) {
  S.room = "world";
  if (exitBuilding) {
    me.x = exitBuilding.front.x;
    me.y = exitBuilding.front.y + 0.6;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
}

export function computeBlacksmithFocus(me) {
  for (const st of BLACKSMITH_STATIONS) {
    if (Math.hypot(me.x - st.approach.x, me.y - st.approach.y) < 1.85) {
      return { kind: "smithStation", station: st };
    }
  }
  if (
    Math.hypot(me.x - BLACKSMITH_NPC.approach.x, me.y - BLACKSMITH_NPC.approach.y) < 1.8 ||
    Math.hypot(me.x - BLACKSMITH_NPC.x, me.y - BLACKSMITH_NPC.y) < 2.2
  ) {
    return { kind: "smithNpc" };
  }
  if (Math.hypot(me.x - BLACKSMITH_EXIT.x, me.y - BLACKSMITH_EXIT.y) < 1.8) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelBlacksmith(f) {
  if (!f) return null;
  if (f.kind === "exit") return t("cas.exitRoom");
  if (f.kind === "smithNpc") return `💬 ${t("smith.talkNpc")}`;
  if (f.kind === "smithStation") {
    return f.station.id === "parts"
      ? `🔥 ${t(f.station.actionKey)}`
      : `⚒️ ${t(f.station.actionKey)}`;
  }
  return null;
}

export function performBlacksmithAction(f, handleLeaveBlacksmith, openBlacksmithHandlers) {
  if (!f) return;
  if (f.kind === "exit") {
    handleLeaveBlacksmith();
    return;
  }
  const invoke = (tab) => {
    if (!openBlacksmithHandlers) return;
    if (typeof openBlacksmithHandlers === "function") {
      openBlacksmithHandlers({ tab });
      return;
    }
    if (tab === "guide" && openBlacksmithHandlers.guide) return openBlacksmithHandlers.guide();
    if (tab === "assemble" && openBlacksmithHandlers.assemble) return openBlacksmithHandlers.assemble();
    if (tab === "parts" && openBlacksmithHandlers.parts) return openBlacksmithHandlers.parts();
  };
  if (f.kind === "smithNpc") {
    playEnterBuilding();
    invoke("guide");
    return;
  }
  if (f.kind === "smithStation" && f.station) {
    playEnterBuilding();
    invoke(f.station.tab);
  }
}

export function handleBlacksmithTap(wx, wy, me) {
  // Exit mat
  if (wy >= BLACKSMITH_H - 1.8 && wx >= 8.2 && wx <= 11.8) {
    me.target = { x: BLACKSMITH_EXIT.x, y: BLACKSMITH_EXIT.y - 0.3 };
    me.pending = { kind: "exit" };
    return;
  }

  // Forge / Assembly Stations
  for (const st of BLACKSMITH_STATIONS) {
    const b = st.box;
    if (wx >= b.x0 - 0.3 && wx <= b.x1 + 1.2 && wy >= 1.8 && wy <= 5.9) {
      me.target = { x: st.approach.x, y: st.approach.y };
      me.pending = { kind: "smithStation", station: st };
      return;
    }
  }

  // Mestre Ferreiro NPC
  if (wx >= 8.6 && wx <= 11.4 && wy >= 2.0 && wy <= 5.8) {
    me.target = { x: BLACKSMITH_NPC.approach.x, y: BLACKSMITH_NPC.approach.y };
    me.pending = { kind: "smithNpc" };
    return;
  }

  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickBlacksmithPending(me, handleLeaveBlacksmith, openBlacksmithHandlers) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit") {
    if (Math.hypot(me.x - BLACKSMITH_EXIT.x, me.y - BLACKSMITH_EXIT.y) <= 1.2) {
      me.pending = null;
      me.target = null;
      handleLeaveBlacksmith();
    }
    return;
  }
  if (p.kind === "smithNpc") {
    if (Math.hypot(me.x - BLACKSMITH_NPC.approach.x, me.y - BLACKSMITH_NPC.approach.y) <= 1.05) {
      me.pending = null;
      me.target = null;
      me.dir = "up";
      performBlacksmithAction(p, handleLeaveBlacksmith, openBlacksmithHandlers);
    }
    return;
  }
  if (p.kind === "smithStation" && p.station) {
    if (Math.hypot(me.x - p.station.approach.x, me.y - p.station.approach.y) <= 1.05) {
      me.pending = null;
      me.target = null;
      me.dir = "up";
      performBlacksmithAction(p, handleLeaveBlacksmith, openBlacksmithHandlers);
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

export function renderBlacksmithRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const worldW = BLACKSMITH_W * TILE_SIZE, worldH = BLACKSMITH_H * TILE_SIZE;

  let cx = g.me.x * TILE_SIZE - vw / 2, cy = g.me.y * TILE_SIZE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#16110e";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const time = g.time || 0;

  // Stone flagstone floor & soot-warm brick walls
  for (let ty = 0; ty < BLACKSMITH_H; ty++) {
    for (let tx = 0; tx < BLACKSMITH_W; tx++) {
      const x = tx * TILE_SIZE, y = ty * TILE_SIZE;
      const isDoor = ty === BLACKSMITH_H - 1 && (tx === 9 || tx === 10 || tx === 11);
      const isWall = tx === 0 || BLACKSMITH_W - 1 === tx || ty === 0 || ty === 1 || (ty === BLACKSMITH_H - 1 && !isDoor);

      if (isWall) {
        ctx.fillStyle = ty <= 1 ? "#3a2a24" : "#2c201b";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        // Brick mortar lines
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(x, y + TILE_SIZE * 0.48, TILE_SIZE, 1.5);
        ctx.fillRect(x + TILE_SIZE * 0.5, y, 1.5, TILE_SIZE * 0.48);
        // Wall torches
        if (ty === 1 && (tx === 2 || tx === 8 || tx === 12 || tx === 17)) {
          const glow = 0.25 + 0.08 * Math.sin(time * 7 + tx);
          ctx.fillStyle = `rgba(255, 130, 30, ${glow})`;
          ctx.beginPath();
          ctx.arc(x + TILE_SIZE * 0.5, y + TILE_SIZE * 0.5, 16, 0, Math.PI * 2);
          ctx.fill();
          drawEmoji(ctx, "🔥", x + TILE_SIZE * 0.5, y + TILE_SIZE * 0.5, 14);
        }
      } else if (isDoor) {
        ctx.fillStyle = "#7d4f2a";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
      } else {
        ctx.fillStyle = (tx + ty) % 2 ? "#474340" : "#3f3b38";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = "rgba(0,0,0,0.08)";
        ctx.fillRect(x, y + TILE_SIZE - 1, TILE_SIZE, 1);
      }
    }
  }

  // Warm ambient forge glow on floor (left side)
  const forgePulse = 0.22 + 0.06 * Math.sin(time * 6);
  const grad = ctx.createRadialGradient(4.5 * TILE_SIZE, 4.6 * TILE_SIZE, 12, 4.5 * TILE_SIZE, 5.2 * TILE_SIZE, 3.8 * TILE_SIZE);
  grad.addColorStop(0, `rgba(255, 118, 28, ${forgePulse})`);
  grad.addColorStop(1, "rgba(255, 118, 28, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(1 * TILE_SIZE, 2 * TILE_SIZE, 8 * TILE_SIZE, 7 * TILE_SIZE);

  // Center stone runner carpet
  ctx.fillStyle = "#6e291d";
  ctx.fillRect(8.6 * TILE_SIZE, 6.2 * TILE_SIZE, 2.8 * TILE_SIZE, 6.3 * TILE_SIZE);
  ctx.strokeStyle = "#f5c518";
  ctx.lineWidth = 1.8;
  ctx.strokeRect(8.7 * TILE_SIZE, 6.3 * TILE_SIZE, 2.6 * TILE_SIZE, 6.1 * TILE_SIZE);

  // Station floor mats & overhead signboards
  for (const st of BLACKSMITH_STATIONS) {
    const isParts = st.id === "parts";
    const col = isParts ? "#ff7a29" : "#f5c518";
    ctx.fillStyle = isParts ? "rgba(255, 122, 41, 0.2)" : "rgba(245, 197, 24, 0.18)";
    ctx.fillRect((st.approach.x - 1.1) * TILE_SIZE, (st.approach.y - 0.5) * TILE_SIZE, 2.2 * TILE_SIZE, TILE_SIZE);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.2;
    ctx.strokeRect((st.approach.x - 1.1) * TILE_SIZE, (st.approach.y - 0.5) * TILE_SIZE, 2.2 * TILE_SIZE, TILE_SIZE);

    const cxMat = ((st.box.x0 + st.box.x1 + 1) / 2) * TILE_SIZE;
    const prefix = isParts ? "🔥" : "⚒️";
    drawBadge(ctx, `${prefix} ${t(st.bannerKey)}`, cxMat, 1.75 * TILE_SIZE, "rgba(18,14,12,0.92)", "#ffffff", col);
  }

  // NPC interactive mat
  ctx.fillStyle = "rgba(89, 209, 122, 0.16)";
  ctx.fillRect((BLACKSMITH_NPC.approach.x - 0.9) * TILE_SIZE, (BLACKSMITH_NPC.approach.y - 0.5) * TILE_SIZE, 1.8 * TILE_SIZE, TILE_SIZE);

  // Exit mat
  ctx.fillStyle = "rgba(245,197,24,0.22)";
  ctx.fillRect(8.8 * TILE_SIZE, (BLACKSMITH_H - 1.15) * TILE_SIZE, 2.4 * TILE_SIZE, TILE_SIZE * 0.9);
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 10 * TILE_SIZE, (BLACKSMITH_H - 0.55) * TILE_SIZE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  const entities = [];

  // Corner props: coal piles & water/iron barrels
  const props = [
    [1.5, 2.5, "🪨"],
    [BLACKSMITH_W - 1.5, 2.5, "🪵"],
    [1.5, BLACKSMITH_H - 1.5, "🛢️"],
    [BLACKSMITH_W - 1.5, BLACKSMITH_H - 1.5, "🛢️"]
  ];
  for (const [px, py, icon] of props) {
    entities.push({
      y: py * TILE_SIZE,
      draw: () => drawEmoji(ctx, icon, px * TILE_SIZE, py * TILE_SIZE, 23)
    });
  }

  // Left Station: Brick Smelter Furnace + Timber Bench
  entities.push({
    y: 4.9 * TILE_SIZE,
    draw: () => {
      const fx = 2.2 * TILE_SIZE;
      const fy = 2.4 * TILE_SIZE;
      const fw = 2.6 * TILE_SIZE;
      const fh = 2.6 * TILE_SIZE;
      // Stone chimney & smelter body
      ctx.fillStyle = "#4d4542";
      ctx.fillRect(fx, fy, fw, fh);
      ctx.strokeStyle = "#211b18";
      ctx.lineWidth = 2;
      ctx.strokeRect(fx, fy, fw, fh);
      ctx.fillStyle = "#36302e";
      ctx.fillRect(fx + fw * 0.25, fy - 12, fw * 0.5, 14);
      // Glowing hearth opening
      ctx.fillStyle = "#1c0b05";
      ctx.beginPath();
      ctx.roundRect(fx + fw * 0.22, fy + fh * 0.42, fw * 0.56, fh * 0.46, 8);
      ctx.fill();
      const flicker = 0.8 + 0.2 * Math.sin(time * 9);
      ctx.fillStyle = `rgba(255, 110, 20, ${flicker})`;
      ctx.beginPath();
      ctx.arc(fx + fw * 0.5, fy + fh * 0.72, 16, 0, Math.PI, true);
      ctx.fill();
      ctx.fillStyle = "#ffd645";
      ctx.beginPath();
      ctx.arc(fx + fw * 0.5, fy + fh * 0.75, 9, 0, Math.PI, true);
      ctx.fill();

      // Adjacent Wood & Ingot Workbench
      const bx = 5.0 * TILE_SIZE;
      const by = 4.0 * TILE_SIZE;
      const bw = 2.5 * TILE_SIZE;
      const bh = 1.0 * TILE_SIZE;
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(bx + 3, by + bh - 2, bw, 7);
      ctx.fillStyle = "#5c3a21";
      ctx.fillRect(bx, by + 8, bw, bh - 8);
      ctx.fillStyle = "#8a5a32";
      ctx.fillRect(bx - 2, by, bw + 4, 12);
      ctx.strokeStyle = "#3d2514";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx - 2, by, bw + 4, 12);
      drawEmoji(ctx, "🪵", bx + bw * 0.28, by + 2, 18);
      drawEmoji(ctx, "⚙️", bx + bw * 0.72, by + 2, 17);
    }
  });

  // Right Station: Iron Anvil & Tool Assembly Workbench
  entities.push({
    y: 4.9 * TILE_SIZE,
    draw: () => {
      // Heavy Anvil on oak block
      const ax = 13.0 * TILE_SIZE;
      const ay = 3.6 * TILE_SIZE;
      ctx.fillStyle = "#6e4220";
      ctx.fillRect(ax + 4, ay + 18, 28, 22);
      ctx.strokeStyle = "#331b09";
      ctx.strokeRect(ax + 4, ay + 18, 28, 22);
      // Anvil iron body
      ctx.fillStyle = "#5d6773";
      ctx.beginPath();
      ctx.moveTo(ax - 2, ay + 10);
      ctx.lineTo(ax + 34, ay + 10);
      ctx.lineTo(ax + 42, ay + 15);
      ctx.lineTo(ax + 30, ay + 18);
      ctx.lineTo(ax + 26, ay + 24);
      ctx.lineTo(ax + 8, ay + 24);
      ctx.lineTo(ax + 8, ay + 17);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#1f242b";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Assembly Workbench
      const wx = 14.8 * TILE_SIZE;
      const wy = 4.0 * TILE_SIZE;
      const ww = 2.8 * TILE_SIZE;
      const wh = 1.0 * TILE_SIZE;
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(wx + 3, wy + wh - 2, ww, 7);
      ctx.fillStyle = "#4d3625";
      ctx.fillRect(wx, wy + 8, ww, wh - 8);
      ctx.fillStyle = "#7a583b";
      ctx.fillRect(wx - 2, wy, ww + 4, 12);
      ctx.strokeStyle = "#2b1c10";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(wx - 2, wy, ww + 4, 12);
      drawEmoji(ctx, "⛏️", wx + ww * 0.28, wy + 2, 18);
      drawEmoji(ctx, "🪓", wx + ww * 0.56, wy + 2, 18);
      drawEmoji(ctx, "📜", wx + ww * 0.82, wy + 2, 16);
    }
  });

  // Mestre Ferreiro NPC & small wooden instruction lectern
  const nowMs = Date.now();
  const smithEmotion = getNpcEmotion(BLACKSMITH_NPC, nowMs);
  entities.push({
    y: BLACKSMITH_NPC.y * TILE_SIZE,
    draw: () => drawCharacter(ctx, BLACKSMITH_NPC.x * TILE_SIZE, BLACKSMITH_NPC.y * TILE_SIZE, BLACKSMITH_NPC.look, {
      dir: BLACKSMITH_NPC.dir, phase: time * 0.7, moving: false, emotion: smithEmotion, npcRole: "blacksmith"
    })
  });
  entities.push({
    y: 5.0 * TILE_SIZE,
    draw: () => {
      const lx = 9.2 * TILE_SIZE;
      const ly = 4.45 * TILE_SIZE;
      ctx.fillStyle = "#5c3a21";
      ctx.fillRect(lx, ly + 6, 1.6 * TILE_SIZE, 16);
      ctx.fillStyle = "#916237";
      ctx.fillRect(lx - 2, ly, 1.6 * TILE_SIZE + 4, 10);
      ctx.strokeStyle = "#3d2514";
      ctx.lineWidth = 1.4;
      ctx.strokeRect(lx - 2, ly, 1.6 * TILE_SIZE + 4, 10);
      drawEmoji(ctx, "📋", 10 * TILE_SIZE, ly + 1, 16);
    }
  });

  // Players in blacksmith room
  const look = sanitizeLook(S.profile?.look);
  for (const o of g.others) {
    if ((o.p.room || "world") !== "blacksmith") continue;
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
  drawGroundDrops(ctx, "blacksmith", TILE_SIZE, nowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);

  // NPC Name tag, emotion & rotating explanatory speech bubble
  drawNpcEmotionBadge(ctx, smithEmotion, BLACKSMITH_NPC.x * TILE_SIZE, BLACKSMITH_NPC.y * TILE_SIZE, nowMs, {
    dir: BLACKSMITH_NPC.dir,
    seed: 0.9
  });
  drawBadge(
    ctx,
    t(BLACKSMITH_NPC.nameKey),
    BLACKSMITH_NPC.x * TILE_SIZE,
    BLACKSMITH_NPC.y * TILE_SIZE - 54,
    "rgba(18,14,12,0.88)",
    "#ffffff",
    "#f5c518"
  );
  const bubble = getNpcBubble(nowMs);
  if (bubble && drawSpeechBubble) {
    drawSpeechBubble(ctx, bubble.text, BLACKSMITH_NPC.x * TILE_SIZE, BLACKSMITH_NPC.y * TILE_SIZE - 66, bubble.alpha);
  }

  for (const o of g.others) {
    if ((o.p.room || "world") !== "blacksmith") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }
}
