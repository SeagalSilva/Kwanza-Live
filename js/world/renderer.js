// Canvas renderer: ground, farms, lands, buildings, trees and characters.
import { TILE } from "../config.js";
import { S, getLocalEquippedGear } from "../state.js";
import { t, fmtNum } from "../i18n.js";
import { mapSize, GRID, T, PUBLIC_FARM, BUILDINGS, LAND_META, AD_SIGNS, fenceIndex, farmIndex, getForestExit, getDungeonExit, DUNGEON_GUARDIAN, getDungeonGuardianPos, triggerDungeonGuardianSpeak, getDungeonGuardianBubbleState } from "./map.js";
import { LAND_SIZE, LAND_PRICE_GOLD } from "../data/lands.js";
import { CROPS } from "../data/crops.js";
import { cropState, tileData } from "../systems/farming.js";
import { sanitizeLook } from "../data/character.js";
import { drawCharacter } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { renderCasinoRoom } from "./casinoRoom.js";
import { renderMinesRoom } from "./minesRoom.js";
import { renderDungeonRoom } from "./dungeonRoom.js";
import { renderWorkstationRoom } from "./workstationRoom.js";
import { renderForestRoom } from "./forestRoom.js";
import { renderBlacksmithRoom } from "./blacksmithRoom.js";
import { renderMarketRoom } from "./marketRoom.js";
import { renderGameMarketRoom } from "./gameMarketRoom.js";
import { renderPostOfficeRoom } from "./postOfficeRoom.js";
import { renderRestaurantRoom, pushWorldWaiterEntity, drawWorldWaiterOverlays } from "./restaurantRoom.js";
import { renderKitchenRoom } from "./kitchenRoom.js";
import { drawLandFloor, drawLandFenceDecor, pushLandEntities } from "./landVisuals.js";
import { drawBuilding } from "./buildings.js";
import { drawCropVisual } from "./cropVisuals.js";
import { drawActionEffects, getActivePlayerAction } from "./actionFx.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { buildWeightedBillboardPlaylist, formatRemainingAdDuration, getActiveBillboardAds, BILLBOARD_AD_ROTATION_SECONDS, getBillboardTheme, getBillboardAdEmoji, getBillboardDesign } from "../data/billboard.js";
import { itemEmoji, itemName } from "../data/items.js";
import { hash2 } from "../utils.js";
import { drawTutorialCanvasGuidance } from "../ui/tutorial.js";
import { hostNow } from "../systems/hostSync.js";

export const view = { cw: 0, ch: 0, zoom: 1, dpr: 1, camX: 0, camY: 0 };

const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";

export function resize(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  canvas.width = Math.round(cw * dpr);
  canvas.height = Math.round(ch * dpr);
  const tilesAcross = cw < 560 ? 13 : cw < 1000 ? 18 : 24;
  Object.assign(view, { cw, ch, dpr, zoom: cw / (tilesAcross * TILE) });
}

/** Screen pixel → world tile coordinates (floats). */
export const screenToWorld = (px, py) => ({
  x: (px / view.zoom + view.camX) / TILE,
  y: (py / view.zoom + view.camY) / TILE
});

// ── small drawing helpers ────────────────────────────────────
function emoji(ctx, ch, x, y, size) {
  ctx.font = `${size}px ${EMOJI}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(ch, x, y);
}

function pill(ctx, text, x, y, { bg = "rgba(10,18,14,.72)", fg = "#fff", size = 11, border = null } = {}) {
  ctx.font = `600 ${size}px ${UI_FONT}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 12, h = size + 7;
  ctx.fillStyle = bg;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (border) { ctx.strokeStyle = border; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.fillStyle = fg;
  ctx.fillText(text, x, y + 0.5);
}

// Speech bubbles: collected during frame render and projected onto #speech-bubble-layer
// above all buildings, labels, and HUD panels; falls back to 2D canvas drawing on non-world
// canvases (e.g., login showcase) or headless test environments.
let uiBubbleQueue = null;
const uiBubblePool = [];

export function clearUiSpeechBubbles() {
  uiBubbleQueue = null;
  if (typeof document === "undefined") return;
  const layer = document.getElementById("speech-bubble-layer");
  if (!layer) return;
  for (const node of uiBubblePool) {
    node.hidden = true;
  }
}

function getSpeechBubbleLayer(ctx) {
  if (typeof document === "undefined") return null;
  if (ctx?.canvas && ctx.canvas.id && ctx.canvas.id !== "world") return null;
  const screen = document.body?.dataset?.screen;
  if (screen && screen !== "game") return null;
  return document.getElementById("speech-bubble-layer");
}

function flushUiSpeechBubbles(ctx) {
  if (!uiBubbleQueue) return;
  const layer = getSpeechBubbleLayer(ctx);
  if (!layer) {
    clearUiSpeechBubbles();
    return;
  }

  const winW = typeof window !== "undefined" ? (window.innerWidth || view.cw || 800) : 800;
  const winH = typeof window !== "undefined" ? (window.innerHeight || view.ch || 600) : 600;
  const rect = ctx?.canvas?.getBoundingClientRect
    ? ctx.canvas.getBoundingClientRect()
    : { left: 0, top: 0, width: winW, height: winH };

  let activeCount = 0;
  for (const b of uiBubbleQueue) {
    if (!b || !b.text || b.alpha <= 0) continue;
    const rawX = rect.left + b.x;
    const rawY = rect.top + b.y;
    if (rawX < -120 || rawX > winW + 120 || rawY < -80 || rawY > winH + 140) continue;

    let el = uiBubblePool[activeCount];
    if (!el) {
      el = document.createElement("div");
      el.className = "ui-speech-bubble";
      const textSpan = document.createElement("span");
      textSpan.className = "ui-speech-bubble-text";
      const tail = document.createElement("span");
      tail.className = "ui-speech-bubble-tail";
      el.append(textSpan, tail);
      el._textEl = textSpan;
      layer.appendChild(el);
      uiBubblePool.push(el);
    }

    const kindCls = b.kind === "me"
      ? " ui-speech-bubble--me"
      : (b.kind === "player" ? " ui-speech-bubble--player" : "");
    const nextClass = `ui-speech-bubble${kindCls}`;
    if (el.className !== nextClass) el.className = nextClass;
    if (el._lastText !== b.text) {
      el._textEl.textContent = b.text;
      el._lastText = b.text;
    }

    const padX = Math.min(92, Math.max(48, winW * 0.22));
    const clampedX = Math.max(padX, Math.min(winW - padX, rawX));
    const clampedY = Math.max(54, Math.min(winH - 18, rawY));
    const tailShift = Math.max(-68, Math.min(68, rawX - clampedX));

    el.style.left = `${clampedX.toFixed(1)}px`;
    el.style.top = `${clampedY.toFixed(1)}px`;
    el.style.opacity = String(b.alpha.toFixed(3));
    el.style.setProperty("--tail-shift", `${tailShift.toFixed(1)}px`);
    el.hidden = false;
    activeCount++;
  }

  for (let i = activeCount; i < uiBubblePool.length; i++) {
    uiBubblePool[i].hidden = true;
  }
  uiBubbleQueue = null;
}

export function drawAllPlayerChatBubbles(ctx, g, nowTime = Date.now()) {
  if (!S.chat?.bubbles || !g?.me) return;
  const curRoom = S.room || "world";
  const myCity = S.currentCity || "kwanza_central";
  const s = (view.dpr || 1) * (view.zoom || 1);

  ctx.save();
  if (typeof ctx.setTransform === "function" && s > 0) {
    ctx.setTransform(s, 0, 0, s, -view.camX * s, -view.camY * s);
  }

  for (const o of g.others || []) {
    if ((o.p.room || "world") !== curRoom || (o.p.city || "kwanza_central") !== myCity) continue;
    const b = S.chat.bubbles.get(o.id);
    if (b && b.expiresAt > nowTime) {
      const remaining = b.expiresAt - nowTime;
      const alpha = remaining < 1000 ? remaining / 1000 : 1;
      drawSpeechBubble(ctx, b.text, o.p.dx * TILE, o.p.dy * TILE - 65, alpha, {
        kind: "player",
        speaker: o.p.name
      });
    }
  }

  const myBubble = S.chat.bubbles.get(S.uid) || S.chat.bubbles.get("me");
  if (myBubble && myBubble.expiresAt > nowTime) {
    const remaining = myBubble.expiresAt - nowTime;
    const alpha = remaining < 1000 ? remaining / 1000 : 1;
    drawSpeechBubble(ctx, myBubble.text, g.me.x * TILE, g.me.y * TILE - 52, alpha, {
      kind: "me"
    });
  }

  ctx.restore();
}

export function drawSpeechBubble(ctx, text, cx, bottomY, alpha = 1, opts = null) {
  if (!text || alpha <= 0) return;

  if (uiBubbleQueue !== null) {
    const m = typeof ctx?.getTransform === "function" ? ctx.getTransform() : null;
    const dpr = view.dpr || 1;
    const cssX = m ? (m.a * cx + m.c * bottomY + m.e) / dpr : cx;
    const cssY = m ? (m.b * cx + m.d * bottomY + m.f) / dpr : bottomY;
    uiBubbleQueue.push({
      text: String(text),
      x: cssX,
      y: cssY,
      alpha: Math.max(0, Math.min(1, alpha)),
      kind: opts?.kind || "npc",
      speaker: opts?.speaker || ""
    });
    return;
  }

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.font = `600 11px ${UI_FONT}`;

  const maxW = 150;
  const words = text.split(" ");
  const lines = [];
  let curLine = "";
  for (const w of words) {
    const testLine = curLine ? `${curLine} ${w}` : w;
    if (ctx.measureText(testLine).width > maxW && curLine) {
      lines.push(curLine);
      curLine = w;
      if (lines.length >= 2) break;
    } else {
      curLine = testLine;
    }
  }
  if (curLine && lines.length < 3) lines.push(curLine);

  let textW = 0;
  for (const line of lines) {
    textW = Math.max(textW, ctx.measureText(line).width);
  }
  const padX = 9, padY = 5, lineH = 14;
  const bubbleW = Math.max(34, textW + padX * 2);
  const bubbleH = lines.length * lineH + padY * 2;
  const bubbleX = cx - bubbleW / 2;
  const bubbleY = bottomY - bubbleH - 6;

  // Bubble shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bubbleX + 1, bubbleY + 2, bubbleW, bubbleH, 8);
  else ctx.rect(bubbleX + 1, bubbleY + 2, bubbleW, bubbleH);
  ctx.fill();

  // Bubble body
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bubbleX, bubbleY, bubbleW, bubbleH, 8);
  else ctx.rect(bubbleX, bubbleY, bubbleW, bubbleH);
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Pointer
  ctx.beginPath();
  ctx.moveTo(cx - 5, bubbleY + bubbleH);
  ctx.lineTo(cx, bottomY);
  ctx.lineTo(cx + 5, bubbleY + bubbleH);
  ctx.closePath();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
  ctx.stroke();

  // Clean boundary over pointer
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cx - 4, bubbleY + bubbleH - 1, 8, 2);

  // Text
  ctx.fillStyle = "#121b15";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < lines.length; i++) {
    const ly = bubbleY + padY + i * lineH + lineH / 2;
    ctx.fillText(lines[i], cx, ly);
  }

  ctx.restore();
}

const fenceColor = (landId) => {
  const l = S.lands[landId];
  if (!l) return "#a8824a";
  return l.owner === S.uid ? "#f5c518" : "#d9534f";
};

// ── ground ───────────────────────────────────────────────────
function drawGround(ctx, tx, ty, time) {
  const x = tx * TILE, y = ty * TILE, g = GRID[ty][tx];
  if (g === T.PATH) {
    ctx.fillStyle = (tx + ty) % 2 ? "#c8a56b" : "#c2a064";
    ctx.fillRect(x, y, TILE, TILE);
    if (hash2(tx, ty) < 0.4) { ctx.fillStyle = "rgba(0,0,0,.08)"; ctx.fillRect(x + 6 + hash2(ty, tx) * 16, y + 8 + hash2(tx, tx) * 14, 3, 2); }
  } else if (g === T.WATER) {
    ctx.fillStyle = "#3a7fc1"; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "rgba(255,255,255,.2)";
    const o = (Math.sin(time * 2 + tx * 0.9 + ty * 0.5) + 1) * 4;
    ctx.fillRect(x + 4 + o, y + 10, 10, 2); ctx.fillRect(x + 14 - o * 0.5, y + 22, 9, 2);
  } else if (g === T.SOIL) {
    ctx.fillStyle = "#6a4627"; ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "#583a1f";
    for (let i = 0; i < 4; i++) ctx.fillRect(x + 2, y + 5 + i * 7, TILE - 4, 2);
    ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
  } else {
    ctx.fillStyle = (tx + ty) % 2 ? "#5da34f" : "#5a9c4c";
    ctx.fillRect(x, y, TILE, TILE);
    const h = hash2(tx * 7, ty * 13);
    if (h < 0.08) {
      ctx.strokeStyle = "#3f7d36"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x + 10, y + 22); ctx.lineTo(x + 12, y + 14); ctx.moveTo(x + 14, y + 22); ctx.lineTo(x + 16, y + 15); ctx.stroke();
    } else if (h < 0.12) {
      ctx.fillStyle = ["#fff", "#ffd93d", "#ff9ecb"][Math.floor(h * 100) % 3];
      ctx.beginPath(); ctx.arc(x + 8 + hash2(tx, ty) * 16, y + 8 + hash2(ty, tx) * 16, 2, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawFence(ctx, tx, ty) {
  const key = `${tx}_${ty}`, id = fenceIndex.get(key);
  const x = tx * TILE, y = ty * TILE, cx = x + TILE / 2, cy = y + TILE / 2;
  const col = fenceColor(id);
  const land = S.lands[id];
  const closed = GRID[ty][tx] === T.GATE && land && land.owner !== S.uid;

  ctx.fillStyle = col;
  if (GRID[ty][tx] === T.GATE && !closed) {
    ctx.fillRect(x + 3, y + 8, 4, 20); ctx.fillRect(x + TILE - 7, y + 8, 4, 20);
    return;
  }
  const nb = (dx, dy) => fenceIndex.get(`${tx + dx}_${ty + dy}`) === id;
  const rail = (rx, ry, w, h) => { ctx.fillStyle = col; ctx.fillRect(rx, ry, w, h); };
  if (nb(-1, 0) || closed) { rail(x, cy - 7, TILE / 2, 3); rail(x, cy + 3, TILE / 2, 3); }
  if (nb(1, 0) || closed) { rail(cx, cy - 7, TILE / 2, 3); rail(cx, cy + 3, TILE / 2, 3); }
  if (nb(0, -1)) { rail(cx - 7, y, 3, TILE / 2); rail(cx + 4, y, 3, TILE / 2); }
  if (nb(0, 1)) { rail(cx - 7, cy, 3, TILE / 2); rail(cx + 4, cy, 3, TILE / 2); }
  ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.fillRect(cx - 3, y + 6, 7, 22);
  ctx.fillStyle = col; ctx.fillRect(cx - 3, y + 5, 6, 21);
}

// ── crops (5-phase botanical visuals delegated to ./cropVisuals.js) ──
function drawCrop(ctx, tx, ty, scope, key, time) {
  const tile = tileData(scope, key);
  if (!tile) return;
  const state = cropState(tile);
  drawCropVisual(ctx, {
    tx,
    ty,
    tile,
    state,
    scope,
    time,
    isMine: tile.by === S.uid
  });
}

// ── trees (buildings delegated to ./buildings.js) ─────────────
function drawTree(ctx, tx, ty) {
  const x = tx * TILE + TILE / 2, y = (ty + 1) * TILE;
  const v = hash2(tx, ty);
  // Diagonal cast shadow (upper-left sun -> down-right)
  ctx.fillStyle = "rgba(8,14,10,.24)";
  ctx.beginPath();
  ctx.ellipse(x + 5, y - 1, 15, 5.5, 0.14, 0, Math.PI * 2);
  ctx.fill();
  // Shaded 2.5D trunk
  ctx.fillStyle = "#543419";
  ctx.fillRect(x - 3.5, y - 17, 7, 17);
  ctx.fillStyle = "#7a4d28";
  ctx.fillRect(x - 3.5, y - 17, 4, 17);
  // 3-tone volumetric canopy
  const dark = v < 0.5 ? "#1f5a22" : "#256829";
  const mid = v < 0.5 ? "#2f7d32" : "#388e3c";
  const hi = v < 0.5 ? "#4eb352" : "#59c25d";
  ctx.fillStyle = dark;
  ctx.beginPath(); ctx.arc(x + 2, y - 24, 13.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = mid;
  ctx.beginPath(); ctx.arc(x, y - 27, 12.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hi;
  ctx.beginPath(); ctx.arc(x - 4, y - 31, 7.5, 0, Math.PI * 2); ctx.fill();
}

function drawSmallAdSign(ctx, sign, time, focused) {
  const cx = (sign.x + 0.5) * TILE;
  const baseY = (sign.y + 1) * TILE;

  ctx.fillStyle = "rgba(0,0,0,.24)";
  ctx.beginPath();
  ctx.ellipse(cx, baseY - 2, 16, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#4d2f18";
  ctx.fillRect(cx - 11, baseY - 15, 4, 14);
  ctx.fillRect(cx + 7, baseY - 15, 4, 14);

  const bw = 38;
  const bh = 24;
  const bx = cx - bw / 2;
  const by = baseY - 36;
  ctx.fillStyle = "#352112";
  ctx.fillRect(bx, by, bw, bh);

  const pulse = 0.72 + Math.sin(time * 3 + sign.x) * 0.2;
  ctx.fillStyle = "#0e1f16";
  ctx.fillRect(bx + 3, by + 3, bw - 6, bh - 6);

  ctx.fillStyle = `rgba(245, 197, 24, ${pulse})`;
  ctx.fillRect(bx + 5, by + 5, bw - 10, 4);
  ctx.fillStyle = "#59d17a";
  ctx.fillRect(bx + 5, by + 11, bw - 14, 3);
  ctx.fillRect(bx + 5, by + 16, bw - 18, 2);

  ctx.strokeStyle = focused ? "#ffffff" : "#f5c518";
  ctx.lineWidth = focused ? 2 : 1.5;
  ctx.strokeRect(bx, by, bw, bh);
}

function drawCentralBillboardPillars(ctx, sign) {
  const cx = (sign.x + 0.5) * TILE;
  const baseY = (sign.y + 1) * TILE;
  const spanHalf = 90;

  ctx.save();
  // Ground shadows under wide flanking gantry posts (clear walkway between them)
  ctx.fillStyle = "rgba(0,0,0,0.24)";
  ctx.beginPath();
  ctx.ellipse(cx - spanHalf, baseY - 2, 10, 4.5, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + spanHalf, baseY - 2, 10, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Heavy lower pillar bases grounded at (cx +/- 90)
  for (const px of [cx - spanHalf - 5, cx + spanHalf - 5]) {
    ctx.fillStyle = "#2b323b";
    ctx.fillRect(px - 2, baseY - 10, 14, 10);
    ctx.fillStyle = "#485463";
    ctx.fillRect(px, baseY - 38, 10, 32);
    ctx.fillStyle = "#6c7a89";
    ctx.fillRect(px + 2, baseY - 38, 3, 32);
    ctx.fillStyle = "#f5c518";
    ctx.fillRect(px - 1, baseY - 12, 12, 3);
  }
  ctx.restore();
}

function drawCentralBillboardOverhead(ctx, sign, time, focused) {
  const cx = (sign.x + 0.5) * TILE;
  const baseY = (sign.y + 1) * TILE;
  const spanHalf = 90;
  const bw = 206;
  const bh = 74;
  const bx = cx - bw / 2;
  const by = baseY - 118;

  ctx.save();

  // Upper truss columns connecting grounded bases to overhead gantry frame
  for (const px of [cx - spanHalf - 4, cx + spanHalf - 4]) {
    ctx.fillStyle = "#3b4552";
    ctx.fillRect(px, by + bh - 2, 8, (baseY - 38) - (by + bh) + 6);
    ctx.fillStyle = "#7a8899";
    ctx.fillRect(px + 1.5, by + bh - 2, 2.5, (baseY - 38) - (by + bh) + 6);
  }

  // Soft ground shadow projected below the elevated marquee
  ctx.fillStyle = "rgba(0,0,0,0.14)";
  ctx.beginPath();
  ctx.ellipse(cx, baseY + 2, bw * 0.44, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  const nowMs = Date.now();
  const activeAds = getActiveBillboardAds(S.billboardAds, nowMs);
  const playlist = buildWeightedBillboardPlaylist(S.billboardAds, nowMs);
  const activeAd = playlist.length > 0 ? playlist[Math.floor(time / BILLBOARD_AD_ROTATION_SECONDS) % playlist.length] : null;
  const isPriority = Boolean(activeAd?.priority);

  // Outer glowing billboard aura
  const glowPulse = 0.65 + Math.sin(time * 4) * 0.25;
  ctx.fillStyle = isPriority
    ? `rgba(255, 215, 64, ${(0.22 * glowPulse).toFixed(2)})`
    : `rgba(89, 209, 122, ${(0.16 * glowPulse).toFixed(2)})`;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx - 6, by - 6, bw + 12, bh + 12, 12);
  else ctx.rect(bx - 6, by - 6, bw + 12, bh + 12);
  ctx.fill();

  // Metallic cabinet housing
  const frameGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
  frameGrad.addColorStop(0, isPriority ? "#523a12" : "#2b333d");
  frameGrad.addColorStop(1, isPriority ? "#291c07" : "#151a20");
  ctx.fillStyle = frameGrad;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 8);
  else ctx.rect(bx, by, bw, bh);
  ctx.fill();

  const adDesign = activeAd ? getBillboardDesign(activeAd.design) : null;
  ctx.strokeStyle = focused ? "#ffffff" : (isPriority ? "#ffd54f" : (adDesign?.border || "#f5c518"));
  ctx.lineWidth = focused ? 2.6 : 2;
  ctx.stroke();

  // Chasing LED bulbs along top and bottom marquee bezel
  const bulbCount = 16;
  for (let i = 0; i < bulbCount; i++) {
    const lx = bx + 10 + (i * (bw - 20)) / (bulbCount - 1);
    const step = Math.floor(time * (isPriority ? 9 : 6));
    const lit = (i + step) % 3 === 0;
    ctx.fillStyle = lit
      ? (isPriority ? "#fff6b3" : "#ffd84d")
      : (isPriority ? "#b8861e" : "#5a4920");
    ctx.beginPath();
    ctx.arc(lx, by + 4.5, 2, 0, Math.PI * 2);
    ctx.arc(lx, by + bh - 4.5, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Inner LED screen
  const sx = bx + 7;
  const sy = by + 9;
  const sw = bw - 14;
  const sh = bh - 18;
  const screenGrad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
  screenGrad.addColorStop(0, isPriority ? "#1f1506" : "#0b1c15");
  screenGrad.addColorStop(1, isPriority ? "#120c03" : "#07120d");
  ctx.fillStyle = screenGrad;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(sx, sy, sw, sh, 4);
  else ctx.rect(sx, sy, sw, sh);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.rect(sx + 2, sy + 1, sw - 4, sh - 2);
  ctx.clip();

  // Top header ribbon
  ctx.fillStyle = isPriority ? "rgba(255, 200, 45, 0.22)" : "rgba(89, 209, 122, 0.16)";
  ctx.fillRect(sx, sy, sw, 14);

  if (activeAd) {
    const adTheme = getBillboardTheme(activeAd.theme);
    const adEmoji = getBillboardAdEmoji(activeAd.icon || adTheme?.defaultIcon);
    const remStr = formatRemainingAdDuration(activeAd.expiresAt, nowMs);

    // Theme banner badge on header
    ctx.fillStyle = adTheme.badgeBg;
    ctx.fillRect(sx, sy, 78, 14);
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 7.5px ${UI_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`${adDesign?.badge || ""} ${adTheme.tag}`, sx + 3, sy + 7.5);

    ctx.textAlign = "right";
    ctx.fillStyle = isPriority ? "#ffd54f" : "#cde8d6";
    ctx.fillText(
      isPriority ? `⭐ 2× · ${activeAds.length} 📢` : `${activeAds.length} 📢`,
      sx + sw - 6,
      sy + 7.5
    );

    // Main scrolling bold headline with custom item/theme icon, text and referenced item
    const curSymbolStr = (c) => c === "gold" ? "🥇" : (c === "silver" ? "🥈" : "🥉");
    const refSnippet = activeAd.reference
      ? ` · 📦 ${itemEmoji(activeAd.reference.item)} ${itemName(activeAd.reference.item)} ×${activeAd.reference.qty} (${activeAd.reference.price} ${curSymbolStr(activeAd.reference.currency)})`
      : "";
    const msg = `${isPriority ? "🌟 " : ""}${adEmoji} ${activeAd.text}${refSnippet}`;
    ctx.font = `800 12px ${UI_FONT}`;
    ctx.textAlign = "left";
    ctx.fillStyle = isPriority ? "#fff2a8" : (adTheme.accent || adDesign?.color || "#f5c518");
    const tw = ctx.measureText(msg).width;
    const span = tw + sw + 20;
    const scrollX = sx + sw - ((time * 38) % Math.max(40, span));
    ctx.fillText(msg, scrollX, sy + 30);

    // Footer seller & remaining duration bar
    ctx.font = `700 7.5px ${UI_FONT}`;
    ctx.fillStyle = adTheme.color || "#7ff0a2";
    ctx.textAlign = "left";
    ctx.fillText(`👤 ${activeAd.sellerName || "?"}`, sx + 6, sy + sh - 8);
    ctx.textAlign = "right";
    ctx.fillStyle = "#d9e6de";
    ctx.fillText(`⏱️ ${remStr}`, sx + sw - 6, sy + sh - 8);
  } else {
    ctx.fillStyle = isPriority ? "#ffe066" : "#80f0a4";
    ctx.font = `800 7.5px ${UI_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(t("ad.billboardHeader"), sx + 6, sy + 7.5);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffd54f";
    ctx.fillText("✨ BAZAR", sx + sw - 6, sy + 7.5);

    const promo = t("ad.emptyHeadline");
    ctx.font = `800 11.5px ${UI_FONT}`;
    ctx.textAlign = "left";
    ctx.fillStyle = "#f5c518";
    const tw = ctx.measureText(promo).width;
    const span = tw + sw + 20;
    const scrollX = sx + sw - ((time * 34) % Math.max(40, span));
    ctx.fillText(promo, scrollX, sy + 30);

    ctx.font = `700 7.5px ${UI_FONT}`;
    ctx.fillStyle = "#8ff2ae";
    ctx.textAlign = "center";
    ctx.fillText(t("ad.emptySub"), sx + sw / 2, sy + sh - 8);
  }

  ctx.restore();
  ctx.restore();
}

function drawForestExitArch(ctx, fe, time, focused) {
  const x = fe.tx0 * TILE;
  const y = fe.ty0 * TILE;
  const h = TILE * 2;
  // Warm trail glow leading east off the map
  const glow = ctx.createLinearGradient(x, y, x + TILE * 2, y);
  glow.addColorStop(0, "rgba(89, 209, 122, 0)");
  glow.addColorStop(1, focused ? "rgba(130, 255, 165, 0.42)" : "rgba(89, 209, 122, 0.25)");
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, TILE * 2, h);

  // Animated directional arrow on path
  const slide = Math.sin(time * 3.5) * 3;
  ctx.fillStyle = "rgba(255, 240, 175, 0.88)";
  ctx.beginPath();
  ctx.moveTo(x + TILE * 1.35 + slide, y + TILE);
  ctx.lineTo(x + TILE * 1.0 + slide, y + TILE - 7);
  ctx.lineTo(x + TILE * 1.0 + slide, y + TILE + 7);
  ctx.closePath();
  ctx.fill();

  // 2.5D wooden gate pillars flanking the road
  const drawPost = (px, py) => {
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath(); ctx.ellipse(px + 5, py + 12, 7, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#4d2f18";
    ctx.fillRect(px, py - 14, 8, 25);
    ctx.fillStyle = "#7a4d28";
    ctx.fillRect(px, py - 14, 4.5, 25);
    // Warm hanging lantern
    const pulse = 0.78 + Math.sin(time * 5 + py) * 0.2;
    ctx.fillStyle = `rgba(255, 213, 79, ${pulse.toFixed(2)})`;
    ctx.fillRect(px + 1.5, py - 10, 5, 5);
  };
  drawPost(x + 2, y - 2);
  drawPost(x + 2, y + h - 8);
}

function drawDungeonExitArch(ctx, de, time, focused) {
  const x = de.tx0 * TILE;
  const y = de.ty0 * TILE;
  const h = TILE * 2;
  // Mysterious emerald-stone dungeon mist leading west off the map
  const glow = ctx.createLinearGradient(x, y, x + TILE * 2, y);
  glow.addColorStop(0, focused ? "rgba(110, 255, 165, 0.48)" : "rgba(70, 210, 125, 0.30)");
  glow.addColorStop(1, "rgba(40, 120, 75, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, TILE * 2, h);

  // Animated directional arrow pointing west into the Dungeon passage
  const slide = Math.sin(time * 3.5) * 3;
  ctx.fillStyle = "rgba(212, 255, 223, 0.92)";
  ctx.beginPath();
  ctx.moveTo(x + TILE * 0.65 - slide, y + TILE);
  ctx.lineTo(x + TILE * 1.0 - slide, y + TILE - 7);
  ctx.lineTo(x + TILE * 1.0 - slide, y + TILE + 7);
  ctx.closePath();
  ctx.fill();

  // 2.5D mossy stone dungeon gate pillars with flickering torch sconces
  const drawStonePillar = (px, py) => {
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath(); ctx.ellipse(px + 6, py + 12, 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#36453b";
    ctx.fillRect(px, py - 15, 10, 26);
    ctx.fillStyle = "#566b5c";
    ctx.fillRect(px, py - 15, 6, 26);
    const flicker = 0.78 + Math.sin(time * 8 + py) * 0.22;
    ctx.fillStyle = `rgba(255, 178, 56, ${(0.35 * flicker).toFixed(2)})`;
    ctx.beginPath(); ctx.arc(px + 5, py - 13, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffca28";
    ctx.fillRect(px + 3, py - 15, 4, 4.5);
  };
  drawStonePillar(x + TILE * 2 - 12, y - 2);
  drawStonePillar(x + TILE * 2 - 12, y + h - 8);
}

export { triggerDungeonGuardianSpeak };

export function getDungeonGuardianBubble(nowMs = Date.now()) {
  const st = getDungeonGuardianBubbleState(nowMs);
  if (!st) return null;
  return {
    text: t(st.lineKey),
    alpha: st.alpha
  };
}

// ── main render ──────────────────────────────────────────────
/**
 * g = { me, others: [{p, id}], focus, time }
 */
const ROOM_RENDERERS = {
  casino: (ctx, g, opts) => renderCasinoRoom(ctx, view, g, opts),
  mines: (ctx, g, opts) => renderMinesRoom(ctx, view, g, opts),
  dungeon: (ctx, g, opts) => renderDungeonRoom(ctx, view, g, opts),
  workstation: (ctx, g, opts) => renderWorkstationRoom(ctx, view, g, opts),
  forest: (ctx, g, opts) => renderForestRoom(ctx, view, g, opts),
  blacksmith: (ctx, g, opts) => renderBlacksmithRoom(ctx, view, g, opts),
  marketRoom: (ctx, g, opts) => renderMarketRoom(ctx, view, g, opts),
  gameMarket: (ctx, g, opts) => renderGameMarketRoom(ctx, view, g, opts),
  postOffice: (ctx, g, opts) => renderPostOfficeRoom(ctx, view, g, opts),
  restaurant: (ctx, g, opts) => renderRestaurantRoom(ctx, view, g, opts),
  kitchen: (ctx, g, opts) => renderKitchenRoom(ctx, view, g, opts)
};

export function render(ctx, g) {
  const bubbleLayer = getSpeechBubbleLayer(ctx);
  uiBubbleQueue = bubbleLayer ? [] : null;
  if (!bubbleLayer) clearUiSpeechBubbles();

  const roomFn = ROOM_RENDERERS[S.room];
  if (roomFn) {
    roomFn(ctx, g, { sanitizeLook, drawSpeechBubble, myLook: sanitizeLook(S.profile?.look) });
    drawAllPlayerChatBubbles(ctx, g, Date.now());
    drawTutorialCanvasGuidance(ctx, g, view);
    flushUiSpeechBubbles(ctx);
    return;
  }

  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom, worldW = mapSize.w * TILE, worldH = mapSize.h * TILE;
  let cx = g.me.x * TILE - vw / 2, cy = g.me.y * TILE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#0e1712"; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const x0 = Math.max(0, Math.floor(cx / TILE)), x1 = Math.min(mapSize.w - 1, Math.ceil((cx + vw) / TILE));
  const y0 = Math.max(0, Math.floor(cy / TILE)), y1 = Math.min(mapSize.h - 1, Math.ceil((cy + vh) / TILE));
  const entities = [];

  const visibleLands = [];
  for (const l of LAND_META) {
    if (l.x0 > x1 + 1 || l.x0 + LAND_SIZE < x0 - 1 || l.y0 > y1 + 1 || l.y0 + LAND_SIZE < y0 - 1) continue;
    const owner = S.lands[l.id];
    const op = S.landOps?.[l.id];
    const mode = owner ? (op?.mode || owner.mode || "farm") : "farm";
    visibleLands.push({ l, owner, op, mode });
  }

  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      drawGround(ctx, tx, ty, g.time);
    }
  }

  // Custom interior floor for non-farm private lands (pasture, market courtyard, luck plaza)
  for (const { l, mode } of visibleLands) {
    drawLandFloor(ctx, l, mode, g.time);
  }

  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const type = GRID[ty][tx];
      if (type === T.FENCE || type === T.GATE) drawFence(ctx, tx, ty);
      if (type === T.TREE) entities.push({ y: (ty + 1) * TILE, draw: () => drawTree(ctx, tx, ty) });
    }
  }

  for (const { l, mode } of visibleLands) {
    drawLandFenceDecor(ctx, l, mode, g.time);
    pushLandEntities(entities, ctx, l, mode, S.landOps?.[l.id], g.time);
  }

  // crops
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    const f = farmIndex.get(`${tx}_${ty}`);
    if (f) {
      if (f.scope !== "public") {
        const lMode = S.landOps?.[f.scope]?.mode || S.lands?.[f.scope]?.mode || "farm";
        if (lMode !== "farm") continue;
      }
      drawCrop(ctx, tx, ty, f.scope, `${tx}_${ty}`, g.time);
    }
  }

  // focus highlight
  if (g.focus?.kind === "tile") {
    ctx.strokeStyle = `rgba(255,255,255,${0.6 + Math.sin(g.time * 6) * 0.3})`;
    ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    ctx.strokeRect(g.focus.tx * TILE + 1, g.focus.ty * TILE + 1, TILE - 2, TILE - 2);
    ctx.setLineDash([]);
  }

  for (const b of BUILDINGS) entities.push({ y: (b.y + b.h) * TILE, draw: () => drawBuilding(ctx, b, g.time) });

  let centerSignToDraw = null;
  for (const s of AD_SIGNS) {
    const gTile = GRID[s.y]?.[s.x];
    if (s.id === "sign_center" ? (gTile !== T.GRASS && gTile !== T.PATH) : gTile !== T.GRASS) continue;
    const isFocused = g.focus?.kind === "adSign" && g.focus.id === s.id;
    if (s.id === "sign_center") {
      centerSignToDraw = { sign: s, isFocused };
      entities.push({ y: (s.y + 1) * TILE, draw: () => drawCentralBillboardPillars(ctx, s) });
    } else {
      entities.push({ y: (s.y + 1) * TILE, draw: () => drawSmallAdSign(ctx, s, g.time, isFocused) });
    }
  }

  const look = sanitizeLook(S.profile?.look);
  const actNowMs = Date.now();
  const syncNowMs = hostNow();
  const myCity = S.currentCity || "kwanza_central";
  for (const o of g.others) {
    if ((o.p.room || "world") !== "world" || (o.p.city || "kwanza_central") !== myCity) continue;
    entities.push({
      y: o.p.dy * TILE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE, o.p.dy * TILE, o.p.look, {
        dir: o.p.d || "down",
        phase: o.p.phase,
        moving: !!o.p.m,
        action: getActivePlayerAction(o.p, syncNowMs),
        equipped: o.p.eq
      })
    });
  }
  const myEq = getLocalEquippedGear();
  const nearPondWithRod = Boolean(myEq?.rod && g.focus?.kind === "water");
  entities.push({
    y: g.me.y * TILE,
    draw: () => drawCharacter(ctx, g.me.x * TILE, g.me.y * TILE, look, {
      dir: g.me.dir,
      phase: g.me.phase,
      moving: g.me.moving,
      action: getActivePlayerAction(g.me, actNowMs),
      equipped: myEq,
      holdTool: nearPondWithRod ? "rod" : null
    })
  });

  const guardianPos = getDungeonGuardianPos();
  const guardianEmo = getNpcEmotion(DUNGEON_GUARDIAN, actNowMs);
  entities.push({
    y: guardianPos.y * TILE,
    draw: () => {
      drawCharacter(ctx, guardianPos.x * TILE, guardianPos.y * TILE, DUNGEON_GUARDIAN.look, {
        dir: DUNGEON_GUARDIAN.dir,
        phase: g.time * 0.7,
        moving: false,
        emotion: guardianEmo,
        npcRole: "ranger"
      });
    }
  });

  pushWorldWaiterEntity(entities, ctx, actNowMs, g.time, drawSpeechBubble);
  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawWorldWaiterOverlays(ctx, actNowMs, drawSpeechBubble);
  drawNpcEmotionBadge(ctx, guardianEmo, guardianPos.x * TILE, guardianPos.y * TILE, actNowMs, { dir: DUNGEON_GUARDIAN.dir, seed: 1.4 });
  pill(ctx, DUNGEON_GUARDIAN.name, guardianPos.x * TILE, guardianPos.y * TILE - 54, { size: 10, border: "#59d17a" });
  const guardianBubble = getDungeonGuardianBubble(actNowMs);
  if (guardianBubble) {
    drawSpeechBubble(ctx, guardianBubble.text, guardianPos.x * TILE, guardianPos.y * TILE - 66, guardianBubble.alpha);
  }
  drawGroundDrops(ctx, "world", TILE, actNowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "world", actNowMs);
  if (centerSignToDraw) {
    drawCentralBillboardOverhead(ctx, centerSignToDraw.sign, g.time, centerSignToDraw.isFocused);
  }

  const fe = getForestExit();
  const de = getDungeonExit();
  drawDungeonExitArch(ctx, de, g.time, g.focus?.kind === "dungeonExit");
  drawForestExitArch(ctx, fe, g.time, g.focus?.kind === "forestExit");

  // ── labels (drawn on top; signs intentionally have no floating pill labels) ──
  const f = PUBLIC_FARM;
  pill(ctx, `🌾 ${t("place.publicFarm")}`, (f.x0 + f.w / 2) * TILE, (f.y0 - 0.45) * TILE, { size: 12, border: "#59d17a" });
  pill(ctx, `⚔️ ${t("place.dungeon")}`, (de.tx0 + 1.35) * TILE, (de.ty0 - 0.35) * TILE, { size: 12, border: "#59d17a" });
  pill(ctx, `🌲 ${t("forest.enterFromTown")}`, (fe.tx0 + 0.55) * TILE, (fe.ty0 - 0.35) * TILE, { size: 12, border: "#59d17a" });
  for (const b of BUILDINGS) {
    const icon = b.id === "gameMarket" ? "🏪" : b.id === "bazaar" ? "🧺" : b.id === "government" ? "🏛️" : b.id === "casino" ? "🎰" : b.id === "mines" ? "⛏️" : b.id === "postOffice" ? "📮" : b.id === "restaurant" ? "🍳" : b.id === "blacksmith" ? "⚒️" : "🔨";
    pill(ctx, `${icon} ${t(`place.${b.id}`)}`, (b.x + b.w / 2) * TILE, (b.y - 0.35) * TILE, { size: 12, border: "#f5c518" });
  }
  for (const l of LAND_META) {
    if (l.x0 > x1 + 1 || l.x0 + LAND_SIZE < x0 - 1 || l.y0 > y1 + 1 || l.y0 + LAND_SIZE < y0 - 1) continue;
    const owner = S.lands[l.id];
    const opMode = S.landOps?.[l.id]?.mode || owner?.mode;
    const modeIcon = opMode === "animals" ? "🐄" : opMode === "bulkShop" ? "🏪" : opMode === "luckShop" ? "🎲" : "👑";
    const text = owner ? `${modeIcon} ${owner.ownerName}` : `🏷️ ${l.priceGold || LAND_PRICE_GOLD} 🥇`;
    pill(ctx, text, (l.x0 + LAND_SIZE / 2) * TILE, (l.y0 - 0.4) * TILE, {
      size: 10, border: owner ? (owner.owner === S.uid ? "#f5c518" : "#d9534f") : null
    });
  }

  // ── admin map edit overlays ──
  if (S.mapEditMode) {
    ctx.save();
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    const drawEditable = (rx, ry, rw, rh, col = "rgba(89, 209, 122, 0.85)") => {
      ctx.strokeStyle = col;
      ctx.strokeRect(rx * TILE + 1, ry * TILE + 1, rw * TILE - 2, rh * TILE - 2);
    };
    drawEditable(f.x0, f.y0, f.w, f.h, "rgba(89, 209, 122, 0.9)");
    for (const b of BUILDINGS) drawEditable(b.x, b.y, b.w, b.h, "rgba(245, 197, 24, 0.85)");
    for (const l of LAND_META) {
      if (l.x0 > x1 + 1 || l.x0 + LAND_SIZE < x0 - 1 || l.y0 > y1 + 1 || l.y0 + LAND_SIZE < y0 - 1) continue;
      drawEditable(l.x0, l.y0, LAND_SIZE, LAND_SIZE, "rgba(110, 195, 255, 0.85)");
    }
    ctx.restore();
  }

  // ── active drag preview ──
  if (g.drag) {
    const d = g.drag;
    const dx = d.curX * TILE, dy = d.curY * TILE, dw = d.w * TILE, dh = d.h * TILE;
    ctx.save();
    ctx.fillStyle = "rgba(245, 197, 24, 0.28)";
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = "#f5c518";
    ctx.lineWidth = 3;
    ctx.setLineDash([7, 4]);
    ctx.strokeRect(dx + 1.5, dy + 1.5, dw - 3, dh - 3);
    ctx.setLineDash([]);
    ctx.restore();
    pill(ctx, `✥ ${d.label} (${d.curX}, ${d.curY})`, dx + dw / 2, dy - 16, {
      bg: "#f5c518", fg: "#1b1500", size: 12, border: "#1b1500"
    });
  }
  const curCity = S.currentCity || "kwanza_central";
  for (const o of g.others) {
    if ((o.p.room || "world") !== "world" || (o.p.city || "kwanza_central") !== curCity) continue;
    pill(ctx, o.p.name || "?", o.p.dx * TILE, o.p.dy * TILE - 54, { size: 10 });
  }

  // ── speech bubbles (above all world entities & HUD via UI overlay) ──
  drawAllPlayerChatBubbles(ctx, g, Date.now());
  drawTutorialCanvasGuidance(ctx, g, view);
  flushUiSpeechBubbles(ctx);
}
