// Walkable interior room for the Players' Bazaar (Mercado dos Jogadores / Mercado do Jogador).
import { TILE } from "../config.js";
import { S } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { openPlayerMarket } from "../ui/modals/playerMarket.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { drawSpeechBubble } from "./renderer.js";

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
  { x: 4, y: 6, w: 3, h: 2 },
  { x: 13, y: 6, w: 3, h: 2 }
];

const NPC_CYCLE_MS = 22000;
const NPC_SHOW_MS = 5500;
const npcSpeechOverrides = new Map();

function getNpcBubble(npc, nowMs) {
  const ov = npcSpeechOverrides.get(npc.id);
  if (ov && nowMs - ov.shownAt < NPC_SHOW_MS) {
    const elapsed = nowMs - ov.shownAt;
    const remaining = NPC_SHOW_MS - elapsed;
    const alpha = elapsed < 350 ? elapsed / 350 : (remaining < 900 ? remaining / 900 : 1);
    return { text: t(npc.lines[ov.idx % npc.lines.length]), alpha };
  }
  const shifted = nowMs + npc.offsetMs;
  const cycleIdx = Math.floor(shifted / NPC_CYCLE_MS);
  const inCycle = shifted % NPC_CYCLE_MS;
  if (inCycle > NPC_SHOW_MS) return null;
  const remaining = NPC_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return { text: t(npc.lines[cycleIdx % npc.lines.length]), alpha };
}

export function isMarketRoomBlocked(tx, ty) {
  if (tx < 1 || ty < 1 || tx >= MARKET_ROOM_W - 1 || ty >= MARKET_ROOM_H - 1) {
    if (ty === MARKET_ROOM_H - 1 && (tx === 9 || tx === 10)) return false;
    return true;
  }
  for (const s of STALLS) {
    if (tx >= s.x && tx < s.x + s.w && ty >= s.y && ty < s.y + s.h) return true;
  }
  if (Math.abs(tx - 10) <= 1 && Math.abs(ty - 4) <= 1) return true;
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
  if (f.kind === "npc") return `🏪 ${t("act.open", { place: t("place.bazaar") })}`;
  return null;
}

export function performMarketAction(f, handleLeave) {
  if (!f) return;
  if (f.kind === "exit") {
    handleLeave();
    return;
  }
  if (f.kind === "npc") {
    playEnterBuilding();
    openPlayerMarket();
  }
}

export function handleMarketTap(wx, wy, me) {
  if (Math.hypot(wx - MARKET_ROOM_EXIT.x, wy - MARKET_ROOM_EXIT.y) < 1.4) {
    me.target = { x: MARKET_ROOM_EXIT.x, y: MARKET_ROOM_EXIT.y };
    me.pending = { kind: "exit" };
    return;
  }
  for (const npc of MARKET_NPCS) {
    if (Math.hypot(wx - npc.x, wy - npc.y) < 1.6) {
      me.target = { x: npc.x, y: npc.y + 0.6 };
      me.pending = { kind: "npc", npc };
      return;
    }
  }
  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickMarketPending(me, handleLeave) {
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit" && Math.hypot(me.x - MARKET_ROOM_EXIT.x, me.y - MARKET_ROOM_EXIT.y) <= 1.2) {
    me.pending = null; me.target = null; handleLeave();
    return;
  }
  if (p.kind === "npc" && Math.hypot(me.x - p.npc.x, me.y - (p.npc.y + 0.6)) <= 1.2) {
    me.pending = null; me.target = null; me.dir = "up";
    playEnterBuilding();
    openPlayerMarket();
  }
}

export function renderMarketRoom(ctx, view, g, { sanitizeLook }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const worldW = MARKET_ROOM_W * TILE, worldH = MARKET_ROOM_H * TILE;

  let cx = g.me.x * TILE - vw / 2, cy = g.me.y * TILE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#121b15";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  // Floor
  for (let ty = 1; ty < MARKET_ROOM_H - 1; ty++) {
    for (let tx = 1; tx < MARKET_ROOM_W - 1; tx++) {
      const x = tx * TILE, y = ty * TILE;
      ctx.fillStyle = (tx + ty) % 2 ? "#c4a47c" : "#b8976f";
      ctx.fillRect(x, y, TILE, TILE);
    }
  }

  // Walls
  ctx.fillStyle = "#38200f";
  ctx.fillRect(0, 0, worldW, TILE * 1.5);

  const entities = [];
  for (const st of STALLS) {
    entities.push({
      y: (st.y + st.h) * TILE,
      draw: () => {
        ctx.fillStyle = "#5c3a21";
        ctx.fillRect(st.x * TILE, st.y * TILE, st.w * TILE, st.h * TILE);
        ctx.fillStyle = "#8a5732";
        ctx.fillRect(st.x * TILE + 2, st.y * TILE + 2, st.w * TILE - 4, 6);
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
  for (const o of g.others) {
    if ((o.p.room || "world") !== "marketRoom") continue;
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, { dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m })
    });
  }
  entities.push({
    y: g.me.y * TILE,
    draw: () => drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, { dir: g.me.dir, phase: g.me.phase, moving: g.me.moving })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());

  // Name tags & speech
  const nowMs = Date.now();
  for (const npc of MARKET_NPCS) {
    const bubble = getNpcBubble(npc, nowMs);
    if (bubble) drawSpeechBubble(ctx, bubble.text, npc.x * TILE, npc.y * TILE - 52, bubble.alpha);
  }
}
