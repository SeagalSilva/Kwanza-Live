import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t, fmtNum } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { getActivePlayerAction, drawActionEffects } from "./actionFx.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";

export const GAMEMARKET_W = 22;
export const GAMEMARKET_H = 16;
export const GAMEMARKET_SPAWN = { x: 11, y: 13.4 };
export const GAMEMARKET_EXIT = { x: 11, y: 14.9 };

export const GAMEMARKET_STALLS = [
  {
    id: "buy",
    tab: "buy",
    x: 2.5,
    y: 9.2,
    w: 3.5,
    h: 0.85,
    labelKey: "gm.stallBuy",
    color: "#2ecc71",
    approach: { x: 4.25, y: 10.75 }
  },
  {
    id: "storage",
    tab: "storage",
    x: 9.0,
    y: 4.2,
    w: 4.0,
    h: 0.85,
    labelKey: "gm.stallStorage",
    color: "#3fa9f5",
    approach: { x: 11.0, y: 5.75 }
  },
  {
    id: "sell",
    tab: "sell",
    x: 16.0,
    y: 9.2,
    w: 3.5,
    h: 0.85,
    labelKey: "gm.stallSell",
    color: "#f5c518",
    approach: { x: 17.75, y: 10.75 }
  }
];

export const GAMEMARKET_NPCS = [
  {
    id: "npc_gm_buyer",
    nameKey: "gm.npcBuyName",
    stallId: "buy",
    x: 4.25,
    y: 9.28,
    dir: "down",
    look: { skin: 1, hairColor: 2, hairStyle: 1, shirt: 3 },
    emotions: ["coins", "happy", "chatty"],
    lines: ["gm.npcBuy1", "gm.npcBuy2"],
    offsetMs: 0
  },
  {
    id: "npc_gm_storage",
    nameKey: "gm.npcStorageName",
    stallId: "storage",
    x: 11.0,
    y: 4.28,
    dir: "down",
    look: { skin: 2, hairColor: 4, hairStyle: 0, shirt: 1 },
    emotions: ["alert", "idea", "happy"],
    lines: ["gm.npcStorage1", "gm.npcStorage2"],
    offsetMs: 13000
  },
  {
    id: "npc_gm_seller",
    nameKey: "gm.npcSellName",
    stallId: "sell",
    x: 17.75,
    y: 9.28,
    dir: "down",
    look: { skin: 3, hairColor: 0, hairStyle: 2, shirt: 2 },
    emotions: ["excited", "coins", "happy"],
    lines: ["gm.npcSell1", "gm.npcSell2"],
    offsetMs: 26000
  }
];

const NPC_CYCLE_MS = 40000;
const NPC_SHOW_MS = 5200;

function getNpcBubble(npc, nowMs) {
  const shifted = nowMs + npc.offsetMs;
  const cycleIdx = Math.floor(shifted / NPC_CYCLE_MS);
  const inCycle = shifted % NPC_CYCLE_MS;
  if (inCycle > NPC_SHOW_MS) return null;
  const remaining = NPC_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return { text: t(npc.lines[cycleIdx % npc.lines.length]), alpha };
}

function drawBadge(ctx, text, x, y, bg, fg, border = "#f5c518") {
  ctx.save();
  ctx.font = '700 10px system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
  const w = ctx.measureText(text).width + 12;
  const h = 18;
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, 5);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function drawCounterStructure(ctx, st) {
  const sx = st.x * TILE;
  const sy = st.y * TILE;
  const sw = st.w * TILE;
  const sh = st.h * TILE;

  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(sx + 3, sy + sh - 2, sw - 2, 7);

  ctx.fillStyle = "#4d2f18";
  ctx.fillRect(sx, sy + 7, sw, Math.max(10, sh - 7));
  ctx.fillStyle = "#684122";
  ctx.fillRect(sx + 3, sy + 9, sw - 6, Math.max(6, sh - 13));

  ctx.fillStyle = st.color;
  ctx.fillRect(sx + 4, sy + sh - 4, sw - 8, 3);

  ctx.fillStyle = "#915d36";
  ctx.fillRect(sx - 2, sy, sw + 4, 10);
  ctx.strokeStyle = "#3a2110";
  ctx.lineWidth = 1.3;
  ctx.strokeRect(sx - 2, sy, sw + 4, 10);

  ctx.save();
  ctx.font = '14px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const propIcons = st.id === "buy"
    ? ["🛒", "🌱"]
    : st.id === "storage"
      ? ["📦", "🔐"]
      : ["💰", "⚖️"];
  ctx.fillText(propIcons[0], sx + sw * 0.22, sy + 2);
  ctx.fillText(propIcons[1], sx + sw * 0.78, sy + 2);
  ctx.restore();
}

function drawDecorCrates(ctx) {
  const clusters = [
    { x: 2.2, y: 2.4, icons: ["🌾", "🥕"] },
    { x: 18.2, y: 2.4, icons: ["🪨", "🪵"] }
  ];
  for (const c of clusters) {
    const px = c.x * TILE;
    const py = c.y * TILE;
    ctx.fillStyle = "#5c3b20";
    ctx.fillRect(px, py, TILE * 1.4, TILE * 0.9);
    ctx.strokeStyle = "#331e0e";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(px, py, TILE * 1.4, TILE * 0.9);
    ctx.fillStyle = "#7a502d";
    ctx.fillRect(px + 3, py + 3, TILE * 1.4 - 6, TILE * 0.9 - 6);
    ctx.save();
    ctx.font = '13px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(c.icons[0], px + TILE * 0.42, py + TILE * 0.45);
    ctx.fillText(c.icons[1], px + TILE * 0.98, py + TILE * 0.45);
    ctx.restore();
  }
}

export function isGameMarketBlocked(tx, ty) {
  if (tx < 1 || ty < 1 || tx >= GAMEMARKET_W - 1 || ty >= GAMEMARKET_H - 1) {
    if (ty === GAMEMARKET_H - 1 && (tx === 10 || tx === 11 || tx === 12)) return false;
    return true;
  }
  if (ty <= 1) return true;
  if (ty === 2 && ((tx >= 2 && tx <= 3) || (tx >= 18 && tx <= 19))) return true;
  for (const s of GAMEMARKET_STALLS) {
    if (
      tx >= Math.floor(s.x) &&
      tx < Math.ceil(s.x + s.w) &&
      ty >= Math.floor(s.y) &&
      ty < Math.ceil(s.y + s.h)
    ) {
      return true;
    }
  }
  return false;
}

export function enterGameMarketRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "gameMarket";
  me.x = GAMEMARKET_SPAWN.x;
  me.y = GAMEMARKET_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  toast(t("gm.welcomeRoom"), "good");
  checkAndTriggerRoomTutorial("gameMarket");
}

export function exitGameMarketRoom(me, exitBuilding) {
  S.room = "world";
  if (exitBuilding) {
    me.x = exitBuilding.front.x;
    me.y = exitBuilding.front.y + 0.6;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
}

export function computeGameMarketFocus(me) {
  for (const st of GAMEMARKET_STALLS) {
    if (Math.hypot(me.x - st.approach.x, me.y - st.approach.y) < 1.75) {
      return { kind: "stall", stall: st };
    }
  }
  for (const npc of GAMEMARKET_NPCS) {
    if (Math.hypot(me.x - npc.x, me.y - npc.y) < 2.15) {
      return { kind: "npc", npc };
    }
  }
  if (Math.hypot(me.x - GAMEMARKET_EXIT.x, me.y - GAMEMARKET_EXIT.y) < 1.85) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelGameMarket(f) {
  if (!f) return null;
  if (f.kind === "exit") return t("forest.exitToTown");
  if (f.kind === "stall") return t(f.stall.labelKey);
  if (f.kind === "npc") {
    const st = f.npc?.stallId ? GAMEMARKET_STALLS.find((x) => x.id === f.npc.stallId) : null;
    return st ? t(st.labelKey) : t("act.open", { place: t("place.gameMarket") });
  }
  return null;
}

export function performGameMarketAction(f, handleLeave, openMarketFn = null) {
  if (!f) return;
  if (f.kind === "exit") {
    handleLeave();
    return;
  }
  if (f.kind === "stall") {
    playEnterBuilding();
    if (openMarketFn) openMarketFn(f.stall.tab || "buy");
    return;
  }
  if (f.kind === "npc") {
    playEnterBuilding();
    if (openMarketFn) openMarketFn(f.npc?.stallId || "buy");
  }
}

export function handleGameMarketTap(wx, wy, me) {
  if (wy >= GAMEMARKET_H - 1.8 && wx >= 9.2 && wx <= 12.8) {
    me.target = { x: GAMEMARKET_EXIT.x, y: GAMEMARKET_EXIT.y - 0.2 };
    me.pending = { kind: "exit" };
    return;
  }
  for (const st of GAMEMARKET_STALLS) {
    if (wx >= st.x - 0.35 && wx <= st.x + st.w + 0.35 && wy >= st.y - 1.15 && wy <= st.y + st.h + 0.35) {
      me.target = { ...st.approach };
      me.pending = { kind: "stall", stall: st };
      return;
    }
  }
  for (const npc of GAMEMARKET_NPCS) {
    if (Math.hypot(wx - npc.x, wy - npc.y) < 1.6) {
      const st = npc.stallId ? GAMEMARKET_STALLS.find((x) => x.id === npc.stallId) : null;
      if (st) {
        me.target = { ...st.approach };
        me.pending = { kind: "stall", stall: st };
      } else {
        me.target = { x: npc.x, y: npc.y + 1.5 };
        me.pending = { kind: "npc", npc };
      }
      return;
    }
  }
  const clampedX = Math.max(1.35, Math.min(GAMEMARKET_W - 1.35, wx));
  const clampedY = Math.max(2.35, Math.min(GAMEMARKET_H - 1.35, wy));
  me.target = { x: clampedX, y: clampedY };
  me.pending = null;
}

export function tickGameMarketPending(me, handleLeave, openMarketFn = null) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit" && Math.hypot(me.x - GAMEMARKET_EXIT.x, me.y - GAMEMARKET_EXIT.y) <= 1.2) {
    me.pending = null;
    me.target = null;
    handleLeave();
    return;
  }
  if (p.kind === "stall" && Math.hypot(me.x - p.stall.approach.x, me.y - p.stall.approach.y) <= 1.15) {
    const tabId = p.stall.tab || "buy";
    me.pending = null;
    me.target = null;
    me.dir = "up";
    playEnterBuilding();
    if (openMarketFn) openMarketFn(tabId);
    return;
  }
  if (p.kind === "npc" && Math.hypot(me.x - p.npc.x, me.y - (p.npc.y + 1.5)) <= 1.25) {
    const tabId = p.npc?.stallId || "buy";
    me.pending = null;
    me.target = null;
    me.dir = "up";
    playEnterBuilding();
    if (openMarketFn) openMarketFn(tabId);
  }
}

export function renderGameMarketRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom;
  const vh = ch / zoom;
  const worldW = GAMEMARKET_W * TILE;
  const worldH = GAMEMARKET_H * TILE;

  let cx = g.me.x * TILE - vw / 2;
  let cy = g.me.y * TILE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx;
  view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#111b15";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  for (let ty = 0; ty < GAMEMARKET_H; ty++) {
    for (let tx = 0; tx < GAMEMARKET_W; tx++) {
      const x = tx * TILE;
      const y = ty * TILE;
      const isDoor = ty === GAMEMARKET_H - 1 && (tx === 10 || tx === 11 || tx === 12);
      const isWall = tx === 0 || tx === GAMEMARKET_W - 1 || ty <= 1 || (ty === GAMEMARKET_H - 1 && !isDoor);
      if (isWall) {
        ctx.fillStyle = ty <= 1 ? "#372719" : "#281b10";
        ctx.fillRect(x, y, TILE, TILE);
      } else if (isDoor) {
        ctx.fillStyle = "#7b5433";
        ctx.fillRect(x, y, TILE, TILE);
      } else {
        ctx.fillStyle = (tx + ty) % 2 ? "#c7ab84" : "#bd9f77";
        ctx.fillRect(x, y, TILE, TILE);
      }
    }
  }

  // Central green-gold carpet runner leading to Market Storage & side wings
  ctx.fillStyle = "rgba(33, 118, 69, 0.34)";
  ctx.fillRect(9.5 * TILE, 5.2 * TILE, 3 * TILE, (GAMEMARKET_H - 6.4) * TILE);
  ctx.strokeStyle = "rgba(245, 197, 24, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(9.5 * TILE, 5.2 * TILE, 3 * TILE, (GAMEMARKET_H - 6.4) * TILE);

  drawDecorCrates(ctx);

  const storedTotal = Object.values(S.save?.marketStorage || {}).reduce((acc, q) => acc + (Number(q) || 0), 0);

  // Exit badge
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 11 * TILE, (GAMEMARKET_H - 0.55) * TILE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  const nowMs = Date.now();
  const timeSec = g.time || (nowMs / 1000);
  const entities = [];

  for (const st of GAMEMARKET_STALLS) {
    entities.push({
      y: (st.y + st.h) * TILE,
      draw: () => drawCounterStructure(ctx, st)
    });
  }

  const npcEmotions = new Map();
  for (let i = 0; i < GAMEMARKET_NPCS.length; i++) {
    const npc = GAMEMARKET_NPCS[i];
    const emo = getNpcEmotion(npc, nowMs);
    npcEmotions.set(npc.id, emo);
    entities.push({
      y: npc.y * TILE,
      draw: () => drawCharacter(ctx, npc.x * TILE, npc.y * TILE, npc.look, {
        dir: npc.dir,
        phase: timeSec * 0.7 + i * 1.1,
        emotion: emo,
        npcRole: "market"
      })
    });
  }

  const look = sanitizeLook(S.profile?.look);
  for (const o of g.others) {
    if ((o.p.room || "world") !== "gameMarket") continue;
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, {
        dir: o.p.d || "down",
        phase: o.p.phase,
        moving: !!o.p.m,
        action: getActivePlayerAction(o.p, nowMs),
        equipped: o.p.eq
      })
    });
  }

  entities.push({
    y: g.me.y * TILE,
    draw: () => drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, {
      dir: g.me.dir,
      phase: g.me.phase,
      moving: g.me.moving,
      action: getActivePlayerAction(g.me, nowMs),
      equipped: getLocalEquippedGear()
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "gameMarket", TILE, nowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "gameMarket", nowMs);

  for (const st of GAMEMARKET_STALLS) {
    const extra = st.id === "storage" && storedTotal > 0 ? ` (${fmtNum(storedTotal)})` : "";
    drawBadge(ctx, `${t(st.labelKey)}${extra}`, (st.x + st.w / 2) * TILE, st.y * TILE - 72, "rgba(18,14,12,0.92)", "#ffffff", st.color);
  }

  for (let i = 0; i < GAMEMARKET_NPCS.length; i++) {
    const npc = GAMEMARKET_NPCS[i];
    const emo = npcEmotions.get(npc.id);
    const label = t(npc.nameKey);
    const borderCol = GAMEMARKET_STALLS.find((x) => x.id === npc.stallId)?.color || "#f5c518";
    drawNpcEmotionBadge(ctx, emo, npc.x * TILE, npc.y * TILE, nowMs, { dir: npc.dir, seed: i * 1.7 });
    drawBadge(ctx, label, npc.x * TILE, npc.y * TILE - 50, "rgba(18,14,12,0.88)", "#ffffff", borderCol);
    const bubble = getNpcBubble(npc, nowMs);
    if (bubble && drawSpeechBubble) {
      drawSpeechBubble(ctx, bubble.text, npc.x * TILE, npc.y * TILE - 84, bubble.alpha);
    }
  }

  for (const o of g.others) {
    if ((o.p.room || "world") !== "gameMarket") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE, o.p.dy * TILE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }
}
