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

const inBounds = (x, y) => x >= 0 && y >= 0 && x < mapSize.w && y < mapSize.h;

function fill(x, y, w, h, type) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (inBounds(i, j)) GRID[j][i] = type;
}

function reserve(x, y, w, h, pad = 1) {
  for (let j = y - pad; j < y + h + pad; j++) for (let i = x - pad; i < x + w + pad; i++) if (inBounds(i, j)) reserved[j][i] = true;
}

function rebuildGrid() {
  const W = mapSize.w, H = mapSize.h;

  GRID.length = 0;
  reserved = [];
  for (let y = 0; y < H; y++) {
    GRID.push(new Array(W).fill(T.GRASS));
    reserved.push(new Array(W).fill(false));
  }

  farmIndex.clear();
  fenceIndex.clear();
  gateIndex.clear();

  const roadY = getMainRoadY();
  const roadX = getMainRoadX();

  // Roads
  fill(2, roadY, W - 4, 2, T.PATH); reserve(2, roadY, W - 4, 2);
  fill(roadX, 2, 2, H - 4, T.PATH); reserve(roadX, 2, 2, H - 4);

  // Public farm
  {
    const f = PUBLIC_FARM;
    fill(f.x0, f.y0, f.w, f.h, T.SOIL);
    for (let j = f.y0; j < f.y0 + f.h; j++) {
      for (let i = f.x0; i < f.x0 + f.w; i++) {
        if (inBounds(i, j)) farmIndex.set(`${i}_${j}`, { scope: "public" });
      }
    }
    reserve(f.x0, f.y0, f.w, f.h, 2);
    const pathX = f.x0 + Math.floor(f.w / 2);
    if (f.y0 + f.h <= roadY) {
      fill(pathX, f.y0 + f.h, 2, roadY - (f.y0 + f.h), T.PATH);
    } else if (f.y0 >= roadY + 2) {
      fill(pathX, roadY + 2, 2, f.y0 - (roadY + 2), T.PATH);
    }
  }

  // Buildings + path to the main road (paths drawn first so buildings stay intact)
  for (const b of BUILDINGS) {
    const col = b.x + Math.floor(b.w / 2);
    if (b.y + b.h <= roadY) {
      fill(col, b.y + b.h, 1, roadY - (b.y + b.h), T.PATH);
    } else if (b.y >= roadY + 2) {
      fill(col, roadY + 2, 1, b.y - (roadY + 2), T.PATH);
      fill(col, b.y + b.h, 1, 1, T.PATH);
    }
  }
  for (const b of BUILDINGS) {
    fill(b.x, b.y, b.w, b.h, T.BUILDING);
    reserve(b.x, b.y, b.w, b.h, 1);
  }

  // Private lands
  for (const l of LAND_META) {
    const { x0, y0 } = l;
    for (let j = y0; j < y0 + LAND_SIZE; j++) {
      for (let i = x0; i < x0 + LAND_SIZE; i++) {
        if (!inBounds(i, j)) continue;
        const edge = i === x0 || j === y0 || i === x0 + LAND_SIZE - 1 || j === y0 + LAND_SIZE - 1;
        const key = `${i}_${j}`;
        if (edge) {
          const isGate = j === y0 && l.gateTiles.includes(i);
          GRID[j][i] = isGate ? T.GATE : T.FENCE;
          fenceIndex.set(key, l.id);
          if (isGate) gateIndex.set(key, l.id);
        } else {
          GRID[j][i] = T.SOIL;
          farmIndex.set(key, { scope: l.id });
        }
      }
    }
    reserve(x0, y0, LAND_SIZE, LAND_SIZE, 1);
    fill(l.gateTiles[0], y0 - 1, 2, 1, T.PATH);
    if (y0 === roadY + 4) fill(l.gateTiles[0], roadY + 2, 2, 2, T.PATH);
  }

  // Pond
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = (x - 5) / 3.6, dy = (y - 29) / 5;
    if (dx * dx + dy * dy <= 1 && GRID[y][x] === T.GRASS) {
      GRID[y][x] = T.WATER;
      reserved[y][x] = true;
    }
  }

  // Spawn area stays clear
  reserve(Math.floor(SPAWN.x) - 2, Math.floor(SPAWN.y) - 2, 5, 5, 0);

  // Roadside billboard signs stay clear of trees (plus wide clearance for central gantry pillars)
  for (const s of AD_SIGNS) {
    if (s.id === "sign_center") reserve(s.x - 3, s.y - 1, 7, 2, 0);
    else reserve(s.x, s.y, 1, 1, 0);
  }

  // Border forest + scattered trees (preserve eastern road exit to the Forest)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const border = x < 2 || y < 2 || x >= W - 2 || y >= H - 2;
    if (border) GRID[y][x] = T.TREE;
    else if (GRID[y][x] === T.GRASS && !reserved[y][x] && hash2(x, y) < 0.05) GRID[y][x] = T.TREE;
  }

  // Western road gateway to the Dungeons (y = roadY..roadY+1, x = 0..1)
  fill(0, roadY, 2, 2, T.PATH);
  reserve(0, roadY - 1, 2, 4, 0);

  // Eastern road gateway to the Forest (y = roadY..roadY+1, x = W-2..W-1)
  fill(W - 2, roadY, 2, 2, T.PATH);
  reserve(W - 2, roadY - 1, 2, 4, 0);
}

export function applyMapConfig(mapConfig = null, customLands = []) {
  mapSize.w = Math.max(20, Math.min(200, Math.round(Number(mapConfig?.width)) || MAP_W));
  mapSize.h = Math.max(20, Math.min(200, Math.round(Number(mapConfig?.height)) || MAP_H));

  const clampCoord = (val, min, max) => Math.max(min, Math.min(Math.max(min, max), Math.round(val)));

  if (mapConfig?.publicFarm && Number.isFinite(Number(mapConfig.publicFarm.x0)) && Number.isFinite(Number(mapConfig.publicFarm.y0))) {
    PUBLIC_FARM.x0 = clampCoord(Number(mapConfig.publicFarm.x0), 2, mapSize.w - 2 - PUBLIC_FARM.w);
    PUBLIC_FARM.y0 = clampCoord(Number(mapConfig.publicFarm.y0), 2, mapSize.h - 2 - PUBLIC_FARM.h);
  } else {
    PUBLIC_FARM.x0 = clampCoord(12, 2, mapSize.w - 2 - PUBLIC_FARM.w);
    PUBLIC_FARM.y0 = clampCoord(12, 2, mapSize.h - 2 - PUBLIC_FARM.h);
  }

  const nextBuildings = BASE_BUILDINGS.map((b) => {
    const ov = mapConfig?.buildings?.[b.id];
    const rawX = ov && Number.isFinite(Number(ov.x)) ? Number(ov.x) : b.x;
    const rawY = ov && Number.isFinite(Number(ov.y)) ? Number(ov.y) : b.y;
    const x = clampCoord(rawX, 2, mapSize.w - 2 - b.w);
    const y = clampCoord(rawY, 2, mapSize.h - 3 - b.h);
    return {
      ...b,
      x,
      y,
      front: { x: x + Math.floor(b.w / 2) + 0.5, y: y + b.h + 0.6 }
    };
  });
  BUILDINGS.splice(0, BUILDINGS.length, ...nextBuildings);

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

  const nextLands = combinedLands.map((l) => {
    const ov = mapConfig?.lands?.[l.id];
    const rawX = ov && Number.isFinite(Number(ov.x0)) ? Number(ov.x0) : l.x0;
    const rawY = ov && Number.isFinite(Number(ov.y0)) ? Number(ov.y0) : l.y0;
    const x0 = clampCoord(rawX, 2, mapSize.w - 2 - LAND_SIZE);
    const y0 = clampCoord(rawY, 2, mapSize.h - 2 - LAND_SIZE);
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
  LAND_META.splice(0, LAND_META.length, ...nextLands);

  rebuildGrid();
  emit("mapUpdated");
}

// Initial build
applyMapConfig();

export const isBlockedStatic = (tx, ty) => {
  if (!inBounds(tx, ty)) return true;
  const g = GRID[ty][tx];
  if (g === T.WATER || g === T.TREE || g === T.BUILDING || g === T.FENCE) return true;
  if (g === T.GRASS && AD_SIGNS.some((s) => s.id !== "sign_center" && s.x === tx && s.y === ty)) return true;
  return false;
};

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
