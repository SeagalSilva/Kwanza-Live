// Dynamic world layout: tiles, roads, public farm, buildings and private lands.
import { MAP_W, MAP_H } from "../config.js";
import { LANDS, LAND_SIZE, LAND_PRICE_GOLD } from "../data/lands.js";
import { hash2 } from "../utils.js";
import { emit } from "../bus.js";

export const T = { GRASS: 0, PATH: 1, WATER: 2, TREE: 3, BUILDING: 4, FENCE: 5, GATE: 6, SOIL: 7 };

export const mapSize = { w: MAP_W, h: MAP_H };
export const PUBLIC_FARM = { x0: 12, y0: 12, w: 7, h: 6 };
export const SPAWN = { x: 24, y: 22.5 };

export const getMainRoadY = () => (mapSize.h <= 23 ? Math.max(4, mapSize.h - 4) : 20);
export const getMainRoadX = () => (mapSize.w <= 27 ? Math.max(2, Math.floor(mapSize.w / 2) - 1) : 23);

export const getForestExit = () => {
  const ry = getMainRoadY();
  return {
    tx0: mapSize.w - 2,
    tx1: mapSize.w - 1,
    ty0: ry,
    ty1: ry + 1,
    portalX: mapSize.w - 1.15,
    portalY: ry + 1.0,
    returnX: mapSize.w - 2.75,
    returnY: ry + 1.0
  };
};

export const isForestExitTile = (tx, ty) => {
  const ex = getForestExit();
  return tx >= ex.tx0 && tx <= ex.tx1 && ty >= ex.ty0 && ty <= ex.ty1;
};

export const getDungeonExit = () => {
  const ry = getMainRoadY();
  return {
    tx0: 0,
    tx1: 1,
    ty0: ry,
    ty1: ry + 1,
    portalX: 1.15,
    portalY: ry + 1.0,
    returnX: 2.85,
    returnY: ry + 1.0
  };
};

export const isDungeonExitTile = (tx, ty) => {
  const ex = getDungeonExit();
  return tx >= ex.tx0 && tx <= ex.tx1 && ty >= ex.ty0 && ty <= ex.ty1;
};

export const DUNGEON_GUARDIAN = {
  id: "npc_ranger",
  name: "Guardião Silvestre",
  dir: "down",
  look: { skin: 1, hairColor: 1, hairStyle: 3, shirt: 0 },
  emotions: ["alert", "excited", "idea"],
  lines: ["dun.npc1", "dun.npc2", "dun.npc3", "dun.npc4"],
  offsetMs: 0
};

export const getDungeonGuardianPos = () => {
  const ry = getMainRoadY();
  return {
    x: 2.75,
    y: ry - 0.25
  };
};

const DUNGEON_GUARDIAN_SHOW_MS = 5500;
let dungeonGuardianSpeech = null;

export function triggerDungeonGuardianSpeak(nowMs = Date.now()) {
  const lines = DUNGEON_GUARDIAN.lines || [];
  const nextIdx = dungeonGuardianSpeech && lines.length > 0
    ? (dungeonGuardianSpeech.idx + 1) % lines.length
    : 0;
  dungeonGuardianSpeech = { idx: nextIdx, shownAt: nowMs };
  return dungeonGuardianSpeech;
}

export function getDungeonGuardianBubbleState(nowMs = Date.now()) {
  if (!dungeonGuardianSpeech) return null;
  const elapsed = nowMs - dungeonGuardianSpeech.shownAt;
  if (elapsed < 0 || elapsed >= DUNGEON_GUARDIAN_SHOW_MS) return null;
  const remaining = DUNGEON_GUARDIAN_SHOW_MS - elapsed;
  const alpha = elapsed < 350 ? elapsed / 350 : (remaining < 900 ? remaining / 900 : 1);
  const lines = DUNGEON_GUARDIAN.lines || [];
  if (!lines.length) return null;
  return {
    lineKey: lines[dungeonGuardianSpeech.idx % lines.length],
    alpha
  };
}

export const AD_SIGNS = [
  { id: "sign_center", x: 23, y: 19, labelKey: "ad.signCenter" },
  { id: "sign_west",   x: 11, y: 19, labelKey: "ad.signWest" },
  { id: "sign_east",   x: 31, y: 19, labelKey: "ad.signEast" },
  { id: "sign_north",  x: 25, y: 9,  labelKey: "ad.signNorth" },
  { id: "sign_south",  x: 25, y: 30, labelKey: "ad.signSouth" }
];

const BASE_BUILDINGS = [
  { id: "workstation", x: 6,  y: 12, w: 6, h: 4, roof: "#e67e22", body: "#f5e6cb" },
  { id: "government",  x: 18, y: 4,  w: 6, h: 4, roof: "#8e44ad", body: "#f3e5f5" },
  { id: "gameMarket",  x: 27, y: 12, w: 5, h: 4, roof: "#cc092f", body: "#ead9b0" },
  { id: "bazaar",      x: 34, y: 12, w: 7, h: 4, roof: "#2e86de", body: "#efe2c2" },
  { id: "casino",      x: 30, y: 4,  w: 6, h: 4, roof: "#b81d3a", body: "#2c1e2e" },
  { id: "mines",       x: 6,  y: 4,  w: 6, h: 4, roof: "#4f5d65", body: "#bfc9ca" },
  { id: "postOffice",  x: 38, y: 4,  w: 6, h: 4, roof: "#2980b9", body: "#fef9e7" },
  { id: "restaurant",  x: 13, y: 4,  w: 5, h: 4, roof: "#d35400", body: "#f5e6cb" },
  { id: "blacksmith",  x: 2,  y: 12, w: 4, h: 4, roof: "#a83823", body: "#cfc7ba" }
];

export const BUILDINGS = [];
export const LAND_META = [];
export const GRID = [];
let reserved = [];

/** "x_y" → { scope: "public" | landId }   (every farmable tile) */
export const farmIndex = new Map();
/** "x_y" → landId (fence + gate tiles) */
export const fenceIndex = new Map();
/** "x_y" → landId (gate tiles only) */
export const gateIndex = new Map();

function inBoundsForSize(x, y, w, h) {
  return x >= 0 && y >= 0 && x < w && y < h;
}

function computeWorldLayout(mapConfig = null, customLands = []) {
  const w = Math.max(20, Math.min(200, Math.round(Number(mapConfig?.width)) || MAP_W));
  const h = Math.max(20, Math.min(200, Math.round(Number(mapConfig?.height)) || MAP_H));
  const clampCoord = (val, min, max) => Math.max(min, Math.min(Math.max(min, max), Math.round(val)));

  const pfRawX = mapConfig?.publicFarm && Number.isFinite(Number(mapConfig.publicFarm.x0))
    ? Number(mapConfig.publicFarm.x0)
    : 12;
  const pfRawY = mapConfig?.publicFarm && Number.isFinite(Number(mapConfig.publicFarm.y0))
    ? Number(mapConfig.publicFarm.y0)
    : 12;
  const publicFarm = {
    x0: clampCoord(pfRawX, 2, w - 2 - PUBLIC_FARM.w),
    y0: clampCoord(pfRawY, 2, h - 2 - PUBLIC_FARM.h),
    w: PUBLIC_FARM.w,
    h: PUBLIC_FARM.h
  };

  const buildings = BASE_BUILDINGS.map((b) => {
    const ov = mapConfig?.buildings?.[b.id];
    const rawX = ov && Number.isFinite(Number(ov.x)) ? Number(ov.x) : b.x;
    const rawY = ov && Number.isFinite(Number(ov.y)) ? Number(ov.y) : b.y;
    const x = clampCoord(rawX, 2, w - 2 - b.w);
    const y = clampCoord(rawY, 2, h - 3 - b.h);
    return {
      ...b,
      x,
      y,
      front: { x: x + Math.floor(b.w / 2) + 0.5, y: y + b.h + 0.6 }
    };
  });

  const combinedLands = [...LANDS];
  if (Array.isArray(customLands)) {
    for (const cl of customLands) {
      if (!cl || !cl.id) continue;
      if (!combinedLands.some((l) => l.id === cl.id)) {
        const clPrice = Number(cl.priceGold);
        const safeClPrice = Number.isFinite(clPrice) && clPrice >= 1 ? clPrice : LAND_PRICE_GOLD;
        combinedLands.push({
          id: cl.id,
          x0: Number(cl.x0) || 20,
          y0: Number(cl.y0) || 20,
          priceGold: safeClPrice,
          price: safeClPrice
        });
      }
    }
  }

  const lands = combinedLands.map((l) => {
    const ov = mapConfig?.lands?.[l.id];
    const rawX = ov && Number.isFinite(Number(ov.x0)) ? Number(ov.x0) : l.x0;
    const rawY = ov && Number.isFinite(Number(ov.y0)) ? Number(ov.y0) : l.y0;
    const x0 = clampCoord(rawX, 2, w - 2 - LAND_SIZE);
    const y0 = clampCoord(rawY, 2, h - 2 - LAND_SIZE);
    const ovPrice = Number(ov?.priceGold);
    const priceGold = Number.isFinite(ovPrice) && ovPrice >= 1 ? ovPrice : l.priceGold;
    return {
      ...l,
      x0,
      y0,
      priceGold,
      price: priceGold,
      gateTiles: [x0 + 2, x0 + 3],
      sign: { x: x0 + 3, y: y0 - 0.6 }
    };
  });

  const grid = [];
  const resv = [];
  for (let y = 0; y < h; y++) {
    grid.push(new Array(w).fill(T.GRASS));
    resv.push(new Array(w).fill(false));
  }
  const fIdx = new Map();
  const fncIdx = new Map();
  const gIdx = new Map();

  const fillGrid = (x, y, rw, rh, type) => {
    for (let j = y; j < y + rh; j++) {
      for (let i = x; i < x + rw; i++) {
        if (inBoundsForSize(i, j, w, h)) grid[j][i] = type;
      }
    }
  };
  const reserveGrid = (x, y, rw, rh, pad = 1) => {
    for (let j = y - pad; j < y + rh + pad; j++) {
      for (let i = x - pad; i < x + rw + pad; i++) {
        if (inBoundsForSize(i, j, w, h)) resv[j][i] = true;
      }
    }
  };

  const roadY = h <= 23 ? Math.max(4, h - 4) : 20;
  const roadX = w <= 27 ? Math.max(2, Math.floor(w / 2) - 1) : 23;

  // Roads
  fillGrid(2, roadY, w - 4, 2, T.PATH); reserveGrid(2, roadY, w - 4, 2);
  fillGrid(roadX, 2, 2, h - 4, T.PATH); reserveGrid(roadX, 2, 2, h - 4);

  // Public farm
  {
    const f = publicFarm;
    fillGrid(f.x0, f.y0, f.w, f.h, T.SOIL);
    for (let j = f.y0; j < f.y0 + f.h; j++) {
      for (let i = f.x0; i < f.x0 + f.w; i++) {
        if (inBoundsForSize(i, j, w, h)) fIdx.set(`${i}_${j}`, { scope: "public" });
      }
    }
    reserveGrid(f.x0, f.y0, f.w, f.h, 2);
    const pathX = f.x0 + Math.floor(f.w / 2);
    if (f.y0 + f.h <= roadY) {
      fillGrid(pathX, f.y0 + f.h, 2, roadY - (f.y0 + f.h), T.PATH);
    } else if (f.y0 >= roadY + 2) {
      fillGrid(pathX, roadY + 2, 2, f.y0 - (roadY + 2), T.PATH);
    }
  }

  // Buildings + path to the main road (paths drawn first so buildings stay intact)
  for (const b of buildings) {
    const col = b.x + Math.floor(b.w / 2);
    if (b.y + b.h <= roadY) {
      fillGrid(col, b.y + b.h, 1, roadY - (b.y + b.h), T.PATH);
    } else if (b.y >= roadY + 2) {
      fillGrid(col, roadY + 2, 1, b.y - (roadY + 2), T.PATH);
      fillGrid(col, b.y + b.h, 1, 1, T.PATH);
    }
  }
  for (const b of buildings) {
    fillGrid(b.x, b.y, b.w, b.h, T.BUILDING);
    reserveGrid(b.x, b.y, b.w, b.h, 1);
  }

  // Private lands
  for (const l of lands) {
    const { x0, y0 } = l;
    for (let j = y0; j < y0 + LAND_SIZE; j++) {
      for (let i = x0; i < x0 + LAND_SIZE; i++) {
        if (!inBoundsForSize(i, j, w, h)) continue;
        const edge = i === x0 || j === y0 || i === x0 + LAND_SIZE - 1 || j === y0 + LAND_SIZE - 1;
        const key = `${i}_${j}`;
        if (edge) {
          const isGate = j === y0 && l.gateTiles.includes(i);
          grid[j][i] = isGate ? T.GATE : T.FENCE;
          fncIdx.set(key, l.id);
          if (isGate) gIdx.set(key, l.id);
        } else {
          grid[j][i] = T.SOIL;
          fIdx.set(key, { scope: l.id });
        }
      }
    }
    reserveGrid(x0, y0, LAND_SIZE, LAND_SIZE, 1);
    fillGrid(l.gateTiles[0], y0 - 1, 2, 1, T.PATH);
    if (y0 === roadY + 4) fillGrid(l.gateTiles[0], roadY + 2, 2, 2, T.PATH);
  }

  // Pond
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - 5) / 3.6, dy = (y - 29) / 5;
      if (dx * dx + dy * dy <= 1 && grid[y][x] === T.GRASS) {
        grid[y][x] = T.WATER;
        resv[y][x] = true;
      }
    }
  }

  // Spawn area stays clear
  reserveGrid(Math.floor(SPAWN.x) - 2, Math.floor(SPAWN.y) - 2, 5, 5, 0);

  // Roadside billboard signs stay clear of trees
  for (const s of AD_SIGNS) {
    if (s.id === "sign_center") reserveGrid(s.x - 3, s.y - 1, 7, 2, 0);
    else reserveGrid(s.x, s.y, 1, 1, 0);
  }

  // Border forest + scattered trees
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const border = x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
      if (border) grid[y][x] = T.TREE;
      else if (grid[y][x] === T.GRASS && !resv[y][x] && hash2(x, y) < 0.05) grid[y][x] = T.TREE;
    }
  }

  // Western road gateway to the Dungeons (plus Guardian clearing) & Eastern road gateway to the Forest
  fillGrid(0, roadY, 2, 2, T.PATH);
  reserveGrid(0, roadY - 1, 4, 4, 0);
  fillGrid(w - 2, roadY, 2, 2, T.PATH);
  reserveGrid(w - 2, roadY - 1, 2, 4, 0);

  return {
    w,
    h,
    roadY,
    roadX,
    publicFarm,
    buildings,
    lands,
    grid,
    resv,
    fIdx,
    fncIdx,
    gIdx
  };
}

function isBlockedInGrid(grid, w, h, tx, ty) {
  if (!inBoundsForSize(tx, ty, w, h)) return true;
  const g = grid[ty][tx];
  if (g === T.WATER || g === T.TREE || g === T.BUILDING || g === T.FENCE) return true;
  if (g === T.GRASS && AD_SIGNS.some((s) => s.id !== "sign_center" && s.x === tx && s.y === ty)) return true;
  return false;
}

/**
 * Pure standalone map builder for server-side multi-city simulations.
 * Returns an isolated worldMap snapshot matching applyMapConfig() tile-for-tile.
 */
export function buildWorldMapData(mapConfig = null, customLands = []) {
  const layout = computeWorldLayout(mapConfig, customLands);
  return {
    mapSize: { w: layout.w, h: layout.h },
    PUBLIC_FARM: layout.publicFarm,
    BUILDINGS: layout.buildings,
    LAND_META: layout.lands,
    GRID: layout.grid,
    getMainRoadY: () => layout.roadY,
    getMainRoadX: () => layout.roadX,
    isBlockedStatic: (tx, ty) => isBlockedInGrid(layout.grid, layout.w, layout.h, tx, ty)
  };
}

function rebuildGrid() {
  const layout = computeWorldLayout(
    {
      width: mapSize.w,
      height: mapSize.h,
      publicFarm: { x0: PUBLIC_FARM.x0, y0: PUBLIC_FARM.y0 },
      buildings: Object.fromEntries(BUILDINGS.map((b) => [b.id, { x: b.x, y: b.y }])),
      lands: Object.fromEntries(LAND_META.map((l) => [l.id, { x0: l.x0, y0: l.y0, priceGold: l.priceGold }]))
    },
    LAND_META.filter((l) => !LANDS.some((b) => b.id === l.id))
  );
  GRID.length = 0;
  for (const row of layout.grid) GRID.push(row);
  reserved = layout.resv;
  farmIndex.clear();
  for (const [k, v] of layout.fIdx.entries()) farmIndex.set(k, v);
  fenceIndex.clear();
  for (const [k, v] of layout.fncIdx.entries()) fenceIndex.set(k, v);
  gateIndex.clear();
  for (const [k, v] of layout.gIdx.entries()) gateIndex.set(k, v);
}

export function applyMapConfig(mapConfig = null, customLands = []) {
  const layout = computeWorldLayout(mapConfig, customLands);
  mapSize.w = layout.w;
  mapSize.h = layout.h;
  PUBLIC_FARM.x0 = layout.publicFarm.x0;
  PUBLIC_FARM.y0 = layout.publicFarm.y0;
  BUILDINGS.splice(0, BUILDINGS.length, ...layout.buildings);
  LAND_META.splice(0, LAND_META.length, ...layout.lands);
  GRID.length = 0;
  for (const row of layout.grid) GRID.push(row);
  reserved = layout.resv;
  farmIndex.clear();
  for (const [k, v] of layout.fIdx.entries()) farmIndex.set(k, v);
  fenceIndex.clear();
  for (const [k, v] of layout.fncIdx.entries()) fenceIndex.set(k, v);
  gateIndex.clear();
  for (const [k, v] of layout.gIdx.entries()) gateIndex.set(k, v);
  emit("mapUpdated");
}

// Initial build
applyMapConfig();

export const isBlockedStatic = (tx, ty) => isBlockedInGrid(GRID, mapSize.w, mapSize.h, tx, ty);

const isSignTileValid = (s) => {
  const g = GRID[s.y]?.[s.x];
  if (s.id === "sign_center") return g === T.GRASS || g === T.PATH;
  return g === T.GRASS;
};

export const adSignAtTile = (tx, ty) =>
  AD_SIGNS.find((s) => s.x === tx && s.y === ty && isSignTileValid(s)) || null;

export const adSignAtWorld = (wx, wy) =>
  AD_SIGNS.find((s) => {
    if (!isSignTileValid(s)) return false;
    if (s.id === "sign_center") {
      return Math.abs(wx - (s.x + 0.5)) <= 3.1 && wy >= s.y - 2.75 && wy <= s.y + 0.5;
    }
    return (
      Math.abs(wx - (s.x + 0.5)) <= 0.55 &&
      wy >= s.y - 0.12 &&
      wy <= s.y + 1.0
    );
  }) || null;

export const buildingAtTile = (tx, ty) =>
  BUILDINGS.find((b) => tx >= b.x && tx < b.x + b.w && ty >= b.y && ty < b.y + b.h) || null;

/** Land whose 6x6 footprint contains this tile. */
export const landAtTile = (tx, ty) =>
  LAND_META.find((l) => tx >= l.x0 && tx < l.x0 + LAND_SIZE && ty >= l.y0 && ty < l.y0 + LAND_SIZE) || null;
