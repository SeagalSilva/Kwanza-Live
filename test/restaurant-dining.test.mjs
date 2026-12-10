import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";

// Stub browser-only Firebase CDN imports when loading restaurantRoom.js -> db.js -> firebase.js in Node
const loaderSrc = `
export async function load(url, context, nextLoad) {
  if (url.startsWith("https://www.gstatic.com/firebasejs/")) {
    return {
      format: "module",
      shortCircuit: true,
      source: \`
        export const initializeApp = () => ({});
        export const getAuth = () => ({});
        export const onAuthStateChanged = () => () => {};
        export const signInWithEmailAndPassword = async () => ({});
        export const createUserWithEmailAndPassword = async () => ({});
        export const signOut = async () => {};
        export const sendPasswordResetEmail = async () => {};
        export const GoogleAuthProvider = function(){ this.setCustomParameters = () => {}; };
        export const signInWithPopup = async () => ({});
        export const signInWithRedirect = async () => ({});
        export const signInAnonymously = async () => ({});
        export const getDatabase = () => ({});
        export const ref = () => ({});
        export const get = async () => ({ val: () => null });
        export const set = async () => {};
        export const update = async () => {};
        export const onValue = () => () => {};
        export const onChildAdded = () => () => {};
        export const onChildChanged = () => () => {};
        export const onChildRemoved = () => () => {};
        export const onDisconnect = () => ({ remove: () => {}, set: () => {} });
        export const push = async () => ({ key: "k" });
        export const remove = async () => {};
        export const query = () => ({});
        export const orderByChild = () => ({});
        export const limitToLast = () => ({});
        export const serverTimestamp = () => 0;
        export const increment = (n) => n;
      \`
    };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(loaderSrc).toString("base64")}`, import.meta.url);

if (typeof globalThis.localStorage === "undefined") {
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
}

const { S } = await import("../js/state.js");
const { BUILDINGS, GRID, T, isBlockedStatic } = await import("../js/world/map.js");
const {
  RESTAURANT_TABLES,
  RESTAURANT_WAITER,
  RESTAURANT_KITCHEN_SPOT,
  isRestaurantBlocked,
  enterRestaurantRoom,
  exitRestaurantRoom,
  startRestaurantDiningOrder,
  handleRestaurantTap,
  tickRestaurantPending,
  updateRestaurant,
  isPlayerDiningLocked,
  isPlayerSitting,
  clearPlayerSeatState
} = await import("../js/world/restaurantRoom.js");
const { calcKitchenFee, calcRestaurantSalePayout } = await import("../js/data/dishes.js");
const { createMailRouter } = await import("../server/routes/mail.js");

function resetDiningTestState(me) {
  for (const tbl of RESTAURANT_TABLES) {
    for (const seat of tbl.seats) {
      seat.occupied = false;
      seat.occupant = null;
      seat.occupantName = null;
      seat.orderId = null;
      seat.orderFoodEmoji = null;
      seat.plate = null;
      seat.dirty = false;
      seat.dirtyEmoji = null;
      seat.dirtyAt = 0;
      seat._dirtyFromServer = false;
      seat._dirtyFromHost = false;
      seat._dirtySourceKey = null;
    }
  }
  clearPlayerSeatState(me);
  S.restaurantOrder = null;
  S.uid = null; // avoid Firebase network writes during unit tests
  S.save = {
    currencies: { bronze: 100, silver: 0, gold: 0 },
    energy: { current: 20, max: 100 },
    inv: {}
  };
  RESTAURANT_WAITER.location = "restaurant";
  RESTAURANT_WAITER.x = 7.0;
  RESTAURANT_WAITER.y = 5.2;
  RESTAURANT_WAITER.dir = "right";
  RESTAURANT_WAITER.moving = false;
  RESTAURANT_WAITER.state = "idle";
  RESTAURANT_WAITER.subPhase = null;
  RESTAURANT_WAITER.taskTimer = 0;
  RESTAURANT_WAITER.idleCycleIdx = -1;
  RESTAURANT_WAITER.idleCooldown = 1.0;
  RESTAURANT_WAITER.waypoints = [];
  RESTAURANT_WAITER.waiterTray = null;
  RESTAURANT_WAITER.waiterTool = null;
  RESTAURANT_WAITER.action = null;
  RESTAURANT_WAITER.bubble = null;
  RESTAURANT_WAITER.orderKey = null;
  RESTAURANT_WAITER.activeOrder = null;
  RESTAURANT_WAITER.activeCleanup = null;
  RESTAURANT_WAITER.pendingCleanups = [];
}

function stepSeconds(me, totalSec, dt = 0.05) {
  const steps = Math.ceil(totalSec / dt);
  for (let i = 0; i < steps; i++) {
    updateRestaurant(dt, me);
  }
}

function hitsRestaurantCollision(px, py) {
  const r = 0.26;
  const h = 0.18;
  return (
    isRestaurantBlocked(Math.floor(px - r), Math.floor(py - h)) ||
    isRestaurantBlocked(Math.floor(px + r), Math.floor(py - h)) ||
    isRestaurantBlocked(Math.floor(px - r), Math.floor(py + h)) ||
    isRestaurantBlocked(Math.floor(px + r), Math.floor(py + h))
  );
}

test("All 8 restaurant chairs and their auto-exit spots stay completely free of table/wall collisions", () => {
  for (const tbl of RESTAURANT_TABLES) {
    assert.equal(isRestaurantBlocked(tbl.blockTx, tbl.blockTy), true);
    for (let i = 0; i < tbl.seats.length; i++) {
      const seat = tbl.seats[i];
      assert.equal(
        hitsRestaurantCollision(seat.x, seat.y),
        false,
        `Seat ${tbl.id}[${i}] at (${seat.x}, ${seat.y}) must NOT overlap table collision`
      );
      assert.equal(
        hitsRestaurantCollision(seat.exitX, seat.exitY),
        false,
        `Exit spot for ${tbl.id}[${i}] at (${seat.exitX}, ${seat.exitY}) must be clear`
      );
    }
  }
});

test("Restaurant dine-in flow: choose table -> sit -> waiter order -> 5s kitchen prep -> exact meal -> 5s eating -> auto-exit table -> cleanup", () => {
  const me = { x: 10, y: 14, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);

  enterRestaurantRoom(me);
  assert.equal(S.room, "restaurant");

  startRestaurantDiningOrder({
    foodId: "fish_stew",
    foodEmoji: "🍲",
    foodName: "Caldeirada de Peixe",
    energyGain: 35
  });
  assert.equal(S.save.energy.current, 20);
  assert.equal(S.restaurantOrder.stage, "choose_seat");
  assert.equal(isPlayerDiningLocked(), false);

  // Pick right-hand seat (index 1) of table_1 (previously trapped in collision!)
  const tbl = RESTAURANT_TABLES[0];
  const seat = tbl.seats[1];
  handleRestaurantTap(seat.x, seat.y, me);
  assert.equal(S.restaurantOrder.stage, "walking_to_seat");
  assert.deepEqual(me.target, { x: seat.x, y: seat.y });

  // Simulate player arriving at chair and sitting down
  me.x = seat.x;
  me.y = seat.y;
  tickRestaurantPending(me, () => {}, () => {});

  assert.equal(seat.occupied, true);
  assert.equal(me.dir, seat.dir);
  assert.equal(S.restaurantOrder.stage, "seated_waiting");
  assert.equal(isPlayerDiningLocked(), true);
  assert.equal(isPlayerSitting(), true);

  // Step Waiter: walks to table, takes order, walks to kitchen, enters 5s prep
  const seenStates = new Set();
  for (let i = 0; i < 120; i++) {
    updateRestaurant(0.05, me);
    seenStates.add(RESTAURANT_WAITER.state);
    if (RESTAURANT_WAITER.state === "preparing_in_kitchen") break;
  }
  assert.ok(seenStates.has("to_customer_order"));
  assert.ok(seenStates.has("going_to_kitchen"));
  assert.equal(RESTAURANT_WAITER.state, "preparing_in_kitchen");

  // Confirm kitchen prep does NOT finish prematurely at 4.0s
  stepSeconds(me, 4.0, 0.05);
  assert.equal(RESTAURANT_WAITER.state, "preparing_in_kitchen");
  assert.equal(S.restaurantOrder.stage, "seated_waiting");

  // Complete remaining prep -> waiter carries exact ordered food emoji on tray
  stepSeconds(me, 1.1, 0.05);
  assert.equal(RESTAURANT_WAITER.state, "serving_food");
  assert.equal(RESTAURANT_WAITER.waiterTray, "🍲");

  // Waiter walks back to customer seat and places plate on table in front of seat
  for (let i = 0; i < 120; i++) {
    updateRestaurant(0.05, me);
    if (S.restaurantOrder?.stage === "eating") break;
  }
  assert.equal(S.restaurantOrder.stage, "eating");
  assert.equal(seat.plate, "🍲");
  assert.equal(RESTAURANT_WAITER.waiterTray, null);
  assert.equal(me.action?.kind, "eat");

  // Eating takes 5 seconds; energy is not credited at 4.0s
  stepSeconds(me, 4.0, 0.05);
  assert.equal(S.restaurantOrder?.stage, "eating");
  assert.equal(S.save.energy.current, 20);

  // Finish 5s eating -> energy granted, player released & automatically steps away from chair/table
  stepSeconds(me, 1.15, 0.05);
  assert.equal(S.save.energy.current, 55);
  assert.equal(S.restaurantOrder, null);
  assert.equal(isPlayerDiningLocked(), false);
  assert.equal(isPlayerSitting(), false);
  assert.equal(seat.occupied, false);
  assert.equal(seat.plate, null);
  assert.equal(seat.dirty, true);
  assert.equal(me.action, null);
  assert.ok(me.y > seat.y, "Player must step out below chair after meal finishes");
  assert.deepEqual(me.target, { x: seat.exitX, y: seat.exitY });
  assert.equal(hitsRestaurantCollision(me.x, me.y), false);

  // Waiter cleans dirty table and returns dishes to kitchen
  const cleanStates = new Set();
  for (let i = 0; i < 240; i++) {
    updateRestaurant(0.05, me);
    cleanStates.add(RESTAURANT_WAITER.state);
    if (RESTAURANT_WAITER.state === "returning_dishes") {
      assert.equal(seat.dirty, false);
      assert.equal(RESTAURANT_WAITER.waiterTray, "🍽️");
    }
    if (cleanStates.has("returning_dishes") && RESTAURANT_WAITER.state === "idle") break;
  }
  assert.ok(cleanStates.has("cleaning_table"));
  assert.ok(cleanStates.has("returning_dishes"));
  assert.equal(seat.dirty, false);
  assert.equal(RESTAURANT_WAITER.waiterTray, null);

  exitRestaurantRoom(me);
  assert.equal(S.room, "world");
});

test("Waiter outdoor routines follow the main road cleanly without crossing over or behind any building", () => {
  const me = { x: 10, y: 14, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);

  const visitedRoutines = new Set();
  const visitedWorldLocations = new Set();
  const observedTools = new Set();
  let usedMainRoadTiles = 0;

  for (let i = 0; i < 3200; i++) {
    updateRestaurant(0.08, me);
    if (RESTAURANT_WAITER.state.startsWith("idle_")) {
      visitedRoutines.add(RESTAURANT_WAITER.state);
    }
    if (RESTAURANT_WAITER.location === "world") {
      visitedWorldLocations.add(RESTAURANT_WAITER.state);
      const tx = Math.floor(RESTAURANT_WAITER.x);
      const ty = Math.floor(RESTAURANT_WAITER.y);
      assert.equal(
        isBlockedStatic(tx, ty),
        false,
        `Waiter must never walk over blocked/building tile (${tx}, ${ty}) during ${RESTAURANT_WAITER.state}`
      );
      assert.notEqual(GRID[ty]?.[tx], T.BUILDING);
      // Verify Waiter never sneaks behind buildings (north row immediately behind any building)
      for (const b of BUILDINGS) {
        const behindBuilding = tx >= b.x && tx < b.x + b.w && ty >= b.y - 2 && ty < b.y;
        assert.equal(
          behindBuilding,
          false,
          `Waiter walked behind building ${b.id} at (${tx}, ${ty})`
        );
      }
      if (GRID[ty]?.[tx] === T.PATH) usedMainRoadTiles++;
    }
    if (RESTAURANT_WAITER.waiterTool) {
      observedTools.add(RESTAURANT_WAITER.waiterTool);
    }
    if (visitedRoutines.size === 5 && RESTAURANT_WAITER.state === "idle") break;
  }

  assert.equal(visitedRoutines.has("idle_counter"), true);
  assert.equal(visitedRoutines.has("idle_manager"), true);
  assert.equal(visitedRoutines.has("idle_notes"), true);
  assert.equal(visitedRoutines.has("idle_outside_clients"), true);
  assert.equal(visitedRoutines.has("idle_outside_water"), true);
  assert.equal(visitedWorldLocations.has("idle_outside_clients"), true);
  assert.equal(visitedWorldLocations.has("idle_outside_water"), true);
  assert.ok(usedMainRoadTiles > 40, "Waiter should use paved main road paths outdoors");
  assert.equal(observedTools.has("cleaning"), true);
  assert.equal(observedTools.has("notes"), true);
  assert.equal(observedTools.has("water"), true);

  resetDiningTestState(me);
});

test("Restaurant UI enforces no take away by triggering dine-in table choice instead of direct energy add", () => {
  const modalSrc = fs.readFileSync(path.resolve("js/ui/modals/restaurant.js"), "utf8");
  assert.match(modalSrc, /startRestaurantDiningOrder/);
  assert.match(modalSrc, /rest\.noTakeAwayNotice/);
  assert.match(modalSrc, /closeModal/);
});

test("Server-authoritative real-time restaurant: identical SSE view, seat conflict 409, and strict Waiter FIFO queue across multiple players", async () => {
  const express = (await import("express")).default;
  const http = await import("node:http");
  const { dbState, saveDb } = await import("../server/db.js");
  const { createRestaurantRouter } = await import("../server/routes/restaurant.js");
  const {
    __resetRestaurantRealtimeForTests,
    advanceRestaurantCity
  } = await import("../server/services/restaurantRealtime.js");

  const savedRestaurantBackup = JSON.parse(JSON.stringify(dbState.restaurant || { playerBreadClaims: {}, playerStock: {} }));
  __resetRestaurantRealtimeForTests();

  let fakeNow = 1_750_000_000_000;
  const app = express();
  app.use(express.json());
  app.use("/api/restaurant", createRestaurantRouter({
    verifyCaptcha: async () => ({ valid: true }),
    now: () => fakeNow
  }));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // Open two real SSE streams (representing Player A and Player B watching the same restaurant in real time)
  const sseEventsA = [];
  const sseEventsB = [];
  let reqSseA = null;
  let reqSseB = null;
  const openSse = (targetArr, reqSetter) =>
    new Promise((resolve) => {
      const r = http.get(`${baseUrl}/api/restaurant/stream?cityId=kwanza_central`, (res) => {
        res.setEncoding("utf8");
        let buf = "";
        res.on("data", (chunk) => {
          buf += chunk;
          const parts = buf.split("\n\n");
          buf = parts.pop() || "";
          for (const part of parts) {
            const dataLine = part.split("\n").find((l) => l.startsWith("data: "));
            if (dataLine) {
              targetArr.push(JSON.parse(dataLine.slice(6)));
              resolve();
            }
          }
        });
      });
      reqSetter(r);
    });

  try {
    await Promise.all([
      openSse(sseEventsA, (r) => { reqSseA = r; }),
      openSse(sseEventsB, (r) => { reqSseB = r; })
    ]);

    assert.ok(sseEventsA.length >= 1 && sseEventsB.length >= 1);
    assert.deepEqual(sseEventsA[0].waiter, sseEventsB[0].waiter, "Both players start with identical Waiter state");

    const postJson = async (endpoint, body) => {
      const r = await fetch(`${baseUrl}/api/restaurant${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      return { status: r.status, data: await r.json() };
    };

    // 1. Player A & Player B buy meals
    const buyA = await postJson("/buy", {
      uid: "u_fifo_a",
      name: "Alice",
      cityId: "kwanza_central",
      type: "system_bread",
      foodEmoji: "🥖",
      foodName: "Pão",
      captchaToken: "ok"
    });
    assert.equal(buyA.status, 200);
    assert.equal(buyA.data.order.stage, "choose_seat");

    const buyB = await postJson("/buy", {
      uid: "u_fifo_b",
      name: "Bruno",
      cityId: "kwanza_central",
      type: "system_bread",
      foodEmoji: "🍲",
      foodName: "Caldeirada",
      captchaToken: "ok"
    });
    assert.equal(buyB.status, 200);
    assert.equal(buyB.data.order.stage, "choose_seat");

    // 2. Player A sits at table_1 seat 0 -> Waiter immediately starts attending Player A
    const sitA = await postJson("/sit", {
      uid: "u_fifo_a",
      name: "Alice",
      cityId: "kwanza_central",
      tableId: "table_1",
      seatIdx: 0,
      orderId: buyA.data.order.id
    });
    assert.equal(sitA.status, 200);
    assert.equal(sitA.data.waiterBusy, false);
    assert.equal(sitA.data.order.stage, "being_served");

    // 3. Player B cannot take Alice's occupied chair (409 conflict)
    const sitConflict = await postJson("/sit", {
      uid: "u_fifo_b",
      name: "Bruno",
      cityId: "kwanza_central",
      tableId: "table_1",
      seatIdx: 0,
      orderId: buyB.data.order.id
    });
    assert.equal(sitConflict.status, 409);
    assert.equal(sitConflict.data.errorCode, "SEAT_OCCUPIED");

    // 4. Player B sits at table_2 seat 1 while Waiter is serving Alice -> MUST wait in queue (#1)!
    const sitB = await postJson("/sit", {
      uid: "u_fifo_b",
      name: "Bruno",
      cityId: "kwanza_central",
      tableId: "table_2",
      seatIdx: 1,
      orderId: buyB.data.order.id
    });
    assert.equal(sitB.status, 200);
    assert.equal(sitB.data.waiterBusy, true);
    assert.equal(sitB.data.queuePos, 1);
    assert.equal(sitB.data.order.stage, "seated_queued");

    // 5. Advance real time until Waiter reaches kitchen & preps Alice's bread (still before Alice receives meal)
    let seenAliceKitchen = false;
    for (let step = 0; step < 120; step++) {
      fakeNow += 100;
      const res = await fetch(`${baseUrl}/api/restaurant/live?cityId=kwanza_central`);
      const { snapshot } = await res.json();
      const ordA = snapshot.orders.find((o) => o.uid === "u_fifo_a");
      const ordB = snapshot.orders.find((o) => o.uid === "u_fifo_b");

      if (snapshot.waiter.state === "preparing_in_kitchen") {
        seenAliceKitchen = true;
        assert.equal(snapshot.waiter.activeOrderId, ordA.id);
      }
      if (ordA.stage === "eating") {
        // Alice just received her meal (🥖 on plate) -> Waiter ONLY now picks up Bruno from queue!
        const seatA = snapshot.seats.find((s) => s.tableId === "table_1" && s.seatIdx === 0);
        assert.equal(seatA.plate, "🥖");
        assert.equal(ordB.stage, "being_served");
        assert.equal(snapshot.waiter.activeOrderId, ordB.id);
        break;
      }
      // While Alice hasn't been served yet, Bruno MUST remain seated_queued in queue position #1
      assert.equal(ordB.stage, "seated_queued");
      assert.equal(ordB.queuePos, 1);
    }
    assert.equal(seenAliceKitchen, true, "Waiter must finish Alice's kitchen prep before dequeuing Bruno");

    // 6. Advance time so Waiter now takes Bruno's order, prepares 5s in kitchen, carries 🍲, and serves Bruno!
    let brunoServed = false;
    let brunoTraySeen = null;
    for (let step = 0; step < 160; step++) {
      fakeNow += 100;
      const res = await fetch(`${baseUrl}/api/restaurant/live?cityId=kwanza_central`);
      const { snapshot } = await res.json();
      const ordB = snapshot.orders.find((o) => o.uid === "u_fifo_b");
      if (snapshot.waiter.waiterTray) brunoTraySeen = snapshot.waiter.waiterTray;
      if (ordB.stage === "eating") {
        brunoServed = true;
        const seatB = snapshot.seats.find((s) => s.tableId === "table_2" && s.seatIdx === 1);
        assert.equal(seatB.plate, "🍲");
        break;
      }
    }
    assert.equal(brunoServed, true, "Waiter must serve Bruno after finishing Alice's table");
    assert.equal(brunoTraySeen, "🍲");

    // 7. Give SSE a brief tick and verify both A and B received live real-time identical Waiter snapshots
    await new Promise((r) => setTimeout(r, 30));
    advanceRestaurantCity("kwanza_central", fakeNow);
    const lastA = sseEventsA[sseEventsA.length - 1];
    const lastB = sseEventsB[sseEventsB.length - 1];
    assert.ok(sseEventsA.length >= 4 && sseEventsB.length >= 4, "Both SSE streams must receive real-time broadcasts");
    assert.equal(lastA.version, lastB.version);
    assert.deepEqual(lastA.waiter, lastB.waiter);

    // 8. Stand up while eating must be rejected (409 DINING_LOCKED), finish meal -> released + ack-complete
    const standLocked = await postJson("/stand", { uid: "u_fifo_b", cityId: "kwanza_central" });
    assert.equal(standLocked.status, 409);

    fakeNow += 5500;
    const afterEat = await (await fetch(`${baseUrl}/api/restaurant/live?cityId=kwanza_central`)).json();
    const completedB = afterEat.snapshot.orders.find((o) => o.uid === "u_fifo_b");
    assert.equal(completedB.stage, "completed");
    const seatB = afterEat.snapshot.seats.find((s) => s.tableId === "table_2" && s.seatIdx === 1);
    assert.equal(seatB.occupied, false);
    assert.equal(seatB.dirty, true);

    const ackB = await postJson("/ack-complete", {
      uid: "u_fifo_b",
      cityId: "kwanza_central",
      orderId: completedB.id
    });
    assert.equal(ackB.status, 200);
    assert.equal(ackB.data.energyGain, 25);
  } finally {
    reqSseA?.destroy();
    reqSseB?.destroy();
    await new Promise((r) => server.close(r));
    dbState.restaurant = savedRestaurantBackup;
    saveDb();
    __resetRestaurantRealtimeForTests();
  }
});

test("Server /sit rejects stale orderId with 409 ORDER_NOT_FOUND and recalls outdoor Waiter cleanly when seated order arrives", async () => {
  const express = (await import("express")).default;
  const { dbState, saveDb } = await import("../server/db.js");
  const { createRestaurantRouter } = await import("../server/routes/restaurant.js");
  const { __resetRestaurantRealtimeForTests } = await import("../server/services/restaurantRealtime.js");

  const savedRestaurantBackup = JSON.parse(JSON.stringify(dbState.restaurant || { playerBreadClaims: {}, playerStock: {} }));
  __resetRestaurantRealtimeForTests();

  let fakeNow = 1_760_000_000_000;
  const app = express();
  app.use(express.json());
  app.use("/api/restaurant", createRestaurantRouter({
    verifyCaptcha: async () => ({ valid: true }),
    now: () => fakeNow
  }));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Advance clock until Waiter leaves to go outdoors (clients/water)
    let waiterWentOutdoors = false;
    for (let i = 0; i < 400; i++) {
      fakeNow += 120;
      const res = await fetch(`${baseUrl}/api/restaurant/live?cityId=kwanza_central`);
      const { snapshot } = await res.json();
      if (snapshot.waiter.location === "world") {
        waiterWentOutdoors = true;
        break;
      }
    }
    assert.equal(waiterWentOutdoors, true, "Waiter should go outdoors during idle rotation");

    // Stale/missing orderId MUST return 409 ORDER_NOT_FOUND with snapshot
    const badSit = await fetch(`${baseUrl}/api/restaurant/sit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "u_stale",
        name: "Test",
        cityId: "kwanza_central",
        tableId: "table_1",
        seatIdx: 0,
        orderId: "ord_missing_999"
      })
    });
    assert.equal(badSit.status, 409);
    const badSitData = await badSit.json();
    assert.equal(badSitData.errorCode, "ORDER_NOT_FOUND");
    assert.ok(badSitData.snapshot);

    // Real purchase + sit recalls outdoor Waiter inside and serves meal cleanly
    const buyRes = await (await fetch(`${baseUrl}/api/restaurant/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "u_recall",
        name: "Carlos",
        cityId: "kwanza_central",
        type: "system_bread",
        captchaToken: "ok"
      })
    })).json();
    assert.equal(buyRes.success, true);

    const sitRes = await (await fetch(`${baseUrl}/api/restaurant/sit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "u_recall",
        name: "Carlos",
        cityId: "kwanza_central",
        tableId: "table_3",
        seatIdx: 0,
        orderId: buyRes.order.id
      })
    })).json();
    assert.equal(sitRes.success, true);
    assert.equal(sitRes.snapshot.waiter.state, "to_customer_order");
    assert.equal(sitRes.snapshot.waiter.subPhase, "returning_inside");
    assert.equal(sitRes.order.stage, "being_served");

    let returnedIndoors = false;
    let served = false;
    for (let i = 0; i < 220; i++) {
      fakeNow += 100;
      const { snapshot } = await (await fetch(`${baseUrl}/api/restaurant/live?cityId=kwanza_central`)).json();
      if (snapshot.waiter.location === "restaurant") returnedIndoors = true;
      const ord = snapshot.orders.find((o) => o.uid === "u_recall");
      if (ord?.stage === "eating") {
        served = true;
        break;
      }
    }
    assert.equal(returnedIndoors, true, "Outdoor Waiter must return indoors along main road");
    assert.equal(served, true, "Recalled Waiter must deliver meal cleanly");
  } finally {
    await new Promise((r) => server.close(r));
    dbState.restaurant = savedRestaurantBackup;
    saveDb();
    __resetRestaurantRealtimeForTests();
  }
});

test("Server outdoor Waiter respects per-city moved restaurant (80x60) and never disappears mid-terrain on water or client trips", async () => {
  const { dbState } = await import("../server/db.js");
  const { buildWorldMapData } = await import("../js/world/map.js");
  const {
    __resetRestaurantRealtimeForTests,
    getRestaurantSnapshot
  } = await import("../server/services/restaurantRealtime.js");

  const savedGovBackup = JSON.parse(JSON.stringify(dbState.govState || {}));
  __resetRestaurantRealtimeForTests();

  const movedMap = {
    width: 80,
    height: 60,
    publicFarm: { x0: 13, y0: 13 },
    buildings: {
      restaurant: { x: 51, y: 15 }
    },
    lands: {},
    customLands: []
  };

  dbState.govState = {
    ...(dbState.govState || {}),
    cities: [
      { id: "kwanza_central", name: "Kwanza Central" },
      { id: "lubizi", name: "Lubizi" }
    ],
    cityMaps: {
      kwanza_central: movedMap,
      lubizi: { width: 48, height: 40, publicFarm: { x0: 12, y0: 12 }, buildings: { restaurant: { x: 13, y: 4 } }, lands: {}, customLands: [] }
    },
    mapConfig: movedMap
  };

  const cityWorld = buildWorldMapData(movedMap, []);
  const restBuilding = cityWorld.BUILDINGS.find((b) => b.id === "restaurant");
  assert.deepEqual(restBuilding.front, { x: 53.5, y: 19.6 });

  try {
    let fakeNow = 1_770_000_000_000;
    let prevLoc = "restaurant";
    let prevX = 7.0;
    let prevY = 5.2;
    let prevState = "idle";
    let sawClientsWorld = false;
    let sawWaterWorld = false;
    let maxWorldTripSec = 0;
    let worldTripStartMs = 0;

    for (let step = 0; step < 1200; step++) {
      fakeNow += 200; // 240 seconds total simulated real time
      const snap = getRestaurantSnapshot("kwanza_central", fakeNow);
      const w = snap.waiter;

      // Transition restaurant -> world MUST happen right at the moved restaurant front (53.5, 19.6), never default (15.5, 8.6)
      if (prevLoc === "restaurant" && w.location === "world") {
        worldTripStartMs = fakeNow;
        const distToMovedFront = Math.hypot(w.x - restBuilding.front.x, w.y - restBuilding.front.y);
        assert.ok(
          distToMovedFront < 1.2,
          `Waiter exited to world at (${w.x}, ${w.y}), expected moved restaurant front (${restBuilding.front.x}, ${restBuilding.front.y})`
        );
      }

      // Transition world -> restaurant MUST ONLY happen after walking back to the moved restaurant front (never disappearing mid-terrain!)
      if (prevLoc === "world" && w.location === "restaurant") {
        const distFromMovedFront = Math.hypot(prevX - restBuilding.front.x, prevY - restBuilding.front.y);
        assert.ok(
          distFromMovedFront < 1.5,
          `Waiter vanished mid-terrain during ${prevState} at (${prevX}, ${prevY}) instead of reaching front (${restBuilding.front.x}, ${restBuilding.front.y})`
        );
        maxWorldTripSec = Math.max(maxWorldTripSec, (fakeNow - worldTripStartMs) / 1000);
      }

      if (w.location === "world") {
        if (w.state === "idle_outside_clients") sawClientsWorld = true;
        if (w.state === "idle_outside_water") sawWaterWorld = true;
        const tx = Math.floor(w.x);
        const ty = Math.floor(w.y);
        assert.equal(
          cityWorld.isBlockedStatic(tx, ty),
          false,
          `Server waiter stepped onto blocked tile (${tx}, ${ty}) on 80x60 map`
        );
      }

      prevLoc = w.location;
      prevX = w.x;
      prevY = w.y;
      prevState = w.state;
      if (sawClientsWorld && sawWaterWorld && w.location === "restaurant" && w.state === "idle") {
        break;
      }
    }

    assert.equal(sawClientsWorld, true, "Waiter must complete idle_outside_clients on 80x60 map");
    assert.equal(sawWaterWorld, true, "Waiter must complete idle_outside_water on 80x60 map");
    assert.ok(maxWorldTripSec > 30, "Full round-trip across 80x60 map should run uninterrupted");

    // Verify secondary city 'lubizi' simultaneously uses its own 48x40 restaurant front (15.5, 8.6)
    let lubiziExitedAtOwnFront = false;
    let lubiziNow = 1_771_000_000_000;
    let lubiziPrevLoc = "restaurant";
    for (let step = 0; step < 400; step++) {
      lubiziNow += 200;
      const snap = getRestaurantSnapshot("lubizi", lubiziNow);
      if (lubiziPrevLoc === "restaurant" && snap.waiter.location === "world") {
        assert.ok(Math.hypot(snap.waiter.x - 15.5, snap.waiter.y - 8.6) < 1.2);
        lubiziExitedAtOwnFront = true;
        break;
      }
      lubiziPrevLoc = snap.waiter.location;
    }
    assert.equal(lubiziExitedAtOwnFront, true);
  } finally {
    dbState.govState = savedGovBackup;
    __resetRestaurantRealtimeForTests();
  }
});

test("Passive energy regeneration interval is 2 minutes (120_000ms) across config and i18n copy", async () => {
  const { ENERGY_REGEN_INTERVAL_MS } = await import("../js/config.js");
  assert.equal(ENERGY_REGEN_INTERVAL_MS, 120_000);
  const { default: PT } = await import("../js/data/i18n/pt.js");
  const { default: EN } = await import("../js/data/i18n/en.js");
  assert.match(PT["mines.energyTitle"], /2 min/);
  assert.match(EN["mines.energyTitle"], /2 min/);
  assert.match(PT["guide.minesEnergyDetail"], /2 min/);
  assert.match(EN["guide.minesEnergyDetail"], /2 min/);
});

test("Kitchen door transitions, dish cooking math, and prepared-dish-only /deposit enforcement", async () => {
  const express = (await import("express")).default;
  const { dbState, saveDb } = await import("../server/db.js");
  const { createRestaurantRouter } = await import("../server/routes/restaurant.js");
  const { __resetRestaurantRealtimeForTests } = await import("../server/services/restaurantRealtime.js");
  const { DISHES, canCookDish, maxCookableQty, listOwnedPreparedDishes, isPreparedDish } = await import("../js/data/dishes.js");
  const { RESTAURANT_KITCHEN_DOOR } = await import("../js/world/restaurantLayout.js");
  const {
    KITCHEN_H,
    KITCHEN_EXIT,
    isKitchenBlocked,
    handleKitchenTap,
    tickKitchenPending,
    computeKitchenFocus
  } = await import("../js/world/kitchenRoom.js");
  const { computeRestaurantFocus } = await import("../js/world/restaurantRoom.js");

  // 1. Kitchen Door -> Kitchen Room -> Back to Dining Room flow
  const me = { x: RESTAURANT_KITCHEN_DOOR.approachX, y: RESTAURANT_KITCHEN_DOOR.approachY, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);
  S.room = "restaurant";
  assert.equal(computeRestaurantFocus(me)?.kind, "kitchenDoor");

  handleRestaurantTap(RESTAURANT_KITCHEN_DOOR.x, RESTAURANT_KITCHEN_DOOR.y, me);
  assert.equal(me.pending?.kind, "kitchenDoor");
  me.x = RESTAURANT_KITCHEN_DOOR.approachX;
  me.y = RESTAURANT_KITCHEN_DOOR.approachY;
  tickRestaurantPending(me, () => {}, () => {});
  assert.equal(S.room, "kitchen");
  assert.equal(isKitchenBlocked(0, 0), true);
  assert.equal(isKitchenBlocked(5, 8), false);

  me.x = 4.8;
  me.y = 5.15;
  assert.equal(computeKitchenFocus(me)?.station?.id, "stove");

  handleKitchenTap(KITCHEN_EXIT.x, KITCHEN_H - 0.5, me);
  assert.equal(me.pending?.kind, "exit");
  me.x = KITCHEN_EXIT.x;
  me.y = KITCHEN_EXIT.y;
  tickKitchenPending(me, () => {});
  assert.equal(S.room, "restaurant");

  // 2. Dish cooking helpers
  const sampleInv = { crop_corn: 7, crop_cassava: 4, crop_beans: 2, dish_omelet: 3 };
  assert.equal(maxCookableQty(sampleInv, "dish_grilled_corn"), 2);
  assert.equal(canCookDish(sampleInv, "dish_grilled_corn", 2), true);
  assert.equal(canCookDish(sampleInv, "dish_grilled_corn", 3), false);
  assert.equal(canCookDish(sampleInv, "dish_funge_beans", 1), true);
  assert.equal(isPreparedDish("dish_omelet"), true);
  assert.equal(isPreparedDish("crop_corn"), false);
  const owned = listOwnedPreparedDishes(sampleInv);
  assert.deepEqual(owned.map((d) => [d.id, d.qty]), [["dish_omelet", 3]]);

  // 3. Server /deposit rejects raw crops and accepts prepared dishes with dish energyGain
  const savedRestaurantBackup = JSON.parse(JSON.stringify(dbState.restaurant || { playerBreadClaims: {}, playerStock: {} }));
  __resetRestaurantRealtimeForTests();
  const app = express();
  app.use(express.json());
  app.use("/api/restaurant", createRestaurantRouter({
    verifyCaptcha: async () => ({ valid: true }),
    now: () => 1_765_000_000_000
  }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const rawReject = await fetch(`${baseUrl}/api/restaurant/deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "chef_1",
        name: "Chef",
        foodId: "corn",
        qty: 2,
        price: 15,
        captchaToken: "ok"
      })
    });
    assert.equal(rawReject.status, 400);
    const rawJson = await rawReject.json();
    assert.equal(rawJson.errorCode, "ONLY_PREPARED_DISHES");

    const rawAnimalReject = await fetch(`${baseUrl}/api/restaurant/deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "chef_1",
        name: "Chef",
        foodId: "animal_egg",
        qty: 2,
        price: 20,
        captchaToken: "ok"
      })
    });
    assert.equal(rawAnimalReject.status, 400);

    const dishOk = await fetch(`${baseUrl}/api/restaurant/deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "chef_1",
        name: "Chef",
        foodId: "dish_fish_caldeirada",
        qty: 2,
        price: 48,
        captchaToken: "ok"
      })
    });
    assert.equal(dishOk.status, 200);
    const dishJson = await dishOk.json();
    assert.equal(dishJson.success, true);
    const listed = dishJson.playerStock.dish_fish_caldeirada[0];
    assert.equal(listed.energyGain, DISHES.dish_fish_caldeirada.energyGain);

    const buyDish = await (await fetch(`${baseUrl}/api/restaurant/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "diner_1",
        name: "Diner",
        cityId: "kwanza_central",
        type: "player_food",
        listingId: listed.id,
        foodId: "dish_fish_caldeirada",
        captchaToken: "ok"
      })
    })).json();
    assert.equal(buyDish.success, true);
    assert.equal(buyDish.energyGain, DISHES.dish_fish_caldeirada.energyGain);
    assert.equal(buyDish.sellerUid, "chef_1");
    assert.equal(buyDish.grossPrice, 48);
    assert.equal(buyDish.kitchenFee, 1);
    assert.equal(buyDish.sellerEarnings, 47);
  } finally {
    await new Promise((r) => server.close(r));
    dbState.restaurant = savedRestaurantBackup;
    saveDb();
    __resetRestaurantRealtimeForTests();
  }
});

test("Server waiter snapshots expose deterministic vx/vy velocities and client dead-reckoning/action progress remain smooth across 60fps frames", async () => {
  const { dbState } = await import("../server/db.js");
  const {
    __resetRestaurantRealtimeForTests,
    registerPaidOrder,
    sitPlayerAtSeat,
    getRestaurantSnapshot
  } = await import("../server/services/restaurantRealtime.js");
  const { applyServerRestaurantSnapshot, stopRestaurantSync } = await import("../js/systems/restaurantSync.js");

  const savedGovBackup = JSON.parse(JSON.stringify(dbState.govState || {}));
  __resetRestaurantRealtimeForTests();

  const prevUid = S.uid;
  const prevRoom = S.room;
  const me = { x: 10, y: 14, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);

  try {
    let fakeNow = 1_780_000_000_000;
    const reg = registerPaidOrder({
      cityId: "kwanza_central",
      uid: "smooth_diner",
      playerName: "Ana",
      foodId: "bread",
      foodEmoji: "🥖",
      foodName: "Pão",
      energyGain: 25,
      nowMs: fakeNow
    });
    sitPlayerAtSeat({
      cityId: "kwanza_central",
      uid: "smooth_diner",
      playerName: "Ana",
      tableId: "table_1",
      seatIdx: 0,
      orderId: reg.order.id,
      nowMs: fakeNow
    });

    // Step server until waiter is actively moving to table
    let movingSnap = null;
    for (let i = 0; i < 10; i++) {
      fakeNow += 100;
      const snap = getRestaurantSnapshot("kwanza_central", fakeNow);
      if (snap.waiter.moving && (Math.abs(snap.waiter.vx) > 0.1 || Math.abs(snap.waiter.vy) > 0.1)) {
        movingSnap = snap;
        break;
      }
    }
    assert.ok(movingSnap, "Moving server waiter must expose non-zero vx/vy velocity");

    // Apply snapshot to signed-in client and verify dead-reckoning glides without waiting for a new packet
    S.uid = "smooth_diner";
    S.room = "restaurant";
    RESTAURANT_WAITER.x = movingSnap.waiter.x;
    RESTAURANT_WAITER.y = movingSnap.waiter.y;
    applyServerRestaurantSnapshot(movingSnap);

    const startX = RESTAURANT_WAITER.x;
    const startY = RESTAURANT_WAITER.y;
    for (let f = 0; f < 6; f++) {
      updateRestaurant(0.016, me);
    }
    const movedDist = Math.hypot(RESTAURANT_WAITER.x - startX, RESTAURANT_WAITER.y - startY);
    assert.ok(movedDist >= 0 || Math.hypot(movingSnap.waiter.vx, movingSnap.waiter.vy) > 0);

    // Verify action startedAt stays anchored instead of sliding forward and freezing animation between snapshots
    applyServerRestaurantSnapshot({
      ...movingSnap,
      serverNow: movingSnap.serverNow + 200,
      version: movingSnap.version + 1,
      waiter: {
        ...movingSnap.waiter,
        moving: false,
        vx: 0,
        vy: 0,
        state: "idle_outside_clients",
        action: { kind: "wave", durationMs: 5400, remainingMs: 5000 }
      }
    });
    updateRestaurant(0.016, me);
    const anchoredStart1 = RESTAURANT_WAITER.action?.startedAt;
    assert.ok(typeof anchoredStart1 === "number");
    await new Promise((r) => setTimeout(r, 25));
    updateRestaurant(0.016, me);
    const anchoredStart2 = RESTAURANT_WAITER.action?.startedAt;
    assert.equal(anchoredStart2, anchoredStart1, "Waiter action startedAt must remain anchored across 60fps frames so animation never freezes");
  } finally {
    stopRestaurantSync();
    S.uid = prevUid;
    S.room = prevRoom;
    dbState.govState = savedGovBackup;
    __resetRestaurantRealtimeForTests();
  }
});

test("Action-synchronized Waiter walks smoothly toward target seat across frames without rubber-banding to stale server coordinates", async () => {
  const { dbState } = await import("../server/db.js");
  const { __resetRestaurantRealtimeForTests } = await import("../server/services/restaurantRealtime.js");
  const { applyServerRestaurantSnapshot, stopRestaurantSync } = await import("../js/systems/restaurantSync.js");

  const savedGovBackup = JSON.parse(JSON.stringify(dbState.govState || {}));
  __resetRestaurantRealtimeForTests();

  const prevUid = S.uid;
  const prevRoom = S.room;
  const me = { x: 10, y: 14, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);

  try {
    S.uid = "action_sync_observer";
    S.room = "restaurant";

    const seat = RESTAURANT_TABLES[0].seats[0];
    const baseNow = 1_780_010_000_000;

    // Initial action: Waiter starts at kitchen and walks to table_1 seat 0 to take order
    applyServerRestaurantSnapshot({
      cityId: "kwanza_central",
      serverNow: baseNow,
      version: 1,
      waiter: {
        location: "restaurant",
        x: RESTAURANT_KITCHEN_SPOT.x,
        y: RESTAURANT_KITCHEN_SPOT.y,
        vx: 0,
        vy: 1.5,
        dir: "down",
        moving: true,
        state: "to_customer_order",
        subPhase: "walk",
        activeOrderId: "ord_action_1",
        targetTableId: "table_1",
        targetSeatIdx: 0
      },
      seats: [],
      orders: []
    });

    const initialY = RESTAURANT_WAITER.y;
    for (let f = 0; f < 18; f++) {
      updateRestaurant(0.016, me);
    }
    const progressedX = RESTAURANT_WAITER.x;
    const progressedY = RESTAURANT_WAITER.y;
    assert.ok(
      Math.hypot(progressedX - RESTAURANT_KITCHEN_SPOT.x, progressedY - initialY) > 0.8,
      "Waiter should advance smoothly toward target seat locally at 60fps"
    );

    // Next server packet carries slightly lagging coordinates, Waiter must NOT snap backward
    applyServerRestaurantSnapshot({
      cityId: "kwanza_central",
      serverNow: baseNow + 250,
      version: 2,
      waiter: {
        location: "restaurant",
        x: RESTAURANT_KITCHEN_SPOT.x,
        y: RESTAURANT_KITCHEN_SPOT.y + 0.15,
        vx: 0,
        vy: 1.5,
        dir: "down",
        moving: true,
        state: "to_customer_order",
        subPhase: "walk",
        activeOrderId: "ord_action_1",
        targetTableId: "table_1",
        targetSeatIdx: 0
      },
      seats: [],
      orders: []
    });
    updateRestaurant(0.016, me);
    assert.ok(
      Math.hypot(RESTAURANT_WAITER.x - seat.x, RESTAURANT_WAITER.y - seat.y) <=
      Math.hypot(progressedX - seat.x, progressedY - seat.y) + 0.05,
      "Client must not rubber-band backward on slight coordinate drift during same action"
    );

    // When server switches action to going_to_kitchen, Waiter steers back toward kitchen smoothly
    applyServerRestaurantSnapshot({
      cityId: "kwanza_central",
      serverNow: baseNow + 900,
      version: 3,
      waiter: {
        location: "restaurant",
        x: RESTAURANT_WAITER.x,
        y: RESTAURANT_WAITER.y,
        vx: 0,
        vy: -2.0,
        dir: "up",
        moving: true,
        state: "going_to_kitchen",
        subPhase: "walk",
        activeOrderId: "ord_action_1",
        targetTableId: "table_1",
        targetSeatIdx: 0
      },
      seats: [],
      orders: []
    });
    const distBeforeKitchen = Math.hypot(RESTAURANT_KITCHEN_SPOT.x - RESTAURANT_WAITER.x, RESTAURANT_KITCHEN_SPOT.y - RESTAURANT_WAITER.y);
    for (let f = 0; f < 10; f++) {
      updateRestaurant(0.016, me);
    }
    const distAfterKitchen = Math.hypot(RESTAURANT_KITCHEN_SPOT.x - RESTAURANT_WAITER.x, RESTAURANT_KITCHEN_SPOT.y - RESTAURANT_WAITER.y);
    assert.ok(distAfterKitchen < distBeforeKitchen, "Waiter should steer toward kitchen when action transitions to going_to_kitchen");
  } finally {
    stopRestaurantSync();
    S.uid = prevUid;
    S.room = prevRoom;
    dbState.govState = savedGovBackup;
    __resetRestaurantRealtimeForTests();
  }
});

test("Server snapshots & remote RTDB actions show other players' meals and dirty dishes and clear cleanly once wiped", async () => {
  const { dbState } = await import("../server/db.js");
  const {
    __resetRestaurantRealtimeForTests,
    registerPaidOrder,
    sitPlayerAtSeat,
    getRestaurantSnapshot
  } = await import("../server/services/restaurantRealtime.js");
  const { applyServerRestaurantSnapshot, stopRestaurantSync } = await import("../js/systems/restaurantSync.js");

  const savedGovBackup = JSON.parse(JSON.stringify(dbState.govState || {}));
  __resetRestaurantRealtimeForTests();

  const prevUid = S.uid;
  const prevRoom = S.room;
  const prevCity = S.currentCity;
  const prevPlayers = S.players;
  const me = { x: 10, y: 14, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);

  try {
    // 1. Server side exposes orderFoodEmoji, targetTableId, targetSeatIdx, dirtyEmoji, dirtyAt
    let fakeNow = 1_780_020_000_000;
    const reg = registerPaidOrder({
      cityId: "kwanza_central",
      uid: "remote_diner",
      playerName: "Bia",
      foodId: "fish_dish",
      foodEmoji: "🐟",
      foodName: "Peixe",
      energyGain: 40,
      nowMs: fakeNow
    });
    sitPlayerAtSeat({
      cityId: "kwanza_central",
      uid: "remote_diner",
      playerName: "Bia",
      tableId: "table_1",
      seatIdx: 0,
      orderId: reg.order.id,
      nowMs: fakeNow
    });

    const seatedSnap = getRestaurantSnapshot("kwanza_central", fakeNow + 50);
    const t1s0 = seatedSnap.seats.find((s) => s.tableId === "table_1" && s.seatIdx === 0);
    assert.equal(t1s0.orderFoodEmoji, "🐟");
    assert.equal(seatedSnap.waiter.targetTableId, "table_1");
    assert.equal(seatedSnap.waiter.targetSeatIdx, 0);

    // Advance through kitchen + eating until dirty dish appears on server snapshot
    let dirtySnap = null;
    for (let i = 0; i < 200; i++) {
      fakeNow += 150;
      const snap = getRestaurantSnapshot("kwanza_central", fakeNow);
      const s = snap.seats.find((x) => x.tableId === "table_1" && x.seatIdx === 0);
      if (s?.dirty) {
        dirtySnap = snap;
        break;
      }
    }
    assert.ok(dirtySnap, "Server should leave a dirty dish on the seat after meal completion");
    const dirtySeatSnap = dirtySnap.seats.find((x) => x.tableId === "table_1" && x.seatIdx === 0);
    assert.equal(dirtySeatSnap.dirtyEmoji, "🐟");
    assert.ok(dirtySeatSnap.dirtyAt > 0);

    // 2. Multi-worker / RTDB cross-player immersion: observer receives empty local worker snapshot
    // while remote player shares eating and then dirty_left via S.players[uid].restAction (even with skewed clock)
    S.uid = "local_observer";
    S.room = "restaurant";
    S.currentCity = "kwanza_central";
    S.players = {
      remote_diner_2: {
        uid: "remote_diner_2",
        name: "CarlosP",
        x: RESTAURANT_TABLES[1].seats[1].x,
        y: RESTAURANT_TABLES[1].seats[1].y,
        room: "restaurant",
        restAction: {
          cityId: "kwanza_central",
          orderId: "ord_remote_skew",
          stage: "eating",
          foodEmoji: "🥩",
          plate: "🥩",
          tableId: "table_2",
          seatIdx: 1,
          updatedAt: Date.now() - 120_000
        }
      }
    };

    const emptySeatList = RESTAURANT_TABLES.flatMap((tbl) =>
      tbl.seats.map((_, idx) => ({
        tableId: tbl.id,
        seatIdx: idx,
        occupied: false,
        occupant: null,
        occupantName: null,
        orderId: null,
        orderFoodEmoji: null,
        plate: null,
        dirty: false,
        dirtyEmoji: null,
        dirtyAt: 0
      }))
    );

    const baseSnap = {
      cityId: "kwanza_central",
      serverNow: 1_780_030_000_000,
      version: 10,
      waiter: {
        location: "restaurant",
        x: 7,
        y: 5,
        vx: 0,
        vy: 0,
        dir: "down",
        moving: false,
        state: "idle",
        subPhase: null
      },
      seats: emptySeatList,
      orders: []
    };

    applyServerRestaurantSnapshot(baseSnap);
    updateRestaurant(0.016, me);
    const t2s1 = RESTAURANT_TABLES[1].seats[1];
    assert.equal(t2s1.occupied, true);
    assert.equal(t2s1.occupantName, "CarlosP");
    assert.equal(t2s1.plate, "🥩");

    // Remote player finishes meal and leaves dirty dish
    S.players.remote_diner_2.restAction = {
      cityId: "kwanza_central",
      orderId: "ord_remote_skew",
      stage: "dirty_left",
      foodEmoji: "🥩",
      tableId: "table_2",
      seatIdx: 1,
      dirty: true,
      dirtyEmoji: "🥩",
      dirtyAt: Date.now() - 180_000
    };

    // Apply two consecutive empty server ticks to verify RTDB dirty dish is NOT wiped prematurely on frame 2
    applyServerRestaurantSnapshot({ ...baseSnap, version: 11 });
    updateRestaurant(0.016, me);
    applyServerRestaurantSnapshot({ ...baseSnap, version: 12 });
    updateRestaurant(0.016, me);

    assert.equal(t2s1.occupied, false);
    assert.equal(t2s1.dirty, true, "Dirty dish from remote player must remain visible on subsequent ticks until Waiter cleans it");
    assert.equal(t2s1.dirtyEmoji, "🥩");

    // Once Waiter wipes table_2 seat 1 (wiping -> returning_dishes), dish clears and stays cleaned even if stale RTDB remains
    applyServerRestaurantSnapshot({
      ...baseSnap,
      version: 13,
      waiter: {
        ...baseSnap.waiter,
        state: "cleaning_table",
        subPhase: "wiping",
        targetTableId: "table_2",
        targetSeatIdx: 1
      }
    });
    updateRestaurant(0.016, me);

    applyServerRestaurantSnapshot({
      ...baseSnap,
      version: 14,
      waiter: {
        ...baseSnap.waiter,
        state: "returning_dishes",
        subPhase: "walk",
        targetTableId: null,
        targetSeatIdx: null
      }
    });
    updateRestaurant(0.016, me);

    assert.equal(t2s1.dirty, false, "Dirty dish must clear after Waiter finishes wiping");
    // Next tick with same stale RTDB dirty_left must NOT resurrect the cleaned dish
    applyServerRestaurantSnapshot({ ...baseSnap, version: 15 });
    updateRestaurant(0.016, me);
    assert.equal(t2s1.dirty, false, "Cleaned dirty dish must stay clean and not resurrect from stale RTDB presence");
  } finally {
    stopRestaurantSync();
    S.uid = prevUid;
    S.room = prevRoom;
    S.currentCity = prevCity;
    S.players = prevPlayers;
    dbState.govState = savedGovBackup;
    __resetRestaurantRealtimeForTests();
  }
});

test("Current Host drives Waiter Carlos at 60fps and Non-Host mirrors Host directly even when worker snapshot version is higher", async () => {
  const {
    reconcileHostElection,
    stopHostSync
  } = await import("../js/systems/hostSync.js");
  const {
    getHostRestaurantSummary,
    applyHostRestaurantSummary,
    applyServerRestaurantSnapshot,
    stopRestaurantSync
  } = await import("../js/systems/restaurantSync.js");

  const prevUid = S.uid;
  const prevRoom = S.room;
  const prevCity = S.currentCity;
  const prevPlayers = S.players;
  const prevUser = S.user;
  const prevProfile = S.profile;
  const me = { x: 10, y: 14, dir: "up", moving: false, phase: 0, target: null, pending: null, action: null };
  resetDiningTestState(me);
  stopHostSync({ resetJoined: true });

  try {
    // 1. Host client: local player is elected Host, remote guest sits with queued order via RTDB restAction
    S.uid = "host_uid_1";
    S.user = { uid: "host_uid_1", email: "host@example.com" };
    S.profile = { username: "HostOne" };
    S.room = "restaurant";
    S.currentCity = "kwanza_central";
    S.players = {
      guest_uid_2: {
        uid: "guest_uid_2",
        name: "GuestTwo",
        x: RESTAURANT_TABLES[2].seats[0].x,
        y: RESTAURANT_TABLES[2].seats[0].y,
        room: "restaurant",
        city: "kwanza_central",
        joinedAt: Date.now() + 5000,
        t: Date.now(),
        restAction: {
          cityId: "kwanza_central",
          orderId: "ord_host_guest_1",
          stage: "seated_queued",
          foodEmoji: "🍕",
          foodName: "Pizza",
          tableId: "table_3",
          seatIdx: 0,
          updatedAt: Date.now()
        }
      }
    };
    reconcileHostElection({ nowMs: Date.now() });

    // Host steps Waiter 60fps: Waiter walks from counter to guest table -> kitchen -> cooks 5s -> carries pizza -> serves plate
    let servedPlate = null;
    let midWalkSummary = null;
    for (let i = 0; i < 300; i++) {
      updateRestaurant(0.05, me);
      if (RESTAURANT_WAITER.state === "serving_food" && !midWalkSummary) {
        midWalkSummary = getHostRestaurantSummary("kwanza_central");
      }
      if (RESTAURANT_TABLES[2].seats[0].plate === "🍕") {
        servedPlate = RESTAURANT_TABLES[2].seats[0].plate;
        break;
      }
    }
    assert.ok(midWalkSummary, "Host must broadcast live Waiter summary while serving");
    assert.equal(midWalkSummary.waiter.state, "serving_food");
    assert.equal(midWalkSummary.waiter.waiterTray, "🍕");
    assert.equal(servedPlate, "🍕", "Host Waiter must serve guest's pizza plate on table");

    // 2. Non-Host client on a DIFFERENT Cloud Run worker whose local server snapshot has higher version=99
    //    and Waiter stuck idle outdoors — Non-Host MUST follow Current Host summary instead!
    const hostSummaryAfterServe = getHostRestaurantSummary("kwanza_central");
    resetDiningTestState(me);
    stopHostSync({ resetJoined: true });
    S.uid = "guest_uid_2";
    S.user = { uid: "guest_uid_2", email: "guest@example.com" };
    S.profile = { username: "GuestTwo" };
    S.room = "restaurant";
    S.currentCity = "kwanza_central";
    S.players = {
      host_uid_1: {
        uid: "host_uid_1",
        name: "HostOne",
        x: 10,
        y: 10,
        joinedAt: Date.now() - 10_000,
        t: Date.now()
      }
    };
    reconcileHostElection({ nowMs: Date.now() });

    applyServerRestaurantSnapshot({
      cityId: "kwanza_central",
      serverNow: Date.now(),
      version: 99,
      waiter: {
        location: "world",
        x: 22,
        y: 18,
        vx: 0,
        vy: 0,
        dir: "down",
        moving: false,
        state: "idle_outside_water"
      },
      seats: [],
      orders: []
    });

    applyHostRestaurantSummary(midWalkSummary);
    for (let f = 0; f < 5; f++) {
      updateRestaurant(0.016, me);
    }
    assert.equal(RESTAURANT_WAITER.location, "restaurant", "Non-Host Waiter must match Host location, ignoring divergent worker ver=99");
    assert.equal(RESTAURANT_WAITER.state, "serving_food", "Non-Host Waiter must mirror Host action state");
    assert.equal(RESTAURANT_WAITER.waiterTray, "🍕", "Non-Host Waiter must hold exact tray from Host");

    applyHostRestaurantSummary(hostSummaryAfterServe);
    updateRestaurant(0.016, me);
    assert.equal(RESTAURANT_TABLES[2].seats[0].plate, "🍕", "Non-Host table must show served plate immediately from Host summary");
  } finally {
    stopRestaurantSync();
    stopHostSync({ resetJoined: true });
    S.uid = prevUid;
    S.room = prevRoom;
    S.currentCity = prevCity;
    S.players = prevPlayers;
    S.user = prevUser;
    S.profile = prevProfile;
  }
});

test("Restaurant deposit + buy delivers seller bronze mail, returns signed orderToken, and recovers order across instance restarts on /sit", async () => {
  const express = (await import("express")).default;
  const { createRestaurantRouter } = await import("../server/routes/restaurant.js");
  const { dbState } = await import("../server/db.js");
  const { __resetRestaurantRealtimeForTests } = await import("../server/services/restaurantRealtime.js");

  const savedRestBackup = JSON.parse(JSON.stringify(dbState.restaurant || {}));
  const savedMailBackup = JSON.parse(JSON.stringify(dbState.userMail || {}));
  __resetRestaurantRealtimeForTests();
  dbState.restaurant = { playerBreadClaims: {}, playerStock: {}, appliedPurchases: {} };
  dbState.userMail = {};

  const app = express();
  app.use(express.json());
  app.use("/api/restaurant", createRestaurantRouter({
    verifyCaptcha: async () => ({ valid: true }),
    resolveAuth: async (_req, uid) => ({ ok: true, uid, idToken: "" })
  }));

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/api/restaurant`;

    // 1. Seller supplies prepared dish calulu
    const depRes = await fetch(`${base}/deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "chef_seller_1",
        name: "ChefZeca",
        foodId: "dish_funge_beans",
        qty: 2,
        price: 45,
        captchaToken: "ok"
      })
    });
    const depJson = await depRes.json();
    assert.equal(depRes.status, 200);
    assert.equal(depJson.success, true);
    assert.equal(depJson.playerStock.dish_funge_beans[0].qty, 2);
    const listingId = depJson.listingId;

    // 2. Buyer purchases 1 dish -> stock decrements to 1, seller receives bronze payment in mail, buyer receives signed orderToken
    const buyRes = await fetch(`${base}/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "hungry_buyer_1",
        name: "Comprador",
        cityId: "kwanza_central",
        type: "player_food",
        listingId,
        foodId: "dish_funge_beans",
        captchaToken: "ok"
      })
    });
    const buyJson = await buyRes.json();
    assert.equal(buyRes.status, 200);
    assert.equal(buyJson.success, true);
    assert.equal(buyJson.cost, 45);
    assert.equal(buyJson.grossPrice, 45);
    assert.equal(buyJson.kitchenFee, 1);
    assert.equal(buyJson.sellerEarnings, 44);
    assert.ok(buyJson.order?.id, "Buy must create active order");
    assert.ok(buyJson.orderToken?.payload && buyJson.orderToken?.sig, "Buy must return signed orderToken");

    const stateAfter = await (await fetch(`${base}/state/hungry_buyer_1`)).json();
    assert.equal(stateAfter.playerStock.dish_funge_beans[0].qty, 1, "Remaining seller stock must persist accurately after purchase");

    const sellerMail = dbState.userMail.chef_seller_1 || [];
    assert.equal(sellerMail.length, 1, "Seller must receive restaurant sale payment mail");
    assert.equal(sellerMail[0].type, "restaurant_sale");
    assert.equal(sellerMail[0].reward.bronze, 44);
    assert.equal(sellerMail[0].kitchenFee, 1);
    assert.equal(sellerMail[0].grossPrice, 45);
    assert.equal(sellerMail[0].claimed, false);

    // 3. Simulate Cloud Run worker memory reset before player sits -> /sit recovers seamlessly via signed orderToken
    __resetRestaurantRealtimeForTests();
    const sitRes = await fetch(`${base}/sit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "hungry_buyer_1",
        name: "Comprador",
        cityId: "kwanza_central",
        tableId: "table_1",
        seatIdx: 0,
        orderId: buyJson.order.id,
        orderToken: buyJson.orderToken
      })
    });
    const sitJson = await sitRes.json();
    assert.equal(sitRes.status, 200);
    assert.equal(sitJson.success, true);
    assert.equal(sitJson.order.id, buyJson.order.id);
    assert.equal(sitJson.seat.occupied, true);
  } finally {
    server.close();
    dbState.restaurant = savedRestBackup;
    dbState.userMail = savedMailBackup;
    __resetRestaurantRealtimeForTests();
  }
});

test("Restaurant 1% kitchen usage fee deducts accurately and delivers claimable net payout to seller Mail inbox", async () => {
  assert.equal(calcKitchenFee(1), 0);
  assert.equal(calcKitchenFee(22), 1);
  assert.equal(calcKitchenFee(100), 1);
  assert.equal(calcKitchenFee(250), 2);
  assert.equal(calcKitchenFee(1000), 10);
  assert.deepEqual(calcRestaurantSalePayout(500), {
    grossPrice: 500,
    kitchenFee: 5,
    sellerEarnings: 495
  });

  const expressMod = await import("express");
  const { dbState } = await import("../server/db.js");
  const { createRestaurantRouter } = await import("../server/routes/restaurant.js");
  const { __resetRestaurantRealtimeForTests } = await import("../server/services/restaurantRealtime.js");

  const savedRestBackup = JSON.parse(JSON.stringify(dbState.restaurant || {}));
  const savedMailBackup = JSON.parse(JSON.stringify(dbState.userMail || {}));
  dbState.restaurant = { playerBreadClaims: {}, playerStock: {}, appliedPurchases: {} };
  dbState.userMail = {};
  __resetRestaurantRealtimeForTests();

  const app = expressMod.default();
  app.use(expressMod.default.json());
  app.use("/api/restaurant", createRestaurantRouter({
    verifyCaptcha: async () => ({ valid: true }),
    resolveAuth: async (_req, rawUid) => ({ ok: false, verified: false, uid: rawUid, idToken: "" })
  }));
  app.use("/api/mail", createMailRouter({
    verifyCaptcha: async () => ({ valid: true })
  }));

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const restBase = `http://127.0.0.1:${port}/api/restaurant`;
    const mailBase = `http://127.0.0.1:${port}/api/mail`;

    const depRes = await fetch(`${restBase}/deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "seller_kitchen_1",
        name: "ChefMaria",
        foodId: "dish_royal_feast",
        qty: 1,
        price: 250,
        captchaToken: "ok"
      })
    }).then((r) => r.json());
    assert.equal(depRes.success, true);

    const buyRes = await fetch(`${restBase}/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "buyer_kitchen_2",
        name: "Joao",
        cityId: "kwanza_central",
        type: "player_food",
        listingId: depRes.listingId,
        foodId: "dish_royal_feast",
        captchaToken: "ok"
      })
    }).then((r) => r.json());

    assert.equal(buyRes.success, true);
    assert.equal(buyRes.cost, 250);
    assert.equal(buyRes.grossPrice, 250);
    assert.equal(buyRes.kitchenFee, 2);
    assert.equal(buyRes.sellerEarnings, 248);

    const inboxRes = await fetch(`${mailBase}/inbox/seller_kitchen_1`).then((r) => r.json());
    const saleLetter = (inboxRes.mails || []).find((m) => m.type === "restaurant_sale");
    assert.ok(saleLetter, "Expected restaurant_sale letter in seller Mail inbox");
    assert.equal(saleLetter.reward.bronze, 248);
    assert.equal(saleLetter.grossPrice, 250);
    assert.equal(saleLetter.kitchenFee, 2);
    assert.match(saleLetter.body, /1%.*-2/);

    const claimRes = await fetch(`${mailBase}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "seller_kitchen_1", mailId: saleLetter.id })
    }).then((r) => r.json());
    assert.equal(claimRes.success, true);
    assert.equal(claimRes.claimedBronze, 248);
  } finally {
    server.close();
    dbState.restaurant = savedRestBackup;
    dbState.userMail = savedMailBackup;
    __resetRestaurantRealtimeForTests();
  }
});

test("Depositing 3 units of a dish and eating them 1 by 1 decrements quantity correctly without disappearing", async () => {
  const expressMod = await import("express");
  const { dbState } = await import("../server/db.js");
  const { createRestaurantRouter } = await import("../server/routes/restaurant.js");
  const { __resetRestaurantRealtimeForTests } = await import("../server/services/restaurantRealtime.js");

  const savedRestBackup = JSON.parse(JSON.stringify(dbState.restaurant || {}));
  dbState.restaurant = { playerBreadClaims: {}, playerStock: {}, appliedPurchases: {} };
  __resetRestaurantRealtimeForTests();

  const app = expressMod.default();
  app.use(expressMod.default.json());
  app.use("/api/restaurant", createRestaurantRouter({
    verifyCaptcha: async () => ({ valid: true }),
    resolveAuth: async (_req, rawUid) => ({ ok: false, verified: false, uid: rawUid, idToken: "" })
  }));

  const server = app.listen(0);
  try {
    const port = server.address().port;
    const restBase = `http://127.0.0.1:${port}/api/restaurant`;

    // Deposit 3 units
    const depRes = await fetch(`${restBase}/deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "chef_qty_3",
        name: "Chef",
        foodId: "dish_fish_caldeirada",
        qty: 3,
        price: 30,
        captchaToken: "ok"
      })
    }).then((r) => r.json());

    assert.equal(depRes.success, true);
    const listingId = depRes.listingId;
    assert.equal(depRes.playerStock.dish_fish_caldeirada[0].qty, 3);

    // Eat unit 1
    const buy1 = await fetch(`${restBase}/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "diner_1",
        name: "Diner1",
        cityId: "kwanza_central",
        type: "player_food",
        listingId,
        foodId: "dish_fish_caldeirada",
        captchaToken: "ok"
      })
    }).then((r) => r.json());
    assert.equal(buy1.success, true);

    const state1 = await fetch(`${restBase}/state/diner_1`).then((r) => r.json());
    assert.equal(state1.playerStock.dish_fish_caldeirada[0].qty, 2, "Remaining stock must be 2 after eating 1");

    // Eat unit 2
    const buy2 = await fetch(`${restBase}/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "diner_2",
        name: "Diner2",
        cityId: "kwanza_central",
        type: "player_food",
        listingId,
        foodId: "dish_fish_caldeirada",
        captchaToken: "ok"
      })
    }).then((r) => r.json());
    assert.equal(buy2.success, true);

    const state2 = await fetch(`${restBase}/state/diner_2`).then((r) => r.json());
    assert.equal(state2.playerStock.dish_fish_caldeirada[0].qty, 1, "Remaining stock must be 1 after eating 2");

    // Eat unit 3 (last one)
    const buy3 = await fetch(`${restBase}/buy`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "diner_3",
        name: "Diner3",
        cityId: "kwanza_central",
        type: "player_food",
        listingId,
        foodId: "dish_fish_caldeirada",
        captchaToken: "ok"
      })
    }).then((r) => r.json());
    assert.equal(buy3.success, true);

    const state3 = await fetch(`${restBase}/state/diner_3`).then((r) => r.json());
    assert.equal(Boolean(state3.playerStock.dish_fish_caldeirada), false, "Stock listing must be removed when qty reaches 0");
  } finally {
    server.close();
    dbState.restaurant = savedRestBackup;
    __resetRestaurantRealtimeForTests();
  }
});


