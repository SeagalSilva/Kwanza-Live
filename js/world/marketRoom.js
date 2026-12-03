// Walkable interior room for the Players' Bazaar ("Mercado do Jogador") with separate Buy, Sell, Manage/Orders, and Billboard counters.
import { TILE } from "../config.js";
import { S } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { openPlayerMarket } from "../ui/modals/playerMarket.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getActivePlayerAction, drawActionEffects } from "./actionFx.js";

export const MARKET_ROOM_W = 20;
export const MARKET_ROOM_H = 14;
export const MARKET_ROOM_SPAWN = { x: 10, y: 11.5 };
export const MARKET_ROOM_EXIT = { x: 10, y: 12.9 };

export const MARKET_NPCS = [
  {
    id: "npc_merchant",
    name: "Mercador Silas",
    x: 10.0,
    y: 4.2,
    dir: "down",
    look: { skin: 2, hairColor: 1, hairStyle: 0, shirt: 2 },
    lines: ["market.npc1", "market.npc2", "market.npc3", "market.npc4"],
    offsetMs: 0
  }
];

const STALLS = [
  { id: "buy",       tab: "browse",    x: 3,  y: 6, w: 3, h: 2, labelKey: "market.stallBuy",       color: "#2ecc71", approach: { x: 6.7, y: 7.0 } },
  { id: "sell",      tab: "sell",      x: 14, y: 6, w: 3, h: 2, labelKey: "market.stallSell",      color: "#e67e22", approach: { x: 13.3, y: 7.0 } },
  { id: "manage",    tab: "orders",    x: 3,  y: 3, w: 3, h: 1.5, labelKey: "market.stallManage",  color: "#3498db", approach: { x: 4.5, y: 5.1 } },
  { id: "billboard", tab: "billboard", x: 14, y: 3, w: 3, h: 1.5, labelKey: "market.stallBillboard", color: "#f5c518", approach: { x: 15.5, y: 5.1 } }
];

const NPC_CYCLE_MS = 22000;
const NPC_SHOW_MS = 5500;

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
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

export function isMarketRoomBlocked(tx, ty) {
  if (tx < 1 || ty < 1 || tx >= MARKET_ROOM_W - 1 || ty >= MARKET_ROOM_H - 1) {
    if (ty === MARKET_ROOM_H - 1 && (tx === 9 || tx === 10 || tx === 11)) return false;
    return true;
  }
  if (ty <= 1) return true;
  for (const s of STALLS) {
    if (tx >= s.x && tx < s.x + s.w && ty >= Math.floor(s.y) && ty < Math.ceil(s.y + s.h)) return true;
  }
  if (Math.abs(tx - 10) <= 1 && (ty === 3 || ty === 4)) return true;
  return false;
}

export function enterMarketRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "marketRoom";
  me.x = MARKET_ROOM_SPAWN.x;
  me.y = MARKET_ROOM_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  toast(t("place.bazaar"), "good");
}

export function exitMarketRoom(me, exitBuilding) {
  S.room = "world";
  if (exitBuilding) {
    me.x = exitBuilding.front.x;
    me.y = exitBuilding.front.y + 0.6;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
}

export function computeMarketFocus(me) {
  for (const st of STALLS) {
    if (Math.hypot(me.x - st.approach.x, me.y - st.approach.y) < 1.65) {
      return { kind: "stall", stall: st };
    }
  }
  for (const npc of MARKET_NPCS) {
    if (Math.hypot(me.x - npc.x, me.y - npc.y) < 2.1) {
      return { kind: "npc", npc };
    }
  }
  if (Math.hypot(me.x - MARKET_ROOM_EXIT.x, me.y - MARKET_ROOM_EXIT.y) < 1.8) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelMarket(f) {
  if (!f) return null;
  if (f.kind === "exit") return t("forest.exitToTown");
  if (f.kind === "stall") return t(f.stall.labelKey);
  if (f.kind === "npc") return `🏪 ${t("act.open", { place: t("place.bazaar") })}`;
  return null;
}

export function performMarketAction(f, handleLeave) {
  if (!f) return;
  if (f.kind === "exit") {
    handleLeave();
    return;
  }
  if (f.kind === "stall") {
    playEnterBuilding();
    openPlayerMarket(f.stall.tab);
    return;
  }
  if (f.kind === "npc") {
    playEnterBuilding();
    openPlayerMarket("browse");
  }
}

export function handleMarketTap(wx, wy, me) {
  if (wy >= MARKET_ROOM_H - 1.8 && wx >= 8.2 && wx <= 11.8) {
    me.target = { x: MARKET_ROOM_EXIT.x, y: MARKET_ROOM_EXIT.y - 0.2 };
    me.pending = { kind: "exit" };
    return;
  }
  for (const st of STALLS) {
    if (wx >= st.x - 0.3 && wx <= st.x + st.w + 0.3 && wy >= st.y - 0.3 && wy <= st.y + st.h + 0.3) {
      me.target = { ...st.approach };
      me.pending = { kind: "stall", stall: st };
      return;
    }
  }
  for (const npc of MARKET_NPCS) {
    if (Math.hypot(wx - npc.x, wy - npc.y) < 1.6) {
      me.target = { x: npc.x, y: npc.y + 1.5 };
      me.pending = { kind: "npc", npc };
      return;
    }
  }
  const clampedX = Math.max(1.35, Math.min(MARKET_ROOM_W - 1.35, wx));
  const clampedY = Math.max(2.35, Math.min(MARKET_ROOM_H - 1.35, wy));
  me.target = { x: clampedX, y: clampedY };
  me.pending = null;
}

export function tickMarketPending(me, handleLeave) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit" && Math.hypot(me.x - MARKET_ROOM_EXIT.x, me.y - MARKET_ROOM_EXIT.y) <= 1.2) {
    me.pending = null; me.target = null; handleLeave();
    return;
  }
  if (p.kind === "stall" && Math.hypot(me.x - p.stall.approach.x, me.y - p.stall.approach.y) <= 1.1) {
    const tab = p.stall.tab;
    me.pending = null; me.target = null;
    playEnterBuilding();
    openPlayerMarket(tab);
    return;
  }
  if (p.kind === "npc" && Math.hypot(me.x - p.npc.x, me.y - (p.npc.y + 1.5)) <= 1.2) {
    me.pending = null; me.target = null; me.dir = "up";
    playEnterBuilding();
    openPlayerMarket("browse");
  }
}

export function renderMarketRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const worldW = MARKET_ROOM_W * TILE, worldH = MARKET_ROOM_H * TILE;

  let cx = g.me.x * TILE - vw / 2, cy = g.me.y * TILE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#121b15";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  for (let ty = 0; ty < MARKET_ROOM_H; ty++) {
    for (let tx = 0; tx < MARKET_ROOM_W; tx++) {
      const x = tx * TILE, y = ty * TILE;
      const isDoor = ty === MARKET_ROOM_H - 1 && (tx === 9 || tx === 10 || tx === 11);
      const isWall = tx === 0 || tx === MARKET_ROOM_W - 1 || ty <= 1 || (ty === MARKET_ROOM_H - 1 && !isDoor);
      if (isWall) {
        ctx.fillStyle = ty <= 1 ? "#3c2718" : "#2b1c11";
        ctx.fillRect(x, y, TILE, TILE);
      } else if (isDoor) {
        ctx.fillStyle = "#7a5332";
        ctx.fillRect(x, y, TILE, TILE);
      } else {
        ctx.fillStyle = (tx + ty) % 2 ? "#c4a47c" : "#b8976f";
        ctx.fillRect(x, y, TILE, TILE);
      }
    }
  }

  // Central Bazaar Carpet Runner
  ctx.fillStyle = "rgba(155, 34, 38, 0.38)";
  ctx.fillRect(8.5 * TILE, 5.2 * TILE, 3 * TILE, 7.6 * TILE);
  ctx.strokeStyle = "rgba(245, 197, 24, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(8.5 * TILE, 5.2 * TILE, 3 * TILE, 7.6 * TILE);

  // Exit badge
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 10 * TILE, (MARKET_ROOM_H - 0.55) * TILE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  const entities = [];
  for (const st of STALLS) {
    entities.push({
      y: (st.y + st.h) * TILE,
      draw: () => {
        const sx = st.x * TILE, sy = st.y * TILE, sw = st.w * TILE, sh = st.h * TILE;
        ctx.fillStyle = "rgba(0,0,0,0.22)";
        ctx.fillRect(sx + 4, sy + 6, sw, sh);
        ctx.fillStyle = "#5c3a21";
        ctx.fillRect(sx, sy, sw, sh);
        ctx.fillStyle = "#8a5732";
        ctx.fillRect(sx + 2, sy + 2, sw - 4, 8);
        ctx.fillStyle = st.color;
        ctx.fillRect(sx + 4, sy + sh - 7, sw - 8, 5);
      }
    });
  }

  for (const npc of MARKET_NPCS) {
    entities.push({
      y: npc.y * TILE,
      draw: () => drawCharacter(ctx, npc.x * TILE, npc.y * TILE, npc.look, { dir: npc.dir })
    });
  }

  const look = sanitizeLook(S.profile?.look);
  const actNowMs = Date.now();
  for (const o of g.others) {
    if ((o.p.room || "world") !== "marketRoom") continue;
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, {
        dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m, action: getActivePlayerAction(o.p, actNowMs)
      })
    });
  }
  entities.push({
    y: g.me.y * TILE,
    draw: () => drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, {
      dir: g.me.dir, phase: g.me.phase, moving: g.me.moving, action: getActivePlayerAction(g.me, actNowMs)
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawActionEffects(ctx, "marketRoom", actNowMs);

  for (const st of STALLS) {
    drawBadge(ctx, t(st.labelKey), (st.x + st.w / 2) * TILE, (st.y - 0.35) * TILE, "rgba(18,14,12,0.88)", "#ffffff", st.color);
  }

  const nowMs = Date.now();
  for (const npc of MARKET_NPCS) {
    drawBadge(ctx, npc.name, npc.x * TILE, npc.y * TILE - 52, "rgba(18,14,12,0.88)", "#ffffff", "#f5c518");
    const bubble = getNpcBubble(npc, nowMs);
    if (bubble && drawSpeechBubble) drawSpeechBubble(ctx, bubble.text, npc.x * TILE, npc.y * TILE - 64, bubble.alpha);
  }
  for (const o of g.others) {
    if ((o.p.room || "world") !== "marketRoom") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE, o.p.dy * TILE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }
}
