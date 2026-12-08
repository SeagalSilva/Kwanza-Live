// Pure Restaurant interior geometry, table/seat definitions, collision, and outdoor road-preferring pathfinding.
// Shared cleanly by both the Node.js authoritative server simulation and the browser client renderer.
import {
  BUILDINGS,
  GRID,
  T,
  mapSize,
  getMainRoadX,
  getMainRoadY,
  isBlockedStatic
} from "./map.js";

export const RESTAURANT_W = 20;
export const RESTAURANT_H = 16;
export const RESTAURANT_SPAWN = { x: 10, y: 14.2 };
export const RESTAURANT_EXIT = { x: 10, y: 15.6 };
export const RESTAURANT_KITCHEN_SPOT = { x: 13.5, y: 4.55 };

export const RESTAURANT_TABLE_DEFS = [
  {
    id: "table_1",
    x: 5.5,
    y: 7.5,
    blockTx: 5,
    blockTy: 7,
    seats: [
      { x: 4.45, y: 7.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 4.45, exitY: 8.65 },
      { x: 6.55, y: 7.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 6.55, exitY: 8.65 }
    ]
  },
  {
    id: "table_2",
    x: 14.5,
    y: 7.5,
    blockTx: 14,
    blockTy: 7,
    seats: [
      { x: 13.45, y: 7.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 13.45, exitY: 8.65 },
      { x: 15.55, y: 7.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 15.55, exitY: 8.65 }
    ]
  },
  {
    id: "table_3",
    x: 5.5,
    y: 11.5,
    blockTx: 5,
    blockTy: 11,
    seats: [
      { x: 4.45, y: 11.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 4.45, exitY: 12.65 },
      { x: 6.55, y: 11.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 6.55, exitY: 12.65 }
    ]
  },
  {
    id: "table_4",
    x: 14.5,
    y: 11.5,
    blockTx: 14,
    blockTy: 11,
    seats: [
      { x: 13.45, y: 11.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 13.45, exitY: 12.65 },
      { x: 15.55, y: 11.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 15.55, exitY: 12.65 }
    ]
  }
];

export function cloneRestaurantTables() {
  return RESTAURANT_TABLE_DEFS.map((tbl) => ({
    ...tbl,
    seats: tbl.seats.map((seat) => ({
      ...seat,
      occupied: false,
      occupant: null,
      occupantName: null,
      orderId: null,
      plate: null,
      dirty: false,
      seatedAt: 0
    }))
  }));
}

export function isRestaurantBlocked(tx, ty) {
  if (tx < 1 || ty < 2 || tx >= RESTAURANT_W - 1 || ty >= RESTAURANT_H - 1) {
    if (ty === RESTAURANT_H - 1 && (tx === 9 || tx === 10 || tx === 11)) return false;
    return true;
  }
  // Behind-counter walkway + slender bar counter at ty = 2..3, tx = 4..15
  if (ty >= 2 && ty <= 3 && tx >= 4 && tx <= 15) return true;
  // Corner potted plants flanking the upper dining hall
  if (ty === 2 && (tx === 1 || tx === RESTAURANT_W - 2)) return true;
  for (const tbl of RESTAURANT_TABLE_DEFS) {
    if (tx === tbl.blockTx && ty === tbl.blockTy) return true;
  }
  return false;
}

export function seatServiceSpot(tbl, seat) {
  const sideOffset = seat.x < tbl.x ? -0.78 : 0.78;
  const x = Math.max(1.4, Math.min(RESTAURANT_W - 1.4, seat.x + sideOffset));
  const y = Math.min(RESTAURANT_H - 2.0, seat.y + 0.65);
  return { x, y };
}

const DIR8_OCTANTS = [
  "right",
  "down-right",
  "down",
  "down-left",
  "left",
  "up-left",
  "up",
  "up-right"
];

export function dir8FromVector(dx, dy, fallback = "down") {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001)) {
    return fallback;
  }
  const angle = Math.atan2(dy, dx);
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return DIR8_OCTANTS[idx] || fallback;
}

export function getRestaurantBuildingFront() {
  const b = BUILDINGS.find((x) => x.id === "restaurant");
  return b?.front ? { x: b.front.x, y: b.front.y } : { x: 15.5, y: 8.6 };
}

export function isWorldTileWalkableForWaiter(tx, ty) {
  const W = mapSize.w || 50;
  const H = mapSize.h || 40;
  if (tx < 2 || ty < 2 || tx >= W - 2 || ty >= H - 2) return false;
  if (isBlockedStatic(tx, ty)) return false;
  if (GRID[ty]?.[tx] === T.GATE) return false;
  return true;
}

function tileStepCost(tx, ty) {
  const g = GRID[ty]?.[tx];
  if (g === T.PATH) return 1;
  if (g === T.SOIL) return 45;
  // Penalize tiles directly behind buildings (north edge y = b.y - 1) so waiter stays in front streets
  for (const b of BUILDINGS) {
    if (tx >= b.x - 1 && tx <= b.x + b.w && ty >= b.y - 2 && ty < b.y) {
      return 35;
    }
  }
  return 9;
}

function nearestWalkableTile(x, y) {
  const tx0 = Math.floor(x);
  const ty0 = Math.floor(y);
  if (isWorldTileWalkableForWaiter(tx0, ty0)) return { tx: tx0, ty: ty0 };
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (isWorldTileWalkableForWaiter(tx0 + dx, ty0 + dy)) {
          return { tx: tx0 + dx, ty: ty0 + dy };
        }
      }
    }
  }
  return { tx: tx0, ty: ty0 };
}

export function buildWorldPathWaypoints(fromX, fromY, toX, toY, finalDir = null) {
  const W = mapSize.w || 50;
  const H = mapSize.h || 40;
  const start = nearestWalkableTile(fromX, fromY);
  const goal = nearestWalkableTile(toX, toY);

  const total = W * H;
  const dist = new Float64Array(total);
  const prev = new Int32Array(total);
  const visited = new Uint8Array(total);
  dist.fill(Infinity);
  prev.fill(-1);

  const sIdx = start.ty * W + start.tx;
  const gIdx = goal.ty * W + goal.tx;
  dist[sIdx] = 0;

  const pq = [[0, sIdx]];
  const popMin = () => {
    const top = pq[0];
    const last = pq.pop();
    if (pq.length > 0) {
      pq[0] = last;
      let i = 0;
      const n = pq.length;
      while (true) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < n && pq[l][0] < pq[smallest][0]) smallest = l;
        if (r < n && pq[r][0] < pq[smallest][0]) smallest = r;
        if (smallest === i) break;
        const tmp = pq[i];
        pq[i] = pq[smallest];
        pq[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };
  const pushHeap = (item) => {
    pq.push(item);
    let i = pq.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (pq[p][0] <= pq[i][0]) break;
      const tmp = pq[i];
      pq[i] = pq[p];
      pq[p] = tmp;
      i = p;
    }
  };

  const dirs = [[0, 1], [1, 0], [-1, 0], [0, -1]];
  let found = false;

  while (pq.length > 0) {
    const [d, cur] = popMin();
    if (visited[cur]) continue;
    visited[cur] = 1;
    if (cur === gIdx) {
      found = true;
      break;
    }
    const cx = cur % W;
    const cy = Math.floor(cur / W);
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isWorldTileWalkableForWaiter(nx, ny)) continue;
      const nIdx = ny * W + nx;
      if (visited[nIdx]) continue;
      const nd = d + tileStepCost(nx, ny);
      if (nd < dist[nIdx]) {
        dist[nIdx] = nd;
        prev[nIdx] = cur;
        pushHeap([nd, nIdx]);
      }
    }
  }

  if (!found) {
    return [{ x: toX, y: toY, ...(finalDir ? { dir: finalDir } : {}) }];
  }

  const rawTiles = [];
  for (let cur = gIdx; cur !== -1; cur = prev[cur]) {
    rawTiles.push({ x: (cur % W) + 0.5, y: Math.floor(cur / W) + 0.5 });
  }
  rawTiles.reverse();

  if (rawTiles.length > 0) {
    rawTiles[0] = { x: start.tx + 0.5, y: start.ty + 0.5 };
    rawTiles[rawTiles.length - 1] = { x: toX, y: toY };
  }

  const compressed = [];
  for (let i = 0; i < rawTiles.length; i++) {
    if (i === 0 || i === rawTiles.length - 1) {
      compressed.push({ ...rawTiles[i] });
      continue;
    }
    const a = rawTiles[i - 1];
    const b = rawTiles[i];
    const c = rawTiles[i + 1];
    const dx1 = Math.sign(Math.round((b.x - a.x) * 10));
    const dy1 = Math.sign(Math.round((b.y - a.y) * 10));
    const dx2 = Math.sign(Math.round((c.x - b.x) * 10));
    const dy2 = Math.sign(Math.round((c.y - b.y) * 10));
    if (dx1 !== dx2 || dy1 !== dy2) {
      compressed.push({ ...b });
    }
  }
  if (finalDir && compressed.length > 0) {
    compressed[compressed.length - 1].dir = finalDir;
  }
  return compressed;
}

export function findWaterBankTarget() {
  const W = mapSize.w || 50;
  const H = mapSize.h || 40;
  let best = null;
  let bestScore = Infinity;
  const dirs = [[0, 1], [1, 0], [-1, 0], [0, -1]];
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      if (GRID[y]?.[x] !== T.WATER) continue;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (!isWorldTileWalkableForWaiter(nx, ny)) continue;
        const score = Math.abs(nx - 6) + Math.abs(ny - 22) * 1.5;
        if (score < bestScore) {
          bestScore = score;
          best = {
            x: nx + 0.5,
            y: ny + 0.5,
            faceDir: dx === -1 ? "right" : dx === 1 ? "left" : dy === -1 ? "down" : "up"
          };
        }
      }
    }
  }
  return best || { x: 5.5, y: 23.5, faceDir: "down" };
}

export function findMainRoadClientsSpot(front) {
  const roadY = getMainRoadY();
  const roadX = getMainRoadX();
  const candidates = [
    { x: Math.max(4.5, Math.min(mapSize.w - 4.5, roadX - 1.5)), y: roadY + 1.45 },
    { x: Math.floor(front.x) + 0.5, y: roadY + 1.45 },
    { x: roadX + 0.5, y: roadY + 1.45 }
  ];
  for (const c of candidates) {
    const tx = Math.floor(c.x);
    const ty = Math.floor(c.y);
    if (isWorldTileWalkableForWaiter(tx, ty)) return c;
  }
  return { x: roadX + 0.5, y: roadY + 0.5 };
}
