// Walkable interior room for the Restaurant ("Restaurante") and cross-room Waiter AI.
// Supports interactive free-table selection, waiter order -> 5s kitchen prep -> exact meal delivery,
// 5s eating animation + energy reward, automatic exit from chair + table cleanup, and autonomous road-following idle routines.
import { TILE } from "../config.js";
import { S, energy, getLocalEquippedGear } from "../state.js";
import { t } from "../i18n.js";
import { playEnterBuilding, playDungeonHeal, playHarvest } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "../systems/db.js";
import { drawCharacter, vectorToDir8 } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { triggerPlayerAction, getActivePlayerAction, drawActionEffects } from "./actionFx.js";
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

export const RESTAURANT_TABLES = [
  {
    id: "table_1",
    x: 5.5,
    y: 7.5,
    blockTx: 5,
    blockTy: 7,
    seats: [
      { x: 4.45, y: 7.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 4.45, exitY: 8.65, occupied: false, occupant: null, plate: null, dirty: false },
      { x: 6.55, y: 7.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 6.55, exitY: 8.65, occupied: false, occupant: null, plate: null, dirty: false }
    ]
  },
  {
    id: "table_2",
    x: 14.5,
    y: 7.5,
    blockTx: 14,
    blockTy: 7,
    seats: [
      { x: 13.45, y: 7.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 13.45, exitY: 8.65, occupied: false, occupant: null, plate: null, dirty: false },
      { x: 15.55, y: 7.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 15.55, exitY: 8.65, occupied: false, occupant: null, plate: null, dirty: false }
    ]
  },
  {
    id: "table_3",
    x: 5.5,
    y: 11.5,
    blockTx: 5,
    blockTy: 11,
    seats: [
      { x: 4.45, y: 11.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 4.45, exitY: 12.65, occupied: false, occupant: null, plate: null, dirty: false },
      { x: 6.55, y: 11.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 6.55, exitY: 12.65, occupied: false, occupant: null, plate: null, dirty: false }
    ]
  },
  {
    id: "table_4",
    x: 14.5,
    y: 11.5,
    blockTx: 14,
    blockTy: 11,
    seats: [
      { x: 13.45, y: 11.55, dir: "right", plateOffsetX: -0.34, plateOffsetY: -0.06, exitX: 13.45, exitY: 12.65, occupied: false, occupant: null, plate: null, dirty: false },
      { x: 15.55, y: 11.55, dir: "left",  plateOffsetX:  0.34, plateOffsetY: -0.06, exitX: 15.55, exitY: 12.65, occupied: false, occupant: null, plate: null, dirty: false }
    ]
  }
];

export const RESTAURANT_MANAGER = {
  id: "npc_restaurant_manager",
  nameKey: "rest.managerName",
  x: 10.0,
  y: 2.82,
  approach: { x: 10.0, y: 4.55 },
  dir: "down",
  look: { skin: 1, hairColor: 2, hairStyle: 1, shirt: 2 },
  emotions: ["happy", "idea", "food"],
  lines: ["rest.managerBubble1", "rest.managerBubble2", "rest.managerBubble3"]
};

export const RESTAURANT_WAITER = {
  id: "npc_restaurant_waiter",
  nameKey: "rest.waiterName",
  location: "restaurant", // "restaurant" | "world"
  x: 7.0,
  y: 5.2,
  dir: "right",
  moving: false,
  phase: 0,
  look: { skin: 3, hairColor: 1, hairStyle: 2, shirt: 4 },
  emotions: ["happy", "chatty", "food"],
  state: "idle",
  subPhase: null,
  taskTimer: 0,
  idleCycleIdx: -1,
  idleCooldown: 1.5,
  waypoints: [],
  waiterTray: null,
  waiterTool: null,
  action: null,
  bubble: null,
  orderKey: null,
  activeOrder: null,
  activeCleanup: null,
  pendingCleanups: []
};

const localParticles = [];
let orderSeq = 0;

function spawnRoomParticle(room, p) {
  if (localParticles.length > 90) localParticles.shift();
  localParticles.push({ room, bornAt: Date.now(), ttl: 1200, ...p });
}

function setWaiterBubble(textKey, durationMs = 4200) {
  if (!textKey) {
    RESTAURANT_WAITER.bubble = null;
    return;
  }
  RESTAURANT_WAITER.bubble = {
    text: t(textKey),
    expiresAt: Date.now() + durationMs
  };
}

const NPC_CYCLE_MS = 16000;
const NPC_SHOW_MS = 5200;

function getNpcBubble(nowMs) {
  const cycleIdx = Math.floor(nowMs / NPC_CYCLE_MS);
  const inCycle = nowMs % NPC_CYCLE_MS;
  if (inCycle > NPC_SHOW_MS) return null;
  const remaining = NPC_SHOW_MS - inCycle;
  const alpha = inCycle < 350 ? inCycle / 350 : (remaining < 900 ? remaining / 900 : 1);
  return {
    text: t(RESTAURANT_MANAGER.lines[cycleIdx % RESTAURANT_MANAGER.lines.length]),
    alpha
  };
}

export function isPlayerDiningLocked() {
  if (S.room !== "restaurant" || !S.restaurantOrder) return false;
  return S.restaurantOrder.stage === "seated_waiting" || S.restaurantOrder.stage === "eating";
}

export function isPlayerSitting() {
  if (S.room !== "restaurant") return false;
  if (S.restaurantOrder?.stage === "seated_waiting" || S.restaurantOrder?.stage === "eating") return true;
  return Boolean(S.diningSeat);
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
  for (const tbl of RESTAURANT_TABLES) {
    if (tx === tbl.blockTx && ty === tbl.blockTy) return true;
  }
  return false;
}

export function findTableAndSeat(tableId, seatIdx) {
  const tbl = RESTAURANT_TABLES.find((tb) => tb.id === tableId);
  if (!tbl) return null;
  const seat = tbl.seats[seatIdx];
  return seat ? { table: tbl, seat, seatIdx } : null;
}

export function clearPlayerSeatState(me = null) {
  if (S.diningSeat) {
    S.diningSeat.occupied = false;
    S.diningSeat.occupant = null;
    S.diningSeat = null;
  }
  S.diningTable = null;
  if (me && me.action?.kind === "eat") me.action = null;
}

export function startRestaurantDiningOrder({ foodId, foodEmoji, foodName, energyGain }) {
  orderSeq += 1;
  clearPlayerSeatState();
  S.restaurantOrder = {
    id: `ord_${Date.now()}_${orderSeq}`,
    stage: "choose_seat", // "choose_seat" -> "walking_to_seat" -> "seated_waiting" -> "eating"
    foodId: foodId || "bread",
    foodEmoji: foodEmoji || "🥖",
    foodName: foodName || "Food",
    energyGain: Number(energyGain) || 25,
    tableId: null,
    seatIdx: null,
    kitchenRemaining: 5.0,
    eatTimer: 0,
    eatDuration: 5.0,
    lastEatFxAt: 0
  };
  if (typeof document !== "undefined") {
    toast(t("rest.chooseSeatPrompt"), "good", 5000);
  }
}

export function enterRestaurantRoom(me, exitEditFn) {
  if (exitEditFn) exitEditFn();
  S.room = "restaurant";
  me.x = RESTAURANT_SPAWN.x;
  me.y = RESTAURANT_SPAWN.y;
  me.dir = "up";
  me.target = null;
  me.pending = null;
  playEnterBuilding();
  if (typeof document !== "undefined") toast(t("rest.welcomeRoom"), "good", 4800);
}

export function exitRestaurantRoom(me, exitBuilding) {
  clearPlayerSeatState(me);
  if (S.restaurantOrder && S.restaurantOrder.stage !== "choose_seat") {
    S.restaurantOrder = null;
  }
  S.room = "world";
  if (exitBuilding) {
    me.x = exitBuilding.front.x;
    me.y = exitBuilding.front.y + 0.6;
    me.dir = "down";
  }
  me.target = null;
  me.pending = null;
}

export function computeRestaurantFocus(me) {
  if (isPlayerDiningLocked()) return null;
  for (const tbl of RESTAURANT_TABLES) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const seat = tbl.seats[idx];
      if (Math.hypot(me.x - seat.x, me.y - seat.y) < 1.35) {
        return { kind: "seat", table: tbl, seat, seatIdx: idx };
      }
    }
  }
  if (
    Math.hypot(me.x - RESTAURANT_MANAGER.approach.x, me.y - RESTAURANT_MANAGER.approach.y) < 1.85 ||
    Math.hypot(me.x - RESTAURANT_MANAGER.x, me.y - RESTAURANT_MANAGER.y) < 2.25
  ) {
    return { kind: "manager" };
  }
  if (Math.hypot(me.x - RESTAURANT_EXIT.x, me.y - RESTAURANT_EXIT.y) < 1.8) {
    return { kind: "exit" };
  }
  return null;
}

export function focusLabelRestaurant(f) {
  if (!f) return null;
  if (f.kind === "exit") return t("cas.exitRoom");
  if (f.kind === "manager") return `🍳 ${t("rest.openCounter")}`;
  if (f.kind === "seat") {
    return f.seat.occupied ? `🍽️ ${t("rest.occupiedSeat")}` : `🪑 ${t("rest.sitSeat")}`;
  }
  return null;
}

function sitAtChosenSeat(me, tbl, seat, seatIdx) {
  if (S.diningSeat && S.diningSeat !== seat) {
    S.diningSeat.occupied = false;
    S.diningSeat.occupant = null;
  }
  me.x = seat.x;
  me.y = seat.y;
  me.dir = seat.dir;
  me.moving = false;
  me.target = null;
  me.pending = null;

  seat.occupied = true;
  seat.occupant = S.uid || "local";
  seat.dirty = false;
  S.diningSeat = seat;
  S.diningTable = tbl;

  if (S.restaurantOrder && (S.restaurantOrder.stage === "choose_seat" || S.restaurantOrder.stage === "walking_to_seat")) {
    S.restaurantOrder.stage = "seated_waiting";
    S.restaurantOrder.tableId = tbl.id;
    S.restaurantOrder.seatIdx = seatIdx;
    S.restaurantOrder.kitchenRemaining = 5.0;
    if (typeof document !== "undefined") toast(t("rest.satDownMsg"), "good", 4000);
  } else {
    if (typeof document !== "undefined") toast(t("rest.satAtChair"), "good", 2600);
  }
}

export function performRestaurantAction(f, handleLeaveRestaurant, openRestaurantModalFn) {
  if (!f) return;
  if (isPlayerDiningLocked()) {
    if (typeof document !== "undefined") toast(t("rest.waitDiningFinish"), "bad");
    return;
  }
  if (f.kind === "exit") {
    handleLeaveRestaurant();
    return;
  }
  if (f.kind === "manager") {
    playEnterBuilding();
    if (openRestaurantModalFn) openRestaurantModalFn();
    return;
  }
  if (f.kind === "seat" && f.seat) {
    if (f.seat.occupied && f.seat.occupant !== (S.uid || "local")) {
      toast(t("rest.chairOccupied"), "bad");
      return;
    }
    const idx = typeof f.seatIdx === "number" ? f.seatIdx : f.table.seats.indexOf(f.seat);
    if (f._me) {
      sitAtChosenSeat(f._me, f.table, f.seat, idx);
    } else {
      f.seat.occupied = true;
      f.seat.occupant = S.uid || "local";
      S.diningSeat = f.seat;
      S.diningTable = f.table;
      if (S.restaurantOrder && (S.restaurantOrder.stage === "choose_seat" || S.restaurantOrder.stage === "walking_to_seat")) {
        S.restaurantOrder.stage = "seated_waiting";
        S.restaurantOrder.tableId = f.table.id;
        S.restaurantOrder.seatIdx = idx;
      }
      toast(t("rest.satDownMsg"), "good");
    }
  }
}

export function handleRestaurantTap(wx, wy, me) {
  if (isPlayerDiningLocked()) {
    toast(t("rest.waitDiningFinish"), "bad", 2000);
    return;
  }

  // Stand up if casually sitting without an active meal order
  if (S.diningSeat && !S.restaurantOrder) {
    clearPlayerSeatState(me);
  }

  // Check chairs (or clicking directly on a table during seat selection)
  for (const tbl of RESTAURANT_TABLES) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const seat = tbl.seats[idx];
      if (Math.abs(wx - seat.x) <= 0.65 && Math.abs(wy - seat.y) <= 0.65) {
        if (seat.occupied && seat.occupant !== (S.uid || "local")) {
          toast(t("rest.chairOccupied"), "bad");
          return;
        }
        if (S.restaurantOrder?.stage === "choose_seat" || S.restaurantOrder?.stage === "walking_to_seat") {
          S.restaurantOrder.stage = "walking_to_seat";
          S.restaurantOrder.tableId = tbl.id;
          S.restaurantOrder.seatIdx = idx;
        }
        me.target = { x: seat.x, y: seat.y };
        me.pending = { kind: "seat", table: tbl, seat, seatIdx: idx };
        return;
      }
    }
    if (Math.abs(wx - tbl.x) <= 0.68 && Math.abs(wy - tbl.y) <= 0.58) {
      const freeSeats = tbl.seats
        .map((s, idx) => ({ s, idx }))
        .filter(({ s }) => !s.occupied || s.occupant === (S.uid || "local"));
      if (freeSeats.length > 0) {
        freeSeats.sort((a, b) => Math.hypot(me.x - a.s.x, me.y - a.s.y) - Math.hypot(me.x - b.s.x, me.y - b.s.y));
        const chosen = freeSeats[0];
        if (S.restaurantOrder?.stage === "choose_seat" || S.restaurantOrder?.stage === "walking_to_seat") {
          S.restaurantOrder.stage = "walking_to_seat";
          S.restaurantOrder.tableId = tbl.id;
          S.restaurantOrder.seatIdx = chosen.idx;
        }
        me.target = { x: chosen.s.x, y: chosen.s.y };
        me.pending = { kind: "seat", table: tbl, seat: chosen.s, seatIdx: chosen.idx };
        return;
      } else {
        toast(t("rest.chairOccupied"), "bad");
        return;
      }
    }
  }

  if (wy >= RESTAURANT_H - 1.8 && wx >= 8.2 && wx <= 11.8) {
    me.target = { x: RESTAURANT_EXIT.x, y: RESTAURANT_EXIT.y - 0.3 };
    me.pending = { kind: "exit" };
    return;
  }
  if (wx >= 8.6 && wx <= 11.4 && wy >= 2.2 && wy <= 4.8) {
    me.target = { x: RESTAURANT_MANAGER.approach.x, y: RESTAURANT_MANAGER.approach.y };
    me.pending = { kind: "manager" };
    return;
  }

  me.target = { x: wx, y: wy };
  me.pending = null;
}

export function tickRestaurantPending(me, handleLeaveRestaurant, openRestaurantModalFn) {
  if (isPlayerDiningLocked()) return;
  const p = me.pending;
  if (!p) return;
  if (p.kind === "exit") {
    if (Math.hypot(me.x - RESTAURANT_EXIT.x, me.y - RESTAURANT_EXIT.y) <= 1.2) {
      me.pending = null;
      me.target = null;
      handleLeaveRestaurant();
    }
    return;
  }
  if (p.kind === "manager") {
    if (Math.hypot(me.x - RESTAURANT_MANAGER.approach.x, me.y - RESTAURANT_MANAGER.approach.y) <= 1.05) {
      me.pending = null;
      me.target = null;
      me.dir = "up";
      performRestaurantAction(p, handleLeaveRestaurant, openRestaurantModalFn);
    }
    return;
  }
  if (p.kind === "seat" && p.seat) {
    if (Math.hypot(me.x - p.seat.x, me.y - p.seat.y) <= 0.55) {
      if (p.seat.occupied && p.seat.occupant !== (S.uid || "local")) {
        me.pending = null;
        me.target = null;
        toast(t("rest.chairOccupied"), "bad");
        return;
      }
      sitAtChosenSeat(me, p.table, p.seat, p.seatIdx);
    }
  }
}

// ---------------------------------------------------------------------------
// Outdoor Road-Preferring Dijkstra Pathfinder (Never walks over/behind buildings)
// ---------------------------------------------------------------------------

function getRestaurantBuildingFront() {
  const b = BUILDINGS.find((x) => x.id === "restaurant");
  return b?.front ? { x: b.front.x, y: b.front.y } : { x: 15.5, y: 8.6 };
}

function isWorldTileWalkableForWaiter(tx, ty) {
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

  // Binary min-heap priority queue: [cost, idx]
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

  // Replace exact endpoints when inside walkable start/goal tiles
  if (rawTiles.length > 0) {
    rawTiles[0] = { x: start.tx + 0.5, y: start.ty + 0.5 };
    rawTiles[rawTiles.length - 1] = { x: toX, y: toY };
  }

  // Keep only turn corners + endpoints so motion stays crisp and straight along roads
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

function findWaterBankTarget() {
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

function findMainRoadClientsSpot(front) {
  const roadY = getMainRoadY();
  const roadX = getMainRoadX();
  // Stand right on the busy paved main road crossroads south of the restaurant stone walkway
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

function moveWaiterToward(tx, ty, speed, dt) {
  const dx = tx - RESTAURANT_WAITER.x;
  const dy = ty - RESTAURANT_WAITER.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0.14) {
    RESTAURANT_WAITER.x = tx;
    RESTAURANT_WAITER.y = ty;
    RESTAURANT_WAITER.moving = false;
    return true;
  }
  const step = Math.min(dist, speed * dt);
  RESTAURANT_WAITER.x += (dx / dist) * step;
  RESTAURANT_WAITER.y += (dy / dist) * step;
  RESTAURANT_WAITER.dir = vectorToDir8(dx, dy, RESTAURANT_WAITER.dir);
  RESTAURANT_WAITER.moving = true;
  RESTAURANT_WAITER.phase += dt * 9.5;
  return false;
}

function followWaypoints(dt, speed = 3.3) {
  const wps = RESTAURANT_WAITER.waypoints;
  if (!wps || wps.length === 0) {
    RESTAURANT_WAITER.moving = false;
    return true;
  }
  const wp = wps[0];
  if (wp.location && wp.location !== RESTAURANT_WAITER.location) {
    RESTAURANT_WAITER.location = wp.location;
    RESTAURANT_WAITER.x = wp.x;
    RESTAURANT_WAITER.y = wp.y;
    wps.shift();
    return wps.length === 0;
  }
  const reached = moveWaiterToward(wp.x, wp.y, speed, dt);
  if (reached) {
    if (wp.dir) RESTAURANT_WAITER.dir = wp.dir;
    wps.shift();
  }
  return wps.length === 0;
}

function seatServiceSpot(tbl, seat) {
  const sideOffset = seat.x < tbl.x ? -0.78 : 0.78;
  const x = Math.max(1.4, Math.min(RESTAURANT_W - 1.4, seat.x + sideOffset));
  const y = Math.min(RESTAURANT_H - 2.0, seat.y + 0.65);
  return { x, y };
}

function startNextIdleRoutine() {
  const routines = [
    "idle_counter",
    "idle_manager",
    "idle_notes",
    "idle_outside_clients",
    "idle_outside_water"
  ];
  RESTAURANT_WAITER.idleCycleIdx = (RESTAURANT_WAITER.idleCycleIdx + 1) % routines.length;
  const next = routines[RESTAURANT_WAITER.idleCycleIdx];
  RESTAURANT_WAITER.state = next;
  RESTAURANT_WAITER.subPhase = "walk";
  RESTAURANT_WAITER.taskTimer = 0;
  RESTAURANT_WAITER.action = null;
  RESTAURANT_WAITER.waiterTray = null;

  const front = getRestaurantBuildingFront();

  if (next === "idle_counter") {
    RESTAURANT_WAITER.waiterTool = "cleaning";
    RESTAURANT_WAITER.waypoints = [
      { x: 5.5, y: 4.55 },
      { x: 13.8, y: 4.55 },
      { x: 8.2, y: 4.55, dir: "up" }
    ];
    setWaiterBubble("rest.waiterIdleCounter", 4600);
  } else if (next === "idle_manager") {
    RESTAURANT_WAITER.waiterTool = null;
    RESTAURANT_WAITER.waypoints = [
      { x: 10.0, y: 4.45, dir: "up" }
    ];
  } else if (next === "idle_notes") {
    RESTAURANT_WAITER.waiterTool = "notes";
    RESTAURANT_WAITER.waypoints = [
      { x: 11.4, y: 9.2, dir: "down" }
    ];
  } else if (next === "idle_outside_clients") {
    RESTAURANT_WAITER.waiterTool = null;
    const spot = findMainRoadClientsSpot(front);
    const roadPath = buildWorldPathWaypoints(front.x, front.y, spot.x, spot.y, "down");
    RESTAURANT_WAITER.waypoints = [
      { x: RESTAURANT_SPAWN.x, y: 14.6 },
      { location: "world", x: front.x, y: front.y },
      ...roadPath
    ];
  } else if (next === "idle_outside_water") {
    RESTAURANT_WAITER.waiterTool = "water";
    const bank = findWaterBankTarget();
    RESTAURANT_WAITER.waterBankFace = bank.faceDir;
    const roadPath = buildWorldPathWaypoints(front.x, front.y, bank.x, bank.y, bank.faceDir);
    RESTAURANT_WAITER.waypoints = [
      { x: RESTAURANT_SPAWN.x, y: 14.6 },
      { location: "world", x: front.x, y: front.y },
      ...roadPath
    ];
  }
}

export function updateRestaurant(dt, me) {
  const nowMs = Date.now();

  // Prune expired local particles
  for (let i = localParticles.length - 1; i >= 0; i--) {
    if (nowMs - localParticles[i].bornAt >= localParticles[i].ttl) {
      localParticles.splice(i, 1);
    }
  }

  // 1. Handle Player Eating Countdown (5 seconds) & Automatic Exit From Chair
  const order = S.restaurantOrder;
  if (order && order.stage === "eating") {
    const ref = findTableAndSeat(order.tableId, order.seatIdx);
    if (ref) {
      me.x = ref.seat.x;
      me.y = ref.seat.y;
      me.dir = ref.seat.dir;
      me.moving = false;

      if (nowMs - (order.lastEatFxAt || 0) > 620) {
        order.lastEatFxAt = nowMs;
        const px = (ref.table.x + ref.seat.plateOffsetX) * TILE;
        const py = (ref.table.y + ref.seat.plateOffsetY) * TILE;
        spawnRoomParticle("restaurant", {
          x: px + (Math.random() - 0.5) * 10,
          y: py - 5,
          emoji: Math.random() < 0.45 ? "✨" : order.foodEmoji,
          vy: -18,
          ttl: 850
        });
      }
    }

    order.eatTimer = Math.max(0, (order.eatTimer || 0) - dt);
    if (order.eatTimer <= 0) {
      const curEn = energy().current;
      const maxEn = energy().max;
      const gain = Number(order.energyGain) || 25;
      const nextEn = Math.min(maxEn, curEn + gain);
      if (S.save?.energy) S.save.energy.current = nextEn;
      if (S.uid) {
        commit({ [savePath(S.uid, "energy/current")]: nextEn }).catch(() => {});
      }

      playDungeonHeal();
      spawnRoomParticle("restaurant", {
        x: me.x * TILE,
        y: me.y * TILE - 34,
        text: `+${gain} ⚡`,
        color: "#59d17a",
        vy: -24,
        ttl: 1800
      });
      if (typeof document !== "undefined") {
        toast(t("rest.finishedMeal", { energy: gain }), "good", 4500);
      }

      if (ref) {
        ref.seat.occupied = false;
        ref.seat.occupant = null;
        ref.seat.plate = null;
        ref.seat.dirty = true;
        RESTAURANT_WAITER.pendingCleanups.push({
          table: ref.table,
          seat: ref.seat,
          seatIdx: ref.seatIdx
        });
      }

      S.diningSeat = null;
      S.diningTable = null;
      S.restaurantOrder = null;
      me.action = null;
      me.pending = null;

      // Automatically stand up & step smoothly out from the chair/table into the open aisle
      if (ref) {
        const exitSpot = { x: ref.seat.exitX, y: ref.seat.exitY };
        me.x = ref.seat.x;
        me.y = Math.min(RESTAURANT_H - 1.5, ref.seat.y + 0.42);
        me.dir = "down";
        me.target = exitSpot;
      } else {
        me.target = null;
      }
    }
  }

  // 2. Interrupt idle routine if player sits down with a new meal order
  if (order && order.stage === "seated_waiting" && RESTAURANT_WAITER.orderKey !== order.id) {
    if (RESTAURANT_WAITER.location !== "restaurant") {
      RESTAURANT_WAITER.location = "restaurant";
      RESTAURANT_WAITER.x = RESTAURANT_SPAWN.x;
      RESTAURANT_WAITER.y = RESTAURANT_SPAWN.y;
    }
    RESTAURANT_WAITER.state = "to_customer_order";
    RESTAURANT_WAITER.subPhase = "walk";
    RESTAURANT_WAITER.taskTimer = 0;
    RESTAURANT_WAITER.waypoints = [];
    RESTAURANT_WAITER.orderKey = order.id;
    RESTAURANT_WAITER.activeOrder = order;
    RESTAURANT_WAITER.activeCleanup = null;
    RESTAURANT_WAITER.waiterTray = null;
    RESTAURANT_WAITER.waiterTool = "notes";
    RESTAURANT_WAITER.action = null;
  }

  // 3. Waiter Active Service States
  const wState = RESTAURANT_WAITER.state;

  if (wState === "to_customer_order") {
    const active = RESTAURANT_WAITER.activeOrder;
    const ref = active ? findTableAndSeat(active.tableId, active.seatIdx) : null;
    if (!ref || active.stage !== "seated_waiting") {
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.activeOrder = null;
      RESTAURANT_WAITER.waiterTool = null;
      return;
    }
    const spot = seatServiceSpot(ref.table, ref.seat);
    if (RESTAURANT_WAITER.subPhase === "walk") {
      const arrived = moveWaiterToward(spot.x, spot.y, 4.4, dt);
      if (arrived) {
        RESTAURANT_WAITER.dir = vectorToDir8(ref.seat.x - RESTAURANT_WAITER.x, ref.seat.y - RESTAURANT_WAITER.y, "up");
        RESTAURANT_WAITER.subPhase = "taking";
        RESTAURANT_WAITER.taskTimer = 0.9;
        setWaiterBubble("rest.waiterOrderBubble", 2400);
      }
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.phase += dt * 3.2;
      RESTAURANT_WAITER.taskTimer -= dt;
      if (RESTAURANT_WAITER.taskTimer <= 0) {
        RESTAURANT_WAITER.state = "going_to_kitchen";
        RESTAURANT_WAITER.subPhase = "walk";
      }
    }
    return;
  }

  if (wState === "going_to_kitchen") {
    const arrived = moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 4.4, dt);
    if (arrived) {
      RESTAURANT_WAITER.dir = "up";
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.state = "preparing_in_kitchen";
      RESTAURANT_WAITER.taskTimer = 5.0; // Exact 5 seconds kitchen preparation
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.waiterTray = null;
      setWaiterBubble("rest.waiterKitchen", 4500);
      if (RESTAURANT_WAITER.activeOrder) {
        RESTAURANT_WAITER.activeOrder.kitchenRemaining = 5.0;
      }
    }
    return;
  }

  if (wState === "preparing_in_kitchen") {
    RESTAURANT_WAITER.moving = false;
    RESTAURANT_WAITER.dir = "up";
    RESTAURANT_WAITER.taskTimer = Math.max(0, RESTAURANT_WAITER.taskTimer - dt);
    if (RESTAURANT_WAITER.activeOrder) {
      RESTAURANT_WAITER.activeOrder.kitchenRemaining = RESTAURANT_WAITER.taskTimer;
    }
    if (Math.random() < dt * 2.5) {
      spawnRoomParticle("restaurant", {
        x: (RESTAURANT_KITCHEN_SPOT.x + (Math.random() - 0.5) * 0.7) * TILE,
        y: 2.8 * TILE,
        emoji: Math.random() < 0.5 ? "💨" : "🍳",
        vy: -16,
        ttl: 900
      });
    }
    if (RESTAURANT_WAITER.taskTimer <= 0) {
      RESTAURANT_WAITER.waiterTray = RESTAURANT_WAITER.activeOrder?.foodEmoji || "🍲";
      RESTAURANT_WAITER.state = "serving_food";
    }
    return;
  }

  if (wState === "serving_food") {
    const active = RESTAURANT_WAITER.activeOrder;
    const ref = active ? findTableAndSeat(active.tableId, active.seatIdx) : null;
    if (!ref) {
      RESTAURANT_WAITER.waiterTray = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.activeOrder = null;
      return;
    }
    const spot = seatServiceSpot(ref.table, ref.seat);
    const arrived = moveWaiterToward(spot.x, spot.y, 4.4, dt);
    if (arrived) {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = vectorToDir8(ref.table.x - RESTAURANT_WAITER.x, ref.table.y - RESTAURANT_WAITER.y, "up");
      ref.seat.plate = active.foodEmoji;
      ref.seat.dirty = false;
      RESTAURANT_WAITER.waiterTray = null;
      setWaiterBubble("rest.waiterServeBubble", 3500);
      playHarvest();
      if (typeof document !== "undefined") {
        toast(t("rest.enjoyMealToast"), "good", 3200);
      }
      active.stage = "eating";
      active.eatTimer = 5.0; // Exact 5 seconds eating animation
      active.eatDuration = 5.0;
      active.lastEatFxAt = nowMs;
      triggerPlayerAction(me, "eat", {
        durationMs: 5000,
        dir: ref.seat.dir,
        emoji: active.foodEmoji
      }, nowMs);
      RESTAURANT_WAITER.activeOrder = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.idleCooldown = 2.0;
    }
    return;
  }

  // 4. Table Cleanup Routine (after player finishes & leaves chair)
  if (wState === "idle" && RESTAURANT_WAITER.pendingCleanups.length > 0) {
    if (RESTAURANT_WAITER.location !== "restaurant") {
      RESTAURANT_WAITER.location = "restaurant";
      RESTAURANT_WAITER.x = RESTAURANT_SPAWN.x;
      RESTAURANT_WAITER.y = RESTAURANT_SPAWN.y;
    }
    RESTAURANT_WAITER.activeCleanup = RESTAURANT_WAITER.pendingCleanups.shift();
    RESTAURANT_WAITER.state = "cleaning_table";
    RESTAURANT_WAITER.subPhase = "walk";
    RESTAURANT_WAITER.waypoints = [];
    RESTAURANT_WAITER.action = null;
    RESTAURANT_WAITER.waiterTray = null;
    RESTAURANT_WAITER.waiterTool = "cleaning";
  }

  if (wState === "cleaning_table") {
    const clean = RESTAURANT_WAITER.activeCleanup;
    if (!clean || !clean.seat.dirty) {
      RESTAURANT_WAITER.activeCleanup = null;
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.state = "idle";
      return;
    }
    const spot = seatServiceSpot(clean.table, clean.seat);
    if (RESTAURANT_WAITER.subPhase === "walk") {
      const arrived = moveWaiterToward(spot.x, spot.y, 3.6, dt);
      if (arrived) {
        RESTAURANT_WAITER.moving = false;
        RESTAURANT_WAITER.dir = vectorToDir8(clean.table.x - RESTAURANT_WAITER.x, clean.table.y - RESTAURANT_WAITER.y, "up");
        RESTAURANT_WAITER.subPhase = "wiping";
        RESTAURANT_WAITER.taskTimer = 2.6;
        setWaiterBubble("rest.waiterCleanBubble", 2800);
      }
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.phase += dt * 3.0;
      RESTAURANT_WAITER.taskTimer -= dt;
      if (Math.random() < dt * 4) {
        const px = (clean.table.x + clean.seat.plateOffsetX) * TILE;
        const py = (clean.table.y + clean.seat.plateOffsetY) * TILE;
        spawnRoomParticle("restaurant", {
          x: px + (Math.random() - 0.5) * 14,
          y: py + (Math.random() - 0.5) * 8,
          emoji: "✨",
          vy: -14,
          ttl: 650
        });
      }
      if (RESTAURANT_WAITER.taskTimer <= 0) {
        clean.seat.dirty = false;
        clean.seat.plate = null;
        RESTAURANT_WAITER.waiterTool = null;
        RESTAURANT_WAITER.waiterTray = "🍽️";
        RESTAURANT_WAITER.activeCleanup = null;
        RESTAURANT_WAITER.state = "returning_dishes";
      }
    }
    return;
  }

  if (wState === "returning_dishes") {
    const arrived = moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 3.6, dt);
    if (arrived) {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = "up";
      RESTAURANT_WAITER.waiterTray = null;
      setWaiterBubble("rest.tableCleaned", 2600);
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.idleCooldown = 2.0;
    }
    return;
  }

  // 5. Autonomous Idle Routines (Counter, Manager Chat, Notes, Call Clients Outside, Fetch River Water)
  if (wState === "idle") {
    RESTAURANT_WAITER.moving = false;
    RESTAURANT_WAITER.idleCooldown -= dt;
    if (RESTAURANT_WAITER.idleCooldown <= 0) {
      startNextIdleRoutine();
    }
    return;
  }

  if (wState === "idle_counter") {
    if (followWaypoints(dt, 2.6)) {
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.idleCooldown = 2.2;
    }
    return;
  }

  if (wState === "idle_manager") {
    if (RESTAURANT_WAITER.subPhase === "walk") {
      if (followWaypoints(dt, 2.8)) {
        RESTAURANT_WAITER.subPhase = "talk";
        RESTAURANT_WAITER.taskTimer = 4.2;
        RESTAURANT_WAITER.action = { kind: "talk", startedAt: nowMs, durationMs: 4200 };
        setWaiterBubble("rest.waiterIdleManager", 4000);
      }
    } else {
      RESTAURANT_WAITER.taskTimer -= dt;
      if (RESTAURANT_WAITER.taskTimer <= 0) {
        RESTAURANT_WAITER.action = null;
        RESTAURANT_WAITER.state = "idle";
        RESTAURANT_WAITER.idleCooldown = 2.0;
      }
    }
    return;
  }

  if (wState === "idle_notes") {
    if (RESTAURANT_WAITER.subPhase === "walk") {
      if (followWaypoints(dt, 2.8)) {
        RESTAURANT_WAITER.subPhase = "writing";
        RESTAURANT_WAITER.taskTimer = 4.2;
        setWaiterBubble("rest.waiterIdleNotes", 4000);
      }
    } else {
      RESTAURANT_WAITER.phase += dt * 2.4;
      RESTAURANT_WAITER.taskTimer -= dt;
      if (RESTAURANT_WAITER.taskTimer <= 0) {
        RESTAURANT_WAITER.waiterTool = null;
        RESTAURANT_WAITER.state = "idle";
        RESTAURANT_WAITER.idleCooldown = 2.0;
      }
    }
    return;
  }

  if (wState === "idle_outside_clients") {
    const front = getRestaurantBuildingFront();
    if (RESTAURANT_WAITER.subPhase === "walk") {
      if (followWaypoints(dt, 3.2)) {
        RESTAURANT_WAITER.subPhase = "calling";
        RESTAURANT_WAITER.taskTimer = 5.4;
        RESTAURANT_WAITER.dir = "down";
        RESTAURANT_WAITER.action = { kind: "wave", startedAt: nowMs, durationMs: 5400 };
        setWaiterBubble("rest.waiterIdleClients", 5200);
      }
    } else if (RESTAURANT_WAITER.subPhase === "calling") {
      RESTAURANT_WAITER.taskTimer -= dt;
      if (RESTAURANT_WAITER.taskTimer <= 0) {
        RESTAURANT_WAITER.action = null;
        RESTAURANT_WAITER.subPhase = "return";
        const backPath = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, front.x, front.y, "up");
        RESTAURANT_WAITER.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 },
          { x: 10.0, y: 8.5, dir: "down" }
        ];
      }
    } else if (followWaypoints(dt, 3.2)) {
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.idleCooldown = 2.0;
    }
    return;
  }

  if (wState === "idle_outside_water") {
    const front = getRestaurantBuildingFront();
    if (RESTAURANT_WAITER.subPhase === "walk") {
      if (followWaypoints(dt, 3.3)) {
        RESTAURANT_WAITER.subPhase = "scooping";
        RESTAURANT_WAITER.taskTimer = 3.6;
        RESTAURANT_WAITER.dir = RESTAURANT_WAITER.waterBankFace || "down";
        setWaiterBubble("rest.waiterIdleWater", 3600);
      }
    } else if (RESTAURANT_WAITER.subPhase === "scooping") {
      RESTAURANT_WAITER.taskTimer -= dt;
      if (Math.random() < dt * 3.5) {
        spawnRoomParticle("world", {
          x: RESTAURANT_WAITER.x * TILE + (Math.random() - 0.5) * 14,
          y: (RESTAURANT_WAITER.y + 0.7) * TILE,
          emoji: "💧",
          vy: -12,
          ttl: 700
        });
      }
      if (RESTAURANT_WAITER.taskTimer <= 0) {
        RESTAURANT_WAITER.subPhase = "return";
        const backPath = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, front.x, front.y, "up");
        RESTAURANT_WAITER.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 },
          { x: RESTAURANT_KITCHEN_SPOT.x, y: RESTAURANT_KITCHEN_SPOT.y, dir: "up" }
        ];
      }
    } else if (followWaypoints(dt, 3.3)) {
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.idleCooldown = 2.2;
    }
  }
}

// ---------------------------------------------------------------------------
// Rendering (Proportional Bistro Interior, Counter & Tables)
// ---------------------------------------------------------------------------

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

function drawWaiterEntity(ctx, nowMs, time) {
  const wx = RESTAURANT_WAITER.x * TILE_SIZE;
  const wy = RESTAURANT_WAITER.y * TILE_SIZE;
  const wEmotion = getNpcEmotion(RESTAURANT_WAITER, nowMs);
  const activeAct = RESTAURANT_WAITER.action ? getActivePlayerAction(RESTAURANT_WAITER, nowMs) : null;

  drawCharacter(ctx, wx, wy, RESTAURANT_WAITER.look, {
    dir: RESTAURANT_WAITER.dir,
    phase: RESTAURANT_WAITER.moving ? RESTAURANT_WAITER.phase : (RESTAURANT_WAITER.waiterTool ? RESTAURANT_WAITER.phase : time * 0.7),
    moving: RESTAURANT_WAITER.moving,
    action: activeAct,
    emotion: wEmotion,
    npcRole: "waiter",
    waiterTray: RESTAURANT_WAITER.waiterTray,
    waiterTool: RESTAURANT_WAITER.waiterTool
  });
}

function drawWaiterOverlays(ctx, nowMs, drawSpeechBubble) {
  const wx = RESTAURANT_WAITER.x * TILE_SIZE;
  const wy = RESTAURANT_WAITER.y * TILE_SIZE;
  const wEmotion = getNpcEmotion(RESTAURANT_WAITER, nowMs);

  drawNpcEmotionBadge(ctx, wEmotion, wx, wy, nowMs, {
    dir: RESTAURANT_WAITER.dir,
    seed: 1.9
  });
  drawBadge(
    ctx,
    t(RESTAURANT_WAITER.nameKey),
    wx,
    wy - 54,
    "rgba(18,14,12,0.88)",
    "#ffffff",
    "#f5c518"
  );
  if (RESTAURANT_WAITER.bubble && RESTAURANT_WAITER.bubble.expiresAt > nowMs && drawSpeechBubble) {
    const remaining = RESTAURANT_WAITER.bubble.expiresAt - nowMs;
    const alpha = remaining < 700 ? Math.max(0, remaining / 700) : 1;
    drawSpeechBubble(ctx, RESTAURANT_WAITER.bubble.text, wx, wy - 68, alpha);
  }
}

export function pushWorldWaiterEntity(entities, ctx, nowMs, time) {
  if (RESTAURANT_WAITER.location !== "world") return;
  entities.push({
    y: RESTAURANT_WAITER.y * TILE_SIZE,
    draw: () => drawWaiterEntity(ctx, nowMs, time)
  });
}

export function drawWorldWaiterOverlays(ctx, nowMs, drawSpeechBubble) {
  if (RESTAURANT_WAITER.location !== "world") return;
  drawWaiterOverlays(ctx, nowMs, drawSpeechBubble);
  drawRoomParticles(ctx, "world", nowMs);
}

function drawRoomParticles(ctx, room, nowMs) {
  for (const p of localParticles) {
    if (p.room !== room) continue;
    const age = (nowMs - p.bornAt) / p.ttl;
    if (age < 0 || age >= 1) continue;
    const py = p.y + (p.vy || -16) * age;
    ctx.save();
    ctx.globalAlpha = 1 - age * age;
    if (p.text) {
      ctx.font = `800 13px ${UI_FONT}`;
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(0,0,0,0.75)";
      ctx.fillText(p.text, p.x + 1, py + 1);
      ctx.fillStyle = p.color || "#ffffff";
      ctx.fillText(p.text, p.x, py);
    } else if (p.emoji) {
      drawEmoji(ctx, p.emoji, p.x, py, 14);
    }
    ctx.restore();
  }
}

function drawDiningProgressBar(ctx, cx, y, ratio, label, fillCol) {
  const barW = 148;
  const barH = 22;
  ctx.save();
  ctx.fillStyle = "rgba(18, 12, 10, 0.90)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - barW / 2, y - barH / 2, barW, barH, 8);
  else ctx.rect(cx - barW / 2, y - barH / 2, barW, barH);
  ctx.fill();
  ctx.strokeStyle = fillCol;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  const innerW = (barW - 8) * Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = fillCol;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(cx - barW / 2 + 4, y + 3, innerW, 4, 2);
  else ctx.rect(cx - barW / 2 + 4, y + 3, innerW, 4);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = `700 10.5px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, y - 3.5, barW - 10);
  ctx.restore();
}

function drawPottedPlant(ctx, cx, cy, sway = 0) {
  ctx.save();
  // Ground shadow
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 7, 11, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Terracotta pot
  ctx.fillStyle = "#a6522e";
  ctx.beginPath();
  ctx.moveTo(cx - 7, cy - 3);
  ctx.lineTo(cx + 7, cy - 3);
  ctx.lineTo(cx + 5, cy + 7);
  ctx.lineTo(cx - 5, cy + 7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#c96a3f";
  ctx.fillRect(cx - 8, cy - 5, 16, 3.2);
  // Lush leaves
  const fronds = [
    [-7, -14, -4, -7],
    [7, -14, 4, -7],
    [-4, -19, -2, -8],
    [4, -19, 2, -8],
    [0, -22, 0, -9]
  ];
  for (let i = 0; i < fronds.length; i++) {
    const [lx, ly, bx, by] = fronds[i];
    ctx.strokeStyle = i % 2 === 0 ? "#2e7d32" : "#43a047";
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx + bx, cy + by + 3);
    ctx.quadraticCurveTo(cx + (lx + bx) * 0.5 + sway, cy + ly + 3, cx + lx + sway, cy + ly);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWallSconce(ctx, cx, cy, time) {
  const pulse = 0.78 + Math.sin(time * 4.5 + cx) * 0.14;
  const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, 34);
  g.addColorStop(0, `rgba(255, 224, 130, ${(0.42 * pulse).toFixed(2)})`);
  g.addColorStop(1, "rgba(255, 190, 90, 0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#8d6e63";
  ctx.fillRect(cx - 2, cy - 4, 4, 8);
  ctx.fillStyle = "#ffe082";
  ctx.beginPath();
  ctx.arc(cx, cy - 5, 4.5, Math.PI, 0);
  ctx.fill();
}

function drawBistroCounter(ctx, time) {
  const x0 = 4.0 * TILE_SIZE;
  const w = 12.0 * TILE_SIZE;
  const topY = 3.06 * TILE_SIZE;
  const bodyH = 26; // Slimmer, proportional to 32px character height

  ctx.save();
  // Cast floor shadow in front of counter
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.fillRect(x0 + 2, topY + bodyH - 1, w - 4, 8);

  // Timber counter front facade
  ctx.fillStyle = "#4d2c17";
  ctx.fillRect(x0, topY + 8, w, bodyH - 8);
  // Decorative wood relief panels along counter front
  ctx.strokeStyle = "#361d0d";
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 6; i++) {
    ctx.strokeRect(x0 + 8 + i * (w / 6), topY + 12, w / 6 - 16, bodyH - 16);
  }

  // Polished brass footrest rail
  ctx.fillStyle = "#d4af37";
  ctx.fillRect(x0 + 6, topY + bodyH - 3, w - 12, 2.2);

  // Marble / butcher-block bartop surface
  const topGrad = ctx.createLinearGradient(x0, topY, x0, topY + 11);
  topGrad.addColorStop(0, "#d7a876");
  topGrad.addColorStop(1, "#a66c3c");
  ctx.fillStyle = topGrad;
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(x0 - 3, topY, w + 6, 11, 3);
    ctx.fill();
  } else {
    ctx.fillRect(x0 - 3, topY, w + 6, 11);
  }
  ctx.strokeStyle = "#472914";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Countertop details:
  // 1) Glass pastry dome on left
  const domeX = 5.4 * TILE_SIZE;
  const domeY = topY + 4;
  ctx.fillStyle = "#cfd8dc";
  ctx.fillRect(domeX - 9, domeY, 18, 3);
  drawEmoji(ctx, "🥐", domeX, domeY - 4, 11);
  ctx.fillStyle = "rgba(225, 245, 254, 0.35)";
  ctx.strokeStyle = "rgba(255,255,255,0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(domeX, domeY, 9, Math.PI, 0);
  ctx.fill();
  ctx.stroke();

  // 2) Espresso / coffee machine
  const cofX = 7.4 * TILE_SIZE;
  ctx.fillStyle = "#78909c";
  ctx.fillRect(cofX - 9, topY - 11, 18, 15);
  ctx.fillStyle = "#cfd8dc";
  ctx.fillRect(cofX - 7, topY - 9, 14, 4);
  ctx.fillStyle = "#37474f";
  ctx.fillRect(cofX - 5, topY - 2, 10, 5);
  drawEmoji(ctx, "☕", cofX, topY + 1, 9);

  // 3) Cash register & service bell in center (manager station)
  const regX = 10.0 * TILE_SIZE;
  ctx.fillStyle = "#5c3b1e";
  ctx.fillRect(regX - 10, topY - 8, 14, 11);
  ctx.fillStyle = "#f5c518";
  ctx.fillRect(regX - 8, topY - 11, 10, 4);
  // Service bell
  ctx.fillStyle = "#ffd54f";
  ctx.beginPath();
  ctx.arc(regX + 11, topY + 2, 3.6, Math.PI, 0);
  ctx.fill();

  // 4) Kitchen pass plate stack + warm heat lamp
  const kitX = 13.6 * TILE_SIZE;
  const lampGlow = 0.72 + Math.sin(time * 5) * 0.14;
  ctx.fillStyle = `rgba(255, 200, 110, ${(0.22 * lampGlow).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(kitX, topY + 4, 24, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let p = 0; p < 3; p++) {
    ctx.fillStyle = "#eceff1";
    ctx.beginPath();
    ctx.ellipse(kitX - 12, topY + 2 - p * 2.4, 7, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b0bec5";
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  drawEmoji(ctx, "🍲", kitX + 10, topY - 2, 13);

  // Slim bar stools tucked cleanly on the left side of the bar
  for (const sxTile of [5.2, 6.4, 7.6]) {
    const sx = sxTile * TILE_SIZE;
    const sy = topY + bodyH + 10;
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(sx, sy + 5, 7, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4e342e";
    ctx.fillRect(sx - 1.5, sy - 2, 3, 7);
    ctx.fillStyle = "#8d2b24";
    ctx.beginPath();
    ctx.ellipse(sx, sy - 3, 7.5, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#3e1c14";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

export function renderRestaurantRoom(ctx, view, g, { sanitizeLook, drawSpeechBubble }) {
  const { cw, ch, zoom, dpr } = view;
  const vw = cw / zoom, vh = ch / zoom;
  const worldW = RESTAURANT_W * TILE_SIZE, worldH = RESTAURANT_H * TILE_SIZE;

  let cx = g.me.x * TILE_SIZE - vw / 2, cy = g.me.y * TILE_SIZE - vh / 2;
  cx = worldW <= vw ? (worldW - vw) / 2 : Math.max(0, Math.min(worldW - vw, cx));
  cy = worldH <= vh ? (worldH - vh) / 2 : Math.max(0, Math.min(worldH - vh, cy));
  view.camX = cx; view.camY = cy;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#18100c";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const s = dpr * zoom;
  ctx.setTransform(s, 0, 0, s, -cx * s, -cy * s);

  const time = g.time || 0;
  const nowMs = Date.now();
  const choosingSeat = S.restaurantOrder?.stage === "choose_seat" || S.restaurantOrder?.stage === "walking_to_seat";

  // 1. Hardwood Parquet Floor & Dining Walls
  for (let ty = 0; ty < RESTAURANT_H; ty++) {
    for (let tx = 0; tx < RESTAURANT_W; tx++) {
      const x = tx * TILE_SIZE, y = ty * TILE_SIZE;
      const isDoor = ty === RESTAURANT_H - 1 && (tx === 9 || tx === 10 || tx === 11);
      const isWall = tx === 0 || tx === RESTAURANT_W - 1 || ty === 0 || ty === 1 || (ty === RESTAURANT_H - 1 && !isDoor);

      if (isWall) {
        if (ty <= 1) {
          // Top bistro plaster wall + wooden wainscoting lower trim
          ctx.fillStyle = ty === 0 ? "#472c1e" : "#5e3a28";
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          if (ty === 1) {
            ctx.fillStyle = "#3b2214";
            ctx.fillRect(x, y + TILE_SIZE * 0.55, TILE_SIZE, TILE_SIZE * 0.45);
            ctx.fillStyle = "#7a4e32";
            ctx.fillRect(x, y + TILE_SIZE * 0.52, TILE_SIZE, 2.5);
          }
        } else {
          ctx.fillStyle = "#362014";
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = "rgba(0,0,0,0.25)";
          ctx.fillRect(x, y + TILE_SIZE - 2, TILE_SIZE, 2);
        }
      } else if (isDoor) {
        ctx.fillStyle = "#8a5229";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
      } else {
        // Warm alternating parquet plank floor
        ctx.fillStyle = (tx + ty) % 2 ? "#694228" : "#5e3922";
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
        ctx.fillStyle = "rgba(0,0,0,0.08)";
        ctx.fillRect(x, y + TILE_SIZE * 0.5, TILE_SIZE, 1);
        ctx.fillRect(x, y + TILE_SIZE - 1, TILE_SIZE, 1);
      }
    }
  }

  // Woven Center Runner Carpet leading from doorway up to the Counter
  const rugX = 9.0 * TILE_SIZE;
  const rugY = 4.2 * TILE_SIZE;
  const rugW = 2.0 * TILE_SIZE;
  const rugH = (RESTAURANT_H - 5.1) * TILE_SIZE;
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  ctx.fillRect(rugX - 2, rugY + 2, rugW + 4, rugH);
  ctx.fillStyle = "#8e2820";
  ctx.fillRect(rugX, rugY, rugW, rugH);
  ctx.strokeStyle = "#f5c518";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(rugX + 4, rugY + 4, rugW - 8, rugH - 8);

  // Back Wall Decor: Framed Paintings, Shelf, Daily Menu Board & Illuminated Kitchen Pass Window
  // Framed Paintings
  for (const fx of [2.6, 17.4]) {
    const px = fx * TILE_SIZE;
    const py = 0.85 * TILE_SIZE;
    ctx.fillStyle = "#d4af37";
    ctx.fillRect(px - 14, py - 10, 28, 20);
    ctx.fillStyle = "#2b4238";
    ctx.fillRect(px - 11, py - 7, 22, 14);
    drawEmoji(ctx, fx < 10 ? "🍷" : "🥐", px, py + 0.5, 11);
  }
  // Wooden Shelf with Bottles behind left counter
  ctx.fillStyle = "#4d2c17";
  ctx.fillRect(4.5 * TILE_SIZE, 1.35 * TILE_SIZE, 5.2 * TILE_SIZE, 5);
  for (let i = 0; i < 5; i++) {
    drawEmoji(ctx, i % 2 === 0 ? "🍾" : "🍯", (4.9 + i * 0.95) * TILE_SIZE, 1.05 * TILE_SIZE, 12);
  }
  // Hanging Menu Blackboard above Center Counter
  ctx.fillStyle = "#18241d";
  ctx.fillRect(8.4 * TILE_SIZE, 0.35 * TILE_SIZE, 3.2 * TILE_SIZE, 1.15 * TILE_SIZE);
  ctx.strokeStyle = "#b88642";
  ctx.lineWidth = 2;
  ctx.strokeRect(8.4 * TILE_SIZE, 0.35 * TILE_SIZE, 3.2 * TILE_SIZE, 1.15 * TILE_SIZE);
  ctx.fillStyle = "#ffe082";
  ctx.font = `800 9.5px ${UI_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`🍳 ${t("place.restaurant").toUpperCase()}`, 10.0 * TILE_SIZE, 0.72 * TILE_SIZE);
  ctx.fillStyle = "#cde8d6";
  ctx.font = `700 8px ${UI_FONT}`;
  ctx.fillText("MENU · FRESH DAILY", 10.0 * TILE_SIZE, 1.12 * TILE_SIZE);

  // Kitchen Service Pass Window on right back wall
  const kwX = 12.1 * TILE_SIZE;
  const kwY = 0.38 * TILE_SIZE;
  const kwW = 3.1 * TILE_SIZE;
  const kwH = 1.25 * TILE_SIZE;
  const kitGlow = ctx.createLinearGradient(kwX, kwY, kwX, kwY + kwH);
  kitGlow.addColorStop(0, "#4a2910");
  kitGlow.addColorStop(1, "#b86b24");
  ctx.fillStyle = kitGlow;
  ctx.fillRect(kwX, kwY, kwW, kwH);
  ctx.strokeStyle = "#f5c518";
  ctx.lineWidth = 1.8;
  ctx.strokeRect(kwX, kwY, kwW, kwH);
  drawEmoji(ctx, "👨‍🍳", kwX + kwW * 0.3, kwY + kwH * 0.56, 17);
  drawEmoji(ctx, "🍳", kwX + kwW * 0.72, kwY + kwH * 0.56, 17);

  // Warm Wall Sconce Lights
  drawWallSconce(ctx, 3.7 * TILE_SIZE, 1.1 * TILE_SIZE, time);
  drawWallSconce(ctx, 16.3 * TILE_SIZE, 1.1 * TILE_SIZE, time);

  // Ambient Dining Chandelier Glow
  const glowPulse = 0.18 + 0.04 * Math.sin(time * 4.5);
  const grad = ctx.createRadialGradient(10 * TILE_SIZE, 9.2 * TILE_SIZE, 20, 10 * TILE_SIZE, 9.2 * TILE_SIZE, 7.2 * TILE_SIZE);
  grad.addColorStop(0, `rgba(255, 208, 130, ${glowPulse})`);
  grad.addColorStop(1, "rgba(255, 200, 120, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(2 * TILE_SIZE, 4 * TILE_SIZE, 16 * TILE_SIZE, 10.5 * TILE_SIZE);

  // Exit Mat
  ctx.fillStyle = "rgba(245,197,24,0.22)";
  ctx.fillRect(8.8 * TILE_SIZE, (RESTAURANT_H - 1.15) * TILE_SIZE, 2.4 * TILE_SIZE, TILE_SIZE * 0.9);
  drawBadge(ctx, `🚪 ${t("cas.exitRoom")}`, 10 * TILE_SIZE, (RESTAURANT_H - 0.55) * TILE_SIZE, "rgba(14,23,18,0.88)", "#f5c518", "#f5c518");

  // 2. Depth-Sorted Entities (Manager behind counter, Counter, Plants, Chairs, Tables, Waiter, Players)
  const entities = [];

  // Corner Potted Plants (at tile corners)
  const plantSway = Math.sin(time * 2.2) * 1.1;
  entities.push({
    y: 2.55 * TILE_SIZE,
    draw: () => drawPottedPlant(ctx, 1.5 * TILE_SIZE, 2.5 * TILE_SIZE, plantSway)
  });
  entities.push({
    y: 2.55 * TILE_SIZE,
    draw: () => drawPottedPlant(ctx, (RESTAURANT_W - 1.5) * TILE_SIZE, 2.5 * TILE_SIZE, -plantSway)
  });

  // Manager standing naturally behind the counter
  const managerEmotion = getNpcEmotion(RESTAURANT_MANAGER, nowMs);
  entities.push({
    y: RESTAURANT_MANAGER.y * TILE_SIZE,
    draw: () => drawCharacter(ctx, RESTAURANT_MANAGER.x * TILE_SIZE, RESTAURANT_MANAGER.y * TILE_SIZE, RESTAURANT_MANAGER.look, {
      dir: RESTAURANT_MANAGER.dir, phase: time * 0.7, moving: false, emotion: managerEmotion, npcRole: "market"
    })
  });

  // Counter sorted in front of Manager so Manager's upper body shows realistically above the bar!
  entities.push({
    y: 3.65 * TILE_SIZE,
    draw: () => drawBistroCounter(ctx, time)
  });

  // Proportional Tables & Chairs
  for (const tbl of RESTAURANT_TABLES) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const seat = tbl.seats[idx];
      const sx = seat.x * TILE_SIZE;
      const sy = seat.y * TILE_SIZE;
      const isChosen = S.restaurantOrder?.tableId === tbl.id && S.restaurantOrder?.seatIdx === idx;
      const isFree = !seat.occupied;

      entities.push({
        y: (seat.y - 0.08) * TILE_SIZE,
        draw: () => {
          ctx.save();
          // Pulsing target ring for empty seats when choosing a table
          if (choosingSeat && isFree) {
            const pulse = 0.55 + Math.sin(time * 6 + idx) * 0.35;
            ctx.strokeStyle = isChosen ? "#59d17a" : `rgba(245, 197, 24, ${pulse.toFixed(2)})`;
            ctx.lineWidth = isChosen ? 2.8 : 2.1;
            ctx.beginPath();
            ctx.arc(sx, sy, 14 + Math.sin(time * 5) * 1.4, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Chair shadow & legs
          ctx.fillStyle = "rgba(0,0,0,0.24)";
          ctx.beginPath();
          ctx.ellipse(sx, sy + 5, 9, 4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#3a1f0e";
          ctx.fillRect(sx - 6, sy + 1, 2.2, 6);
          ctx.fillRect(sx + 4, sy + 1, 2.2, 6);

          // Compact cushioned chair seat (scaled to fit under chibi legs!)
          ctx.fillStyle = seat.occupied ? "#9c3d28" : "#784524";
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(sx - 7, sy - 6, 14, 10, 3);
          else ctx.rect(sx - 7, sy - 6, 14, 10);
          ctx.fill();
          ctx.strokeStyle = "#2b160a";
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Carved wooden backrest on the outer side away from the table
          const backX = seat.x < tbl.x ? sx - 8.5 : sx + 5;
          ctx.fillStyle = "#4d2b14";
          ctx.fillRect(backX, sy - 10, 3.6, 15);
          ctx.strokeStyle = "#241307";
          ctx.lineWidth = 1;
          ctx.strokeRect(backX, sy - 10, 3.6, 15);

          if (choosingSeat && isFree) {
            drawBadge(ctx, isChosen ? "✓" : "🪑", sx, sy - 19, "rgba(18,12,10,0.86)", "#f5c518", "#f5c518");
          }
          ctx.restore();
        }
      });
    }

    // Proportional 2.5D Wooden Bistro Table (40x28 top + turned legs)
    entities.push({
      y: tbl.y * TILE_SIZE,
      draw: () => {
        const tx = tbl.x * TILE_SIZE;
        const ty = tbl.y * TILE_SIZE;
        const tabW = 40;
        const tabH = 26;

        // Soft cast shadow under table
        ctx.fillStyle = "rgba(0,0,0,0.26)";
        ctx.beginPath();
        ctx.ellipse(tx, ty + 11, tabW * 0.52, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        // Turned wooden table legs
        ctx.fillStyle = "#3b2110";
        ctx.fillRect(tx - tabW * 0.36, ty + 2, 4, 11);
        ctx.fillRect(tx + tabW * 0.36 - 4, ty + 2, 4, 11);

        // Front beveled wooden table rim
        ctx.fillStyle = "#522e16";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(tx - tabW / 2, ty - tabH / 2 + 4, tabW, tabH, 6);
        else ctx.rect(tx - tabW / 2, ty - tabH / 2 + 4, tabW, tabH);
        ctx.fill();

        // Polished oak tabletop
        const woodGrad = ctx.createLinearGradient(tx - tabW / 2, ty - tabH / 2, tx + tabW / 2, ty + tabH / 2);
        woodGrad.addColorStop(0, "#9c6234");
        woodGrad.addColorStop(1, "#784621");
        ctx.fillStyle = woodGrad;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(tx - tabW / 2, ty - tabH / 2 - 2, tabW, tabH - 2, 6);
        else ctx.rect(tx - tabW / 2, ty - tabH / 2 - 2, tabW, tabH - 2);
        ctx.fill();
        ctx.strokeStyle = "#361d0d";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Crimson table runner strip & warm flickering candle
        ctx.fillStyle = "#a83226";
        ctx.fillRect(tx - 4.5, ty - tabH / 2 - 1, 9, tabH - 4);
        const cFlicker = 0.72 + Math.sin(time * 7 + tbl.x) * 0.18;
        ctx.fillStyle = `rgba(255, 224, 125, ${(0.22 * cFlicker).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(tx, ty - 4, 11, 0, Math.PI * 2);
        ctx.fill();
        drawEmoji(ctx, "🕯️", tx, ty - 4, 10);

        // Plates & Dirty Dishes placed cleanly on left/right sides of tabletop
        for (const seat of tbl.seats) {
          const px = (tbl.x + seat.plateOffsetX) * TILE_SIZE;
          const py = (tbl.y + seat.plateOffsetY) * TILE_SIZE;
          if (seat.plate) {
            ctx.fillStyle = "#f5f5f5";
            ctx.beginPath();
            ctx.arc(px, py + 1, 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#cfd8dc";
            ctx.lineWidth = 1;
            ctx.stroke();
            drawEmoji(ctx, seat.plate, px, py + 0.5, 11);
          } else if (seat.dirty) {
            ctx.fillStyle = "#d7ccc8";
            ctx.beginPath();
            ctx.arc(px, py + 1, 6.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#8d6e63";
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = "#6d4c41";
            ctx.fillRect(px - 2.5, py - 0.5, 2.5, 1.5);
            ctx.fillRect(px + 1, py + 2, 2, 1.5);
            drawEmoji(ctx, "🧻", px + 5, py + 3.5, 8);
          }
        }
      }
    });
  }

  // Waiter (when inside restaurant)
  if (RESTAURANT_WAITER.location === "restaurant") {
    entities.push({
      y: RESTAURANT_WAITER.y * TILE_SIZE,
      draw: () => drawWaiterEntity(ctx, nowMs, time)
    });
  }

  // Remote players
  const look = sanitizeLook(S.profile?.look);
  for (const o of g.others) {
    if ((o.p.room || "world") !== "restaurant") continue;
    entities.push({
      y: o.p.dy * TILE_SIZE,
      draw: () => drawCharacter(ctx, o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE, o.p.look, {
        dir: o.p.d || "down", phase: o.p.phase, moving: !!o.p.m, action: getActivePlayerAction(o.p, nowMs), equipped: o.p.eq
      })
    });
  }

  // Local player (sorted slightly in front of their chair cushion)
  const sitting = isPlayerSitting();
  entities.push({
    y: (g.me.y + (sitting ? 0.08 : 0)) * TILE_SIZE,
    draw: () => drawCharacter(ctx, g.me.x * TILE_SIZE, g.me.y * TILE_SIZE, look, {
      dir: g.me.dir,
      phase: g.me.phase,
      moving: g.me.moving,
      action: getActivePlayerAction(g.me, nowMs),
      equipped: getLocalEquippedGear(),
      sitting
    })
  });

  entities.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawGroundDrops(ctx, "restaurant", TILE_SIZE, nowMs, g.focus?.kind === "groundDrop" ? g.focus.dropId : null);
  drawActionEffects(ctx, "restaurant", nowMs);
  drawRoomParticles(ctx, "restaurant", nowMs);

  // Manager overlays
  drawNpcEmotionBadge(ctx, managerEmotion, RESTAURANT_MANAGER.x * TILE_SIZE, RESTAURANT_MANAGER.y * TILE_SIZE, nowMs, {
    dir: RESTAURANT_MANAGER.dir,
    seed: 0.5
  });
  drawBadge(
    ctx,
    t(RESTAURANT_MANAGER.nameKey),
    RESTAURANT_MANAGER.x * TILE_SIZE,
    RESTAURANT_MANAGER.y * TILE_SIZE - 54,
    "rgba(18,14,12,0.88)",
    "#ffffff",
    "#d35400"
  );
  const bubble = getNpcBubble(nowMs);
  if (bubble && drawSpeechBubble) {
    drawSpeechBubble(ctx, bubble.text, RESTAURANT_MANAGER.x * TILE_SIZE, RESTAURANT_MANAGER.y * TILE_SIZE - 66, bubble.alpha);
  }

  // Waiter overlays
  if (RESTAURANT_WAITER.location === "restaurant") {
    drawWaiterOverlays(ctx, nowMs, drawSpeechBubble);
  }

  // Remote nametags
  for (const o of g.others) {
    if ((o.p.room || "world") !== "restaurant") continue;
    drawBadge(ctx, o.p.name || "?", o.p.dx * TILE_SIZE, o.p.dy * TILE_SIZE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }

  // Dining Status / 5s Progress Bars over player
  const order = S.restaurantOrder;
  if (order) {
    if (order.stage === "seated_waiting" && RESTAURANT_WAITER.state === "preparing_in_kitchen") {
      const ratio = 1 - Math.max(0, Math.min(1, RESTAURANT_WAITER.taskTimer / 5.0));
      drawDiningProgressBar(
        ctx,
        g.me.x * TILE_SIZE,
        g.me.y * TILE_SIZE - 56,
        ratio,
        `${order.foodEmoji} ${t("rest.waiterKitchen")}`,
        "#f5c518"
      );
    } else if (order.stage === "eating") {
      const ratio = 1 - Math.max(0, Math.min(1, order.eatTimer / (order.eatDuration || 5.0)));
      drawDiningProgressBar(
        ctx,
        g.me.x * TILE_SIZE,
        g.me.y * TILE_SIZE - 56,
        ratio,
        `${order.foodEmoji} ${t("rest.eatingMeal", { energy: order.energyGain })}`,
        "#59d17a"
      );
    }
  }

  // Screen-space Top Prompt Banner when picking a vacant table
  if (choosingSeat) {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const label = `${order.foodEmoji} ${order.foodName} · ${t("rest.chooseSeatPrompt")}`;
    ctx.font = `700 12px ${UI_FONT}`;
    const textW = ctx.measureText(label).width;
    const boxW = Math.min(cw - 24, textW + 28);
    const boxX = (cw - boxW) / 2;
    const boxY = cw < 960 ? 114 : 14;
    ctx.fillStyle = "rgba(24, 14, 10, 0.92)";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxW, 32, 10);
    else ctx.rect(boxX, boxY, boxW, 32);
    ctx.fill();
    ctx.strokeStyle = "#f5c518";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = "#fff5cc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cw / 2, boxY + 16, boxW - 16);
    ctx.restore();
  }
}
