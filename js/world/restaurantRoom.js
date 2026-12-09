// Walkable interior room for the Restaurant ("Restaurante") and cross-room Waiter AI.
// Synchronized in real time across all players in the same city via server-authoritative SSE,
// with a deterministic local fallback for guest/offline unit tests.
import { TILE } from "../config.js";
import { S, energy, getLocalEquippedGear } from "../state.js";
import { emit } from "../bus.js";
import { t } from "../i18n.js";
import { playEnterBuilding, playDungeonHeal, playHarvest } from "../systems/audio.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "../systems/db.js";
import {
  getLatestRestaurantSnapshot,
  getLatestRestaurantReceivedAt,
  getLatestHostRestaurantSummary,
  getLatestHostSummaryReceivedAt,
  registerHostRestaurantSummaryProvider,
  getLatestRestaurantVersion,
  applyServerRestaurantSnapshot,
  forceRestaurantSyncNow,
  notifyRestaurantSit,
  notifyRestaurantStand,
  notifyRestaurantLeave,
  notifyAckOrderComplete
} from "../systems/restaurantSync.js";
import { isLocalHost } from "../systems/hostSync.js";
import { drawCharacter, vectorToDir8 } from "./character.js";
import { getNpcEmotion, drawNpcEmotionBadge } from "./npcEmotions.js";
import { drawGroundDrops } from "./groundDropVisuals.js";
import { triggerPlayerAction, getActivePlayerAction, drawActionEffects } from "./actionFx.js";
import { checkAndTriggerRoomTutorial } from "../ui/modals/roomTutorial.js";
import {
  BUILDINGS,
  GRID,
  T,
  mapSize
} from "./map.js";
import {
  RESTAURANT_W,
  RESTAURANT_H,
  RESTAURANT_SPAWN,
  RESTAURANT_EXIT,
  RESTAURANT_KITCHEN_SPOT,
  RESTAURANT_KITCHEN_DOOR,
  cloneRestaurantTables,
  isRestaurantBlocked,
  seatServiceSpot,
  getRestaurantBuildingFront,
  buildWorldPathWaypoints,
  findWaterBankTarget,
  findMainRoadClientsSpot
} from "./restaurantLayout.js";
import { enterKitchenRoom } from "./kitchenRoom.js";

export {
  RESTAURANT_W,
  RESTAURANT_H,
  RESTAURANT_SPAWN,
  RESTAURANT_EXIT,
  RESTAURANT_KITCHEN_SPOT,
  isRestaurantBlocked,
  buildWorldPathWaypoints
};

export const RESTAURANT_TABLES = cloneRestaurantTables();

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
  vx: 0,
  vy: 0,
  dir: "right",
  moving: false,
  phase: 0,
  look: { skin: 3, hairColor: 1, hairStyle: 2, shirt: 4 },
  emotions: ["happy", "chatty", "food"],
  state: "idle",
  subPhase: null,
  taskTimer: 0,
  taskDuration: 0,
  idleCycleIdx: -1,
  idleCooldown: 1.5,
  waypoints: [],
  waiterTray: null,
  waiterTool: null,
  action: null,
  bubble: null,
  bubbleKey: null,
  bubbleExpiresAt: 0,
  targetTableId: null,
  targetSeatIdx: null,
  outdoorTarget: null,
  waterBankFace: "down",
  orderKey: null,
  activeOrderId: null,
  activeOrder: null,
  activeCleanup: null,
  pendingCleanups: []
};

const localParticles = [];
let orderSeq = 0;
const claimedCompletedOrders = new Set();
let lastStartedEatOrderId = null;
let sitEpoch = 0;
let sitPendingOrderId = null;
let syncMissingSinceMs = 0;
let lastForcedSyncAt = 0;
let waiterPosSyncedOnce = false;
let lastWaiterActionKey = "";
let lastCleaningSeatKey = null;
let lastCleaningWasWiping = false;
const cleanedSeatsAt = new Map();
const cleanedDirtySourceKeys = new Set();
const seenRemoteDirtyLocalAt = new Map();
const lastRemoteEatFxAt = new Map();
const hostOrderQueue = [];
const hostEnqueuedOrderIds = new Set();
const hostServedOrderIds = new Set();
const hostCleanedDirtyKeys = new Set();

function broadcastLocalRestAction(overridePayload = null) {
  if (!S.uid) return;
  if (overridePayload !== undefined && overridePayload !== null) {
    emit("rest:localAction", overridePayload);
    return;
  }
  const cityId = S.currentCity || "kwanza_central";
  const ord = S.restaurantOrder;
  if (ord) {
    emit("rest:localAction", {
      cityId,
      orderId: ord.id || null,
      stage: ord.stage || "choose_seat",
      foodId: ord.foodId || null,
      foodEmoji: ord.foodEmoji || "🍲",
      foodName: ord.foodName || null,
      energyGain: Number(ord.energyGain) || 0,
      tableId: ord.tableId || S.diningTable?.id || null,
      seatIdx: typeof ord.seatIdx === "number" ? ord.seatIdx : (S.diningTable && S.diningSeat ? S.diningTable.seats.indexOf(S.diningSeat) : null),
      plate: ord.stage === "eating" ? (ord.foodEmoji || "🍲") : null,
      dirty: false,
      eatDuration: ord.eatDuration || 5,
      updatedAt: Date.now()
    });
    return;
  }
  if (S.diningSeat && S.diningTable) {
    const idx = S.diningTable.seats.indexOf(S.diningSeat);
    emit("rest:localAction", {
      cityId,
      stage: "casual_sit",
      tableId: S.diningTable.id,
      seatIdx: idx >= 0 ? idx : null,
      updatedAt: Date.now()
    });
    return;
  }
  emit("rest:localAction", null);
}

function spawnRoomParticle(room, p) {
  if (localParticles.length > 90) localParticles.shift();
  localParticles.push({ room, bornAt: Date.now(), ttl: 1200, ...p });
}

function setWaiterBubble(textKey, durationMs = 4200) {
  if (!textKey) {
    RESTAURANT_WAITER.bubble = null;
    RESTAURANT_WAITER.bubbleKey = null;
    RESTAURANT_WAITER.bubbleExpiresAt = 0;
    return;
  }
  const expiresAt = Date.now() + durationMs;
  RESTAURANT_WAITER.bubbleKey = textKey;
  RESTAURANT_WAITER.bubbleExpiresAt = expiresAt;
  RESTAURANT_WAITER.bubble = {
    text: t(textKey),
    expiresAt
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
  return (
    S.restaurantOrder.stage === "seated_waiting" ||
    S.restaurantOrder.stage === "seated_queued" ||
    S.restaurantOrder.stage === "being_served" ||
    S.restaurantOrder.stage === "eating"
  );
}

export function isPlayerSitting() {
  if (S.room !== "restaurant") return false;
  if (isPlayerDiningLocked()) return true;
  return Boolean(S.diningSeat);
}

export function findTableAndSeat(tableId, seatIdx) {
  const tbl = RESTAURANT_TABLES.find((tb) => tb.id === tableId);
  if (!tbl) return null;
  const seat = tbl.seats[seatIdx];
  return seat ? { table: tbl, seat, seatIdx } : null;
}

export function clearPlayerSeatState(me = null, { notifyServer = false } = {}) {
  if (S.diningSeat) {
    S.diningSeat.occupied = false;
    S.diningSeat.occupant = null;
    S.diningSeat.occupantName = null;
    S.diningSeat.orderFoodEmoji = null;
    S.diningSeat = null;
  }
  S.diningTable = null;
  if (me && me.action?.kind === "eat") me.action = null;
  if (!S.restaurantOrder) broadcastLocalRestAction(null);
  if (notifyServer && S.uid) {
    notifyRestaurantStand().catch(() => {});
  }
}

export function startRestaurantDiningOrder({ orderId = null, foodId, foodEmoji, foodName, energyGain, snapshot = null }) {
  orderSeq += 1;
  clearPlayerSeatState();
  lastStartedEatOrderId = null;
  if (snapshot) applyServerRestaurantSnapshot(snapshot);
  S.restaurantOrder = {
    id: orderId || `ord_${Date.now()}_${orderSeq}`,
    stage: "choose_seat", // "choose_seat" -> "walking_to_seat" -> "seated_queued" / "being_served" / "eating"
    foodId: foodId || "bread",
    foodEmoji: foodEmoji || "🥖",
    foodName: foodName || "Food",
    energyGain: Number(energyGain) || 25,
    tableId: null,
    seatIdx: null,
    queuePos: 0,
    kitchenRemaining: 5.0,
    eatTimer: 0,
    eatDuration: 5.0,
    lastEatFxAt: 0
  };
  broadcastLocalRestAction();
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
  if (S.uid) {
    forceRestaurantSyncNow().catch(() => {});
  }
  if (typeof document !== "undefined") {
    toast(t("rest.welcomeRoom"), "good", 4800);
    checkAndTriggerRoomTutorial("restaurant");
  }
}

export function exitRestaurantRoom(me, exitBuilding) {
  sitPendingOrderId = null;
  syncMissingSinceMs = 0;
  clearPlayerSeatState(me);
  if (S.restaurantOrder && S.restaurantOrder.stage !== "choose_seat") {
    S.restaurantOrder = null;
    broadcastLocalRestAction(null);
  } else {
    broadcastLocalRestAction();
  }
  if (S.uid) {
    notifyRestaurantLeave({ keepalive: true }).catch(() => {});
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
    Math.hypot(me.x - RESTAURANT_KITCHEN_DOOR.approachX, me.y - RESTAURANT_KITCHEN_DOOR.approachY) < 1.55 ||
    Math.hypot(me.x - RESTAURANT_KITCHEN_DOOR.x, me.y - RESTAURANT_KITCHEN_DOOR.y) < 1.65
  ) {
    return { kind: "kitchenDoor" };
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
  if (f.kind === "kitchenDoor") return `🚪 ${t("rest.enterKitchen")}`;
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
  seat.occupantName = S.profile?.username || "Jogador";
  seat.dirty = false;
  seat.dirtyEmoji = null;
  seat.dirtyAt = 0;
  cleanedSeatsAt.set(`${tbl.id}:${seatIdx}`, Date.now());
  S.diningSeat = seat;
  S.diningTable = tbl;

  const hasOrderToServe = Boolean(
    S.restaurantOrder &&
    (S.restaurantOrder.stage === "choose_seat" || S.restaurantOrder.stage === "walking_to_seat")
  );
  if (hasOrderToServe) {
    S.restaurantOrder.stage = S.uid ? "seated_queued" : "seated_waiting";
    S.restaurantOrder.tableId = tbl.id;
    S.restaurantOrder.seatIdx = seatIdx;
    S.restaurantOrder.kitchenRemaining = 5.0;
    seat.orderFoodEmoji = S.restaurantOrder.foodEmoji || "🍲";
    if (!S.uid && typeof document !== "undefined") {
      toast(t("rest.satDownMsg"), "good", 4000);
    }
  } else if (!S.uid && typeof document !== "undefined") {
    toast(t("rest.satAtChair"), "good", 2600);
  }
  broadcastLocalRestAction();

  if (S.uid) {
    const myEpoch = ++sitEpoch;
    const orderId = S.restaurantOrder?.id || null;
    if (hasOrderToServe && orderId) {
      sitPendingOrderId = orderId;
    }
    notifyRestaurantSit({ tableId: tbl.id, seatIdx, orderId }).then((res) => {
      if (myEpoch !== sitEpoch) return;
      if (sitPendingOrderId === orderId) sitPendingOrderId = null;

      if (!res.ok) {
        clearPlayerSeatState(me);
        if (S.restaurantOrder && hasOrderToServe) {
          if (res.errorCode === "ORDER_NOT_FOUND") {
            S.restaurantOrder = null;
          } else {
            S.restaurantOrder.stage = "choose_seat";
            S.restaurantOrder.tableId = null;
            S.restaurantOrder.seatIdx = null;
          }
        }
        me.x = seat.exitX;
        me.y = seat.exitY;
        me.dir = "down";
        if (typeof document !== "undefined") {
          const msgKey = res.errorCode === "ORDER_NOT_FOUND" ? "rest.waitOrderLost" : "rest.chairOccupied";
          toast(res.error || t(msgKey), "bad");
        }
        return;
      }

      if (hasOrderToServe && !res.order) {
        // Order no longer active on server; avoid leaving the player locked in seated_queued
        S.restaurantOrder = null;
        if (typeof document !== "undefined") {
          toast(t("rest.waitOrderLost"), "bad");
        }
        return;
      }

      if (hasOrderToServe && S.restaurantOrder) {
        if (res.waiterBusy) {
          toast(t("rest.waiterBusyToast", { pos: res.queuePos || 1 }), "good", 4500);
        } else {
          toast(t("rest.satDownMsg"), "good", 4000);
        }
      } else if (typeof document !== "undefined") {
        toast(t("rest.satAtChair"), "good", 2600);
      }
    }).catch(() => {
      if (myEpoch !== sitEpoch) return;
      if (sitPendingOrderId === orderId) sitPendingOrderId = null;
    });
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
  if (f.kind === "kitchenDoor") {
    if (f._me) enterKitchenRoom(f._me);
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
        S.restaurantOrder.stage = S.uid ? "seated_queued" : "seated_waiting";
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
    clearPlayerSeatState(me, { notifyServer: Boolean(S.uid) });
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
          broadcastLocalRestAction();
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
          broadcastLocalRestAction();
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
  if (wx >= 15.8 && wx <= 18.3 && wy >= 1.0 && wy <= 3.1) {
    me.target = { x: RESTAURANT_KITCHEN_DOOR.approachX, y: RESTAURANT_KITCHEN_DOOR.approachY };
    me.pending = { kind: "kitchenDoor" };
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
  if (p.kind === "kitchenDoor") {
    if (Math.hypot(me.x - RESTAURANT_KITCHEN_DOOR.approachX, me.y - RESTAURANT_KITCHEN_DOOR.approachY) <= 1.15) {
      me.pending = null;
      me.target = null;
      me.dir = "up";
      enterKitchenRoom(me);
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
// Local Simulation Helpers (Offline/Test Fallback) + Server State Sync
// ---------------------------------------------------------------------------

function moveWaiterToward(tx, ty, speed, dt) {
  const dx = tx - RESTAURANT_WAITER.x;
  const dy = ty - RESTAURANT_WAITER.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0.14) {
    RESTAURANT_WAITER.x = tx;
    RESTAURANT_WAITER.y = ty;
    RESTAURANT_WAITER.vx = 0;
    RESTAURANT_WAITER.vy = 0;
    RESTAURANT_WAITER.moving = false;
    return true;
  }
  const step = Math.min(dist, speed * dt);
  RESTAURANT_WAITER.vx = (dx / dist) * speed;
  RESTAURANT_WAITER.vy = (dy / dist) * speed;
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
    RESTAURANT_WAITER.vx = 0;
    RESTAURANT_WAITER.vy = 0;
    RESTAURANT_WAITER.moving = false;
    return true;
  }
  const wp = wps[0];
  if (wp.location && wp.location !== RESTAURANT_WAITER.location) {
    RESTAURANT_WAITER.location = wp.location;
    RESTAURANT_WAITER.x = wp.x;
    RESTAURANT_WAITER.y = wp.y;
    wps.shift();
    if (wps.length === 0) {
      RESTAURANT_WAITER.vx = 0;
      RESTAURANT_WAITER.vy = 0;
      RESTAURANT_WAITER.moving = false;
      return true;
    }
    return false;
  }
  const reached = moveWaiterToward(wp.x, wp.y, speed, dt);
  if (reached) {
    if (wp.dir) RESTAURANT_WAITER.dir = wp.dir;
    wps.shift();
  }
  return wps.length === 0;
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
  RESTAURANT_WAITER.targetTableId = null;
  RESTAURANT_WAITER.targetSeatIdx = null;
  RESTAURANT_WAITER.activeOrderId = null;
  RESTAURANT_WAITER.outdoorTarget = null;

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
    RESTAURANT_WAITER.outdoorTarget = { x: spot.x, y: spot.y, dir: "down" };
    const roadPath = buildWorldPathWaypoints(front.x, front.y, spot.x, spot.y, "down");
    RESTAURANT_WAITER.waypoints = [
      { x: RESTAURANT_SPAWN.x, y: 14.6 },
      { location: "world", x: front.x, y: front.y },
      ...roadPath
    ];
  } else if (next === "idle_outside_water") {
    RESTAURANT_WAITER.waiterTool = "water";
    const bank = findWaterBankTarget(null, front);
    RESTAURANT_WAITER.waterBankFace = bank.faceDir;
    RESTAURANT_WAITER.outdoorTarget = { x: bank.x, y: bank.y, dir: bank.faceDir };
    const roadPath = buildWorldPathWaypoints(front.x, front.y, bank.x, bank.y, bank.faceDir);
    RESTAURANT_WAITER.waypoints = [
      { x: RESTAURANT_SPAWN.x, y: 14.6 },
      { location: "world", x: front.x, y: front.y },
      ...roadPath
    ];
  }
}

export function buildLiveHostRestaurantSummary(cityId = S.currentCity || "kwanza_central") {
  if (!S.uid || !isLocalHost()) return null;
  const nowMs = Date.now();
  const activeAct = RESTAURANT_WAITER.action
    ? {
        kind: RESTAURANT_WAITER.action.kind,
        durationMs: RESTAURANT_WAITER.action.durationMs,
        remainingMs: Math.max(0, (RESTAURANT_WAITER.action.startedAt + RESTAURANT_WAITER.action.durationMs) - nowMs)
      }
    : null;
  const bRem = (RESTAURANT_WAITER.bubbleKey && RESTAURANT_WAITER.bubbleExpiresAt > nowMs)
    ? RESTAURANT_WAITER.bubbleExpiresAt - nowMs
    : 0;

  const seats = [];
  for (const tbl of RESTAURANT_TABLES) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const seat = tbl.seats[idx];
      if (!seat.occupied && !seat.plate && !seat.dirty && !seat.orderFoodEmoji) continue;
      seats.push({
        tableId: tbl.id,
        seatIdx: idx,
        occupied: Boolean(seat.occupied),
        occupant: seat.occupant || null,
        occupantName: seat.occupantName || null,
        orderId: seat.orderId || null,
        orderFoodEmoji: seat.orderFoodEmoji || null,
        plate: seat.plate || null,
        dirty: Boolean(seat.dirty),
        dirtyEmoji: seat.dirtyEmoji || null,
        dirtyAt: Number(seat.dirtyAt) || 0
      });
    }
  }

  return {
    hostUid: S.uid,
    cityId,
    ver: Number(getLatestRestaurantVersion()) || 1,
    at: nowMs,
    waiter: {
      location: RESTAURANT_WAITER.location || "restaurant",
      x: Math.round((Number(RESTAURANT_WAITER.x) || 0) * 100) / 100,
      y: Math.round((Number(RESTAURANT_WAITER.y) || 0) * 100) / 100,
      vx: Math.round((Number(RESTAURANT_WAITER.vx) || 0) * 100) / 100,
      vy: Math.round((Number(RESTAURANT_WAITER.vy) || 0) * 100) / 100,
      dir: RESTAURANT_WAITER.dir || "down",
      moving: Boolean(RESTAURANT_WAITER.moving),
      state: RESTAURANT_WAITER.state || "idle",
      subPhase: RESTAURANT_WAITER.subPhase || null,
      targetTableId: RESTAURANT_WAITER.targetTableId || null,
      targetSeatIdx: typeof RESTAURANT_WAITER.targetSeatIdx === "number" ? RESTAURANT_WAITER.targetSeatIdx : null,
      outdoorTarget: RESTAURANT_WAITER.outdoorTarget || null,
      waterBankFace: RESTAURANT_WAITER.waterBankFace || "down",
      waiterTray: RESTAURANT_WAITER.waiterTray || null,
      waiterTool: RESTAURANT_WAITER.waiterTool || null,
      activeOrderId: RESTAURANT_WAITER.activeOrderId || null,
      action: activeAct && activeAct.remainingMs > 0 ? activeAct : null,
      bubbleKey: bRem > 0 ? RESTAURANT_WAITER.bubbleKey : null,
      bubbleRemainingMs: bRem
    },
    seats,
    orders: hostOrderQueue.slice(0, 12).map((o) => ({
      id: o.id,
      uid: o.uid,
      playerName: o.playerName,
      foodEmoji: o.foodEmoji,
      stage: o.stage,
      tableId: o.tableId,
      seatIdx: o.seatIdx
    }))
  };
}

registerHostRestaurantSummaryProvider(buildLiveHostRestaurantSummary);

function resolveWaiterTargetSeat(sw, snap) {
  if (sw.targetTableId && typeof sw.targetSeatIdx === "number") {
    const direct = findTableAndSeat(sw.targetTableId, sw.targetSeatIdx);
    if (direct) return direct;
  }
  if (sw.activeOrderId && Array.isArray(snap?.orders)) {
    const ord = snap.orders.find((o) => o.id === sw.activeOrderId);
    if (ord?.tableId && typeof ord.seatIdx === "number") {
      return findTableAndSeat(ord.tableId, ord.seatIdx);
    }
  }
  return null;
}

function configureWaiterActionWaypoints(sw, snap) {
  const front = getRestaurantBuildingFront();
  const st = sw.state || "idle";
  const sub = sw.subPhase || "";
  const loc = sw.location || "restaurant";

  if (st === "idle_counter") {
    RESTAURANT_WAITER.waypoints = [
      { x: 5.5, y: 4.55 },
      { x: 13.8, y: 4.55 },
      { x: 8.2, y: 4.55, dir: "up" }
    ];
    return;
  }
  if (st === "idle_manager" && sub === "walk") {
    RESTAURANT_WAITER.waypoints = [{ x: 10.0, y: 4.45, dir: "up" }];
    return;
  }
  if (st === "idle_notes" && sub === "walk") {
    RESTAURANT_WAITER.waypoints = [{ x: 11.4, y: 9.2, dir: "down" }];
    return;
  }
  if (st === "to_customer_order" && sub === "returning_inside") {
    if (loc === "world") {
      RESTAURANT_WAITER.waypoints = [
        ...buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, front.x, front.y, "up")
      ];
    } else {
      RESTAURANT_WAITER.waypoints = [];
    }
    return;
  }
  if (st === "idle_outside_clients") {
    if (sub === "walk") {
      if (loc === "restaurant") {
        RESTAURANT_WAITER.waypoints = [{ x: RESTAURANT_SPAWN.x, y: 14.6 }];
      } else {
        const tgt = sw.outdoorTarget || { ...findMainRoadClientsSpot(front), dir: "down" };
        RESTAURANT_WAITER.waypoints = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, tgt.x, tgt.y, tgt.dir || "down");
      }
    } else if (sub === "return") {
      if (loc === "world") {
        RESTAURANT_WAITER.waypoints = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, front.x, front.y, "up");
      } else {
        RESTAURANT_WAITER.waypoints = [{ x: 10.0, y: 8.5, dir: "down" }];
      }
    } else {
      RESTAURANT_WAITER.waypoints = [];
    }
    return;
  }
  if (st === "idle_outside_water") {
    if (sub === "walk") {
      if (loc === "restaurant") {
        RESTAURANT_WAITER.waypoints = [{ x: RESTAURANT_SPAWN.x, y: 14.6 }];
      } else {
        const bank = sw.outdoorTarget || findWaterBankTarget(null, front);
        const fDir = bank.dir || sw.waterBankFace || "down";
        RESTAURANT_WAITER.waypoints = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, bank.x, bank.y, fDir);
      }
    } else if (sub === "return") {
      if (loc === "world") {
        RESTAURANT_WAITER.waypoints = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, front.x, front.y, "up");
      } else {
        RESTAURANT_WAITER.waypoints = [{ x: RESTAURANT_KITCHEN_SPOT.x, y: RESTAURANT_KITCHEN_SPOT.y, dir: "up" }];
      }
    } else {
      RESTAURANT_WAITER.waypoints = [];
    }
    return;
  }
  RESTAURANT_WAITER.waypoints = [];
}

function stepActionSyncedWaiter(dt, sw, snap) {
  const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));
  const loc = sw.location || "restaurant";
  const serverX = typeof sw.x === "number" ? sw.x : RESTAURANT_WAITER.x;
  const serverY = typeof sw.y === "number" ? sw.y : RESTAURANT_WAITER.y;
  const distToServer = Math.hypot(serverX - RESTAURANT_WAITER.x, serverY - RESTAURANT_WAITER.y);

  // Snap position ONLY on first join, indoor/outdoor transition, or extreme desync (never fight packet-by-packet!)
  const maxDrift = loc === "world" ? 13.0 : 9.0;
  if (!waiterPosSyncedOnce || RESTAURANT_WAITER.location !== loc || distToServer > maxDrift) {
    waiterPosSyncedOnce = true;
    RESTAURANT_WAITER.location = loc;
    RESTAURANT_WAITER.x = serverX;
    RESTAURANT_WAITER.y = serverY;
    lastWaiterActionKey = "";
  }

  const tgtKey = sw.outdoorTarget ? `${sw.outdoorTarget.x},${sw.outdoorTarget.y}` : "";
  const actionKey = `${loc}|${sw.state}|${sw.subPhase || ""}|${sw.activeOrderId || ""}|${sw.targetTableId || ""}|${sw.targetSeatIdx ?? ""}|${tgtKey}`;
  if (actionKey !== lastWaiterActionKey) {
    lastWaiterActionKey = actionKey;
    configureWaiterActionWaypoints(sw, snap);
  }

  const st = sw.state || "idle";
  const sub = sw.subPhase || "";
  const seatRef = resolveWaiterTargetSeat(sw, snap);
  const serviceSpot = seatRef ? seatServiceSpot(seatRef.table, seatRef.seat) : null;

  if (st === "to_customer_order") {
    if (sub === "returning_inside") {
      if (RESTAURANT_WAITER.waypoints.length > 0) followWaypoints(safeDt, 5.2);
      else moveWaiterToward(serverX, serverY, 5.2, safeDt);
      return;
    }
    if (sub === "walk" && serviceSpot) {
      const dist = Math.hypot(serviceSpot.x - RESTAURANT_WAITER.x, serviceSpot.y - RESTAURANT_WAITER.y);
      const speed = dist > 2.0 && !sw.moving ? 6.0 : 4.5;
      moveWaiterToward(serviceSpot.x, serviceSpot.y, speed, safeDt);
      return;
    }
    if (serviceSpot && Math.hypot(serviceSpot.x - RESTAURANT_WAITER.x, serviceSpot.y - RESTAURANT_WAITER.y) > 0.25) {
      moveWaiterToward(serviceSpot.x, serviceSpot.y, 5.6, safeDt);
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = seatRef
        ? vectorToDir8(seatRef.seat.x - RESTAURANT_WAITER.x, seatRef.seat.y - RESTAURANT_WAITER.y, sw.dir || "up")
        : (sw.dir || "down");
      RESTAURANT_WAITER.phase += safeDt * 3.2;
    }
    return;
  }

  if (st === "going_to_kitchen") {
    moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 4.5, safeDt);
    return;
  }

  if (st === "preparing_in_kitchen") {
    if (Math.hypot(RESTAURANT_KITCHEN_SPOT.x - RESTAURANT_WAITER.x, RESTAURANT_KITCHEN_SPOT.y - RESTAURANT_WAITER.y) > 0.25) {
      moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 5.4, safeDt);
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = "up";
      RESTAURANT_WAITER.phase += safeDt * 2.5;
    }
    return;
  }

  if (st === "serving_food") {
    if (serviceSpot) {
      moveWaiterToward(serviceSpot.x, serviceSpot.y, 4.5, safeDt);
    } else {
      moveWaiterToward(serverX, serverY, 4.5, safeDt);
    }
    return;
  }

  if (st === "cleaning_table") {
    if (sub === "walk" && serviceSpot) {
      moveWaiterToward(serviceSpot.x, serviceSpot.y, 3.7, safeDt);
    } else if (serviceSpot && Math.hypot(serviceSpot.x - RESTAURANT_WAITER.x, serviceSpot.y - RESTAURANT_WAITER.y) > 0.25) {
      moveWaiterToward(serviceSpot.x, serviceSpot.y, 4.8, safeDt);
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = seatRef
        ? vectorToDir8(seatRef.table.x - RESTAURANT_WAITER.x, seatRef.table.y - RESTAURANT_WAITER.y, sw.dir || "up")
        : (sw.dir || "up");
      RESTAURANT_WAITER.phase += safeDt * 3.0;
    }
    return;
  }

  if (st === "returning_dishes") {
    moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 3.7, safeDt);
    return;
  }

  if (st === "idle_counter") {
    if (RESTAURANT_WAITER.waypoints.length > 0) followWaypoints(safeDt, 2.6);
    else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.phase += safeDt * 0.7;
    }
    return;
  }

  if (st === "idle_manager" || st === "idle_notes") {
    if (sub === "walk" && RESTAURANT_WAITER.waypoints.length > 0) {
      followWaypoints(safeDt, 2.8);
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = sw.dir || (st === "idle_manager" ? "up" : "down");
      RESTAURANT_WAITER.phase += safeDt * (st === "idle_notes" ? 2.4 : 0.7);
    }
    return;
  }

  if (st === "idle_outside_clients" || st === "idle_outside_water") {
    const spd = st === "idle_outside_water" ? 3.3 : 3.2;
    if ((sub === "walk" || sub === "return") && RESTAURANT_WAITER.waypoints.length > 0) {
      followWaypoints(safeDt, spd);
    } else {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = sw.dir || (st === "idle_outside_water" ? (sw.waterBankFace || "down") : "down");
      RESTAURANT_WAITER.phase += safeDt * 0.9;
    }
    return;
  }

  // Idle state: hold smoothly in place without snapping backward
  RESTAURANT_WAITER.moving = false;
  if (sw.dir && Math.hypot(serverX - RESTAURANT_WAITER.x, serverY - RESTAURANT_WAITER.y) < 0.8) {
    RESTAURANT_WAITER.dir = sw.dir;
  }
  RESTAURANT_WAITER.phase += safeDt * (sw.waiterTool ? 2.8 : 0.7);
}

function syncRestaurantFromServerSnapshot(dt, me, snap, nowMs) {
  const recvAt = getLatestRestaurantReceivedAt() || nowMs;
  const hostSummary = getLatestHostRestaurantSummary();
  const useHostWaiter = Boolean(hostSummary?.waiter && (hostSummary.ver || 0) > (snap.version || 0));
  const sw = useHostWaiter ? { ...snap.waiter, ...hostSummary.waiter } : snap.waiter;

  if (sw) {
    stepActionSyncedWaiter(dt, sw, snap);
    RESTAURANT_WAITER.vx = sw.vx || 0;
    RESTAURANT_WAITER.vy = sw.vy || 0;
    RESTAURANT_WAITER.state = sw.state || "idle";
    RESTAURANT_WAITER.subPhase = sw.subPhase || null;
    RESTAURANT_WAITER.taskTimer = Math.max(0, (RESTAURANT_WAITER.state === "preparing_in_kitchen" && RESTAURANT_WAITER.taskTimer > 0)
      ? Math.min((sw.taskTimer || 0) + 0.2, Math.max(0, RESTAURANT_WAITER.taskTimer - dt))
      : Number(sw.taskTimer) || 0);
    if (sw.state === "preparing_in_kitchen" && Math.abs(RESTAURANT_WAITER.taskTimer - (sw.taskTimer || 0)) > 0.35) {
      RESTAURANT_WAITER.taskTimer = Number(sw.taskTimer) || 0;
    }
    RESTAURANT_WAITER.taskDuration = Number(sw.taskDuration) || 0;
    RESTAURANT_WAITER.waiterTray = sw.waiterTray || null;
    RESTAURANT_WAITER.waiterTool = sw.waiterTool || null;
    RESTAURANT_WAITER.activeOrderId = sw.activeOrderId || null;

    if (sw.action && sw.action.remainingMs > 0) {
      const elapsedAtRecvMs = Math.max(0, sw.action.durationMs - sw.action.remainingMs);
      const anchoredStart = recvAt - elapsedAtRecvMs;
      const cur = RESTAURANT_WAITER.action;
      const sameAction = cur && cur.kind === sw.action.kind && cur.durationMs === sw.action.durationMs && Math.abs(cur.startedAt - anchoredStart) < 450;
      RESTAURANT_WAITER.action = {
        kind: sw.action.kind,
        startedAt: sameAction ? cur.startedAt : anchoredStart,
        durationMs: sw.action.durationMs
      };
    } else {
      RESTAURANT_WAITER.action = null;
    }

    if (sw.bubbleKey && sw.bubbleRemainingMs > 0) {
      const anchoredExpire = recvAt + sw.bubbleRemainingMs;
      const curB = RESTAURANT_WAITER.bubble;
      const txt = t(sw.bubbleKey);
      const sameBubble = curB && curB.text === txt && Math.abs(curB.expiresAt - anchoredExpire) < 450;
      RESTAURANT_WAITER.bubble = {
        text: txt,
        expiresAt: sameBubble ? curB.expiresAt : anchoredExpire
      };
    } else if (RESTAURANT_WAITER.bubble && RESTAURANT_WAITER.bubble.expiresAt <= nowMs) {
      RESTAURANT_WAITER.bubble = null;
    } else if (!sw.bubbleKey) {
      RESTAURANT_WAITER.bubble = null;
    }

    // Subtle decorative particles driven by Waiter state
    if (RESTAURANT_WAITER.state === "preparing_in_kitchen" && Math.random() < dt * 2.5) {
      spawnRoomParticle("restaurant", {
        x: (RESTAURANT_KITCHEN_SPOT.x + (Math.random() - 0.5) * 0.7) * TILE,
        y: 2.8 * TILE,
        emoji: Math.random() < 0.5 ? "💨" : "🍳",
        vy: -16,
        ttl: 900
      });
    } else if (RESTAURANT_WAITER.state === "idle_outside_water" && RESTAURANT_WAITER.subPhase === "scooping" && Math.random() < dt * 3.5) {
      spawnRoomParticle("world", {
        x: RESTAURANT_WAITER.x * TILE + (Math.random() - 0.5) * 14,
        y: (RESTAURANT_WAITER.y + 0.7) * TILE,
        emoji: "💧",
        vy: -12,
        ttl: 700
      });
    }
  }

  // Track Waiter wiping transitions so Host/Server cleaning clears RTDB dirty dishes accurately
  if (sw) {
    const curCleanKey = (sw.state === "cleaning_table" && sw.targetTableId && typeof sw.targetSeatIdx === "number")
      ? `${sw.targetTableId}:${sw.targetSeatIdx}`
      : null;
    if (lastCleaningSeatKey && lastCleaningWasWiping && (curCleanKey !== lastCleaningSeatKey || sw.state !== "cleaning_table")) {
      cleanedSeatsAt.set(lastCleaningSeatKey, nowMs);
      const [tId, sIdxStr] = lastCleaningSeatKey.split(":");
      const wipedRef = findTableAndSeat(tId, Number(sIdxStr));
      if (wipedRef) {
        if (wipedRef.seat._dirtySourceKey) cleanedDirtySourceKeys.add(wipedRef.seat._dirtySourceKey);
        wipedRef.seat.dirty = false;
        wipedRef.seat.dirtyEmoji = null;
        wipedRef.seat._dirtyFromServer = false;
        wipedRef.seat._dirtySourceKey = null;
      }
      lastCleaningSeatKey = null;
      lastCleaningWasWiping = false;
    }
    if (curCleanKey) {
      lastCleaningSeatKey = curCleanKey;
      if (sw.subPhase === "wiping") lastCleaningWasWiping = true;
    } else if (sw.state !== "cleaning_table") {
      lastCleaningSeatKey = null;
      lastCleaningWasWiping = false;
    }
  }

  // Sync table seats (occupancy, occupant uid/name, order ticket, plate emoji, dirty state)
  if (Array.isArray(snap.seats)) {
    let myMatchedTable = null;
    let myMatchedSeat = null;
    for (const sSnap of snap.seats) {
      const ref = findTableAndSeat(sSnap.tableId, sSnap.seatIdx);
      if (!ref) continue;
      const seatKey = `${sSnap.tableId}:${sSnap.seatIdx}`;
      const wasDirty = Boolean(ref.seat.dirty);
      const isNowDirty = Boolean(sSnap.dirty);
      const serverOwnedDirty = Boolean(ref.seat._dirtyFromServer);

      if (isNowDirty) {
        ref.seat._dirtyFromServer = true;
        if (sSnap.dirtyAt) {
          const prevClean = cleanedSeatsAt.get(seatKey) || 0;
          if (sSnap.dirtyAt > prevClean) cleanedSeatsAt.delete(seatKey);
        }
      } else if (wasDirty && serverOwnedDirty) {
        // Server confirmed dirty dish was wiped
        cleanedSeatsAt.set(seatKey, nowMs);
        if (ref.seat._dirtySourceKey) {
          cleanedDirtySourceKeys.add(ref.seat._dirtySourceKey);
          ref.seat._dirtySourceKey = null;
        }
        ref.seat._dirtyFromServer = false;
      } else if (sSnap.occupied) {
        ref.seat._dirtyFromServer = false;
        ref.seat._dirtySourceKey = null;
      }

      const preserveRemoteDirty = !isNowDirty && !sSnap.occupied && wasDirty && !serverOwnedDirty && Boolean(ref.seat._dirtySourceKey || ref.seat._dirtyFromHost);

      ref.seat.occupied = Boolean(sSnap.occupied);
      ref.seat.occupant = sSnap.occupant || null;
      ref.seat.occupantName = sSnap.occupantName || null;
      ref.seat.orderId = sSnap.orderId || null;
      ref.seat.orderFoodEmoji = sSnap.orderFoodEmoji || null;
      ref.seat.plate = sSnap.plate || null;
      if (!preserveRemoteDirty) {
        ref.seat.dirty = isNowDirty;
        ref.seat.dirtyEmoji = sSnap.dirtyEmoji || (isNowDirty ? ref.seat.dirtyEmoji || "🍽️" : null);
        ref.seat.dirtyAt = Number(sSnap.dirtyAt) || (isNowDirty ? (ref.seat.dirtyAt || nowMs) : 0);
        if (!isNowDirty) ref.seat._dirtyFromHost = false;
      }

      if (S.uid && ref.seat.occupied && ref.seat.occupant === S.uid) {
        myMatchedTable = ref.table;
        myMatchedSeat = ref.seat;
      }

      if (RESTAURANT_WAITER.state === "cleaning_table" && RESTAURANT_WAITER.subPhase === "wiping" && ref.seat.dirty && Math.random() < dt * 2.4) {
        if (Math.hypot(RESTAURANT_WAITER.x - ref.seat.x, RESTAURANT_WAITER.y - ref.seat.y) < 1.8) {
          const px = (ref.table.x + ref.seat.plateOffsetX) * TILE;
          const py = (ref.table.y + ref.seat.plateOffsetY) * TILE;
          spawnRoomParticle("restaurant", {
            x: px + (Math.random() - 0.5) * 14,
            y: py + (Math.random() - 0.5) * 8,
            emoji: "✨",
            vy: -14,
            ttl: 650
          });
        }
      }
    }
    S.diningSeat = myMatchedSeat;
    S.diningTable = myMatchedTable;
  }

  // Merge Host summary seats/dirty plates only if Host is strictly ahead of this instance's snapshot
  if (hostSummary && Array.isArray(hostSummary.seats) && (hostSummary.ver || 0) > (snap.version || 0)) {
    for (const hs of hostSummary.seats) {
      const ref = findTableAndSeat(hs.tableId, hs.seatIdx);
      if (!ref) continue;
      const seatKey = `${hs.tableId}:${hs.seatIdx}`;
      const cleanedAt = cleanedSeatsAt.get(seatKey) || 0;
      if (hs.occupied && !ref.seat.occupied && hs.occupant !== S.uid) {
        ref.seat.occupied = true;
        ref.seat.occupant = hs.occupant || null;
        ref.seat.occupantName = hs.occupantName || null;
        ref.seat.orderId = hs.orderId || ref.seat.orderId;
        ref.seat.orderFoodEmoji = hs.orderFoodEmoji || ref.seat.orderFoodEmoji;
        ref.seat.plate = hs.plate || ref.seat.plate;
      }
      if (hs.dirty && !ref.seat.occupied && !ref.seat.dirty && (hs.dirtyAt || hostSummary.at || 0) > cleanedAt) {
        ref.seat.dirty = true;
        ref.seat.dirtyEmoji = hs.dirtyEmoji || "🍲";
        ref.seat.dirtyAt = hs.dirtyAt || hostSummary.at || nowMs;
        ref.seat._dirtyFromHost = true;
      }
    }
  }

  // Merge live RTDB player restAction so remote purchases, plates, and dirty dishes ALWAYS appear in the same city!
  const myCity = S.currentCity || "kwanza_central";
  for (const [uid, p] of Object.entries(S.players || {})) {
    if (!uid || uid === S.uid || !p || !p.restAction) continue;
    const ra = p.restAction;
    if (ra.cityId && ra.cityId !== myCity) continue;

    if (ra.tableId && typeof ra.seatIdx === "number") {
      const ref = findTableAndSeat(ra.tableId, ra.seatIdx);
      if (!ref) continue;

      if (ra.stage === "seated_queued" || ra.stage === "being_served" || ra.stage === "eating" || ra.stage === "casual_sit") {
        if (!ref.seat.occupied || ref.seat.occupant === uid) {
          ref.seat.occupied = true;
          ref.seat.occupant = uid;
          ref.seat.occupantName = p.name || ref.seat.occupantName || "Jogador";
          if (ra.orderId && !ref.seat.orderId) ref.seat.orderId = ra.orderId;
          if (ra.foodEmoji) ref.seat.orderFoodEmoji = ra.foodEmoji;
          if (ra.stage === "eating") {
            ref.seat.plate = ra.plate || ra.foodEmoji || ref.seat.plate || "🍲";
            ref.seat.dirty = false;
            ref.seat.dirtyEmoji = null;
          }
        }
      } else if (ra.stage === "dirty_left" && ra.dirty) {
        const sourceKey = `${uid}:${ra.orderId || ra.dirtyAt || ra.tableId + ":" + ra.seatIdx}`;
        if (!seenRemoteDirtyLocalAt.has(sourceKey)) seenRemoteDirtyLocalAt.set(sourceKey, nowMs);
        const localSeenAt = seenRemoteDirtyLocalAt.get(sourceKey) || nowMs;
        if (cleanedDirtySourceKeys.has(sourceKey)) continue;
        if (nowMs - localSeenAt > 40_000) {
          cleanedDirtySourceKeys.add(sourceKey);
          continue;
        }
        if (!ref.seat.occupied && !ref.seat.dirty) {
          ref.seat.dirty = true;
          ref.seat.dirtyEmoji = ra.dirtyEmoji || ra.foodEmoji || "🍲";
          ref.seat.dirtyAt = localSeenAt;
          ref.seat._dirtySourceKey = sourceKey;
        }
      }
    }
  }

  // Spawn appetizing steam/food aroma particles above ALL occupied eating plates (remote + local)
  if (S.room === "restaurant") {
    for (const tbl of RESTAURANT_TABLES) {
      for (let idx = 0; idx < tbl.seats.length; idx++) {
        const seat = tbl.seats[idx];
        if (!seat.occupied || !seat.plate || seat.occupant === S.uid) continue;
        const sKey = `${tbl.id}:${idx}`;
        const lastFx = lastRemoteEatFxAt.get(sKey) || 0;
        if (nowMs - lastFx > 720) {
          lastRemoteEatFxAt.set(sKey, nowMs);
          const px = (tbl.x + seat.plateOffsetX) * TILE;
          const py = (tbl.y + seat.plateOffsetY) * TILE;
          spawnRoomParticle("restaurant", {
            x: px + (Math.random() - 0.5) * 10,
            y: py - 5,
            emoji: Math.random() < 0.45 ? "✨" : seat.plate,
            vy: -18,
            ttl: 850
          });
        }
      }
    }
  }

  // Sync local player's order state against server-validated orders (safe energy reward & seat state)
  reconcileLocalOrderFromServer(dt, me, snap, nowMs);
}

function reconcileLocalOrderFromServer(dt, me, snap, nowMs) {
  if (!S.uid || !snap || !Array.isArray(snap.orders)) return;

  const serverCompleted = snap.orders.find(
    (o) => o.uid === S.uid && o.stage === "completed" && !o.rewardAcked && !claimedCompletedOrders.has(o.id)
  );
  const serverActive = snap.orders.find(
    (o) =>
      o.uid === S.uid &&
      (o.stage === "choose_seat" || o.stage === "seated_queued" || o.stage === "being_served" || o.stage === "eating")
  );

  if (serverCompleted) {
    claimedCompletedOrders.add(serverCompleted.id);
    if (sitPendingOrderId === serverCompleted.id) sitPendingOrderId = null;
    notifyAckOrderComplete(serverCompleted.id).catch(() => {});
    const ref = findTableAndSeat(serverCompleted.tableId, serverCompleted.seatIdx);

    const curEn = energy().current;
    const maxEn = energy().max;
    const gain = Number(serverCompleted.energyGain) || 25;
    const nextEn = Math.min(maxEn, curEn + gain);
    if (S.save?.energy) S.save.energy.current = nextEn;
    commit({ [savePath(S.uid, "energy/current")]: nextEn }).catch(() => {});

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
      ref.seat.occupantName = null;
      ref.seat.orderId = null;
      ref.seat.orderFoodEmoji = null;
      ref.seat.plate = null;
      ref.seat.dirty = true;
      ref.seat.dirtyEmoji = serverCompleted.foodEmoji || "🍲";
      ref.seat.dirtyAt = nowMs;
      if (isLocalHost()) {
        RESTAURANT_WAITER.pendingCleanups.push({
          table: ref.table,
          seat: ref.seat,
          seatIdx: ref.seatIdx
        });
      }
    }
    broadcastLocalRestAction({
      cityId: S.currentCity || "kwanza_central",
      orderId: serverCompleted.id,
      stage: "dirty_left",
      foodEmoji: serverCompleted.foodEmoji || "🍲",
      tableId: serverCompleted.tableId || null,
      seatIdx: typeof serverCompleted.seatIdx === "number" ? serverCompleted.seatIdx : null,
      dirty: true,
      dirtyEmoji: serverCompleted.foodEmoji || "🍲",
      dirtyAt: nowMs,
      updatedAt: nowMs
    });

    S.diningSeat = null;
    S.diningTable = null;
    S.restaurantOrder = null;
    me.action = null;
    me.pending = null;
    lastStartedEatOrderId = null;

    if (ref && S.room === "restaurant") {
      me.x = ref.seat.x;
      me.y = Math.min(RESTAURANT_H - 1.5, ref.seat.y + 0.42);
      me.dir = "down";
      me.target = { x: ref.seat.exitX, y: ref.seat.exitY };
    } else {
      me.target = null;
    }
    return;
  }

  if (serverActive) {
    const localStage = S.restaurantOrder?.stage;
    const keepWalkingStage = serverActive.stage === "choose_seat" && localStage === "walking_to_seat";
    const keepSitInFlight = Boolean(
      sitPendingOrderId &&
      sitPendingOrderId === serverActive.id &&
      serverActive.stage === "choose_seat" &&
      localStage === "seated_queued"
    );
    const keepHostEating = Boolean(
      (hostServedOrderIds.has(serverActive.id) || (localStage === "eating" && S.diningSeat?.plate)) &&
      serverActive.stage !== "completed"
    );

    const prevEatTimer = S.restaurantOrder?.id === serverActive.id ? S.restaurantOrder.eatTimer : serverActive.eatTimer;
    const smoothEat = (serverActive.stage === "eating" || keepHostEating) && typeof prevEatTimer === "number"
      ? Math.min((serverActive.eatTimer || 5.0) + 0.25, Math.max(0, prevEatTimer - dt))
      : serverActive.eatTimer;

    const prevOrderStage = S.restaurantOrder?.stage;
    S.restaurantOrder = {
      ...(S.restaurantOrder || {}),
      id: serverActive.id,
      stage: keepSitInFlight ? "seated_queued" : (keepWalkingStage ? "walking_to_seat" : (keepHostEating ? "eating" : serverActive.stage)),
      foodId: serverActive.foodId,
      foodEmoji: serverActive.foodEmoji,
      foodName: serverActive.foodName,
      energyGain: serverActive.energyGain,
      tableId: (keepWalkingStage || keepSitInFlight) ? (S.restaurantOrder?.tableId ?? null) : serverActive.tableId,
      seatIdx: (keepWalkingStage || keepSitInFlight) ? (S.restaurantOrder?.seatIdx ?? null) : serverActive.seatIdx,
      queuePos: serverActive.queuePos || 0,
      kitchenRemaining: serverActive.kitchenRemaining ?? 5.0,
      eatTimer: Math.abs((smoothEat ?? 0) - serverActive.eatTimer) > 0.35 ? serverActive.eatTimer : (smoothEat ?? serverActive.eatTimer),
      eatDuration: serverActive.eatDuration || 5.0,
      lastEatFxAt: S.restaurantOrder?.lastEatFxAt || 0
    };
    if (prevOrderStage !== S.restaurantOrder.stage) {
      broadcastLocalRestAction();
    }

    if (keepSitInFlight) {
      const optRef = findTableAndSeat(S.restaurantOrder.tableId, S.restaurantOrder.seatIdx);
      if (optRef) {
        optRef.seat.occupied = true;
        optRef.seat.occupant = S.uid;
        optRef.seat.occupantName = S.profile?.username || "Jogador";
        optRef.seat.orderFoodEmoji = S.restaurantOrder.foodEmoji || "🍲";
        S.diningSeat = optRef.seat;
        S.diningTable = optRef.table;
      }
    }

    const ref = findTableAndSeat(S.restaurantOrder.tableId, S.restaurantOrder.seatIdx);
    if (ref && (S.restaurantOrder.stage === "seated_queued" || S.restaurantOrder.stage === "being_served" || S.restaurantOrder.stage === "eating")) {
      if (S.room === "restaurant") {
        me.x = ref.seat.x;
        me.y = ref.seat.y;
        me.dir = ref.seat.dir;
        me.moving = false;
      }
      if (S.restaurantOrder.stage === "eating") {
        if (lastStartedEatOrderId !== S.restaurantOrder.id) {
          lastStartedEatOrderId = S.restaurantOrder.id;
          playHarvest();
          if (typeof document !== "undefined") {
            toast(t("rest.enjoyMealToast"), "good", 3200);
          }
          triggerPlayerAction(me, "eat", {
            durationMs: Math.round((S.restaurantOrder.eatDuration || 5.0) * 1000),
            dir: ref.seat.dir,
            emoji: S.restaurantOrder.foodEmoji
          }, nowMs);
        }
        if (nowMs - (S.restaurantOrder.lastEatFxAt || 0) > 620) {
          S.restaurantOrder.lastEatFxAt = nowMs;
          const px = (ref.table.x + ref.seat.plateOffsetX) * TILE;
          const py = (ref.table.y + ref.seat.plateOffsetY) * TILE;
          spawnRoomParticle("restaurant", {
            x: px + (Math.random() - 0.5) * 10,
            y: py - 5,
            emoji: Math.random() < 0.45 ? "✨" : S.restaurantOrder.foodEmoji,
            vy: -18,
            ttl: 850
          });
        }
      }
    }
  } else if (S.restaurantOrder && S.restaurantOrder.stage !== "choose_seat" && S.restaurantOrder.stage !== "walking_to_seat") {
    const oldRef = findTableAndSeat(S.restaurantOrder.tableId, S.restaurantOrder.seatIdx);
    S.restaurantOrder = null;
    broadcastLocalRestAction(null);
    if (oldRef && S.room === "restaurant") {
      me.x = oldRef.seat.exitX;
      me.y = oldRef.seat.exitY;
      me.dir = "down";
    }
    me.action = null;
    me.pending = null;
    me.target = null;
  }
}

function stepHostSyncedWaiter(dt, hw, hostAt, recvAt, nowMs) {
  const safeDt = Math.max(0.001, Math.min(0.05, dt || 0.016));
  const loc = hw.location || "restaurant";
  const targetX = typeof hw.x === "number" ? hw.x : RESTAURANT_WAITER.x;
  const targetY = typeof hw.y === "number" ? hw.y : RESTAURANT_WAITER.y;
  const distToHost = Math.hypot(targetX - RESTAURANT_WAITER.x, targetY - RESTAURANT_WAITER.y);

  if (!waiterPosSyncedOnce || RESTAURANT_WAITER.location !== loc || distToHost > 4.0) {
    waiterPosSyncedOnce = true;
    RESTAURANT_WAITER.location = loc;
    RESTAURANT_WAITER.x = targetX;
    RESTAURANT_WAITER.y = targetY;
  } else if (hw.moving) {
    const ageSec = Math.min(0.2, Math.max(0, (nowMs - (recvAt || nowMs)) / 1000));
    const vx = Number(hw.vx) || 0;
    const vy = Number(hw.vy) || 0;
    const predX = targetX + vx * ageSec;
    const predY = targetY + vy * ageSec;
    const pDx = predX - RESTAURANT_WAITER.x;
    const pDy = predY - RESTAURANT_WAITER.y;
    const pDist = Math.hypot(pDx, pDy);
    const baseSpeed = Math.max(2.6, Math.hypot(vx, vy));
    const speed = baseSpeed + Math.min(3.0, pDist * 3.5);
    if (pDist > 0.06) {
      const step = Math.min(pDist, speed * safeDt);
      RESTAURANT_WAITER.x += (pDx / pDist) * step;
      RESTAURANT_WAITER.y += (pDy / pDist) * step;
      RESTAURANT_WAITER.dir = vectorToDir8(pDx, pDy, hw.dir || RESTAURANT_WAITER.dir);
    } else {
      RESTAURANT_WAITER.dir = hw.dir || RESTAURANT_WAITER.dir;
    }
    RESTAURANT_WAITER.moving = true;
    RESTAURANT_WAITER.phase += safeDt * 9.5;
  } else if (distToHost > 0.08) {
    const speed = Math.max(3.6, Math.min(6.0, distToHost * 4.5));
    moveWaiterToward(targetX, targetY, speed, safeDt);
  } else {
    RESTAURANT_WAITER.x = targetX;
    RESTAURANT_WAITER.y = targetY;
    RESTAURANT_WAITER.vx = 0;
    RESTAURANT_WAITER.vy = 0;
    RESTAURANT_WAITER.moving = false;
    RESTAURANT_WAITER.dir = hw.dir || RESTAURANT_WAITER.dir;
    RESTAURANT_WAITER.phase += safeDt * (hw.waiterTool ? 2.8 : 0.7);
  }

  RESTAURANT_WAITER.state = hw.state || "idle";
  RESTAURANT_WAITER.subPhase = hw.subPhase || null;
  RESTAURANT_WAITER.waiterTray = hw.waiterTray || null;
  RESTAURANT_WAITER.waiterTool = hw.waiterTool || null;
  RESTAURANT_WAITER.activeOrderId = hw.activeOrderId || null;
  RESTAURANT_WAITER.targetTableId = hw.targetTableId || null;
  RESTAURANT_WAITER.targetSeatIdx = typeof hw.targetSeatIdx === "number" ? hw.targetSeatIdx : null;

  if (hw.action && hw.action.remainingMs > 0) {
    const elapsedAtRecvMs = Math.max(0, hw.action.durationMs - hw.action.remainingMs);
    const anchoredStart = (recvAt || nowMs) - elapsedAtRecvMs;
    const cur = RESTAURANT_WAITER.action;
    const sameAction = cur && cur.kind === hw.action.kind && cur.durationMs === hw.action.durationMs && Math.abs(cur.startedAt - anchoredStart) < 450;
    RESTAURANT_WAITER.action = {
      kind: hw.action.kind,
      startedAt: sameAction ? cur.startedAt : anchoredStart,
      durationMs: hw.action.durationMs
    };
  } else {
    RESTAURANT_WAITER.action = null;
  }

  if (hw.bubbleKey && hw.bubbleRemainingMs > 0) {
    const anchoredExpire = (recvAt || nowMs) + hw.bubbleRemainingMs;
    const curB = RESTAURANT_WAITER.bubble;
    const txt = t(hw.bubbleKey);
    const sameBubble = curB && curB.text === txt && Math.abs(curB.expiresAt - anchoredExpire) < 450;
    RESTAURANT_WAITER.bubbleKey = hw.bubbleKey;
    RESTAURANT_WAITER.bubbleExpiresAt = sameBubble ? curB.expiresAt : anchoredExpire;
    RESTAURANT_WAITER.bubble = {
      text: txt,
      expiresAt: RESTAURANT_WAITER.bubbleExpiresAt
    };
  } else if (RESTAURANT_WAITER.bubble && RESTAURANT_WAITER.bubble.expiresAt <= nowMs) {
    RESTAURANT_WAITER.bubble = null;
    RESTAURANT_WAITER.bubbleKey = null;
  } else if (!hw.bubbleKey) {
    RESTAURANT_WAITER.bubble = null;
    RESTAURANT_WAITER.bubbleKey = null;
  }

  if (RESTAURANT_WAITER.state === "preparing_in_kitchen" && Math.random() < safeDt * 2.5) {
    spawnRoomParticle("restaurant", {
      x: (RESTAURANT_KITCHEN_SPOT.x + (Math.random() - 0.5) * 0.7) * TILE,
      y: 2.8 * TILE,
      emoji: Math.random() < 0.5 ? "💨" : "🍳",
      vy: -16,
      ttl: 900
    });
  } else if (RESTAURANT_WAITER.state === "idle_outside_water" && RESTAURANT_WAITER.subPhase === "scooping" && Math.random() < safeDt * 3.5) {
    spawnRoomParticle("world", {
      x: RESTAURANT_WAITER.x * TILE + (Math.random() - 0.5) * 14,
      y: (RESTAURANT_WAITER.y + 0.7) * TILE,
      emoji: "💧",
      vy: -12,
      ttl: 700
    });
  }
}

function syncRestaurantFromHostSummary(dt, me, hostSummary, snap, nowMs) {
  const recvAt = getLatestHostSummaryReceivedAt() || nowMs;
  if (hostSummary.waiter) {
    stepHostSyncedWaiter(dt, hostSummary.waiter, hostSummary.at, recvAt, nowMs);
  }

  // Mirror all table seats directly from the Current Host
  const hostSeatMap = new Map();
  if (Array.isArray(hostSummary.seats)) {
    for (const hs of hostSummary.seats) {
      hostSeatMap.set(`${hs.tableId}:${hs.seatIdx}`, hs);
    }
  }

  let myMatchedTable = null;
  let myMatchedSeat = null;
  for (const tbl of RESTAURANT_TABLES) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const seat = tbl.seats[idx];
      const key = `${tbl.id}:${idx}`;
      const hs = hostSeatMap.get(key);
      const keepLocalPending = Boolean(
        S.uid &&
        seat.occupied &&
        seat.occupant === S.uid &&
        sitPendingOrderId &&
        S.restaurantOrder?.id === sitPendingOrderId
      );

      if (hs) {
        if (seat.dirty && !hs.dirty && seat._dirtySourceKey) {
          cleanedDirtySourceKeys.add(seat._dirtySourceKey);
          seat._dirtySourceKey = null;
        }
        seat.occupied = Boolean(hs.occupied);
        seat.occupant = hs.occupant || null;
        seat.occupantName = hs.occupantName || null;
        seat.orderId = hs.orderId || null;
        seat.orderFoodEmoji = hs.orderFoodEmoji || null;
        seat.plate = hs.plate || null;
        seat.dirty = Boolean(hs.dirty);
        seat.dirtyEmoji = hs.dirtyEmoji || (seat.dirty ? "🍽️" : null);
        seat.dirtyAt = Number(hs.dirtyAt) || (seat.dirty ? nowMs : 0);
        seat._dirtyFromHost = Boolean(seat.dirty);
      } else if (!keepLocalPending) {
        if (seat.dirty && seat._dirtySourceKey) {
          cleanedDirtySourceKeys.add(seat._dirtySourceKey);
          seat._dirtySourceKey = null;
        }
        seat.occupied = false;
        seat.occupant = null;
        seat.occupantName = null;
        seat.orderId = null;
        seat.orderFoodEmoji = null;
        seat.plate = null;
        seat.dirty = false;
        seat.dirtyEmoji = null;
        seat.dirtyAt = 0;
        seat._dirtyFromHost = false;
      }

      if (S.uid && seat.occupied && seat.occupant === S.uid) {
        myMatchedTable = tbl;
        myMatchedSeat = seat;
      }

      if (RESTAURANT_WAITER.state === "cleaning_table" && RESTAURANT_WAITER.subPhase === "wiping" && seat.dirty && Math.random() < dt * 2.4) {
        if (Math.hypot(RESTAURANT_WAITER.x - seat.x, RESTAURANT_WAITER.y - seat.y) < 1.8) {
          const px = (tbl.x + seat.plateOffsetX) * TILE;
          const py = (tbl.y + seat.plateOffsetY) * TILE;
          spawnRoomParticle("restaurant", {
            x: px + (Math.random() - 0.5) * 14,
            y: py + (Math.random() - 0.5) * 8,
            emoji: "✨",
            vy: -14,
            ttl: 650
          });
        }
      }
    }
  }
  S.diningSeat = myMatchedSeat;
  S.diningTable = myMatchedTable;

  // Still merge ultra-fresh remote RTDB restAction if Host hasn't reflected it yet (next 160ms tick will align)
  const myCity = S.currentCity || "kwanza_central";
  for (const [uid, p] of Object.entries(S.players || {})) {
    if (!uid || uid === S.uid || !p || !p.restAction) continue;
    const ra = p.restAction;
    if (ra.cityId && ra.cityId !== myCity) continue;
    if (!ra.tableId || typeof ra.seatIdx !== "number") continue;
    const ref = findTableAndSeat(ra.tableId, ra.seatIdx);
    if (!ref) continue;
    if (ra.stage === "seated_queued" || ra.stage === "being_served" || ra.stage === "eating" || ra.stage === "casual_sit") {
      if (!ref.seat.occupied || ref.seat.occupant === uid) {
        ref.seat.occupied = true;
        ref.seat.occupant = uid;
        ref.seat.occupantName = p.name || ref.seat.occupantName || "Jogador";
        if (ra.orderId && !ref.seat.orderId) ref.seat.orderId = ra.orderId;
        if (ra.foodEmoji) ref.seat.orderFoodEmoji = ra.foodEmoji;
        if (ra.stage === "eating") {
          ref.seat.plate = ref.seat.plate || ra.plate || ra.foodEmoji || "🍲";
        }
      }
    }
  }

  // Aroma particles over occupied eating plates
  if (S.room === "restaurant") {
    for (const tbl of RESTAURANT_TABLES) {
      for (let idx = 0; idx < tbl.seats.length; idx++) {
        const seat = tbl.seats[idx];
        if (!seat.occupied || !seat.plate || seat.occupant === S.uid) continue;
        const sKey = `${tbl.id}:${idx}`;
        const lastFx = lastRemoteEatFxAt.get(sKey) || 0;
        if (nowMs - lastFx > 720) {
          lastRemoteEatFxAt.set(sKey, nowMs);
          const px = (tbl.x + seat.plateOffsetX) * TILE;
          const py = (tbl.y + seat.plateOffsetY) * TILE;
          spawnRoomParticle("restaurant", {
            x: px + (Math.random() - 0.5) * 10,
            y: py - 5,
            emoji: Math.random() < 0.45 ? "✨" : seat.plate,
            vy: -18,
            ttl: 850
          });
        }
      }
    }
  }

  // If Host Waiter just placed our plate while server SSE hasn't flipped yet, start eat FX immediately
  if (
    S.diningSeat &&
    S.diningSeat.plate &&
    S.restaurantOrder &&
    (S.restaurantOrder.stage === "seated_queued" || S.restaurantOrder.stage === "being_served")
  ) {
    S.restaurantOrder.stage = "eating";
    S.restaurantOrder.eatTimer = S.restaurantOrder.eatTimer || 5.0;
    S.restaurantOrder.eatDuration = S.restaurantOrder.eatDuration || 5.0;
    if (lastStartedEatOrderId !== S.restaurantOrder.id) {
      lastStartedEatOrderId = S.restaurantOrder.id;
      playHarvest();
      if (typeof document !== "undefined") {
        toast(t("rest.enjoyMealToast"), "good", 3200);
      }
      triggerPlayerAction(me, "eat", {
        durationMs: Math.round((S.restaurantOrder.eatDuration || 5.0) * 1000),
        dir: S.diningSeat.dir,
        emoji: S.diningSeat.plate || S.restaurantOrder.foodEmoji
      }, nowMs);
    }
  }

  if (snap) reconcileLocalOrderFromServer(dt, me, snap, nowMs);
}

function updateHostRestaurantSimulation(dt, me, snap, nowMs) {
  // 1. Reconcile Host's own dining order with server rewards when online
  if (snap) {
    reconcileLocalOrderFromServer(dt, me, snap, nowMs);
  }

  // 2. Reconcile all seats & guest orders from RTDB restAction + server snap into unified Host state
  const myCity = S.currentCity || "kwanza_central";
  const activeGuestSeats = new Map(); // seatKey -> descriptor

  if (S.uid && S.restaurantOrder && (S.restaurantOrder.stage === "seated_queued" || S.restaurantOrder.stage === "being_served" || S.restaurantOrder.stage === "eating" || S.restaurantOrder.stage === "seated_waiting")) {
    const tId = S.restaurantOrder.tableId;
    const sIdx = S.restaurantOrder.seatIdx;
    if (tId && typeof sIdx === "number") {
      activeGuestSeats.set(`${tId}:${sIdx}`, {
        uid: S.uid,
        name: S.profile?.username || "Jogador",
        orderId: S.restaurantOrder.id,
        stage: S.restaurantOrder.stage,
        foodEmoji: S.restaurantOrder.foodEmoji || "🍲",
        foodName: S.restaurantOrder.foodName || "",
        plate: S.restaurantOrder.stage === "eating" ? (S.restaurantOrder.foodEmoji || "🍲") : null
      });
    }
  } else if (S.uid && S.diningSeat && S.diningTable) {
    const idx = S.diningTable.seats.indexOf(S.diningSeat);
    if (idx >= 0) {
      activeGuestSeats.set(`${S.diningTable.id}:${idx}`, {
        uid: S.uid,
        name: S.profile?.username || "Jogador",
        orderId: null,
        stage: "casual_sit",
        foodEmoji: null,
        plate: null
      });
    }
  }

  if (snap && Array.isArray(snap.orders)) {
    for (const o of snap.orders) {
      if (!o || o.uid === S.uid || !o.tableId || typeof o.seatIdx !== "number") continue;
      if (o.stage === "seated_queued" || o.stage === "being_served" || o.stage === "eating") {
        activeGuestSeats.set(`${o.tableId}:${o.seatIdx}`, {
          uid: o.uid,
          name: o.playerName || "Jogador",
          orderId: o.id,
          stage: o.stage,
          foodEmoji: o.foodEmoji || "🍲",
          foodName: o.foodName || "",
          plate: o.stage === "eating" ? (o.foodEmoji || "🍲") : null
        });
      }
    }
  }

  for (const [uid, p] of Object.entries(S.players || {})) {
    if (!uid || uid === S.uid || !p || !p.restAction) continue;
    const ra = p.restAction;
    if (ra.cityId && ra.cityId !== myCity) continue;
    if (!ra.tableId || typeof ra.seatIdx !== "number") continue;
    const key = `${ra.tableId}:${ra.seatIdx}`;
    if (ra.stage === "seated_queued" || ra.stage === "being_served" || ra.stage === "eating" || ra.stage === "casual_sit") {
      if (!activeGuestSeats.has(key)) {
        activeGuestSeats.set(key, {
          uid,
          name: p.name || "Jogador",
          orderId: ra.orderId || null,
          stage: ra.stage,
          foodEmoji: ra.foodEmoji || null,
          foodName: ra.foodName || "",
          plate: ra.stage === "eating" ? (ra.plate || ra.foodEmoji || "🍲") : null
        });
      }
    } else if (ra.stage === "dirty_left" && ra.dirty) {
      const ref = findTableAndSeat(ra.tableId, ra.seatIdx);
      const sourceKey = `${uid}:${ra.orderId || ra.dirtyAt || key}`;
      if (ref && !activeGuestSeats.has(key) && !ref.seat.dirty && !hostCleanedDirtyKeys.has(sourceKey)) {
        ref.seat.dirty = true;
        ref.seat.dirtyEmoji = ra.dirtyEmoji || ra.foodEmoji || "🍲";
        ref.seat.dirtyAt = nowMs;
        ref.seat._dirtySourceKey = sourceKey;
        if (!RESTA_CLEANUP_EXISTS(ref.table.id, ref.seatIdx)) {
          RESTAURANT_WAITER.pendingCleanups.push({ table: ref.table, seat: ref.seat, seatIdx: ref.seatIdx });
        }
      }
    }
  }

  if (snap && Array.isArray(snap.seats)) {
    for (const sSnap of snap.seats) {
      if (!sSnap || !sSnap.dirty) continue;
      const key = `${sSnap.tableId}:${sSnap.seatIdx}`;
      if (activeGuestSeats.has(key)) continue;
      const ref = findTableAndSeat(sSnap.tableId, sSnap.seatIdx);
      const sourceKey = `srv:${key}:${sSnap.dirtyAt || 0}`;
      if (ref && !ref.seat.dirty && !hostCleanedDirtyKeys.has(sourceKey) && (sSnap.dirtyAt || 0) > (cleanedSeatsAt.get(key) || 0)) {
        ref.seat.dirty = true;
        ref.seat.dirtyEmoji = sSnap.dirtyEmoji || "🍽️";
        ref.seat.dirtyAt = Number(sSnap.dirtyAt) || nowMs;
        ref.seat._dirtySourceKey = sourceKey;
        if (!RESTA_CLEANUP_EXISTS(ref.table.id, ref.seatIdx)) {
          RESTAURANT_WAITER.pendingCleanups.push({ table: ref.table, seat: ref.seat, seatIdx: ref.seatIdx });
        }
      }
    }
  }

  // Apply unified occupancy & enqueue any unserved dining orders into Host Waiter FIFO queue
  for (const tbl of RESTAURANT_TABLES) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const seat = tbl.seats[idx];
      const key = `${tbl.id}:${idx}`;
      const occ = activeGuestSeats.get(key);
      if (occ) {
        seat.occupied = true;
        seat.occupant = occ.uid;
        seat.occupantName = occ.name;
        seat.orderId = occ.orderId || seat.orderId;
        seat.orderFoodEmoji = occ.foodEmoji || seat.orderFoodEmoji;
        if (occ.plate && !seat.plate) seat.plate = occ.plate;
        if (seat.dirty) {
          seat.dirty = false;
          seat.dirtyEmoji = null;
        }
        if (occ.orderId && (occ.stage === "seated_queued" || occ.stage === "seated_waiting") && !hostEnqueuedOrderIds.has(occ.orderId)) {
          hostEnqueuedOrderIds.add(occ.orderId);
          if (hostEnqueuedOrderIds.size > 240) hostEnqueuedOrderIds.delete(hostEnqueuedOrderIds.values().next().value);
          hostOrderQueue.push({
            id: occ.orderId,
            uid: occ.uid,
            playerName: occ.name,
            tableId: tbl.id,
            seatIdx: idx,
            foodEmoji: occ.foodEmoji || "🍲",
            foodName: occ.foodName || "",
            stage: "seated_waiting"
          });
        }
      } else if (seat.occupied) {
        seat.occupied = false;
        seat.occupant = null;
        seat.occupantName = null;
        seat.orderId = null;
        seat.orderFoodEmoji = null;
        seat.plate = null;
      }
    }
  }

  // Prune stale queued orders if player stood up
  for (let i = hostOrderQueue.length - 1; i >= 0; i--) {
    const q = hostOrderQueue[i];
    const ref = findTableAndSeat(q.tableId, q.seatIdx);
    if (!ref || !ref.seat.occupied || ref.seat.occupant !== q.uid) {
      hostOrderQueue.splice(i, 1);
    }
  }

  // Aroma particles on eating plates inside restaurant
  if (S.room === "restaurant") {
    for (const tbl of RESTAURANT_TABLES) {
      for (let idx = 0; idx < tbl.seats.length; idx++) {
        const seat = tbl.seats[idx];
        if (!seat.occupied || !seat.plate || seat.occupant === S.uid) continue;
        const sKey = `${tbl.id}:${idx}`;
        const lastFx = lastRemoteEatFxAt.get(sKey) || 0;
        if (nowMs - lastFx > 720) {
          lastRemoteEatFxAt.set(sKey, nowMs);
          const px = (tbl.x + seat.plateOffsetX) * TILE;
          const py = (tbl.y + seat.plateOffsetY) * TILE;
          spawnRoomParticle("restaurant", {
            x: px + (Math.random() - 0.5) * 10,
            y: py - 5,
            emoji: Math.random() < 0.45 ? "✨" : seat.plate,
            vy: -18,
            ttl: 850
          });
        }
      }
    }
  }

  // 3. Step smooth 60fps Waiter AI on the Host!
  stepLocalWaiterAI(dt, me, nowMs, { hostMode: true });
}

function RESTA_CLEANUP_EXISTS(tableId, seatIdx) {
  if (RESTAURANT_WAITER.activeCleanup?.table?.id === tableId && RESTAURANT_WAITER.activeCleanup?.seatIdx === seatIdx) return true;
  return RESTAURANT_WAITER.pendingCleanups.some((c) => c.table?.id === tableId && c.seatIdx === seatIdx);
}

export function updateRestaurant(dt, me) {
  const nowMs = Date.now();

  // Prune expired local particles
  for (let i = localParticles.length - 1; i >= 0; i--) {
    if (nowMs - localParticles[i].bornAt >= localParticles[i].ttl) {
      localParticles.splice(i, 1);
    }
  }

  // Signed-in Multiplayer Mode:
  if (S.uid) {
    const snap = getLatestRestaurantSnapshot();

    // 1. Current Host drives Waiter Carlos & Restaurant Tables smoothly at 60fps for everyone
    if (isLocalHost()) {
      syncMissingSinceMs = 0;
      updateHostRestaurantSimulation(dt, me, snap, nowMs);
      return;
    }

    // 2. Non-Host clients follow the Current Host directly whenever Host summary is fresh
    const hostSummary = getLatestHostRestaurantSummary();
    if (hostSummary && hostSummary.waiter) {
      syncMissingSinceMs = 0;
      syncRestaurantFromHostSummary(dt, me, hostSummary, snap, nowMs);
      return;
    }

    // 3. Fallback to server snapshot until Host summary arrives
    if (snap) {
      syncMissingSinceMs = 0;
      syncRestaurantFromServerSnapshot(dt, me, snap, nowMs);
      return;
    }

    if (!syncMissingSinceMs) syncMissingSinceMs = nowMs;
    if (nowMs - lastForcedSyncAt > 1200) {
      lastForcedSyncAt = nowMs;
      forceRestaurantSyncNow().catch(() => {});
    }
    if (isPlayerDiningLocked() && nowMs - syncMissingSinceMs > 16_000) {
      const ref = S.restaurantOrder
        ? findTableAndSeat(S.restaurantOrder.tableId, S.restaurantOrder.seatIdx)
        : null;
      clearPlayerSeatState(me);
      S.restaurantOrder = null;
      sitPendingOrderId = null;
      syncMissingSinceMs = 0;
      if (ref && S.room === "restaurant") {
        me.x = ref.seat.exitX;
        me.y = ref.seat.exitY;
        me.dir = "down";
      }
      if (typeof document !== "undefined") {
        toast(t("rest.connError"), "bad");
      }
    }
    return;
  }

  // Local / Offline Fallback Mode (for guest play and synchronous unit tests)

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
        ref.seat.orderFoodEmoji = null;
        ref.seat.plate = null;
        ref.seat.dirty = true;
        ref.seat.dirtyEmoji = order.foodEmoji || "🍲";
        ref.seat.dirtyAt = nowMs;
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

  // 2. Hand off to unified 60fps Waiter AI (offline / local mode)
  stepLocalWaiterAI(dt, me, nowMs, { hostMode: false });
}

function stepLocalWaiterAI(dt, me, nowMs, { hostMode = false } = {}) {
  const order = S.restaurantOrder;
  const wState = RESTAURANT_WAITER.state;
  const waiterIsIdle = wState === "idle" || wState.startsWith("idle_");

  // 1. Interrupt idle routine if a seated meal order needs service
  if (hostMode) {
    if (waiterIsIdle && hostOrderQueue.length > 0) {
      const nextOrder = hostOrderQueue.shift();
      nextOrder.stage = "being_served";
      const front = getRestaurantBuildingFront();
      if (RESTAURANT_WAITER.location !== "restaurant") {
        RESTAURANT_WAITER.subPhase = "returning_inside";
        const backPath = buildWorldPathWaypoints(RESTAURANT_WAITER.x, RESTAURANT_WAITER.y, front.x, front.y, "up");
        RESTAURANT_WAITER.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 }
        ];
      } else {
        RESTAURANT_WAITER.subPhase = "walk";
        RESTAURANT_WAITER.waypoints = [];
      }
      RESTAURANT_WAITER.state = "to_customer_order";
      RESTAURANT_WAITER.taskTimer = 0;
      RESTAURANT_WAITER.orderKey = nextOrder.id;
      RESTAURANT_WAITER.activeOrderId = nextOrder.id;
      RESTAURANT_WAITER.activeOrder = nextOrder;
      RESTAURANT_WAITER.targetTableId = nextOrder.tableId;
      RESTAURANT_WAITER.targetSeatIdx = nextOrder.seatIdx;
      RESTAURANT_WAITER.activeCleanup = null;
      RESTAURANT_WAITER.outdoorTarget = null;
      RESTAURANT_WAITER.waiterTray = null;
      RESTAURANT_WAITER.waiterTool = "notes";
      RESTAURANT_WAITER.action = null;
    }
  } else if (order && order.stage === "seated_waiting" && RESTAURANT_WAITER.orderKey !== order.id) {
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
    RESTAURANT_WAITER.activeOrderId = order.id;
    RESTAURANT_WAITER.activeOrder = order;
    RESTAURANT_WAITER.targetTableId = order.tableId;
    RESTAURANT_WAITER.targetSeatIdx = order.seatIdx;
    RESTAURANT_WAITER.activeCleanup = null;
    RESTAURANT_WAITER.waiterTray = null;
    RESTAURANT_WAITER.waiterTool = "notes";
    RESTAURANT_WAITER.action = null;
  }

  // 2. Waiter Active Service States
  const curState = RESTAURANT_WAITER.state;

  if (curState === "to_customer_order") {
    const active = RESTAURANT_WAITER.activeOrder;
    const ref = active ? findTableAndSeat(active.tableId, active.seatIdx) : null;
    const validOffline = !hostMode && active?.stage === "seated_waiting";
    const validHost = hostMode && ref && ref.seat.occupied && (!active.uid || ref.seat.occupant === active.uid);
    if (!ref || (!validOffline && !validHost)) {
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.activeOrder = null;
      RESTAURANT_WAITER.activeOrderId = null;
      RESTAURANT_WAITER.targetTableId = null;
      RESTAURANT_WAITER.targetSeatIdx = null;
      RESTAURANT_WAITER.waiterTool = null;
      return;
    }

    if (RESTAURANT_WAITER.subPhase === "returning_inside") {
      const returned = followWaypoints(dt, 4.8);
      if (returned) {
        RESTAURANT_WAITER.location = "restaurant";
        RESTAURANT_WAITER.subPhase = "walk";
        RESTAURANT_WAITER.waypoints = [];
      }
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

  if (curState === "going_to_kitchen") {
    const arrived = moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 4.4, dt);
    if (arrived) {
      RESTAURANT_WAITER.dir = "up";
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.state = "preparing_in_kitchen";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.taskTimer = 5.0; // Exact 5 seconds kitchen preparation
      RESTAURANT_WAITER.taskDuration = 5.0;
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.waiterTray = null;
      setWaiterBubble("rest.waiterKitchen", 4500);
      if (RESTAURANT_WAITER.activeOrder) {
        RESTAURANT_WAITER.activeOrder.kitchenRemaining = 5.0;
      }
    }
    return;
  }

  if (curState === "preparing_in_kitchen") {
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
      RESTAURANT_WAITER.subPhase = "walk";
    }
    return;
  }

  if (curState === "serving_food") {
    const active = RESTAURANT_WAITER.activeOrder;
    const ref = active ? findTableAndSeat(active.tableId, active.seatIdx) : null;
    const stillAtSeat = !hostMode || (ref && ref.seat.occupied && (!active.uid || ref.seat.occupant === active.uid));
    if (!ref || !stillAtSeat) {
      RESTAURANT_WAITER.waiterTray = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.activeOrder = null;
      RESTAURANT_WAITER.activeOrderId = null;
      RESTAURANT_WAITER.targetTableId = null;
      RESTAURANT_WAITER.targetSeatIdx = null;
      return;
    }
    const spot = seatServiceSpot(ref.table, ref.seat);
    const arrived = moveWaiterToward(spot.x, spot.y, 4.4, dt);
    if (arrived) {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = vectorToDir8(ref.table.x - RESTAURANT_WAITER.x, ref.table.y - RESTAURANT_WAITER.y, "up");
      ref.seat.plate = active.foodEmoji || "🍲";
      ref.seat.orderFoodEmoji = null;
      ref.seat.dirty = false;
      RESTAURANT_WAITER.waiterTray = null;
      setWaiterBubble("rest.waiterServeBubble", 3500);
      playHarvest();
      active.stage = "eating";
      active.eatTimer = 5.0; // Exact 5 seconds eating animation
      active.eatDuration = 5.0;
      active.lastEatFxAt = nowMs;

      if (hostMode && active.id) {
        hostServedOrderIds.add(active.id);
        if (hostServedOrderIds.size > 240) hostServedOrderIds.delete(hostServedOrderIds.values().next().value);
      }

      if (!hostMode || (S.uid && active.uid === S.uid)) {
        if (S.restaurantOrder && (!active.id || S.restaurantOrder.id === active.id)) {
          S.restaurantOrder.stage = "eating";
          S.restaurantOrder.eatTimer = 5.0;
          S.restaurantOrder.eatDuration = 5.0;
          S.restaurantOrder.lastEatFxAt = nowMs;
        }
        if (typeof document !== "undefined") {
          toast(t("rest.enjoyMealToast"), "good", 3200);
        }
        triggerPlayerAction(me, "eat", {
          durationMs: 5000,
          dir: ref.seat.dir,
          emoji: active.foodEmoji || "🍲"
        }, nowMs);
      }

      RESTAURANT_WAITER.activeOrder = null;
      RESTAURANT_WAITER.activeOrderId = null;
      RESTAURANT_WAITER.targetTableId = null;
      RESTAURANT_WAITER.targetSeatIdx = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.idleCooldown = 2.0;
    }
    return;
  }

  // 3. Table Cleanup Routine (after player finishes & leaves chair)
  if (RESTAURANT_WAITER.state === "idle" && RESTAURANT_WAITER.pendingCleanups.length > 0) {
    if (RESTAURANT_WAITER.location !== "restaurant") {
      RESTAURANT_WAITER.location = "restaurant";
      RESTAURANT_WAITER.x = RESTAURANT_SPAWN.x;
      RESTAURANT_WAITER.y = RESTAURANT_SPAWN.y;
    }
    const nextCleanup = RESTAURANT_WAITER.pendingCleanups.shift();
    RESTAURANT_WAITER.activeCleanup = nextCleanup;
    RESTAURANT_WAITER.targetTableId = nextCleanup?.table?.id || null;
    RESTAURANT_WAITER.targetSeatIdx = typeof nextCleanup?.seatIdx === "number" ? nextCleanup.seatIdx : null;
    RESTAURANT_WAITER.state = "cleaning_table";
    RESTAURANT_WAITER.subPhase = "walk";
    RESTAURANT_WAITER.waypoints = [];
    RESTAURANT_WAITER.action = null;
    RESTAURANT_WAITER.waiterTray = null;
    RESTAURANT_WAITER.waiterTool = "cleaning";
  }

  if (RESTAURANT_WAITER.state === "cleaning_table") {
    const clean = RESTAURANT_WAITER.activeCleanup;
    if (!clean || !clean.seat.dirty) {
      RESTAURANT_WAITER.activeCleanup = null;
      RESTAURANT_WAITER.targetTableId = null;
      RESTAURANT_WAITER.targetSeatIdx = null;
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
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
        if (clean.seat._dirtySourceKey) {
          hostCleanedDirtyKeys.add(clean.seat._dirtySourceKey);
          cleanedDirtySourceKeys.add(clean.seat._dirtySourceKey);
          clean.seat._dirtySourceKey = null;
        }
        cleanedSeatsAt.set(`${clean.table.id}:${clean.seatIdx}`, nowMs);
        clean.seat.dirty = false;
        clean.seat.dirtyEmoji = null;
        clean.seat.dirtyAt = 0;
        clean.seat.plate = null;
        RESTAURANT_WAITER.waiterTool = null;
        RESTAURANT_WAITER.waiterTray = "🍽️";
        RESTAURANT_WAITER.activeCleanup = null;
        RESTAURANT_WAITER.targetTableId = null;
        RESTAURANT_WAITER.targetSeatIdx = null;
        RESTAURANT_WAITER.state = "returning_dishes";
        RESTAURANT_WAITER.subPhase = "walk";
      }
    }
    return;
  }

  if (RESTAURANT_WAITER.state === "returning_dishes") {
    const arrived = moveWaiterToward(RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 3.6, dt);
    if (arrived) {
      RESTAURANT_WAITER.moving = false;
      RESTAURANT_WAITER.dir = "up";
      RESTAURANT_WAITER.waiterTray = null;
      setWaiterBubble("rest.tableCleaned", 2600);
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.idleCooldown = 2.0;
    }
    return;
  }

  // 4. Autonomous Idle Routines (Counter, Manager Chat, Notes, Call Clients Outside, Fetch River Water)
  if (RESTAURANT_WAITER.state === "idle") {
    RESTAURANT_WAITER.moving = false;
    RESTAURANT_WAITER.idleCooldown -= dt;
    if (RESTAURANT_WAITER.idleCooldown <= 0) {
      startNextIdleRoutine();
    }
    return;
  }

  if (RESTAURANT_WAITER.state === "idle_counter") {
    if (followWaypoints(dt, 2.6)) {
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.idleCooldown = 2.2;
    }
    return;
  }

  if (RESTAURANT_WAITER.state === "idle_manager") {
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
        RESTAURANT_WAITER.subPhase = null;
        RESTAURANT_WAITER.idleCooldown = 2.0;
      }
    }
    return;
  }

  if (RESTAURANT_WAITER.state === "idle_notes") {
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
        RESTAURANT_WAITER.subPhase = null;
        RESTAURANT_WAITER.idleCooldown = 2.0;
      }
    }
    return;
  }

  if (RESTAURANT_WAITER.state === "idle_outside_clients") {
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
      RESTAURANT_WAITER.outdoorTarget = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
      RESTAURANT_WAITER.idleCooldown = 2.0;
    }
    return;
  }

  if (RESTAURANT_WAITER.state === "idle_outside_water") {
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
      RESTAURANT_WAITER.outdoorTarget = null;
      RESTAURANT_WAITER.waiterTool = null;
      RESTAURANT_WAITER.state = "idle";
      RESTAURANT_WAITER.subPhase = null;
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
    phase: RESTAURANT_WAITER.phase,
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

  // Kitchen Service Pass Window on back wall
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

  // Double Swinging Kitchen Door on back wall (right of counter, x = 17.0)
  const kdX = RESTAURANT_KITCHEN_DOOR.x * TILE_SIZE;
  const kdY = 0.72 * TILE_SIZE;
  const kdW = 46;
  const kdH = 44;
  // Warm glow spilled onto dining floor below door
  ctx.fillStyle = "rgba(255, 196, 94, 0.22)";
  ctx.beginPath();
  ctx.ellipse(kdX, 2.35 * TILE_SIZE, 24, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  // Door casing
  ctx.fillStyle = "#3b2010";
  ctx.fillRect(kdX - kdW / 2 - 3, kdY - 3, kdW + 6, kdH + 4);
  // Warm amber kitchen glow visible through doorway crack & portholes
  ctx.fillStyle = "#c97428";
  ctx.fillRect(kdX - kdW / 2, kdY, kdW, kdH);
  // Left & Right swinging double doors
  const doorLeafW = kdW / 2 - 1.5;
  for (const side of [-1, 1]) {
    const lx = side < 0 ? kdX - kdW / 2 + 1 : kdX + 1.5;
    ctx.fillStyle = "#7a4422";
    ctx.fillRect(lx, kdY + 1, doorLeafW, kdH - 2);
    ctx.strokeStyle = "#472510";
    ctx.lineWidth = 1.2;
    ctx.strokeRect(lx, kdY + 1, doorLeafW, kdH - 2);
    // Brass circular porthole window
    const px = lx + doorLeafW / 2;
    const py = kdY + 13;
    ctx.fillStyle = "#ffe082";
    ctx.beginPath();
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // Kickplate bar
    ctx.fillStyle = "#b0bec5";
    ctx.fillRect(lx + 2, kdY + kdH - 10, doorLeafW - 4, 6);
  }
  drawBadge(
    ctx,
    `🚪 ${t("rest.kitchenDoorBadge")}`,
    kdX,
    2.58 * TILE_SIZE,
    "rgba(18,12,10,0.92)",
    "#ffe082",
    "#f5c518"
  );

  // Warm Wall Sconce Lights
  drawWallSconce(ctx, 3.7 * TILE_SIZE, 1.1 * TILE_SIZE, time);
  drawWallSconce(ctx, 15.7 * TILE_SIZE, 1.1 * TILE_SIZE, time);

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

        // Plates, Order Coasters & Dirty Dishes placed cleanly on left/right sides of tabletop
        for (const seat of tbl.seats) {
          const px = (tbl.x + seat.plateOffsetX) * TILE_SIZE;
          const py = (tbl.y + seat.plateOffsetY) * TILE_SIZE;
          if (seat.plate) {
            ctx.fillStyle = "rgba(0,0,0,0.22)";
            ctx.beginPath();
            ctx.arc(px + 0.5, py + 2.2, 8.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#fafafa";
            ctx.beginPath();
            ctx.arc(px, py + 1, 8.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#cfd8dc";
            ctx.lineWidth = 1.2;
            ctx.stroke();
            ctx.strokeStyle = "rgba(245,197,24,0.45)";
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.arc(px, py + 1, 6.4, 0, Math.PI * 2);
            ctx.stroke();
            drawEmoji(ctx, seat.plate, px, py + 0.5, 12.5);
          } else if (seat.dirty) {
            // Dirty plate with visible leftover smudges, fork, food remnants & crumpled napkin
            ctx.fillStyle = "rgba(0,0,0,0.22)";
            ctx.beginPath();
            ctx.arc(px + 0.5, py + 2.2, 8.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#e6dcd5";
            ctx.beginPath();
            ctx.arc(px, py + 1, 8.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = "#8d6e63";
            ctx.lineWidth = 1.2;
            ctx.stroke();
            // Sauce smudges & leftover crumbs
            ctx.fillStyle = "rgba(155, 86, 40, 0.55)";
            ctx.beginPath();
            ctx.ellipse(px - 1, py + 1.2, 4.2, 2.5, -0.35, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#6d4c41";
            ctx.fillRect(px - 3.2, py - 1.2, 2.4, 1.6);
            ctx.fillRect(px + 1.2, py + 2.2, 2.2, 1.6);
            // Tiny resting cutlery line across plate
            ctx.strokeStyle = "#b0bec5";
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(px - 4.5, py + 4.5);
            ctx.lineTo(px + 4.2, py - 2.6);
            ctx.stroke();
            if (seat.dirtyEmoji) {
              ctx.save();
              ctx.globalAlpha = 0.42;
              drawEmoji(ctx, seat.dirtyEmoji, px - 1.5, py + 0.5, 7.5);
              ctx.restore();
            }
            drawEmoji(ctx, "🧻", px + 6.5, py + 4, 10);
          } else if (seat.occupied && (seat.orderId || seat.orderFoodEmoji)) {
            // Seated & waiting for waiter: order ticket coaster + mini glass
            ctx.fillStyle = "#fff8dc";
            ctx.fillRect(px - 5, py - 2.5, 10, 7);
            ctx.strokeStyle = "#d4af37";
            ctx.lineWidth = 0.9;
            ctx.strokeRect(px - 5, py - 2.5, 10, 7);
            drawEmoji(ctx, "🧾", px, py + 1, 8.5);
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

  // Remote players (rendered realistically seated & eating when occupying a table chair!)
  const snap = S.uid ? getLatestRestaurantSnapshot() : null;
  const myCity = S.currentCity || "kwanza_central";
  const remoteOrdersByUid = new Map();
  if (snap && Array.isArray(snap.orders)) {
    for (const ro of snap.orders) {
      if (ro.uid && ro.uid !== S.uid) remoteOrdersByUid.set(ro.uid, ro);
    }
  }
  for (const [pUid, p] of Object.entries(S.players || {})) {
    if (!pUid || pUid === S.uid || !p?.restAction) continue;
    const ra = p.restAction;
    if (ra.cityId && ra.cityId !== myCity) continue;
    if (nowMs - (ra.updatedAt || 0) > 65_000) continue;
    if (ra.stage === "dirty_left" || ra.stage === "casual_sit") continue;
    if (!remoteOrdersByUid.has(pUid)) {
      remoteOrdersByUid.set(pUid, {
        uid: pUid,
        stage: ra.stage,
        foodEmoji: ra.foodEmoji || "🍲",
        foodName: ra.foodName || "",
        tableId: ra.tableId || null,
        seatIdx: ra.seatIdx ?? null,
        queuePos: 1,
        eatDuration: ra.eatDuration || 5.0,
        eatTimer: Math.max(0, (ra.eatDuration || 5.0) - Math.max(0, (nowMs - (ra.updatedAt || nowMs)) / 1000))
      });
    }
  }

  const seatedChairByUid = new Map();
  for (const tbl of RESTAURANT_TABLES) {
    for (const seat of tbl.seats) {
      if (seat.occupied && seat.occupant && seat.occupant !== S.uid) {
        seatedChairByUid.set(seat.occupant, seat);
      }
    }
  }

  const look = sanitizeLook(S.profile?.look);
  for (const o of g.others) {
    if ((o.p.room || "world") !== "restaurant") continue;
    const seatedChair = seatedChairByUid.get(o.id);
    const rOrder = remoteOrdersByUid.get(o.id);
    const rx = seatedChair ? seatedChair.x : o.p.dx;
    const ry = seatedChair ? seatedChair.y : o.p.dy;
    const rDir = seatedChair ? seatedChair.dir : (o.p.d || "down");
    let rAct = getActivePlayerAction(o.p, nowMs);
    if (!rAct && (rOrder?.stage === "eating" || (seatedChair && seatedChair.plate))) {
      const durMs = Math.round((rOrder?.eatDuration || 5.0) * 1000);
      const elapsedMs = Math.max(0, Math.round(((rOrder?.eatDuration || 5.0) - (rOrder?.eatTimer || 2.5)) * 1000));
      rAct = { kind: "eat", startedAt: nowMs - elapsedMs, durationMs: durMs, dir: rDir, emoji: seatedChair?.plate || rOrder?.foodEmoji || "🍲" };
    }
    entities.push({
      y: (ry + (seatedChair ? 0.08 : 0)) * TILE_SIZE,
      draw: () => drawCharacter(ctx, rx * TILE_SIZE, ry * TILE_SIZE, o.p.look, {
        dir: rDir,
        phase: o.p.phase,
        moving: seatedChair ? false : !!o.p.m,
        action: rAct,
        equipped: o.p.eq,
        sitting: Boolean(seatedChair)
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

  // Remote nametags & queued/buying/prep/eating status badges
  for (const o of g.others) {
    if ((o.p.room || "world") !== "restaurant") continue;
    const seatedChair = seatedChairByUid.get(o.id);
    const rx = seatedChair ? seatedChair.x : o.p.dx;
    const ry = seatedChair ? seatedChair.y : o.p.dy;
    const rOrder = remoteOrdersByUid.get(o.id);
    const foodIco = seatedChair?.plate || rOrder?.foodEmoji || seatedChair?.orderFoodEmoji || "🍲";
    let tag = o.p.name || "?";
    if (rOrder?.stage === "choose_seat" || rOrder?.stage === "walking_to_seat") {
      tag = `${tag} · 🧾 ${foodIco}`;
    } else if (rOrder?.stage === "seated_queued") {
      tag = `${tag} · ⏳#${rOrder.queuePos || 1} ${foodIco}`;
    } else if (rOrder?.stage === "being_served") {
      tag = `${tag} · 👨‍🍳 ${foodIco}`;
    } else if (rOrder?.stage === "eating" || seatedChair?.plate) {
      tag = `${tag} · 😋 ${foodIco}`;
    } else if (seatedChair?.orderFoodEmoji) {
      tag = `${tag} · ⏳ ${seatedChair.orderFoodEmoji}`;
    }
    drawBadge(ctx, tag, rx * TILE_SIZE, ry * TILE_SIZE - 54, "rgba(14,23,18,0.78)", "#ffffff", null);
  }

  // Dining Status / Real-Time Queue & 5s Progress Bars over local player
  const order = S.restaurantOrder;
  if (order) {
    if (order.stage === "seated_queued") {
      drawDiningProgressBar(
        ctx,
        g.me.x * TILE_SIZE,
        g.me.y * TILE_SIZE - 56,
        0.15,
        `⏳ ${t("rest.queuedProgress", { pos: order.queuePos || 1 })}`,
        "#f39c12"
      );
    } else if (order.stage === "being_served" || order.stage === "seated_waiting") {
      const wState = RESTAURANT_WAITER.state;
      if (wState === "preparing_in_kitchen") {
        const rem = Math.max(0, Math.min(5.0, RESTAURANT_WAITER.taskTimer || order.kitchenRemaining || 0));
        const ratio = 1 - rem / 5.0;
        drawDiningProgressBar(
          ctx,
          g.me.x * TILE_SIZE,
          g.me.y * TILE_SIZE - 56,
          ratio,
          `${order.foodEmoji} ${t("rest.waiterKitchen")}`,
          "#f5c518"
        );
      } else {
        const stepLabel = wState === "serving_food"
          ? `${order.foodEmoji} ${t("rest.waiterBringingFood")}`
          : (wState === "going_to_kitchen" ? `🚶 ${t("rest.waiterToKitchen")}` : `📝 ${t("rest.waiterTakingOrder")}`);
        const stepRatio = wState === "serving_food" ? 0.92 : (wState === "going_to_kitchen" ? 0.35 : 0.15);
        drawDiningProgressBar(
          ctx,
          g.me.x * TILE_SIZE,
          g.me.y * TILE_SIZE - 56,
          stepRatio,
          stepLabel,
          "#f5c518"
        );
      }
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
