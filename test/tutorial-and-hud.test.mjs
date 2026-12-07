import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { S, resetState } from "../js/state.js";
import { emit } from "../js/bus.js";
import { PUBLIC_FARM } from "../js/world/map.js";
import {
  TUTORIAL_STEP_IDS,
  startTutorial,
  maybeAutoStartTutorial,
  closeTutorial,
  finishTutorial,
  isTutorialActive,
  getTutorialStep,
  getTutorialCanvasTarget,
  resolveDomSpotlightTarget,
  setTutorialPlayer
} from "../js/ui/tutorial.js";

test("Right HUD sidebar groups options into 4 themed hub menus while preserving all button and badge IDs", () => {
  const html = fs.readFileSync(path.resolve("index.html"), "utf8");
  const hubs = [...html.matchAll(/class="hud-hub"\s+data-hub="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hubs, ["player", "finance", "social", "help"]);

  for (const requiredId of [
    "btn-hub-player", "hub-player-dot", "btn-inv", "btn-skills", "skills-pts-dot", "btn-rewards", "rewards-claim-dot", "btn-profile-menu",
    "btn-hub-finance", "hub-finance-dot", "btn-wallet", "btn-mail", "mail-unread-dot",
    "btn-hub-social", "btn-chat", "btn-sound", "hud-sound-state",
    "btn-hub-help", "btn-tutorial", "btn-guide"
  ]) {
    assert.match(html, new RegExp(`id="${requiredId}"`), `index.html must include #${requiredId}`);
  }

  const hudSrc = fs.readFileSync(path.resolve("js/ui/hud.js"), "utf8");
  assert.match(hudSrc, /hud-hub-btn/);
  assert.match(hudSrc, /closeAllHudHubs/);
  assert.match(hudSrc, /hub-player-dot/);
  assert.match(hudSrc, /hub-finance-dot/);
  assert.match(hudSrc, /btn-profile-menu/);
  assert.match(hudSrc, /btn-tutorial/);
  assert.match(hudSrc, /btn-guide/);
  assert.match(hudSrc, /isTutorialDone/);
});

test("Real-time tutorial starts by teaching seed purchase, resumes across exits/accounts, and permanently locks once finalized", () => {
  const prevUid = S.uid;
  const prevRoom = S.room;
  const prevSave = S.save;
  const prevFocus = S._currentFocus;
  const prevStorage = globalThis.localStorage;
  const player = { x: 2, y: 2 };

  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };

  try {
    closeTutorial({ keepProgress: true });
    assert.equal(isTutorialActive(), false);
    assert.equal(S._tutorialActive, false);

    assert.deepEqual(TUTORIAL_STEP_IDS, [
      "buy_seeds",
      "plant",
      "harvest",
      "sell_pp",
      "join_pool",
      "complete"
    ]);

    // Account A starts at Step 0: buy_seeds
    S.uid = "tut_account_a";
    S.room = "world";
    S.save = {
      inv: { seed_corn: 3 },
      wallet: { pp: 100, bronze: 25, silver: 0, gold: 0 },
      tutorial: { completed: false, step: 0, updatedAt: 0 }
    };
    setTutorialPlayer(player);

    assert.equal(maybeAutoStartTutorial(), true);
    assert.equal(isTutorialActive(), true);
    assert.equal(S._tutorialActive, true);
    assert.equal(getTutorialStep(), 0);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "buy_seeds");
    assert.equal(getTutorialCanvasTarget(player, "world")?.labelKey, "tut.pinMarketDoor");
    assert.equal(getTutorialCanvasTarget(player, "gameMarket")?.labelKey, "tut.pinBuyCounter");

    // Step 0 only advances when buying seeds, not if unrelated actions fire
    emit("tutorial:plant");
    assert.equal(getTutorialStep(), 0);

    emit("tutorial:buySeeds");
    assert.equal(getTutorialStep(), 1);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "plant");
    assert.equal(getTutorialCanvasTarget(player, "world")?.labelKey, "tut.pinPlant");

    // Leave mid-tutorial (Account A at step 1): must NOT mark completed, must resume at step 1
    closeTutorial();
    assert.equal(isTutorialActive(), false);
    assert.equal(S._tutorialActive, false);
    assert.equal(S.save.tutorial.completed, false);
    assert.equal(S.save.tutorial.step, 1);

    // Switch to Account B: starts independently at step 0
    resetState();
    S.uid = "tut_account_b";
    S.room = "world";
    S.save = {
      inv: { seed_corn: 3 },
      wallet: { pp: 100, bronze: 25, silver: 0, gold: 0 },
      tutorial: { completed: false, step: 0, updatedAt: 0 }
    };
    assert.equal(maybeAutoStartTutorial(), true);
    assert.equal(getTutorialStep(), 0);
    closeTutorial();

    // Switch back to Account A: resumes from step 1 ("plant")
    resetState();
    S.uid = "tut_account_a";
    S.room = "world";
    S.save = {
      inv: { seed_corn: 3 },
      wallet: { pp: 100, bronze: 0, silver: 0, gold: 0 },
      tutorial: { completed: false, step: 1, updatedAt: 0 }
    };
    assert.equal(maybeAutoStartTutorial(), true);
    assert.equal(getTutorialStep(), 1);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "plant");

    // Complete remaining steps in sequence
    emit("tutorial:plant");
    assert.equal(getTutorialStep(), 2);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "harvest");

    emit("tutorial:harvest");
    assert.equal(getTutorialStep(), 3);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "sell_pp");
    assert.equal(getTutorialCanvasTarget(player, "gameMarket")?.labelKey, "tut.pinSellCounter");

    emit("tutorial:sellPP");
    assert.equal(getTutorialStep(), 4);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "join_pool");
    assert.equal(getTutorialCanvasTarget(player, "gameMarket")?.labelKey, "tut.pinExit");
    assert.equal(getTutorialCanvasTarget(player, "world")?.labelKey, "tut.pinWorkstation");
    assert.equal(getTutorialCanvasTarget(player, "workstation")?.labelKey, "tut.pinPoolNpc");

    emit("tutorial:joinPool");
    assert.equal(getTutorialStep(), 5);
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "complete");
    assert.equal(getTutorialCanvasTarget(player, "workstation"), null);

    // Even at final step, leaving without clicking Finish keeps completed = false
    closeTutorial();
    assert.equal(S.save.tutorial.completed, false);
    assert.equal(maybeAutoStartTutorial(), true);
    assert.equal(getTutorialStep(), 5);

    // Finalizing permanently locks the tutorial so it NEVER appears again for this account
    finishTutorial();
    assert.equal(isTutorialActive(), false);
    assert.equal(S._tutorialActive, false);
    assert.equal(S.save.tutorial.completed, true);

    assert.equal(maybeAutoStartTutorial(), false);
    assert.equal(startTutorial({ fromStep: 0, force: true }), false);
    assert.equal(isTutorialActive(), false);
  } finally {
    closeTutorial({ keepProgress: true });
    setTutorialPlayer(null);
    S.uid = prevUid;
    S.room = prevRoom;
    S.save = prevSave;
    S._currentFocus = prevFocus;
    globalThis.localStorage = prevStorage;
  }
});

test("Spotlight targets only exact step focus and prioritizes topmost Captcha modal over Market modal", () => {
  const prevUid = S.uid;
  const prevRoom = S.room;
  const prevSave = S.save;
  const prevFarm = S.farm;
  const prevFocus = S._currentFocus;
  const prevDocument = globalThis.document;
  const prevStorage = globalThis.localStorage;

  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };

  try {
    const interactBtn = { id: "btn-interact", hidden: false };
    const buyBtn = { id: "buy-corn" };
    const marketCloseBtn = { id: "market-close" };
    const captchaCheck = { id: "captcha-confirm-checkbox", checked: false, closest: () => null };
    const captchaConfirmBtn = { id: "captcha-confirm-btn" };

    let mockBackdrops = [];
    let mockHotbarSlot = { id: "hotbar-slot-corn" };

    const makeMockEl = () => ({
      className: "",
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {},
      innerHTML: "",
      isConnected: true,
      style: {},
      remove() {},
      querySelector: () => ({ onclick: null, textContent: "", classList: { toggle() {} } })
    });

    globalThis.document = {
      body: { appendChild() {} },
      createElement: () => makeMockEl(),
      querySelector(sel) {
        if (sel === "#btn-interact") return interactBtn;
        if (sel === "#hotbar .slot:not(.empty)") return mockHotbarSlot;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === ".modal-backdrop:not(.mac-closing)") return mockBackdrops;
        return [];
      },
      addEventListener() {},
      removeEventListener() {}
    };

    S.uid = "spot_test_uid";
    S.room = "world";
    S.farm = {};
    S.save = {
      inv: { seed_corn: 3 },
      wallet: { pp: 0, bronze: 25, silver: 0, gold: 0 },
      tutorial: { completed: false, step: 0, updatedAt: 0 }
    };

    startTutorial({ fromStep: 0 });
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "buy_seeds");

    // Standing near wrong targets on step 0 must NOT highlight #btn-interact
    S._currentFocus = { kind: "building", id: "casino" };
    assert.equal(resolveDomSpotlightTarget(), null);
    S._currentFocus = { kind: "adSign", id: "sign_east" };
    assert.equal(resolveDomSpotlightTarget(), null);
    S._currentFocus = { kind: "tile", scope: "public", key: `${PUBLIC_FARM.x0}_${PUBLIC_FARM.y0}` };
    assert.equal(resolveDomSpotlightTarget(), null);

    // Standing at Game Market door DOES highlight #btn-interact
    S._currentFocus = { kind: "building", id: "gameMarket" };
    assert.equal(resolveDomSpotlightTarget(), interactBtn);

    // Inside Game Market: wrong stall (sell/storage) does NOT highlight #btn-interact; buy stall DOES
    S.room = "gameMarket";
    S._currentFocus = { kind: "stall", stall: { id: "storage" } };
    assert.equal(resolveDomSpotlightTarget(), null);
    S._currentFocus = { kind: "stall", stall: { id: "buy" } };
    assert.equal(resolveDomSpotlightTarget(), interactBtn);

    // Wrong Market modal tab highlights modal close button, NOT random actions
    const marketBodyStorage = {
      dataset: { gmTab: "storage" },
      querySelector: () => null
    };
    const marketBackdropStorage = {
      style: { zIndex: "65" },
      querySelector(sel) {
        if (sel === ".modal-body") return marketBodyStorage;
        if (sel === ".modal header .x") return marketCloseBtn;
        return null;
      }
    };
    mockBackdrops = [marketBackdropStorage];
    assert.equal(resolveDomSpotlightTarget(), marketCloseBtn);

    // Correct Buy modal tab highlights buy button
    const marketBodyBuy = {
      dataset: { gmTab: "buy" },
      querySelector: (sel) => (sel === "[data-buy]:not([disabled])" ? buyBtn : null)
    };
    const marketBackdropBuy = {
      style: { zIndex: "65" },
      querySelector: (sel) => (sel === ".modal-body" ? marketBodyBuy : null)
    };
    mockBackdrops = [marketBackdropBuy];
    assert.equal(resolveDomSpotlightTarget(), buyBtn);

    // Topmost Captcha modal overrides underlying modal
    const captchaBackdrop = {
      style: { zIndex: "110" },
      querySelector(sel) {
        if (sel === "#captcha-confirm-checkbox") return captchaCheck;
        if (sel === "#captcha-confirm-btn:not([disabled])") return captchaConfirmBtn;
        return null;
      }
    };
    mockBackdrops = [marketBackdropBuy, captchaBackdrop];
    assert.equal(resolveDomSpotlightTarget(), captchaCheck);
    captchaCheck.checked = true;
    assert.equal(resolveDomSpotlightTarget(), captchaConfirmBtn);

    // Workstation step: Sr. Mateus vs Dona Clara
    mockBackdrops = [];
    emit("tutorial:buySeeds");
    emit("tutorial:plant");
    emit("tutorial:harvest");
    emit("tutorial:sellPP");
    assert.equal(TUTORIAL_STEP_IDS[getTutorialStep()], "join_pool");

    S.room = "workstation";
    S._currentFocus = { kind: "wsNpc", npc: { id: "npc_ptc" } };
    assert.equal(resolveDomSpotlightTarget(), null);
    S._currentFocus = { kind: "wsNpc", npc: { id: "npc_pool" } };
    assert.equal(resolveDomSpotlightTarget(), interactBtn);
  } finally {
    closeTutorial({ keepProgress: true });
    S.uid = prevUid;
    S.room = prevRoom;
    S.save = prevSave;
    S.farm = prevFarm;
    S._currentFocus = prevFocus;
    globalThis.document = prevDocument;
    globalThis.localStorage = prevStorage;
  }
});

test("All ad channels are suppressed while tutorial is active", () => {
  for (const rel of [
    "js/systems/ads.js",
    "js/systems/adSign.js",
    "js/world/interactions.js",
    "js/ui/modals/captchaModal.js",
    "js/ui/modals/gameMarket.js"
  ]) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    assert.match(src, /_tutorialActive/, `${rel} must guard ads using S._tutorialActive`);
  }
});

test("Game Guide is localized without hardcoded Portuguese fallbacks and respects one-time tutorial lock", () => {
  const guideSrc = fs.readFileSync(path.resolve("js/ui/modals/guide.js"), "utf8");
  assert.match(guideSrc, /guide\.tabWallet/);
  assert.match(guideSrc, /guide-start-tut/);
  assert.match(guideSrc, /isTutorialDone/);
  assert.match(guideSrc, /emit\("tutorial:start"\)/);
  assert.doesNotMatch(guideSrc, /Consome Energia por golpe/);
  assert.doesNotMatch(guideSrc, /Armazém Central/);
  assert.doesNotMatch(guideSrc, /Pool Diária e Turnos/);
});
