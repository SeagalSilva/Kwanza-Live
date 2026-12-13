import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t, fmtNum } from "../i18n.js";
import { playEnterBuilding } from "../systems/audio.js";
import { openPlayerMarket } from "../ui/modals/playerMarket.js";
import { toast } from "../ui/toast.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { getActivePlayerAction, drawActionEffects } from "./actionFx.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";
import { itemEmoji, itemName } from "../data/items.js";
import { isListingExpired } from "../systems/market.js";
import { getActiveBillboardAds, formatRemainingAdDuration, getBillboardAdEmoji } from "../data/billboard.js";

export const MARKET_ROOM_W = 20;
export const MARKET_ROOM_H = 18;
export const MARKET_ROOM_SPAWN = { x: 10, y: 15.5 };
export const MARKET_ROOM_EXIT = { x: 10, y: 16.9 };

export const MARKET_NPCS = [
  {
    id: "npc_merchant",
    name: "Mercador Silas",
    x: 10.0,
    y: 4.2,
    dir: "down",
    look: { skin: 2, hairColor: 1, hairStyle: 0, shirt: 2 },
    emotions: ["coins", "happy", "chatty"],
    lines: ["market.npc1", "market.npc2", "market.npc3", "market.npc4"],
    offsetMs: 0
  },
  {
    id: "npc_clerk_buy",
    nameKey: "market.clerkBuyName",
    stallId: "buy",
    x: 4.5,
    y: 11.28,
    dir: "down",
    look: { skin: 1, hairColor: 3, hairStyle: 2, shirt: 3 },
    emotions: ["happy", "coins", "chatty"],
    lines: ["market.clerkBuy1", "market.clerkBuy2"],
    offsetMs: 8800
  },
  {
    id: "npc_clerk_sell",
    nameKey: "market.clerkSellName",
    stallId: "sell",
    x: 15.5,
    y: 11.28,
    dir: "down",
    look: { skin: 3, hairColor: 0, hairStyle: 0, shirt: 4 },
    emotions: ["excited", "coins", "alert"],
    lines: ["market.clerkSell1", "market.clerkSell2"],
    offsetMs: 17600
  },
  {
    id: "npc_clerk_manage",
    nameKey: "market.clerkManageName",
    stallId: "manage",
    x: 4.5,
    y: 4.28,
    dir: "down",
    look: { skin: 0, hairColor: 2, hairStyle: 2, shirt: 1 },
    emotions: ["alert", "idea", "happy"],
    lines: ["market.clerkManage1", "market.clerkManage2"],
    offsetMs: 26400
  },
  {
    id: "npc_clerk_billboard",
    nameKey: "market.clerkBillboardName",
    stallId: "billboard",
    x: 15.5,
    y: 4.28,
    dir: "down",
    look: { skin: 2, hairColor: 4, hairStyle: 1, shirt: 2 },
    emotions: ["excited", "idea", "chatty"],
    lines: ["market.clerkBillboard1", "market.clerkBillboard2"],
    offsetMs: 35200
  }
];

const STALLS = [
  { id: "buy",       tab: "buy",       x: 3,  y: 11.2, w: 3, h: 0.8, labelKey: "market.stallBuy",       color: "#2ecc71", approach: { x: 4.5, y: 12.65 } },
  { id: "sell",      tab: "sell",      x: 14, y: 11.2, w: 3, h: 0.8, labelKey: "market.stallSell",      color: "#e67e22", approach: { x: 15.5, y: 12.65 } },
  { id: "manage",    tab: "manage",    x: 3,  y: 4.2,  w: 3, h: 0.8, labelKey: "market.stallManage",    color: "#3498db", approach: { x: 4.5, y: 5.75 } },
  { id: "billboard", tab: "billboard", x: 14, y: 4.2,  w: 3, h: 0.8, labelKey: "market.stallBillboard", color: "#f5c518", approach: { x: 15.5, y: 5.75 } }
];

const NPC_CYCLE_MS = 44000;
const NPC_SHOW_MS = 5500;

function curSymbol(c) {
  if (c === "gold") return "🥇";
  if (c === "silver") return "🥈";
  return "🥉";
}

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

function drawStallStructure(ctx, st) {
  const sx = st.x * TILE, sy = st.y * TILE, sw = st.w * TILE, sh = st.h * TILE;
  // Compact wooden service counter (short enough for behind-counter NPCs to remain clearly visible)
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(sx + 3, sy + sh - 2, sw - 2, 7);

  // Counter front wood planks
  ctx.fillStyle = "#52321b";
  ctx.fillRect(sx, sy + 7, sw, Math.max(10, sh - 7));
  ctx.fillStyle = "#6c4223";
  ctx.fillRect(sx + 3, sy + 9, sw - 6, Math.max(6, sh - 13));

  // Accent color stripe along lower apron
  ctx.fillStyle = st.color;
  ctx.fillRect(sx + 4, sy + sh - 4, sw - 8, 3);

  // Polished countertop slab
  ctx.fillStyle = "#8f5b34";
  ctx.fillRect(sx - 2, sy, sw + 4, 10);
  ctx.strokeStyle = "#3a2110";
  ctx.lineWidth = 1.3;
  ctx.strokeRect(sx - 2, sy, sw + 4, 10);

  // Desk props matching counter role
  ctx.save();
  ctx.font = '14px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const propIcons = st.id === "buy" ? ["🛒", "💰"]
    : st.id === "sell" ? ["🤝", "🪙"]
    : st.id === "manage" ? ["📒", "📦"]
    : ["📣", "🪧"];
  ctx.fillText(propIcons[0], sx + sw * 0.22, sy + 2);
  ctx.fillText(propIcons[1], sx + sw * 0.78, sy + 2);
  ctx.restore();
}

function fitBoardText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 2 && ctx.measureText(s + "…").width > maxW) {
    s = s.slice(0, -1);
  }
  return s + "…";
}

function drawCounterBoard(ctx, st, nowMs) {
  const centerX = (st.x + st.w / 2) * TILE;
  const boardW = 148;
  const boardH = 48;
  const bx = centerX - boardW / 2;
  const by = st.y * TILE - 114;

  ctx.save();

  // Frame shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(bx + 2, by + 3, boardW, boardH, 5);
    ctx.fill();
  }

  // Board background
  ctx.fillStyle = "rgba(14, 21, 24, 0.94)";
  ctx.strokeStyle = st.color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx, by, boardW, boardH, 5);
  else ctx.rect(bx, by, boardW, boardH);
  ctx.fill();
  ctx.stroke();

  // Header band
  ctx.fillStyle = st.color;
  ctx.globalAlpha = 0.22;
  ctx.fillRect(bx, by, boardW, 14);
  ctx.globalAlpha = 1.0;

  ctx.font = '800 8px system-ui,-apple-system,sans-serif';
  ctx.fillStyle = st.color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const rowFont = '700 8px system-ui,-apple-system,sans-serif';
  const mutedFont = 'italic 7.5px system-ui,-apple-system,sans-serif';

  if (st.id === "buy") {
    ctx.fillText(fitBoardText(ctx, `🛒 ${t("market.stallBuy")} (${t("market.boardAvail")})`, boardW - 10), bx + 5, by + 7);
    const openListings = Object.entries(S.listings || {})
      .map(([id, l]) => ({ id, ...l }))
      .filter((l) => l && !l.soldTo && !isListingExpired(l))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 3);

    if (openListings.length === 0) {
      ctx.font = mutedFont;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText(t("market.boardNoListings"), centerX, by + 32);
    } else {
      ctx.font = rowFont;
      openListings.forEach((l, idx) => {
        const ry = by + 21 + idx * 10.5;
        const priceStr = `${fmtNum(l.price)} ${curSymbol(l.currency)}`;
        const priceW = ctx.measureText(priceStr).width + 6;
        ctx.textAlign = "left";
        ctx.fillStyle = "#ffffff";
        const nameStr = fitBoardText(ctx, `${itemEmoji(l.item)} ${itemName(l.item)} ×${fmtNum(l.qty)}`, boardW - 10 - priceW);
        ctx.fillText(nameStr, bx + 5, ry);

        ctx.textAlign = "right";
        ctx.fillStyle = l.currency === "gold" ? "#ffd54f" : (l.currency === "silver" ? "#cbd5e1" : "#e09e6f");
        ctx.fillText(priceStr, bx + boardW - 5, ry);
      });
    }
  } else if (st.id === "sell") {
    ctx.fillText(fitBoardText(ctx, `🤝 ${t("market.stallSell")} (${t("market.boardNeeds")})`, boardW - 10), bx + 5, by + 7);
    const openOrders = Object.entries(S.buyOrders || {})
      .map(([id, o]) => ({ id, ...o }))
      .filter((o) => o && !o.fulfilledBy && !isListingExpired(o))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 3);

    if (openOrders.length === 0) {
      ctx.font = mutedFont;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText(t("market.boardNoOrders"), centerX, by + 32);
    } else {
      ctx.font = rowFont;
      openOrders.forEach((o, idx) => {
        const ry = by + 21 + idx * 10.5;
        const priceStr = `${fmtNum(o.price)} ${curSymbol(o.currency)}`;
        const priceW = ctx.measureText(priceStr).width + 6;
        ctx.textAlign = "left";
        ctx.fillStyle = "#ffffff";
        const nameStr = fitBoardText(ctx, `${itemEmoji(o.item)} ${itemName(o.item)} ×${fmtNum(o.qty)}`, boardW - 10 - priceW);
        ctx.fillText(nameStr, bx + 5, ry);

        ctx.textAlign = "right";
        ctx.fillStyle = o.currency === "gold" ? "#ffd54f" : (o.currency === "silver" ? "#cbd5e1" : "#e09e6f");
        ctx.fillText(priceStr, bx + boardW - 5, ry);
      });
    }
  } else if (st.id === "manage") {
    const inboxEntries = Object.values(S.save?.inbox || {});
    const pendingCoins = inboxEntries.reduce((sum, e) => sum + (Number(e?.amount) || 0), 0);
    const pendingItems = inboxEntries.reduce((sum, e) => sum + (e?.giveItem ? (Number(e?.qty) || 1) : 0), 0);

    ctx.fillText(fitBoardText(ctx, `📋 +${fmtNum(pendingCoins)} 🥉 | ${pendingItems} 📦`, boardW - 10), bx + 5, by + 7);

    const soldList = [];
    for (const [, v] of Object.entries(S.save?.inbox || {})) {
      if (v && v.item && (v.amount > 0 || v.buyerName)) {
        soldList.push({ item: v.item, qty: v.qty || 1, price: v.amount || 0, currency: v.currency || "bronze", at: v.at || 0 });
      }
    }
    for (const [, l] of Object.entries(S.listings || {})) {
      if (l && l.seller === S.uid && l.soldTo) {
        soldList.push({ item: l.item, qty: l.qty || 1, price: l.price || 0, currency: l.currency || "bronze", at: l.createdAt || 0 });
      }
    }
    soldList.sort((a, b) => (b.at || 0) - (a.at || 0));
    const last3Sold = soldList.slice(0, 3);

    if (last3Sold.length === 0) {
      ctx.font = mutedFont;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText(t("market.boardNoSales"), centerX, by + 32);
    } else {
      ctx.font = rowFont;
      last3Sold.forEach((s, idx) => {
        const ry = by + 21 + idx * 10.5;
        const priceStr = `+${fmtNum(s.price)} ${curSymbol(s.currency)}`;
        const priceW = ctx.measureText(priceStr).width + 6;
        ctx.textAlign = "left";
        ctx.fillStyle = "#ffffff";
        const nameStr = fitBoardText(ctx, `✔ ${itemEmoji(s.item)} ${itemName(s.item)} ×${fmtNum(s.qty)}`, boardW - 10 - priceW);
        ctx.fillText(nameStr, bx + 5, ry);

        ctx.textAlign = "right";
        ctx.fillStyle = "#34d399";
        ctx.fillText(priceStr, bx + boardW - 5, ry);
      });
    }
  } else if (st.id === "billboard") {
    const myAds = getActiveBillboardAds(S.billboardAds, nowMs)
      .filter((a) => a.seller === S.uid)
      .slice(0, 3);

    ctx.fillText(fitBoardText(ctx, `🪧 ${t("market.stallBillboard")} (${myAds.length}/3)`, boardW - 10), bx + 5, by + 7);

    if (myAds.length === 0) {
      ctx.font = mutedFont;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText(t("market.boardNoMyAds"), centerX, by + 32);
    } else {
      ctx.font = rowFont;
      myAds.forEach((ad, idx) => {
        const ry = by + 21 + idx * 10.5;
        const rem = formatRemainingAdDuration(ad.expiresAt, nowMs);
        const remStr = `⏱️ ${rem}`;
        const remW = ctx.measureText(remStr).width + 6;
        const iconEmoji = getBillboardAdEmoji(ad.icon);
        ctx.textAlign = "left";
        ctx.fillStyle = "#ffffff";
        const textSnippet = fitBoardText(ctx, `${iconEmoji} ${ad.text}`, boardW - 10 - remW);
        ctx.fillText(textSnippet, bx + 5, ry);

        ctx.textAlign = "right";
        ctx.fillStyle = "#ffd54f";
        ctx.fillText(remStr, bx + boardW - 5, ry);
      });
    }
  }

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
  checkAndTriggerRoomTutorial("market");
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
  if (f.kind === "npc") {
    const st = f.npc?.stallId ? STALLS.find((x) => x.id === f.npc.stallId) : null;
    return st ? t(st.labelKey) : `🏪 ${t("act.open", { place: t("place.bazaar") })}`;
  }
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
    openPlayerMarket(f.stall.id);
    return;
  }
  if (f.kind === "npc") {
    playEnterBuilding();
    openPlayerMarket(f.npc?.stallId || "buy");
  }
}

export function handleMarketTap(wx, wy, me) {
  if (wy >= MARKET_ROOM_H - 1.8 && wx >= 8.2 && wx <= 11.8) {
    me.target = { x: MARKET_ROOM_EXIT.x, y: MARKET_ROOM_EXIT.y - 0.2 };
    me.pending = { kind: "exit" };
    return;
  }
  for (const st of STALLS) {
    if (wx >= st.x - 0.3 && wx <= st.x + st.w + 0.3 && wy >= st.y - 1.1 && wy <= st.y + st.h + 0.3) {
      me.target = { ...st.approach };
      me.pending = { kind: "stall", stall: st };
      return;
    }
  }
  for (const npc of MARKET_NPCS) {
    if (Math.hypot(wx - npc.x, wy - npc.y) < 1.6) {
      const st = npc.stallId ? STALLS.find((x) => x.id === npc.stallId) : null;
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
    const stallId = p.stall.id;
    me.pending = null; me.target = null; me.dir = "up";
    playEnterBuilding();
    openPlayerMarket(stallId);
    return;
  }
  if (p.kind === "npc" && Math.hypot(me.x - p.npc.x, me.y - (p.npc.y + 1.5)) <= 1.2) {
    const tabId = p.npc?.stallId || "buy";
    me.pending = null; me.target = null; me.dir = "up";
    playEnterBuilding();
    openPlayerMarket(tabId);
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
  ctx.fillRect(8.5 * TILE, 5.2 * TILE, 3 * TILE, (MARKET_ROOM_H - 6.4) * TILE);
  ctx.strokeStyle = "rgba(245, 197, 24, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(8.5 * TILE, 5.2 * TILE, 3 * TILE, (MARKET_ROOM_H - 6.4) * TILE);

  // Exit badge
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 10 * TILE, (MARKET_ROOM_H - 0.55) * TILE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  const nowMs = Date.now();
  const timeSec = g.time || (nowMs / 1000);
  const entities = [];
  for (const st of STALLS) {
    entities.push({
      y: (st.y + st.h) * TILE,
      draw: () => drawStallStructure(ctx, st)
    });
  }

  const npcEmotions = new Map();
  for (let i = 0; i < MARKET_NPCS.length; i++) {
    const npc = MARKET_NPCS[i];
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
  const actNowMs = Date.now();
  for (const o of g.others) {
    if ((o.p.room || "world") !== "marketRoom") continue;
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, {
        dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m, action: getActivePlayerAction(o.p, actNowMs), equipped: o.p.eq
      })
    });
  }
  entities.push({
    y: g.me.y * TILE,
    draw: () => drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, {
      dir: g.me.dir, phase: g.me.phase, moving: g.me.moving, action: getActivePlayerAction(g.me, actNowMs), equipped: getLocalEquippedGear()
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "marketRoom", TILE, actNowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "marketRoom", actNowMs);

  for (const st of STALLS) {
    drawCounterBoard(ctx, st, nowMs);
    drawBadge(ctx, t(st.labelKey), (st.x + st.w / 2) * TILE, (st.y * TILE) - 125, "rgba(18,14,12,0.92)", "#ffffff", st.color);
  }

  for (let i = 0; i < MARKET_NPCS.length; i++) {
    const npc = MARKET_NPCS[i];
    const emo = npcEmotions.get(npc.id);
    const label = npc.nameKey ? t(npc.nameKey) : npc.name;
    const borderCol = npc.stallId
      ? (STALLS.find((x) => x.id === npc.stallId)?.color || "#f5c518")
      : "#f5c518";
    drawNpcEmotionBadge(ctx, emo, npc.x * TILE, npc.y * TILE, nowMs, { dir: npc.dir, seed: i * 1.7 });
    drawBadge(ctx, label, npc.x * TILE, npc.y * TILE - 52, "rgba(18,14,12,0.88)", "#ffffff", borderCol);
    const bubble = getNpcBubble(npc, nowMs);
    if (bubble && drawSpeechBubble) drawSpeechBubble(ctx, bubble.text, npc.x * TILE, npc.y * TILE - 64, bubble.alpha);
  }
  for (const o of g.others) {
    if ((o.p.room || "world") !== "marketRoom") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE, o.p.dy * TILE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }
}
