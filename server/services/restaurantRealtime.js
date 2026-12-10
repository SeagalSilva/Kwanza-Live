// Server-authoritative real-time Restaurant Waiter & Dining simulation.
// Single Waiter Carlos serves seated customers strictly one-by-one in FIFO order
// across all players in the same city, broadcasting live state via SSE.
import { dbState } from "../db.js";
import { buildWorldMapData } from "../../js/world/map.js";
import {
  RESTAURANT_SPAWN,
  RESTAURANT_KITCHEN_SPOT,
  cloneRestaurantTables,
  seatServiceSpot,
  dir8FromVector,
  getRestaurantBuildingFront,
  buildWorldPathWaypoints,
  findWaterBankTarget,
  findMainRoadClientsSpot
} from "../../js/world/restaurantLayout.js";

const DEFAULT_CITY = "kwanza_central";
const ORDER_PREP_SECONDS = 5.0;
const EAT_DURATION_SECONDS = 5.0;
const STALE_ABANDONED_ORDER_MS = 180_000;
const COMPLETED_ORDER_RETENTION_MS = 60_000;
const STALE_CASUAL_SEAT_MS = 300_000;

const cities = new Map(); // cityId -> CityRestaurantState
const subscribers = new Map(); // cityId -> Set<{ send: fn }>
let orderSeq = 0;

export function normalizeCityId(cityId) {
  const s = String(cityId || "").trim();
  return s || DEFAULT_CITY;
}

function computeMapConfigSignature(cityId, mapConfig, customLands) {
  const m = mapConfig && typeof mapConfig === "object" ? mapConfig : null;
  if (!m && (!Array.isArray(customLands) || customLands.length === 0)) return `${cityId}:default`;
  return JSON.stringify({
    cityId,
    width: m?.width || 48,
    height: m?.height || 40,
    publicFarm: m?.publicFarm || null,
    buildings: m?.buildings || null,
    lands: m?.lands || null,
    customLands: Array.isArray(customLands) ? customLands : []
  });
}

function getCityWorldMap(city) {
  const gov = dbState?.govState;
  const primaryCityId = gov?.cities?.[0]?.id || DEFAULT_CITY;
  const hasCityMap = Boolean(gov?.cityMaps && gov.cityMaps[city.cityId]);
  const mapConfig = hasCityMap
    ? gov.cityMaps[city.cityId]
    : (city.cityId === primaryCityId ? (gov?.mapConfig || null) : null);
  const customLands = hasCityMap
    ? (Array.isArray(mapConfig?.customLands) ? mapConfig.customLands : [])
    : (city.cityId === primaryCityId
        ? (Array.isArray(mapConfig?.customLands) ? mapConfig.customLands : (Array.isArray(gov?.customLands) ? gov.customLands : []))
        : []);

  const sig = computeMapConfigSignature(city.cityId, mapConfig, customLands);
  if (city.worldMap && city.worldMapSig === sig) {
    return { worldMap: city.worldMap, mapChanged: false };
  }
  city.worldMap = buildWorldMapData(mapConfig, customLands);
  city.worldMapSig = sig;
  return { worldMap: city.worldMap, mapChanged: true };
}

function computeRouteBudgetSec(startX, startY, waypoints, speed = 3.2) {
  let dist = 0;
  let cx = startX;
  let cy = startY;
  for (const wp of waypoints || []) {
    if (wp.location === "restaurant") break;
    if (wp.location === "world") {
      cx = wp.x;
      cy = wp.y;
      continue;
    }
    dist += Math.hypot(wp.x - cx, wp.y - cy);
    cx = wp.x;
    cy = wp.y;
  }
  return Math.max(120, (dist / Math.max(1, speed)) * 2.5 + 30);
}

function createInitialWaiter() {
  return {
    location: "restaurant", // "restaurant" | "world"
    x: 7.0,
    y: 5.2,
    vx: 0,
    vy: 0,
    dir: "right",
    moving: false,
    phase: 0,
    state: "idle",
    subPhase: null,
    taskTimer: 0,
    taskDuration: 0,
    routeElapsedSec: 0,
    maxRouteSec: 120,
    stalledSec: 0,
    idleCycleIdx: -1,
    idleCooldown: 1.5,
    waypoints: [],
    outdoorTarget: null,
    waterBankFace: "down",
    waiterTray: null,
    waiterTool: null,
    action: null, // { kind, durationMs, remainingMs }
    bubbleKey: null,
    bubbleExpiresAt: 0,
    activeOrderId: null,
    activeCleanup: null, // { tableId, seatIdx }
    pendingCleanups: [] // [{ tableId, seatIdx }]
  };
}

function createCityState(cityId, nowMs = Date.now()) {
  return {
    cityId,
    version: 1,
    lastTickAt: nowMs,
    worldMap: null,
    worldMapSig: null,
    tables: cloneRestaurantTables(),
    waiter: createInitialWaiter(),
    orders: Object.create(null),
    orderQueue: [], // FIFO list of orderIds waiting for Waiter Carlos
    lastEvent: null // optional { seq, kind, uid, orderId, ... }
  };
}

function ensureCity(cityId, nowMs = Date.now()) {
  const key = normalizeCityId(cityId);
  let city = cities.get(key);
  if (!city) {
    city = createCityState(key, nowMs);
    cities.set(key, city);
  }
  return city;
}

export function __resetRestaurantRealtimeForTests() {
  cities.clear();
  subscribers.clear();
  orderSeq = 0;
}

function findTableAndSeat(city, tableId, seatIdx) {
  const tbl = city.tables.find((t) => t.id === tableId);
  if (!tbl) return null;
  const idx = Number(seatIdx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= tbl.seats.length) return null;
  return { table: tbl, seat: tbl.seats[idx], seatIdx: idx };
}

function setWaiterBubble(waiter, key, durationMs = 4200, nowMs = Date.now()) {
  if (!key) {
    waiter.bubbleKey = null;
    waiter.bubbleExpiresAt = 0;
    return;
  }
  waiter.bubbleKey = key;
  waiter.bubbleExpiresAt = nowMs + durationMs;
}

function moveWaiterToward(waiter, tx, ty, speed, dt) {
  const dx = tx - waiter.x;
  const dy = ty - waiter.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 0.14) {
    waiter.x = tx;
    waiter.y = ty;
    waiter.vx = 0;
    waiter.vy = 0;
    waiter.moving = false;
    return true;
  }
  const nx = dx / dist;
  const ny = dy / dist;
  const step = Math.min(dist, speed * dt);
  waiter.x += nx * step;
  waiter.y += ny * step;
  waiter.vx = nx * speed;
  waiter.vy = ny * speed;
  waiter.dir = dir8FromVector(dx, dy, waiter.dir);
  waiter.moving = true;
  waiter.phase += dt * 9.5;
  return false;
}

function followWaypoints(waiter, dt, speed = 3.3) {
  const wps = waiter.waypoints;
  if (!wps || wps.length === 0) {
    waiter.moving = false;
    waiter.vx = 0;
    waiter.vy = 0;
    return true;
  }
  const wp = wps[0];
  if (wp.location && wp.location !== waiter.location) {
    waiter.location = wp.location;
    waiter.x = wp.x;
    waiter.y = wp.y;
    waiter.vx = 0;
    waiter.vy = 0;
    waiter.stalledSec = 0;
    wps.shift();
    return wps.length === 0;
  }
  const prevX = waiter.x;
  const prevY = waiter.y;
  const reached = moveWaiterToward(waiter, wp.x, wp.y, speed, dt);
  if (Math.hypot(waiter.x - prevX, waiter.y - prevY) > 0.002 * dt) {
    waiter.stalledSec = 0;
  } else {
    waiter.stalledSec = (waiter.stalledSec || 0) + dt;
  }
  if (reached) {
    waiter.stalledSec = 0;
    if (wp.dir) waiter.dir = wp.dir;
    wps.shift();
  }
  return wps.length === 0;
}

function startNextIdleRoutine(city, nowMs, worldMap) {
  const w = city.waiter;
  const routines = [
    "idle_counter",
    "idle_manager",
    "idle_notes",
    "idle_outside_clients",
    "idle_outside_water"
  ];
  w.idleCycleIdx = (w.idleCycleIdx + 1) % routines.length;
  const next = routines[w.idleCycleIdx];
  w.state = next;
  w.subPhase = "walk";
  w.taskTimer = 0;
  w.taskDuration = 0;
  w.routeElapsedSec = 0;
  w.stalledSec = 0;
  w.maxRouteSec = 120;
  w.outdoorTarget = null;
  w.action = null;
  w.waiterTray = null;

  const front = getRestaurantBuildingFront(worldMap);

  if (next === "idle_counter") {
    w.waiterTool = "cleaning";
    w.waypoints = [
      { x: 5.5, y: 4.55 },
      { x: 13.8, y: 4.55 },
      { x: 8.2, y: 4.55, dir: "up" }
    ];
    setWaiterBubble(w, "rest.waiterIdleCounter", 4600, nowMs);
  } else if (next === "idle_manager") {
    w.waiterTool = null;
    w.waypoints = [{ x: 10.0, y: 4.45, dir: "up" }];
  } else if (next === "idle_notes") {
    w.waiterTool = "notes";
    w.waypoints = [{ x: 11.4, y: 9.2, dir: "down" }];
  } else if (next === "idle_outside_clients") {
    w.waiterTool = null;
    const spot = findMainRoadClientsSpot(front, worldMap);
    w.outdoorTarget = { x: spot.x, y: spot.y, dir: "down" };
    const roadPath = buildWorldPathWaypoints(front.x, front.y, spot.x, spot.y, "down", worldMap);
    w.waypoints = [
      { x: RESTAURANT_SPAWN.x, y: 14.6 },
      { location: "world", x: front.x, y: front.y },
      ...roadPath
    ];
    w.maxRouteSec = computeRouteBudgetSec(front.x, front.y, roadPath, 3.2);
  } else if (next === "idle_outside_water") {
    w.waiterTool = "water";
    const bank = findWaterBankTarget(worldMap, front);
    w.waterBankFace = bank.faceDir;
    w.outdoorTarget = { x: bank.x, y: bank.y, dir: bank.faceDir };
    const roadPath = buildWorldPathWaypoints(front.x, front.y, bank.x, bank.y, bank.faceDir, worldMap);
    w.waypoints = [
      { x: RESTAURANT_SPAWN.x, y: 14.6 },
      { location: "world", x: front.x, y: front.y },
      ...roadPath
    ];
    w.maxRouteSec = computeRouteBudgetSec(front.x, front.y, roadPath, 3.3);
  }
}

function startWaiterServingOrder(city, order, nowMs, worldMap) {
  const w = city.waiter;
  order.stage = "being_served";
  order.servingStartedAt = nowMs;
  w.activeOrderId = order.id;
  w.activeCleanup = null;
  w.action = null;
  w.waiterTray = null;
  w.waiterTool = "notes";
  w.state = "to_customer_order";
  w.taskTimer = 0;
  w.taskDuration = 0;
  w.routeElapsedSec = 0;
  w.stalledSec = 0;
  w.outdoorTarget = null;

  if (w.location !== "restaurant") {
    // Walk back indoors cleanly along the road path without trapping seated diners outdoors for long
    const front = getRestaurantBuildingFront(worldMap);
    const backPath = buildWorldPathWaypoints(w.x, w.y, front.x, front.y, "up", worldMap);
    w.subPhase = "returning_inside";
    w.waypoints = [
      ...backPath,
      { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 }
    ];
    w.maxRouteSec = Math.min(18, computeRouteBudgetSec(w.x, w.y, backPath, 6.5));
    setWaiterBubble(w, "rest.waiterOrderBubble", 2400, nowMs);
  } else {
    w.subPhase = "walk";
    w.waypoints = [];
  }
}

function tryDispatchQueuedOrder(city, nowMs, worldMap = null) {
  const w = city.waiter;
  // Waiter NEVER interrupts an active order or dish return
  const busyWithOrder =
    w.state === "to_customer_order" ||
    w.state === "going_to_kitchen" ||
    w.state === "preparing_in_kitchen" ||
    w.state === "serving_food";
  if (busyWithOrder || w.activeOrderId) return false;

  // Allow idle and idle_* (and even interrupt idle cleaning walk before dishes are picked up)
  const interruptible = w.state === "idle" || w.state.startsWith("idle_") || (w.state === "cleaning_table" && w.subPhase === "walk");
  if (!interruptible) return false;

  while (city.orderQueue.length > 0) {
    const nextId = city.orderQueue.shift();
    const order = city.orders[nextId];
    if (!order || order.stage !== "seated_queued") continue;
    const ref = findTableAndSeat(city, order.tableId, order.seatIdx);
    if (!ref || !ref.seat.occupied || ref.seat.occupant !== order.uid) {
      order.stage = "cancelled";
      continue;
    }
    if (w.state === "cleaning_table" && w.activeCleanup) {
      // Put cleanup back in pending so the customer gets priority
      w.pendingCleanups.unshift(w.activeCleanup);
      w.activeCleanup = null;
    }
    const wm = worldMap || getCityWorldMap(city).worldMap;
    startWaiterServingOrder(city, order, nowMs, wm);
    return true;
  }
  return false;
}

function stepCity(city, dt, nowMs) {
  const w = city.waiter;
  let changed = false;
  const { worldMap, mapChanged } = getCityWorldMap(city);

  if (mapChanged && w.location === "world") {
    const front = getRestaurantBuildingFront(worldMap);
    if (w.state === "to_customer_order" && w.subPhase === "returning_inside") {
      const backPath = buildWorldPathWaypoints(w.x, w.y, front.x, front.y, "up", worldMap);
      w.waypoints = [
        ...backPath,
        { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 }
      ];
      w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, backPath, 5.2);
      w.routeElapsedSec = 0;
      w.stalledSec = 0;
    } else if (w.state === "idle_outside_clients") {
      if (w.subPhase === "return") {
        const backPath = buildWorldPathWaypoints(w.x, w.y, front.x, front.y, "up", worldMap);
        w.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 },
          { x: 10.0, y: 8.5, dir: "down" }
        ];
        w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, backPath, 3.2);
        w.routeElapsedSec = 0;
        w.stalledSec = 0;
      } else if (w.subPhase === "walk") {
        const spot = findMainRoadClientsSpot(front, worldMap);
        w.outdoorTarget = { x: spot.x, y: spot.y, dir: "down" };
        const roadPath = buildWorldPathWaypoints(w.x, w.y, spot.x, spot.y, "down", worldMap);
        w.waypoints = roadPath;
        w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, roadPath, 3.2);
        w.routeElapsedSec = 0;
        w.stalledSec = 0;
      }
    } else if (w.state === "idle_outside_water") {
      if (w.subPhase === "return") {
        const backPath = buildWorldPathWaypoints(w.x, w.y, front.x, front.y, "up", worldMap);
        w.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 },
          { x: RESTAURANT_KITCHEN_SPOT.x, y: RESTAURANT_KITCHEN_SPOT.y, dir: "up" }
        ];
        w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, backPath, 3.3);
        w.routeElapsedSec = 0;
        w.stalledSec = 0;
      } else if (w.subPhase === "walk") {
        const bank = findWaterBankTarget(worldMap, front);
        w.waterBankFace = bank.faceDir;
        w.outdoorTarget = { x: bank.x, y: bank.y, dir: bank.faceDir };
        const roadPath = buildWorldPathWaypoints(w.x, w.y, bank.x, bank.y, bank.faceDir, worldMap);
        w.waypoints = roadPath;
        w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, roadPath, 3.3);
        w.routeElapsedSec = 0;
        w.stalledSec = 0;
      }
    }
    changed = true;
    city.version += 1;
  }

  // Expire waiter bubble
  if (w.bubbleKey && w.bubbleExpiresAt > 0 && nowMs >= w.bubbleExpiresAt) {
    w.bubbleKey = null;
    w.bubbleExpiresAt = 0;
    changed = true;
  }

  // Update active waiter action timer
  if (w.action) {
    w.action.remainingMs = Math.max(0, (w.action.remainingMs ?? w.action.durationMs) - dt * 1000);
    if (w.action.remainingMs <= 0) {
      w.action = null;
    }
  }

  // 1. Advance ALL currently eating orders concurrently
  for (const order of Object.values(city.orders)) {
    if (order.stage !== "eating") continue;
    order.eatTimer = Math.max(0, (order.eatTimer || 0) - dt);
    changed = true;
    if (order.eatTimer <= 0) {
      order.stage = "completed";
      order.completedAt = nowMs;
      const ref = findTableAndSeat(city, order.tableId, order.seatIdx);
      if (ref) {
        ref.seat.occupied = false;
        ref.seat.occupant = null;
        ref.seat.occupantName = null;
        ref.seat.orderId = null;
        ref.seat.orderFoodEmoji = null;
        ref.seat.plate = null;
        ref.seat.dirty = true;
        ref.seat.dirtyEmoji = order.foodEmoji || "🍲";
        ref.seat.dirtyAt = nowMs;
        w.pendingCleanups.push({ tableId: ref.table.id, seatIdx: ref.seatIdx });
      }
      city.version += 1;
    }
  }

  // Prune stale abandoned/completed orders & stale casual seats
  for (const [id, order] of Object.entries(city.orders)) {
    if (order.stage === "choose_seat" && nowMs - order.createdAt > STALE_ABANDONED_ORDER_MS) {
      delete city.orders[id];
    } else if ((order.stage === "completed" || order.stage === "cancelled") &&
               nowMs - (order.completedAt || order.createdAt) > COMPLETED_ORDER_RETENTION_MS) {
      delete city.orders[id];
    }
  }
  for (const tbl of city.tables) {
    for (const seat of tbl.seats) {
      if (seat.occupied && !seat.orderId && seat.seatedAt > 0 && nowMs - seat.seatedAt > STALE_CASUAL_SEAT_MS) {
        seat.occupied = false;
        seat.occupant = null;
        seat.occupantName = null;
        seat.seatedAt = 0;
        changed = true;
      }
    }
  }

  // Integrity & watchdog pass: prevent orphaned queued orders or stuck active deliveries
  if (w.activeOrderId) {
    const active = city.orders[w.activeOrderId];
    const ref = active ? findTableAndSeat(city, active.tableId, active.seatIdx) : null;
    if (!active || active.stage !== "being_served" || !ref || !ref.seat.occupied || ref.seat.occupant !== active.uid) {
      w.activeOrderId = null;
      w.state = "idle";
      w.subPhase = null;
      w.waiterTray = null;
      w.waiterTool = null;
      w.waypoints = [];
      w.moving = false;
      changed = true;
      city.version += 1;
    } else if (active.servingStartedAt > 0 && nowMs - active.servingStartedAt > 35_000) {
      // Safety net: force-deliver meal if delivery somehow took > 35s
      if (w.location !== "restaurant") {
        w.location = "restaurant";
        w.x = RESTAURANT_SPAWN.x;
        w.y = RESTAURANT_SPAWN.y;
      }
      ref.seat.plate = active.foodEmoji;
      ref.seat.orderFoodEmoji = null;
      ref.seat.dirty = false;
      ref.seat.dirtyEmoji = null;
      ref.seat.dirtyAt = 0;
      w.waiterTray = null;
      w.waiterTool = null;
      w.waypoints = [];
      w.moving = false;
      setWaiterBubble(w, "rest.waiterServeBubble", 3500, nowMs);
      active.stage = "eating";
      active.eatTimer = EAT_DURATION_SECONDS;
      active.eatDuration = EAT_DURATION_SECONDS;
      active.startedEatingAt = nowMs;
      w.activeOrderId = null;
      w.state = "idle";
      w.subPhase = null;
      w.idleCooldown = city.orderQueue.length > 0 ? 0.15 : 2.2;
      changed = true;
      city.version += 1;
    }
  }

  // Ensure every seated_queued order still has a valid seat and sits cleanly in orderQueue
  const seenQueue = new Set();
  city.orderQueue = city.orderQueue.filter((id) => {
    if (seenQueue.has(id)) return false;
    seenQueue.add(id);
    const o = city.orders[id];
    return Boolean(o && o.stage === "seated_queued");
  });
  for (const order of Object.values(city.orders)) {
    if (order.stage !== "seated_queued") continue;
    const ref = findTableAndSeat(city, order.tableId, order.seatIdx);
    if (!ref || !ref.seat.occupied || ref.seat.occupant !== order.uid) {
      order.stage = "cancelled";
      order.completedAt = nowMs;
      changed = true;
      continue;
    }
    if (!seenQueue.has(order.id)) {
      city.orderQueue.push(order.id);
      seenQueue.add(order.id);
      changed = true;
    }
  }

  // 2. Dispatch next queued customer whenever Waiter isn't mid-service
  if (tryDispatchQueuedOrder(city, nowMs, worldMap)) {
    changed = true;
    city.version += 1;
  }

  const wState = w.state;

  // 3. Active Order Execution (strictly one order at a time)
  if (wState === "to_customer_order") {
    const active = w.activeOrderId ? city.orders[w.activeOrderId] : null;
    const ref = active ? findTableAndSeat(city, active.tableId, active.seatIdx) : null;
    if (!ref || !active || active.stage !== "being_served" || !ref.seat.occupied || ref.seat.occupant !== active.uid) {
      w.state = "idle";
      w.subPhase = null;
      w.activeOrderId = null;
      w.waiterTool = null;
      w.waypoints = [];
      w.moving = false;
      city.version += 1;
      return true;
    }
    if (w.subPhase === "returning_inside") {
      w.routeElapsedSec = (w.routeElapsedSec || 0) + dt;
      if ((w.routeElapsedSec || 0) > (w.maxRouteSec || 18) || followWaypoints(w, dt, 6.5)) {
        w.location = "restaurant";
        w.x = RESTAURANT_SPAWN.x;
        w.y = 14.6;
        w.waypoints = [];
        w.subPhase = "walk";
      }
      return true;
    }
    const spot = seatServiceSpot(ref.table, ref.seat);
    if (w.subPhase === "walk") {
      const arrived = moveWaiterToward(w, spot.x, spot.y, 4.4, dt);
      if (arrived) {
        w.dir = dir8FromVector(ref.seat.x - w.x, ref.seat.y - w.y, "up");
        w.subPhase = "taking";
        w.taskTimer = 0.9;
        w.taskDuration = 0.9;
        setWaiterBubble(w, "rest.waiterOrderBubble", 2400, nowMs);
        city.version += 1;
      }
      return true;
    }
    w.moving = false;
    w.phase += dt * 3.2;
    w.taskTimer -= dt;
    if (w.taskTimer <= 0) {
      w.state = "going_to_kitchen";
      w.subPhase = "walk";
      w.taskTimer = 0;
      city.version += 1;
    }
    return true;
  }

  if (wState === "going_to_kitchen") {
    const active = w.activeOrderId ? city.orders[w.activeOrderId] : null;
    if (!active || active.stage !== "being_served") {
      w.state = "idle";
      w.activeOrderId = null;
      w.waiterTool = null;
      w.moving = false;
      city.version += 1;
      return true;
    }
    const arrived = moveWaiterToward(w, RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 4.4, dt);
    if (arrived) {
      w.dir = "up";
      w.moving = false;
      w.state = "preparing_in_kitchen";
      w.subPhase = null;
      w.taskTimer = ORDER_PREP_SECONDS;
      w.taskDuration = ORDER_PREP_SECONDS;
      w.waiterTool = null;
      w.waiterTray = null;
      active.kitchenRemaining = ORDER_PREP_SECONDS;
      setWaiterBubble(w, "rest.waiterKitchen", 4500, nowMs);
      city.version += 1;
    }
    return true;
  }

  if (wState === "preparing_in_kitchen") {
    const active = w.activeOrderId ? city.orders[w.activeOrderId] : null;
    if (!active || active.stage !== "being_served") {
      w.state = "idle";
      w.activeOrderId = null;
      w.moving = false;
      city.version += 1;
      return true;
    }
    w.moving = false;
    w.vx = 0;
    w.vy = 0;
    w.dir = "up";
    w.phase += dt * 2.5;
    w.taskTimer = Math.max(0, w.taskTimer - dt);
    active.kitchenRemaining = w.taskTimer;
    if (w.taskTimer <= 0) {
      w.waiterTray = active.foodEmoji || "🍲";
      w.state = "serving_food";
      w.subPhase = "walk";
      city.version += 1;
    }
    return true;
  }

  if (wState === "serving_food") {
    const active = w.activeOrderId ? city.orders[w.activeOrderId] : null;
    const ref = active ? findTableAndSeat(city, active.tableId, active.seatIdx) : null;
    if (!ref || !active || active.stage !== "being_served") {
      w.waiterTray = null;
      w.state = "idle";
      w.activeOrderId = null;
      w.moving = false;
      city.version += 1;
      return true;
    }
    const spot = seatServiceSpot(ref.table, ref.seat);
    const arrived = moveWaiterToward(w, spot.x, spot.y, 4.4, dt);
    if (arrived) {
      w.moving = false;
      w.dir = dir8FromVector(ref.table.x - w.x, ref.table.y - w.y, "up");
      ref.seat.plate = active.foodEmoji;
      ref.seat.orderFoodEmoji = null;
      ref.seat.dirty = false;
      ref.seat.dirtyEmoji = null;
      ref.seat.dirtyAt = 0;
      w.waiterTray = null;
      w.waiterTool = null;
      setWaiterBubble(w, "rest.waiterServeBubble", 3500, nowMs);

      active.stage = "eating";
      active.eatTimer = EAT_DURATION_SECONDS;
      active.eatDuration = EAT_DURATION_SECONDS;
      active.startedEatingAt = nowMs;

      w.activeOrderId = null;
      w.state = "idle";
      w.subPhase = null;
      w.idleCooldown = city.orderQueue.length > 0 ? 0.15 : 2.2;

      // Immediately dispatch next queued customer if someone is waiting!
      tryDispatchQueuedOrder(city, nowMs, worldMap);
      city.version += 1;
    }
    return true;
  }

  // 4. Table Cleanup (only runs when orderQueue is empty)
  if (wState === "idle" && w.pendingCleanups.length > 0) {
    if (w.location !== "restaurant") {
      w.location = "restaurant";
      w.x = RESTAURANT_SPAWN.x;
      w.y = RESTAURANT_SPAWN.y;
    }
    w.activeCleanup = w.pendingCleanups.shift();
    w.state = "cleaning_table";
    w.subPhase = "walk";
    w.waypoints = [];
    w.action = null;
    w.waiterTray = null;
    w.waiterTool = "cleaning";
    city.version += 1;
    return true;
  }

  if (w.state === "cleaning_table") {
    const clean = w.activeCleanup;
    const ref = clean ? findTableAndSeat(city, clean.tableId, clean.seatIdx) : null;
    if (!ref || !ref.seat.dirty) {
      w.activeCleanup = null;
      w.waiterTool = null;
      w.state = "idle";
      w.subPhase = null;
      w.moving = false;
      city.version += 1;
      return true;
    }
    const spot = seatServiceSpot(ref.table, ref.seat);
    if (w.subPhase === "walk") {
      const arrived = moveWaiterToward(w, spot.x, spot.y, 3.6, dt);
      if (arrived) {
        w.moving = false;
        w.dir = dir8FromVector(ref.table.x - w.x, ref.table.y - w.y, "up");
        w.subPhase = "wiping";
        w.taskTimer = 2.8;
        setWaiterBubble(w, "rest.waiterCleanBubble", 2800, nowMs);
        city.version += 1;
      }
      return true;
    }
    w.moving = false;
    w.phase += dt * 3.0;
    w.taskTimer -= dt;
    if (w.taskTimer <= 0) {
      ref.seat.dirty = false;
      ref.seat.dirtyEmoji = null;
      ref.seat.dirtyAt = 0;
      ref.seat.plate = null;
      w.waiterTool = null;
      w.waiterTray = "🍽️";
      w.activeCleanup = null;
      w.state = "returning_dishes";
      w.subPhase = "walk";
      city.version += 1;
    }
    return true;
  }

  if (w.state === "returning_dishes") {
    const arrived = moveWaiterToward(w, RESTAURANT_KITCHEN_SPOT.x, RESTAURANT_KITCHEN_SPOT.y, 3.6, dt);
    if (arrived) {
      w.moving = false;
      w.dir = "up";
      w.waiterTray = null;
      setWaiterBubble(w, "rest.tableCleaned", 2600, nowMs);
      w.state = "idle";
      w.subPhase = null;
      w.idleCooldown = city.orderQueue.length > 0 ? 0.1 : 2.0;
      tryDispatchQueuedOrder(city, nowMs, worldMap);
      city.version += 1;
    }
    return true;
  }

  // 5. Autonomous Idle Routines (Counter, Manager Chat, Notes, Call Clients Outside, Fetch River Water)
  if (w.state === "idle") {
    w.moving = false;
    w.vx = 0;
    w.vy = 0;
    w.idleCooldown -= dt;
    if (w.idleCooldown <= 0) {
      startNextIdleRoutine(city, nowMs, worldMap);
      city.version += 1;
      return true;
    }
    return changed;
  }

  if (w.state === "idle_counter") {
    if (followWaypoints(w, dt, 2.6)) {
      w.waiterTool = null;
      w.state = "idle";
      w.subPhase = null;
      w.idleCooldown = 2.2;
      city.version += 1;
    }
    return true;
  }

  if (w.state === "idle_manager") {
    if (w.subPhase === "walk") {
      if (followWaypoints(w, dt, 2.8)) {
        w.subPhase = "talk";
        w.taskTimer = 4.2;
        w.action = { kind: "talk", durationMs: 4200, remainingMs: 4200 };
        setWaiterBubble(w, "rest.waiterIdleManager", 4000, nowMs);
        city.version += 1;
      }
    } else {
      w.taskTimer -= dt;
      if (w.taskTimer <= 0) {
        w.action = null;
        w.state = "idle";
        w.subPhase = null;
        w.idleCooldown = 2.0;
        city.version += 1;
      }
    }
    return true;
  }

  if (w.state === "idle_notes") {
    if (w.subPhase === "walk") {
      if (followWaypoints(w, dt, 2.8)) {
        w.subPhase = "writing";
        w.taskTimer = 4.2;
        setWaiterBubble(w, "rest.waiterIdleNotes", 4000, nowMs);
        city.version += 1;
      }
    } else {
      w.phase += dt * 2.4;
      w.taskTimer -= dt;
      if (w.taskTimer <= 0) {
        w.waiterTool = null;
        w.state = "idle";
        w.subPhase = null;
        w.idleCooldown = 2.0;
        city.version += 1;
      }
    }
    return true;
  }

  if (w.state === "idle_outside_clients") {
    const front = getRestaurantBuildingFront(worldMap);
    w.routeElapsedSec = (w.routeElapsedSec || 0) + dt;
    if ((w.routeElapsedSec || 0) > (w.maxRouteSec || 120) || (w.stalledSec || 0) > 12) {
      w.location = "restaurant";
      w.x = 10.0;
      w.y = 8.5;
      w.dir = "down";
      w.action = null;
      w.waiterTool = null;
      w.waypoints = [];
      w.stalledSec = 0;
      w.state = "idle";
      w.subPhase = null;
      w.idleCooldown = 1.5;
      city.version += 1;
      return true;
    }
    if (w.subPhase === "walk") {
      if (followWaypoints(w, dt, 3.2)) {
        w.subPhase = "calling";
        w.taskTimer = 5.4;
        w.stalledSec = 0;
        w.dir = "down";
        w.action = { kind: "wave", durationMs: 5400, remainingMs: 5400 };
        setWaiterBubble(w, "rest.waiterIdleClients", 5200, nowMs);
        city.version += 1;
      }
    } else if (w.subPhase === "calling") {
      w.stalledSec = 0;
      w.taskTimer -= dt;
      if (w.taskTimer <= 0) {
        w.action = null;
        w.subPhase = "return";
        const backPath = buildWorldPathWaypoints(w.x, w.y, front.x, front.y, "up", worldMap);
        w.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 },
          { x: 10.0, y: 8.5, dir: "down" }
        ];
        w.routeElapsedSec = 0;
        w.stalledSec = 0;
        w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, backPath, 3.2);
        city.version += 1;
      }
    } else if (followWaypoints(w, dt, 3.2)) {
      w.state = "idle";
      w.subPhase = null;
      w.stalledSec = 0;
      w.idleCooldown = 2.0;
      city.version += 1;
    }
    return true;
  }

  if (w.state === "idle_outside_water") {
    const front = getRestaurantBuildingFront(worldMap);
    w.routeElapsedSec = (w.routeElapsedSec || 0) + dt;
    if ((w.routeElapsedSec || 0) > (w.maxRouteSec || 120) || (w.stalledSec || 0) > 12) {
      w.location = "restaurant";
      w.x = RESTAURANT_KITCHEN_SPOT.x;
      w.y = RESTAURANT_KITCHEN_SPOT.y;
      w.dir = "up";
      w.waiterTool = null;
      w.waypoints = [];
      w.stalledSec = 0;
      w.state = "idle";
      w.subPhase = null;
      w.idleCooldown = 1.5;
      city.version += 1;
      return true;
    }
    if (w.subPhase === "walk") {
      if (followWaypoints(w, dt, 3.3)) {
        w.subPhase = "scooping";
        w.taskTimer = 3.6;
        w.stalledSec = 0;
        w.dir = w.waterBankFace || "down";
        setWaiterBubble(w, "rest.waiterIdleWater", 3600, nowMs);
        city.version += 1;
      }
    } else if (w.subPhase === "scooping") {
      w.stalledSec = 0;
      w.taskTimer -= dt;
      if (w.taskTimer <= 0) {
        w.subPhase = "return";
        const backPath = buildWorldPathWaypoints(w.x, w.y, front.x, front.y, "up", worldMap);
        w.waypoints = [
          ...backPath,
          { location: "restaurant", x: RESTAURANT_SPAWN.x, y: 14.6 },
          { x: RESTAURANT_KITCHEN_SPOT.x, y: RESTAURANT_KITCHEN_SPOT.y, dir: "up" }
        ];
        w.routeElapsedSec = 0;
        w.stalledSec = 0;
        w.maxRouteSec = computeRouteBudgetSec(w.x, w.y, backPath, 3.3);
        city.version += 1;
      }
    } else if (followWaypoints(w, dt, 3.3)) {
      w.waiterTool = null;
      w.state = "idle";
      w.subPhase = null;
      w.stalledSec = 0;
      w.idleCooldown = 2.2;
      city.version += 1;
    }
    return true;
  }

  return changed;
}

export function advanceRestaurantCity(cityId, nowMs = Date.now()) {
  const city = ensureCity(cityId, nowMs);
  const elapsedSec = Math.max(0, Math.min(45, (nowMs - city.lastTickAt) / 1000));
  if (elapsedSec <= 0.001) return city;

  let remaining = elapsedSec;
  let steppedAt = city.lastTickAt;
  let anyChanged = false;

  while (remaining > 0.0005) {
    const dt = Math.min(0.05, remaining);
    remaining -= dt;
    steppedAt += dt * 1000;
    if (stepCity(city, dt, steppedAt)) {
      anyChanged = true;
    }
  }
  city.lastTickAt = nowMs;
  if (anyChanged) {
    broadcastCitySnapshot(city.cityId, nowMs);
  }
  return city;
}

export function getRestaurantSnapshot(cityId, nowMs = Date.now()) {
  const city = advanceRestaurantCity(cityId, nowMs);
  const w = city.waiter;

  const seats = [];
  for (const tbl of city.tables) {
    for (let idx = 0; idx < tbl.seats.length; idx++) {
      const s = tbl.seats[idx];
      seats.push({
        tableId: tbl.id,
        seatIdx: idx,
        occupied: Boolean(s.occupied),
        occupant: s.occupant || null,
        occupantName: s.occupantName || null,
        orderId: s.orderId || null,
        orderFoodEmoji: s.orderFoodEmoji || null,
        plate: s.plate || null,
        dirty: Boolean(s.dirty),
        dirtyEmoji: s.dirtyEmoji || null,
        dirtyAt: Number(s.dirtyAt) || 0
      });
    }
  }

  const orders = [];
  for (const o of Object.values(city.orders)) {
    if (o.stage === "cancelled") continue;
    if (o.stage === "completed" && o.rewardAcked) continue;
    const qIdx = city.orderQueue.indexOf(o.id);
    orders.push({
      id: o.id,
      uid: o.uid,
      playerName: o.playerName,
      foodId: o.foodId,
      foodEmoji: o.foodEmoji,
      foodName: o.foodName,
      energyGain: o.energyGain,
      stage: o.stage,
      tableId: o.tableId,
      seatIdx: o.seatIdx,
      queuePos: qIdx >= 0 ? qIdx + 1 : 0,
      kitchenRemaining: Math.round((o.kitchenRemaining || 0) * 100) / 100,
      eatTimer: Math.round((o.eatTimer || 0) * 100) / 100,
      eatDuration: o.eatDuration || EAT_DURATION_SECONDS,
      rewardAcked: Boolean(o.rewardAcked)
    });
  }

  const activeOrderObj = w.activeOrderId ? city.orders[w.activeOrderId] : null;
  const targetTableId = activeOrderObj?.tableId || w.activeCleanup?.tableId || null;
  const targetSeatIdx = typeof activeOrderObj?.seatIdx === "number"
    ? activeOrderObj.seatIdx
    : (typeof w.activeCleanup?.seatIdx === "number" ? w.activeCleanup.seatIdx : null);

  return {
    cityId: city.cityId,
    version: city.version,
    serverNow: nowMs,
    queueLength: city.orderQueue.length,
    waiter: {
      location: w.location,
      x: Math.round(w.x * 1000) / 1000,
      y: Math.round(w.y * 1000) / 1000,
      vx: w.moving ? Math.round((Number(w.vx) || 0) * 1000) / 1000 : 0,
      vy: w.moving ? Math.round((Number(w.vy) || 0) * 1000) / 1000 : 0,
      dir: w.dir,
      moving: Boolean(w.moving),
      phase: Math.round(w.phase * 100) / 100,
      state: w.state,
      subPhase: w.subPhase,
      taskTimer: Math.round(Math.max(0, w.taskTimer) * 100) / 100,
      taskDuration: w.taskDuration || 0,
      waiterTray: w.waiterTray || null,
      waiterTool: w.waiterTool || null,
      activeOrderId: w.activeOrderId || null,
      targetTableId,
      targetSeatIdx,
      outdoorTarget: w.outdoorTarget
        ? {
            x: Math.round(w.outdoorTarget.x * 100) / 100,
            y: Math.round(w.outdoorTarget.y * 100) / 100,
            dir: w.outdoorTarget.dir || "down"
          }
        : null,
      waterBankFace: w.waterBankFace || "down",
      pendingCleanupsCount: w.pendingCleanups.length,
      action: w.action
        ? {
            kind: w.action.kind,
            durationMs: w.action.durationMs,
            remainingMs: Math.round(Math.max(0, w.action.remainingMs || 0))
          }
        : null,
      bubbleKey: w.bubbleKey || null,
      bubbleRemainingMs: w.bubbleKey && w.bubbleExpiresAt > nowMs ? Math.max(0, w.bubbleExpiresAt - nowMs) : 0
    },
    seats,
    orders
  };
}

export function broadcastCitySnapshot(cityId, nowMs = Date.now()) {
  const key = normalizeCityId(cityId);
  const subs = subscribers.get(key);
  if (!subs || subs.size === 0) return;
  const city = cities.get(key);
  if (!city) return;
  const snap = getRestaurantSnapshot(key, nowMs);
  for (const sub of subs) {
    try {
      sub.send(snap);
    } catch (_) {}
  }
}

export function subscribeCityRestaurant(cityId, listenerFn) {
  const key = normalizeCityId(cityId);
  ensureCity(key, Date.now());
  let subs = subscribers.get(key);
  if (!subs) {
    subs = new Set();
    subscribers.set(key, subs);
  }
  const sub = { send: listenerFn };
  subs.add(sub);
  return () => {
    subs.delete(sub);
    if (subs.size === 0) subscribers.delete(key);
  };
}

export function tickAllActiveRestaurants(nowMs = Date.now()) {
  for (const city of cities.values()) {
    advanceRestaurantCity(city.cityId, nowMs);
  }
}

export function findActiveOrderForUid(city, uid) {
  const cleanUid = String(uid || "");
  if (!cleanUid) return null;
  for (const o of Object.values(city.orders)) {
    if (
      o.uid === cleanUid &&
      (o.stage === "choose_seat" || o.stage === "seated_queued" || o.stage === "being_served" || o.stage === "eating")
    ) {
      return o;
    }
  }
  return null;
}

export function registerPaidOrder({
  cityId,
  uid,
  playerName = "Jogador",
  foodId = "bread",
  foodEmoji = "🥖",
  foodName = "Pão",
  energyGain = 25,
  nowMs = Date.now()
}) {
  const city = advanceRestaurantCity(cityId, nowMs);
  const cleanUid = String(uid || "");
  if (!cleanUid) {
    return { ok: false, status: 400, error: "UID necessário" };
  }
  const existing = findActiveOrderForUid(city, cleanUid);
  if (existing) {
    return {
      ok: false,
      status: 409,
      errorCode: "ACTIVE_ORDER_EXISTS",
      error: "Já tens um pedido ativo no restaurante!",
      order: existing
    };
  }
  orderSeq += 1;
  const order = {
    id: `ord_${nowMs}_${orderSeq}`,
    uid: cleanUid,
    playerName: String(playerName || "Jogador").slice(0, 32),
    foodId: String(foodId || "bread"),
    foodEmoji: String(foodEmoji || "🍲"),
    foodName: String(foodName || "Comida").slice(0, 48),
    energyGain: Math.max(1, Number(energyGain) || 25),
    stage: "choose_seat",
    tableId: null,
    seatIdx: null,
    createdAt: nowMs,
    seatedAt: 0,
    kitchenRemaining: ORDER_PREP_SECONDS,
    eatTimer: 0,
    eatDuration: EAT_DURATION_SECONDS,
    completedAt: 0,
    rewardAcked: false
  };
  city.orders[order.id] = order;
  city.version += 1;
  broadcastCitySnapshot(city.cityId, nowMs);
  return { ok: true, order, snapshot: getRestaurantSnapshot(city.cityId, nowMs) };
}

export function sitPlayerAtSeat({
  cityId,
  uid,
  playerName = "Jogador",
  tableId,
  seatIdx,
  orderId = null,
  orderFallback = null,
  nowMs = Date.now()
}) {
  const city = advanceRestaurantCity(cityId, nowMs);
  const cleanUid = String(uid || "");
  if (!cleanUid) return { ok: false, status: 400, error: "UID necessário" };

  const ref = findTableAndSeat(city, tableId, seatIdx);
  if (!ref) {
    return { ok: false, status: 404, error: "Mesa ou cadeira inválida" };
  }
  if (ref.seat.occupied && ref.seat.occupant !== cleanUid) {
    return {
      ok: false,
      status: 409,
      errorCode: "SEAT_OCCUPIED",
      error: "Esta cadeira já está ocupada por outro cliente."
    };
  }

  // Prevent moving away mid-meal
  const active = findActiveOrderForUid(city, cleanUid);
  if (active && (active.stage === "seated_queued" || active.stage === "being_served" || active.stage === "eating")) {
    if (active.tableId !== tableId || active.seatIdx !== ref.seatIdx) {
      return {
        ok: false,
        status: 409,
        errorCode: "DINING_LOCKED",
        error: "Termina a tua refeição antes de mudar de mesa!"
      };
    }
  }

  let order = orderId ? city.orders[String(orderId)] : null;
  if (!order || order.uid !== cleanUid) {
    order = active;
  }
  // If worker missed the in-memory paid order (e.g., multi-instance / restart), restore from signed orderFallback
  if ((!order || order.uid !== cleanUid) && orderId && orderFallback && orderFallback.uid === cleanUid && orderFallback.orderId === String(orderId)) {
    order = {
      id: String(orderId),
      uid: cleanUid,
      playerName: String(playerName || orderFallback.playerName || "Jogador").slice(0, 32),
      foodId: String(orderFallback.foodId || "bread"),
      foodEmoji: String(orderFallback.foodEmoji || "🍲"),
      foodName: String(orderFallback.foodName || "Comida").slice(0, 48),
      energyGain: Math.max(1, Number(orderFallback.energyGain) || 25),
      stage: "choose_seat",
      tableId: null,
      seatIdx: null,
      createdAt: Number(orderFallback.createdAt) || nowMs,
      seatedAt: 0,
      kitchenRemaining: ORDER_PREP_SECONDS,
      eatTimer: 0,
      eatDuration: EAT_DURATION_SECONDS,
      completedAt: 0,
      rewardAcked: false
    };
    city.orders[order.id] = order;
  }
  if (orderId && (!order || order.stage === "cancelled" || order.stage === "completed")) {
    return {
      ok: false,
      status: 409,
      errorCode: "ORDER_NOT_FOUND",
      error: "Pedido não encontrado ou expirou. Faz um novo pedido no balcão.",
      snapshot: getRestaurantSnapshot(city.cityId, nowMs)
    };
  }

  // Clear any casual previous seat occupied by this user
  for (const tbl of city.tables) {
    for (const s of tbl.seats) {
      if (s !== ref.seat && s.occupied && s.occupant === cleanUid) {
        s.occupied = false;
        s.occupant = null;
        s.occupantName = null;
        s.orderId = null;
        s.orderFoodEmoji = null;
        s.seatedAt = 0;
      }
    }
  }

  // Remove this seat from pending dirty cleanups since a customer is sitting here now
  city.waiter.pendingCleanups = city.waiter.pendingCleanups.filter(
    (c) => !(c.tableId === ref.table.id && c.seatIdx === ref.seatIdx)
  );
  if (city.waiter.activeCleanup?.tableId === ref.table.id && city.waiter.activeCleanup?.seatIdx === ref.seatIdx) {
    city.waiter.activeCleanup = null;
    if (city.waiter.state === "cleaning_table") {
      city.waiter.state = "idle";
      city.waiter.subPhase = null;
      city.waiter.waiterTool = null;
    }
  }

  ref.seat.occupied = true;
  ref.seat.occupant = cleanUid;
  ref.seat.occupantName = String(playerName || "Jogador").slice(0, 32);
  ref.seat.seatedAt = nowMs;
  ref.seat.dirty = false;
  ref.seat.dirtyEmoji = null;
  ref.seat.dirtyAt = 0;
  if (!active || active.stage === "choose_seat") {
    ref.seat.plate = null;
  }

  let queuePos = 0;
  let waiterBusy = false;

  if (order && order.stage === "choose_seat") {
    order.stage = "seated_queued";
    order.tableId = ref.table.id;
    order.seatIdx = ref.seatIdx;
    order.seatedAt = nowMs;
    order.kitchenRemaining = ORDER_PREP_SECONDS;
    ref.seat.orderId = order.id;
    ref.seat.orderFoodEmoji = order.foodEmoji || "🍲";

    if (!city.orderQueue.includes(order.id)) {
      city.orderQueue.push(order.id);
    }

    const waiterCurrentlyServingAnother =
      Boolean(city.waiter.activeOrderId) && city.waiter.activeOrderId !== order.id;
    // Try dispatching if waiter is idle; otherwise keep strictly in FIFO queue!
    tryDispatchQueuedOrder(city, nowMs);

    const qIdx = city.orderQueue.indexOf(order.id);
    queuePos = qIdx >= 0 ? qIdx + 1 : 0;
    waiterBusy = waiterCurrentlyServingAnother || queuePos > 0;
  }

  city.version += 1;
  broadcastCitySnapshot(city.cityId, nowMs);
  return {
    ok: true,
    seat: {
      tableId: ref.table.id,
      seatIdx: ref.seatIdx,
      occupied: ref.seat.occupied,
      occupant: ref.seat.occupant
    },
    order: order || null,
    queuePos,
    waiterBusy,
    snapshot: getRestaurantSnapshot(city.cityId, nowMs)
  };
}

export function releasePlayerSeatOrLeave({ cityId, uid, force = false, nowMs = Date.now() }) {
  const city = advanceRestaurantCity(cityId, nowMs);
  const cleanUid = String(uid || "");
  if (!cleanUid) return { ok: false, status: 400, error: "UID necessário" };

  const active = findActiveOrderForUid(city, cleanUid);
  if (!force && active && (active.stage === "seated_queued" || active.stage === "being_served" || active.stage === "eating")) {
    return {
      ok: false,
      status: 409,
      errorCode: "DINING_LOCKED",
      error: "Termina a tua refeição antes de sair da mesa!"
    };
  }

  let changed = false;
  for (const tbl of city.tables) {
    for (const s of tbl.seats) {
      if (s.occupied && s.occupant === cleanUid) {
        s.occupied = false;
        s.occupant = null;
        s.occupantName = null;
        s.orderId = null;
        s.orderFoodEmoji = null;
        s.plate = null;
        s.seatedAt = 0;
        changed = true;
      }
    }
  }

  if (force && active && active.stage !== "choose_seat") {
    active.stage = "cancelled";
    active.completedAt = nowMs;
    city.orderQueue = city.orderQueue.filter((id) => id !== active.id);
    if (city.waiter.activeOrderId === active.id) {
      city.waiter.activeOrderId = null;
      city.waiter.waiterTray = null;
      city.waiter.waiterTool = null;
      city.waiter.state = "idle";
      city.waiter.subPhase = null;
      city.waiter.moving = false;
      tryDispatchQueuedOrder(city, nowMs);
    }
    changed = true;
  }

  if (changed) {
    city.version += 1;
    broadcastCitySnapshot(city.cityId, nowMs);
  }
  return { ok: true, snapshot: getRestaurantSnapshot(city.cityId, nowMs) };
}

export function ackCompletedOrder({ cityId, uid, orderId, nowMs = Date.now() }) {
  const city = advanceRestaurantCity(cityId, nowMs);
  const cleanUid = String(uid || "");
  const order = city.orders[String(orderId || "")];
  if (!order) {
    return { ok: true, alreadyAcked: true, energyGain: 0 };
  }
  if (order.uid !== cleanUid) {
    return { ok: false, status: 404, error: "Pedido não encontrado" };
  }
  order.rewardAcked = true;
  city.version += 1;
  return { ok: true, energyGain: order.energyGain };
}
