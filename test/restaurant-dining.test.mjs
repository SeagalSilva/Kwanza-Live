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

function resetDiningTestState(me) {
  for (const tbl of RESTAURANT_TABLES) {
    for (const seat of tbl.seats) {
      seat.occupied = false;
      seat.occupant = null;
      seat.plate = null;
      seat.dirty = false;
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
