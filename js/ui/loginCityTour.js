// Real-Town Walking Tour Example (Login Screen Secondary Showcase):
// Renders a completely offline, non-real-time example tour of Kwanza Live's actual town map,
// buildings, Public Farm crops, passages (Dungeon West & Forest East), and sample villagers.
import { TILE } from "../config.js";
import {
  mapSize,
  GRID,
  T,
  PUBLIC_FARM,
  BUILDINGS,
  LAND_META,
  AD_SIGNS,
  fenceIndex,
  getForestExit,
  getDungeonExit,
  getMainRoadY,
  getMainRoadX
} from "../world/map.js";
import { LAND_SIZE } from "../data/lands.js";
import { drawBuilding } from "../world/buildings.js";
import { drawCropVisual } from "../world/cropVisuals.js";
import { drawCharacter, vectorToDir8 } from "../world/character.js";
import { hash2 } from "../utils.js";
import { on } from "../bus.js";
import { t } from "../i18n.js";

const UI_FONT = "system-ui,-apple-system,Segoe UI,Roboto,sans-serif";

export const CITY_TOUR_STOPS = [
  { id: "plaza", titleKey: "login.cityTour.stopPlaza", captionKey: "login.cityTour.capPlaza", icon: "🏛️" },
  { id: "farm", titleKey: "login.cityTour.stopFarm", captionKey: "login.cityTour.capFarm", icon: "🌾" },
  { id: "dungeonGate", titleKey: "login.cityTour.stopDungeon", captionKey: "login.cityTour.capDungeon", icon: "⚔️" },
  { id: "pond", titleKey: "login.cityTour.stopPond", captionKey: "login.cityTour.capPond", icon: "🎣" },
  { id: "market", titleKey: "login.cityTour.stopMarket", captionKey: "login.cityTour.capMarket", icon: "🏪" },
  { id: "forestGate", titleKey: "login.cityTour.stopForest", captionKey: "login.cityTour.capForest", icon: "🌲" }
];

const EXAMPLE_CROP_IDS = ["corn", "pineapple", "banana", "beans", "peanut", "cassava"];

// Illustrative local-only villagers (never synced with server/RTDB)
const EXAMPLE_VILLAGERS = [
  { name: "Ana", look: { skin: 2, hairColor: 1, hairStyle: 2, shirt: 4 }, pts: [{ x: 28.0, y: 20.5 }, { x: 37.5, y: 20.5 }], speed: 1.55, eq: { backpack: "backpack_20" } },
  { name: "Kito", look: { skin: 4, hairColor: 0, hairStyle: 3, shirt: 1 }, pts: [{ x: 11.0, y: 20.8 }, { x: 18.8, y: 20.8 }], speed: 1.4, eq: { backpack: "backpack_10" } },
  { name: "Zuri", look: { skin: 3, hairColor: 3, hairStyle: 1, shirt: 3 }, pts: [{ x: 23.5, y: 10.5 }, { x: 23.5, y: 17.5 }], speed: 1.5, eq: { sword: "tool_sword_iron", armor: "tool_armor_iron" } },
  { name: "Paulo", look: { skin: 1, hairColor: 2, hairStyle: 0, shirt: 2 }, pts: [{ x: 5.5, y: 16.8 }, { x: 10.2, y: 16.8 }], speed: 1.25, eq: { pickaxe: "tool_pickaxe_gold" } }
];

function buildTourScript() {
  const ry = getMainRoadY();
  const rx = getMainRoadX();
  const fe = getForestExit();
  const de = getDungeonExit();
  const roadMidY = ry + 1.0;
  const roadMidX = rx + 1.0;

  return [
    // Stop 0: Town Plaza & Central Billboard
    { stopId: "plaza", x: roadMidX, y: roadMidY + 2.4, pauseMs: 450, dir: "up" },
    { stopId: "plaza", x: roadMidX, y: roadMidY, pauseMs: 1350, dir: "up", action: "wave", emoji: "👋" },

    // Stop 1: Public Farm Harvest
    { stopId: "farm", x: 15.5, y: roadMidY, pauseMs: 120 },
    { stopId: "farm", x: 15.5, y: 18.4, pauseMs: 1300, dir: "up", action: "harvest" },
    { stopId: "farm", x: 15.5, y: roadMidY, pauseMs: 100 },

    // Stop 2: Blacksmith & Western Dungeon Passage
    { stopId: "dungeonGate", x: 4.5, y: roadMidY, pauseMs: 260, holdTool: "sword" },
    { stopId: "dungeonGate", x: de.returnX + 0.1, y: roadMidY, pauseMs: 1450, dir: "left", holdTool: "sword", action: "attack", toolId: "tool_sword_diamond" },

    // Stop 3: Walk South to Town Pond for Fishing
    { stopId: "pond", x: 9.2, y: roadMidY, pauseMs: 120, holdTool: "rod" },
    { stopId: "pond", x: 9.2, y: 28.4, pauseMs: 1700, dir: "left", holdTool: "rod", action: "fish", toolId: "tool_rod_diamond" },
    { stopId: "pond", x: 9.2, y: roadMidY, pauseMs: 100 },

    // Stop 4: Game Market & Players' Bazaar Strip
    { stopId: "market", x: 29.5, y: roadMidY, pauseMs: 950, dir: "up", action: "wave", emoji: "🏪" },
    { stopId: "market", x: 37.5, y: roadMidY, pauseMs: 1150, dir: "up", action: "wave", emoji: "🧺" },

    // Stop 5: Eastern Forest Passage -> return to Plaza loop
    { stopId: "forestGate", x: fe.returnX - 0.1, y: roadMidY, pauseMs: 1550, dir: "right", holdTool: "axe", action: "chop", toolId: "tool_axe_diamond" },
    { stopId: "plaza", x: roadMidX, y: roadMidY, pauseMs: 400 }
  ];
}

function drawGroundTile(ctx, tx, ty, timeSec) {
  const x = tx * TILE;
  const y = ty * TILE;
  const g = GRID[ty]?.[tx] ?? T.GRASS;
  if (g === T.PATH) {
    ctx.fillStyle = (tx + ty) % 2 ? "#c8a56b" : "#c2a064";
    ctx.fillRect(x, y, TILE, TILE);
    if (hash2(tx, ty) < 0.4) {
      ctx.fillStyle = "rgba(0,0,0,.08)";
      ctx.fillRect(x + 6 + hash2(ty, tx) * 16, y + 8 + hash2(tx, tx) * 14, 3, 2);
    }
  } else if (g === T.WATER) {
    ctx.fillStyle = "#3a7fc1";
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "rgba(255,255,255,.2)";
    const o = (Math.sin(timeSec * 2 + tx * 0.9 + ty * 0.5) + 1) * 4;
    ctx.fillRect(x + 4 + o, y + 10, 10, 2);
    ctx.fillRect(x + 14 - o * 0.5, y + 22, 9, 2);
  } else if (g === T.SOIL) {
    ctx.fillStyle = "#6a4627";
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = "#583a1f";
    for (let i = 0; i < 4; i++) ctx.fillRect(x + 2, y + 5 + i * 7, TILE - 4, 2);
    ctx.strokeStyle = "rgba(0,0,0,.18)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
  } else {
    ctx.fillStyle = (tx + ty) % 2 ? "#5da34f" : "#5a9c4c";
    ctx.fillRect(x, y, TILE, TILE);
    const h = hash2(tx * 7, ty * 13);
    if (h < 0.08) {
      ctx.strokeStyle = "#3f7d36";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 10, y + 22); ctx.lineTo(x + 12, y + 14);
      ctx.moveTo(x + 14, y + 22); ctx.lineTo(x + 16, y + 15);
      ctx.stroke();
    } else if (h < 0.12) {
      ctx.fillStyle = ["#fff", "#ffd93d", "#ff9ecb"][Math.floor(h * 100) % 3];
      ctx.beginPath();
      ctx.arc(x + 8 + hash2(tx, ty) * 16, y + 8 + hash2(ty, tx) * 16, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawTourFence(ctx, tx, ty) {
  const key = `${tx}_${ty}`;
  const id = fenceIndex.get(key);
  const x = tx * TILE;
  const y = ty * TILE;
  const cx = x + TILE / 2;
  const cy = y + TILE / 2;
  const col = "#a8824a";
  if (GRID[ty]?.[tx] === T.GATE) {
    ctx.fillStyle = col;
    ctx.fillRect(x + 3, y + 8, 4, 20);
    ctx.fillRect(x + TILE - 7, y + 8, 4, 20);
    return;
  }
  const nb = (dx, dy) => fenceIndex.get(`${tx + dx}_${ty + dy}`) === id;
  const rail = (rx, ry, w, h) => { ctx.fillStyle = col; ctx.fillRect(rx, ry, w, h); };
  if (nb(-1, 0)) { rail(x, cy - 7, TILE / 2, 3); rail(x, cy + 3, TILE / 2, 3); }
  if (nb(1, 0)) { rail(cx, cy - 7, TILE / 2, 3); rail(cx, cy + 3, TILE / 2, 3); }
  if (nb(0, -1)) { rail(cx - 7, y, 3, TILE / 2); rail(cx + 4, y, 3, TILE / 2); }
  if (nb(0, 1)) { rail(cx - 7, cy, 3, TILE / 2); rail(cx + 4, cy, 3, TILE / 2); }
  ctx.fillStyle = "rgba(0,0,0,.25)";
  ctx.fillRect(cx - 3, y + 6, 7, 22);
  ctx.fillStyle = col;
  ctx.fillRect(cx - 3, y + 5, 6, 21);
}

function drawTourTree(ctx, tx, ty) {
  const x = tx * TILE + TILE / 2;
  const y = (ty + 1) * TILE;
  const v = hash2(tx, ty);
  ctx.fillStyle = "rgba(8,14,10,.24)";
  ctx.beginPath();
  ctx.ellipse(x + 5, y - 1, 15, 5.5, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#543419";
  ctx.fillRect(x - 3.5, y - 17, 7, 17);
  ctx.fillStyle = "#7a4d28";
  ctx.fillRect(x - 3.5, y - 17, 4, 17);
  const dark = v < 0.5 ? "#1f5a22" : "#256829";
  const mid = v < 0.5 ? "#2f7d32" : "#388e3c";
  const hi = v < 0.5 ? "#4eb352" : "#59c25d";
  ctx.fillStyle = dark; ctx.beginPath(); ctx.arc(x + 2, y - 24, 13.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = mid; ctx.beginPath(); ctx.arc(x, y - 27, 12.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = hi; ctx.beginPath(); ctx.arc(x - 4, y - 31, 7.5, 0, Math.PI * 2); ctx.fill();
}

function drawTourPill(ctx, text, x, y, border = "#f5c518", size = 11) {
  ctx.font = `600 ${size}px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 12;
  const h = size + 7;
  ctx.fillStyle = "rgba(10,18,14,.74)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
  else ctx.rect(x - w / 2, y - h / 2, w, h);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x, y + 0.5);
}

function drawTourSmallSign(ctx, sign, timeSec) {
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
  const pulse = 0.72 + Math.sin(timeSec * 3 + sign.x) * 0.2;
  ctx.fillStyle = "#0e1f16";
  ctx.fillRect(bx + 3, by + 3, bw - 6, bh - 6);
  ctx.fillStyle = `rgba(245, 197, 24, ${pulse})`;
  ctx.fillRect(bx + 5, by + 5, bw - 10, 4);
  ctx.fillStyle = "#59d17a";
  ctx.fillRect(bx + 5, by + 11, bw - 14, 3);
  ctx.strokeStyle = "#f5c518";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, by, bw, bh);
}

function drawTourGateArches(ctx, fe, de, timeSec) {
  // Western Dungeon Passage
  {
    const x = de.tx0 * TILE;
    const y = de.ty0 * TILE;
    const h = TILE * 2;
    const glow = ctx.createLinearGradient(x, y, x + TILE * 2, y);
    glow.addColorStop(0, "rgba(110, 255, 165, 0.42)");
    glow.addColorStop(1, "rgba(40, 120, 75, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, TILE * 2, h);

    const slide = Math.sin(timeSec * 3.5) * 3;
    ctx.fillStyle = "rgba(212, 255, 223, 0.92)";
    ctx.beginPath();
    ctx.moveTo(x + TILE * 0.65 - slide, y + TILE);
    ctx.lineTo(x + TILE * 1.0 - slide, y + TILE - 7);
    ctx.lineTo(x + TILE * 1.0 - slide, y + TILE + 7);
    ctx.closePath();
    ctx.fill();

    for (const py of [y - 2, y + h - 8]) {
      const px = x + TILE * 2 - 12;
      ctx.fillStyle = "#36453b";
      ctx.fillRect(px, py - 15, 10, 26);
      ctx.fillStyle = "#566b5c";
      ctx.fillRect(px, py - 15, 6, 26);
      const flicker = 0.78 + Math.sin(timeSec * 8 + py) * 0.22;
      ctx.fillStyle = `rgba(255, 178, 56, ${(0.35 * flicker).toFixed(2)})`;
      ctx.beginPath(); ctx.arc(px + 5, py - 13, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffca28";
      ctx.fillRect(px + 3, py - 15, 4, 4.5);
    }
  }

  // Eastern Forest Passage
  {
    const x = fe.tx0 * TILE;
    const y = fe.ty0 * TILE;
    const h = TILE * 2;
    const glow = ctx.createLinearGradient(x, y, x + TILE * 2, y);
    glow.addColorStop(0, "rgba(89, 209, 122, 0)");
    glow.addColorStop(1, "rgba(110, 240, 145, 0.35)");
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, TILE * 2, h);

    const slide = Math.sin(timeSec * 3.5) * 3;
    ctx.fillStyle = "rgba(255, 240, 175, 0.88)";
    ctx.beginPath();
    ctx.moveTo(x + TILE * 1.35 + slide, y + TILE);
    ctx.lineTo(x + TILE * 1.0 + slide, y + TILE - 7);
    ctx.lineTo(x + TILE * 1.0 + slide, y + TILE + 7);
    ctx.closePath();
    ctx.fill();

    for (const py of [y - 2, y + h - 8]) {
      const px = x + 2;
      ctx.fillStyle = "#4d2f18";
      ctx.fillRect(px, py - 14, 8, 25);
      ctx.fillStyle = "#7a4d28";
      ctx.fillRect(px, py - 14, 4.5, 25);
      ctx.fillStyle = "rgba(255, 213, 79, 0.9)";
      ctx.fillRect(px + 1.5, py - 10, 5, 5);
    }
  }
}

export function initLoginCityTour() {
  const canvas = document.getElementById("login-city-tour-canvas");
  if (!canvas || typeof canvas.getContext !== "function") return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const stopsWrap = document.getElementById("login-city-stops");
  const captionEl = document.getElementById("login-city-caption");
  const landmarkEl = document.getElementById("login-city-landmark");
  const progressBarEl = document.getElementById("login-city-progress");
  const nextBtn = document.getElementById("city-tour-next-btn");
  const pauseBtn = document.getElementById("city-tour-pause-btn");

  const prefersReduced = Boolean(
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  const script = buildTourScript();
  const walkerLook = { skin: 2, hairColor: 1, hairStyle: 3, shirt: 2 };
  const walkerEquip = {
    sword: "tool_sword_diamond",
    axe: "tool_axe_diamond",
    rod: "tool_rod_diamond",
    backpack: "backpack_30",
    armor: "tool_armor_iron"
  };

  let wpIdx = 0;
  let posX = script[0].x;
  let posY = script[0].y;
  let camX = posX * TILE;
  let camY = posY * TILE;
  let dir = script[0].dir || "up";
  let moving = false;
  let phase = 0;
  let pauseElapsed = 0;
  let playing = !prefersReduced;
  let lastTs = Date.now();
  let rafId = null;
  let destroyed = false;

  const syncLabels = () => {
    const curNode = script[wpIdx] || script[0];
    const stop = CITY_TOUR_STOPS.find((s) => s.id === curNode.stopId) || CITY_TOUR_STOPS[0];
    if (captionEl) captionEl.textContent = t(stop.captionKey);
    if (landmarkEl) landmarkEl.textContent = `${stop.icon} ${t(stop.titleKey)}`;
    if (stopsWrap) {
      stopsWrap.querySelectorAll("[data-city-stop]").forEach((btn) => {
        const isActive = btn.dataset.cityStop === stop.id;
        btn.classList.toggle("on", isActive);
        btn.setAttribute("aria-selected", isActive ? "true" : "false");
        const lbl = btn.querySelector(".city-stop-lbl");
        const st = CITY_TOUR_STOPS.find((item) => item.id === btn.dataset.cityStop);
        if (lbl && st) lbl.textContent = t(st.titleKey);
      });
    }
    if (nextBtn) nextBtn.textContent = t("login.cityTour.nextStop");
    if (pauseBtn) {
      pauseBtn.textContent = playing ? t("login.showcase.pauseBtn") : t("login.showcase.playBtn");
      pauseBtn.setAttribute("aria-pressed", playing ? "false" : "true");
    }
  };

  const jumpToStop = (stopId) => {
    const idx = script.findIndex((wp) => wp.stopId === stopId);
    if (idx < 0) return;
    wpIdx = idx;
    posX = script[idx].x;
    posY = script[idx].y;
    dir = script[idx].dir || "down";
    pauseElapsed = 0;
    moving = false;
    syncLabels();
  };

  if (stopsWrap) {
    stopsWrap.onclick = (e) => {
      const btn = e.target.closest("[data-city-stop]");
      if (!btn) return;
      jumpToStop(btn.dataset.cityStop);
    };
  }

  if (nextBtn) {
    nextBtn.onclick = () => {
      const curStopId = (script[wpIdx] || script[0]).stopId;
      const curStopIdx = CITY_TOUR_STOPS.findIndex((s) => s.id === curStopId);
      const nextStop = CITY_TOUR_STOPS[(curStopIdx + 1) % CITY_TOUR_STOPS.length];
      jumpToStop(nextStop.id);
    };
  }

  if (pauseBtn) {
    pauseBtn.onclick = () => {
      playing = !playing;
      lastTs = Date.now();
      syncLabels();
    };
  }

  canvas.onclick = () => {
    if (nextBtn) nextBtn.onclick();
  };

  on("lang", syncLabels);

  const W = 960;
  const H = 300;
  const ZOOM = 1.24;

  function stepWalker(dtSec) {
    const target = script[wpIdx];
    const dx = target.x - posX;
    const dy = target.y - posY;
    const dist = Math.hypot(dx, dy);

    if (dist > 0.08) {
      moving = true;
      const step = Math.min(dist, 3.6 * dtSec);
      posX += (dx / dist) * step;
      posY += (dy / dist) * step;
      dir = vectorToDir8(dx, dy, dir);
      phase += dtSec * 8.5;
      pauseElapsed = 0;
      return;
    }

    posX = target.x;
    posY = target.y;
    moving = false;
    if (target.dir) dir = target.dir;
    pauseElapsed += dtSec * 1000;
    const holdDur = target.pauseMs || 500;
    if (pauseElapsed >= holdDur) {
      wpIdx = (wpIdx + 1) % script.length;
      pauseElapsed = 0;
      syncLabels();
    }
  }

  function renderFrame() {
    if (destroyed) return;
    if (document.body?.dataset?.screen !== "login") {
      rafId = null;
      return;
    }

    const nowMs = Date.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastTs) / 1000));
    lastTs = nowMs;
    const timeSec = nowMs / 1000;

    if (playing) {
      stepWalker(dtSec);
    }

    if (progressBarEl) {
      const frac = (wpIdx + Math.min(1, pauseElapsed / (script[wpIdx]?.pauseMs || 600))) / script.length;
      progressBarEl.style.transform = `scaleX(${Math.min(1, Math.max(0.02, frac)).toFixed(4)})`;
    }

    const vw = W / ZOOM;
    const vh = H / ZOOM;
    const worldW = mapSize.w * TILE;
    const worldH = mapSize.h * TILE;
    const targetCamX = Math.max(0, Math.min(worldW - vw, posX * TILE - vw / 2));
    const targetCamY = Math.max(0, Math.min(worldH - vh, posY * TILE - vh / 2));
    camX += (targetCamX - camX) * Math.min(1, dtSec * 6.5);
    camY += (targetCamY - camY) * Math.min(1, dtSec * 6.5);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.setTransform(dpr * ZOOM, 0, 0, dpr * ZOOM, -camX * dpr * ZOOM, -camY * dpr * ZOOM);

    const x0 = Math.max(0, Math.floor(camX / TILE));
    const x1 = Math.min(mapSize.w - 1, Math.ceil((camX + vw) / TILE));
    const y0 = Math.max(0, Math.floor(camY / TILE));
    const y1 = Math.min(mapSize.h - 1, Math.ceil((camY + vh) / TILE));

    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        drawGroundTile(ctx, tx, ty, timeSec);
      }
    }

    const entities = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const gt = GRID[ty]?.[tx];
        if (gt === T.FENCE || gt === T.GATE) drawTourFence(ctx, tx, ty);
        if (gt === T.TREE) entities.push({ y: (ty + 1) * TILE, draw: () => drawTourTree(ctx, tx, ty) });
      }
    }

    // Example Public Farm crops
    const pf = PUBLIC_FARM;
    for (let cy = pf.y0; cy < pf.y0 + pf.h; cy++) {
      for (let cx = pf.x0; cx < pf.x0 + pf.w; cx++) {
        if (cx < x0 - 1 || cx > x1 + 1 || cy < y0 - 1 || cy > y1 + 1) continue;
        const cropId = EXAMPLE_CROP_IDS[(cx + cy * 2) % EXAMPLE_CROP_IDS.length];
        drawCropVisual(ctx, {
          tx: cx,
          ty: cy,
          tile: { crop: cropId, plantedAt: 0 },
          state: { crop: cropId, stage: "ripe", phase: 4, progress: 1 },
          scope: "public",
          time: timeSec,
          isMine: false
        });
      }
    }

    // Town Buildings
    for (const b of BUILDINGS) {
      if (b.x + b.w < x0 - 2 || b.x > x1 + 2 || b.y + b.h < y0 - 2 || b.y > y1 + 2) continue;
      entities.push({ y: (b.y + b.h) * TILE, draw: () => drawBuilding(ctx, b, timeSec) });
    }

    // Town Signs
    for (const s of AD_SIGNS) {
      if (s.x < x0 - 3 || s.x > x1 + 3 || s.y < y0 - 3 || s.y > y1 + 3) continue;
      if (s.id !== "sign_center") {
        entities.push({ y: (s.y + 1) * TILE, draw: () => drawTourSmallSign(ctx, s, timeSec) });
      }
    }

    // Example Offline Villagers strolling along sidewalks
    for (const v of EXAMPLE_VILLAGERS) {
      const a = v.pts[0];
      const b = v.pts[1];
      const ping = 0.5 - 0.5 * Math.cos(timeSec * 0.45 * v.speed);
      const vx = a.x + (b.x - a.x) * ping;
      const vy = a.y + (b.y - a.y) * ping;
      const fwd = Math.sin(timeSec * 0.45 * v.speed) >= 0;
      const vDir = vectorToDir8(fwd ? (b.x - a.x) : (a.x - b.x), fwd ? (b.y - a.y) : (a.y - b.y), "down");
      entities.push({
        y: vy * TILE,
        draw: () => drawCharacter(ctx, vx * TILE, vy * TILE, v.look, {
          dir: vDir,
          phase: timeSec * 7.2,
          moving: true,
          equipped: v.eq
        })
      });
    }

    // Touring Example Hero
    const curWp = script[wpIdx] || script[0];
    let heroAction = null;
    if (!moving && curWp.action) {
      const actDur = curWp.pauseMs || 1200;
      heroAction = {
        kind: curWp.action,
        t: Math.min(1, pauseElapsed / actDur),
        toolId: curWp.toolId || null,
        emoji: curWp.emoji || null
      };
    }

    entities.push({
      y: posY * TILE,
      draw: () => drawCharacter(ctx, posX * TILE, posY * TILE, walkerLook, {
        dir,
        phase,
        moving,
        action: heroAction,
        equipped: walkerEquip,
        holdTool: curWp.holdTool || null
      })
    });

    entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());

    const fe = getForestExit();
    const de = getDungeonExit();
    drawTourGateArches(ctx, fe, de, timeSec);

    // Real Town Landmark Labels
    drawTourPill(ctx, `🌾 ${t("place.publicFarm")}`, (pf.x0 + pf.w / 2) * TILE, (pf.y0 - 0.45) * TILE, "#59d17a");
    drawTourPill(ctx, `⚔️ ${t("place.dungeon")}`, (de.tx0 + 1.35) * TILE, (de.ty0 - 0.35) * TILE, "#59d17a");
    drawTourPill(ctx, `🌲 ${t("forest.enterFromTown")}`, (fe.tx0 + 0.55) * TILE, (fe.ty0 - 0.35) * TILE, "#59d17a");
    for (const b of BUILDINGS) {
      if (b.x + b.w < x0 - 2 || b.x > x1 + 2 || b.y + b.h < y0 - 2 || b.y > y1 + 2) continue;
      const icon = b.id === "gameMarket" ? "🏪" : b.id === "bazaar" ? "🧺" : b.id === "government" ? "🏛️" : b.id === "casino" ? "🎰" : b.id === "mines" ? "⛏️" : b.id === "postOffice" ? "📮" : b.id === "restaurant" ? "🍳" : b.id === "blacksmith" ? "⚒️" : "🔨";
      drawTourPill(ctx, `${icon} ${t(`place.${b.id}`)}`, (b.x + b.w / 2) * TILE, (b.y - 0.35) * TILE, "#f5c518");
    }
    for (const l of LAND_META) {
      if (l.x0 > x1 + 1 || l.x0 + LAND_SIZE < x0 - 1 || l.y0 > y1 + 1 || l.y0 + LAND_SIZE < y0 - 1) continue;
      drawTourPill(ctx, `🏷️ ${l.priceGold} 🥇`, (l.x0 + LAND_SIZE / 2) * TILE, (l.y0 - 0.4) * TILE, null, 9.5);
    }

    drawTourPill(ctx, `⭐ ${t("login.cityTour.heroTag")}`, posX * TILE, posY * TILE - 46, "#f5c518", 10);
    ctx.restore();

    rafId = requestAnimationFrame(renderFrame);
  }

  const startLoop = () => {
    if (destroyed || rafId !== null) return;
    if (document.body?.dataset?.screen !== "login") return;
    lastTs = Date.now();
    rafId = requestAnimationFrame(renderFrame);
  };

  if (typeof MutationObserver === "function" && document.body) {
    const obs = new MutationObserver(() => {
      if (document.body?.dataset?.screen === "login") startLoop();
    });
    obs.observe(document.body, { attributes: true, attributeFilter: ["data-screen"] });
  }

  syncLabels();
  startLoop();

  return {
    jumpToStop,
    destroy() {
      destroyed = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  };
}
