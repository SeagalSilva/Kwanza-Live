import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import express from "express";

// Provide a minimal stub for browser-only Firebase CDN imports when loading js/systems/casino.js in Node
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

// Minimal globals needed by i18n/toast in Node
if (typeof globalThis.document === "undefined") {
  globalThis.document = {
    documentElement: { lang: "pt", setAttribute: () => {}, classList: { add: () => {}, toggle: () => {} } },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
}
if (typeof globalThis.localStorage === "undefined") {
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
}

const { default: casinoRouter } = await import("../server/routes/casino.js");
const { dbState, saveDb } = await import("../server/db.js");
const { evaluateSlotSpin, SLOT_MACHINES } = await import("../server/slotEngine.js");
const { S, resetState } = await import("../js/state.js");
const { on } = await import("../js/bus.js");
const {
  syncCasinoState,
  occupySlotMachine,
  releaseSlotMachine,
  spinSlotMachine,
  spinRoulette,
  forfeitRouletteFreeSpins,
  __setCasinoTestDeps,
  __resetCasinoSyncStateForTests
} = await import("../js/systems/casino.js");

function makeDeferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function startCasinoServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/casino", casinoRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((r) => server.close(r))
  };
}

test("Stale syncCasinoState poll never wipes slot or roulette free spins gained during a spin", async () => {
  resetState();
  __resetCasinoSyncStateForTests();
  S.uid = "u_race_test";
  S.profile = { username: "Tester" };
  S.save.wallet.bronze = 1000;

  let casinoEmitCount = 0;
  const off = on("casino", () => { casinoEmitCount += 1; });

  const staleStateGate = makeDeferred();
  let stateCallCount = 0;

  const mockFetch = async (url) => {
    if (url.startsWith("/api/casino/state")) {
      stateCallCount++;
      const callIdx = stateCallCount;
      if (callIdx === 1) {
        await staleStateGate.promise;
        return new Response(JSON.stringify({
          machines: {},
          roulette: { freeSpins: 0, lockedBet: 0 },
          slotSession: { machineId: "slot_9", freeSpins: 0, lockedBet: 0, mode: null },
          recentWins: []
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        machines: { slot_9: { uid: S.uid, name: "Tester" } },
        roulette: { freeSpins: 2, lockedBet: 5 },
        slotSession: { machineId: "slot_9", freeSpins: 10, lockedBet: 5, mode: "scatter" },
        recentWins: []
      }), { status: 200 });
    }
    if (url === "/api/casino/slot/validate-spin") {
      return new Response(JSON.stringify({
        allowed: true, txId: "tx_slot_1", bet: 5, cost: 5, isFreeSpin: false, freeSpins: 0, mode: null
      }), { status: 200 });
    }
    if (url === "/api/casino/slot/spin") {
      return new Response(JSON.stringify({
        success: true,
        machineId: "slot_9",
        set: 3,
        bet: 5,
        wasFreeSpin: false,
        win: false,
        payout: 0,
        payoutId: null,
        grid: [["💠", "💎", "💠", "👑", "💠"], ["💎", "💍", "🔮", "🧿", "✨"], ["👑", "✨", "💎", "🔮", "💍"]],
        wildMults: [[1,1,1,1,1],[1,1,1,1,1],[1,1,1,1,1]],
        winningLines: [],
        freeSpinsAdded: 10,
        freeSpinType: "scatter",
        bonusCount: 0,
        scatterCount: 3,
        session: { machineId: "slot_9", freeSpins: 10, lockedBet: 5, mode: "scatter" }
      }), { status: 200 });
    }
    if (url === "/api/casino/roulette/validate-spin") {
      return new Response(JSON.stringify({
        allowed: true, txId: "tx_roul_1", bet: 5, cost: 5, isFreeSpin: false, freeSpins: 0, lockedBet: 0
      }), { status: 200 });
    }
    if (url === "/api/casino/roulette/spin") {
      return new Response(JSON.stringify({
        success: true,
        bet: 5,
        wasFreeSpin: false,
        mainIndex: 3,
        mainSlice: { index: 3, type: "free_spin_2" },
        bonusSlice: null,
        superSlice: null,
        payout: 0,
        payoutId: null,
        freeSpinsAdded: 2,
        session: { freeSpins: 2, lockedBet: 5 }
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  __setCasinoTestDeps({ fetchImpl: mockFetch, commitImpl: async () => true });

  try {
    const stalePoll = syncCasinoState();

    const slotRes = await spinSlotMachine("slot_9", 5);
    assert.ok(slotRes);
    await slotRes.settle();
    assert.equal(S.casino.slotSession.freeSpins, 10);
    assert.equal(S.casino.slotSession.mode, "scatter");

    staleStateGate.resolve();
    await stalePoll;

    assert.equal(S.casino.slotSession.freeSpins, 10);
    assert.equal(S.casino.slotSession.mode, "scatter");

    await syncCasinoState();
    const emitsAfterFresh = casinoEmitCount;
    await syncCasinoState();
    assert.equal(casinoEmitCount, emitsAfterFresh);

    const roulRes = await spinRoulette(5);
    assert.ok(roulRes);
    await roulRes.settle();
    assert.equal(S.casino.roulette.freeSpins, 2);

    await forfeitRouletteFreeSpins();
    assert.equal(S.casino.roulette.freeSpins, 0);
  } finally {
    off();
    __setCasinoTestDeps();
    __resetCasinoSyncStateForTests();
    resetState();
  }
});

test("Server slot occupy returns active slotSession and queued release never overwrites a newer occupy", async () => {
  const srv = await startCasinoServer();
  const uid = `u_cas_seq_${Date.now()}`;
  const prevCasino = dbState.casino ? JSON.parse(JSON.stringify(dbState.casino)) : null;

  resetState();
  __resetCasinoSyncStateForTests();
  S.uid = uid;
  S.profile = { username: "SeqPlayer" };
  S.save.wallet.bronze = 500;

  const slowReleaseGate = makeDeferred();
  const realFetch = globalThis.fetch;
  __setCasinoTestDeps({
    fetchImpl: async (url, init) => {
      if (url === "/api/casino/slot/release") {
        await slowReleaseGate.promise;
      }
      return realFetch(`${srv.baseUrl}${url}`, init);
    },
    commitImpl: async () => true
  });

  try {
    if (dbState.casino?.machines) {
      delete dbState.casino.machines.slot_9;
      delete dbState.casino.machines.slot_10;
    }
    dbState.casino.slotSessions[uid] = {
      machineId: "slot_9",
      freeSpins: 8,
      lockedBet: 10,
      mode: "bonus"
    };

    const ok = await occupySlotMachine("slot_9");
    assert.equal(ok, true);
    assert.equal(S.casino.slotSession.machineId, "slot_9");
    assert.equal(S.casino.slotSession.freeSpins, 8);
    assert.equal(S.casino.slotSession.mode, "bonus");

    const relPromise = releaseSlotMachine("slot_9");
    const reOccupyPromise = occupySlotMachine("slot_10");
    slowReleaseGate.resolve();
    await Promise.all([relPromise, reOccupyPromise]);

    assert.equal(dbState.casino.machines.slot_10?.uid, uid);
    assert.equal(S.casino.slotSession.machineId, "slot_10");
  } finally {
    if (prevCasino) {
      for (const mid of Object.keys(prevCasino.machines || {})) {
        if (String(prevCasino.machines[mid]?.uid || "").startsWith("u_cas_")) {
          delete prevCasino.machines[mid];
        }
      }
      dbState.casino = prevCasino;
    } else {
      delete dbState.casino.machines?.slot_9;
      delete dbState.casino.machines?.slot_10;
      delete dbState.casino.slotSessions?.[uid];
    }
    saveDb();
    __setCasinoTestDeps();
    __resetCasinoSyncStateForTests();
    resetState();
    await srv.close();
  }
});

test("Set 3 VIP engine enforces Bonus guaranteed Wild and Scatter 2x-5x Wild multipliers cleanly", () => {
  const m3 = SLOT_MACHINES.find((m) => m.set === 3);
  assert.ok(m3);

  for (let i = 0; i < 15; i++) {
    const res = evaluateSlotSpin(m3, 10, "bonus");
    const hasWild = res.grid.some((row) => row.includes("🌟"));
    assert.equal(hasWild, true);
  }

  let sawWildMult = false;
  for (let i = 0; i < 60; i++) {
    const res = evaluateSlotSpin(m3, 10, "scatter");
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        if (res.grid[r][c] === "🌟") {
          assert.ok(res.wildMults[r][c] >= 2 && res.wildMults[r][c] <= 5);
          sawWildMult = true;
        }
      }
    }
  }
  assert.equal(sawWildMult, true);
});

test("Set 3 VIP free spins persist across re-occupy and decrement cleanly to zero against casinoRouter without disappearing", async () => {
  const srv = await startCasinoServer();
  const uid = `u_cas_life_${Date.now()}`;
  const prevCasino = dbState.casino ? JSON.parse(JSON.stringify(dbState.casino)) : null;

  resetState();
  __resetCasinoSyncStateForTests();
  S.uid = uid;
  S.profile = { username: "VipTester" };
  S.save.wallet.bronze = 500;

  const realFetch = globalThis.fetch;
  __setCasinoTestDeps({
    fetchImpl: (url, init) => realFetch(`${srv.baseUrl}${url}`, init),
    commitImpl: async () => true
  });

  try {
    if (dbState.casino?.machines) {
      delete dbState.casino.machines.slot_10;
    }
    const initOk = await occupySlotMachine("slot_10");
    assert.equal(initOk, true);
    // Seed an active Set 3 scatter free-spin session via server state (3 spins at bet 10)
    dbState.casino.slotSessions[uid] = {
      machineId: "slot_10",
      freeSpins: 3,
      lockedBet: 10,
      mode: "scatter"
    };
    S.casino.slotSession = { machineId: null, freeSpins: 0, lockedBet: 0, mode: null };

    // Re-occupying the same machine (e.g., after reconnect/tab reopen) restores active free spins cleanly
    const ok = await occupySlotMachine("slot_10");
    assert.equal(ok, true);
    assert.equal(S.casino.slotSession.freeSpins, 3);
    assert.equal(S.casino.slotSession.lockedBet, 10);
    assert.equal(S.casino.slotSession.mode, "scatter");

    // Consume spins while polling state concurrently
    let expectedMin = 3;
    while ((S.casino.slotSession?.freeSpins || 0) > 0) {
      const prevLeft = S.casino.slotSession.freeSpins;
      const pollPromise = syncCasinoState();
      const spinRes = await spinSlotMachine("slot_10", 10);
      assert.ok(spinRes);
      assert.equal(spinRes.wasFreeSpin, true);
      await spinRes.settle();
      await pollPromise;
      const expectedLeft = prevLeft - 1 + (spinRes.freeSpinsAdded || 0);
      assert.equal(S.casino.slotSession.freeSpins, expectedLeft);
      expectedMin -= 1;
      if (expectedMin < -20) break; // safety guard against endless retriggers
    }

    assert.equal(S.casino.slotSession.freeSpins, 0);
    assert.equal(S.casino.slotSession.lockedBet, 0);
  } finally {
    if (prevCasino) {
      for (const mid of Object.keys(prevCasino.machines || {})) {
        if (String(prevCasino.machines[mid]?.uid || "").startsWith("u_cas_")) {
          delete prevCasino.machines[mid];
        }
      }
      dbState.casino = prevCasino;
    } else {
      delete dbState.casino.machines?.slot_10;
      delete dbState.casino.slotSessions?.[uid];
    }
    saveDb();
    __setCasinoTestDeps();
    __resetCasinoSyncStateForTests();
    resetState();
    await srv.close();
  }
});

test("Custom slot vector icons and machine themes resolve with valid SVG and theme classes across all 10 machines", async () => {
  const { renderSlotSymbolArt } = await import("../js/ui/modals/casinoIcons.js");
  const { getMachineTheme, MACHINE_THEMES } = await import("../js/ui/modals/casinoThemes.js");

  // Verify all 10 machines have dedicated themes
  for (let i = 1; i <= 10; i++) {
    const id = `slot_${i}`;
    const theme = getMachineTheme(id);
    assert.ok(theme);
    assert.equal(theme.id, id);
    assert.ok(theme.themeClass.startsWith("cas-theme-"));
    assert.ok(theme.accent.startsWith("#"));
    assert.ok(theme.marqueeLabel.length > 0);
    assert.ok(theme.spinClass.startsWith("cas-spin-"));
  }

  // Verify symbols across Sets 1, 2, 3 render valid SVGs
  const testSymbols = ["🍒", "🍋", "🍇", "🍉", "🥇", "💰", "👑", "🪙", "🍀", "🎲", "🎯", "🃏", "🔥", "🌶️", "🧨", "💥",
                       "🦁", "🐘", "🌴", "🦒", "⭐", "🌟", "🌙", "☄️", "⚡", "🔔", "🏆", "🎖️", "🍍", "🍌", "🌽", "🥜",
                       "💎", "✨", "💍", "🔮", "🧿", "🐉", "🏮", "🎴", "🥠", "🥢", "🎁", "💠", "🎟️"];

  for (const sym of testSymbols) {
    const svg = renderSlotSymbolArt(sym);
    assert.ok(svg.includes("<svg"), `Symbol ${sym} must render an SVG element`);
    assert.ok(svg.includes("</svg>"), `Symbol ${sym} must close SVG tag`);
    assert.ok(svg.includes('class="cas-icon-svg'), `Symbol ${sym} must have cas-icon-svg class`);
    assert.ok(svg.includes('viewBox="0 0 36 36"'), `Symbol ${sym} must have standard 36x36 viewBox`);
  }

  // Untracked fallback
  const fallback = renderSlotSymbolArt("❓");
  assert.ok(fallback.includes("cas-raw-emoji"));
});
