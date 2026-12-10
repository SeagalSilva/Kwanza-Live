import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import pt from "../js/data/i18n/pt.js";
import en from "../js/data/i18n/en.js";
import {
  SHOWCASE_SCENES,
  SHOWCASE_SKINS,
  SHOWCASE_ACTIONS,
  initLoginShowcase
} from "../js/ui/loginShowcase.js";
import {
  CITY_TOUR_STOPS,
  initLoginCityTour
} from "../js/ui/loginCityTour.js";
import {
  BUILDINGS,
  GRID,
  T,
  getMainRoadY,
  getDungeonExit,
  isDungeonExitTile,
  getForestExit,
  applyMapConfig
} from "../js/world/map.js";
import { createDefaultCityMap } from "../server/db.js";

test("Login showcase starts with Dungeon monster combat, defines 4 scenes, 6 distinct skins, and 7 actions", () => {
  assert.equal(SHOWCASE_SCENES.length, 4);
  assert.equal(SHOWCASE_SCENES[0].id, "dungeon");
  assert.equal(SHOWCASE_SKINS.length, 6);
  assert.equal(SHOWCASE_ACTIONS.length, 7);

  for (const sc of SHOWCASE_SCENES) {
    assert.ok(pt[sc.titleKey], `Missing pt key ${sc.titleKey}`);
    assert.ok(en[sc.titleKey], `Missing en key ${sc.titleKey}`);
    assert.ok(pt[sc.captionKey], `Missing pt key ${sc.captionKey}`);
    assert.ok(en[sc.captionKey], `Missing en key ${sc.captionKey}`);
  }

  for (const sk of SHOWCASE_SKINS) {
    assert.ok(pt[sk.nameKey], `Missing pt key ${sk.nameKey}`);
    assert.ok(en[sk.nameKey], `Missing en key ${sk.nameKey}`);
    assert.ok(sk.look && typeof sk.look.skin === "number");
  }

  for (const act of SHOWCASE_ACTIONS) {
    assert.ok(pt[act.labelKey], `Missing pt key ${act.labelKey}`);
    assert.ok(en[act.labelKey], `Missing en key ${act.labelKey}`);
    assert.ok(SHOWCASE_SCENES.some((s) => s.id === act.sceneId));
  }
});

test("index.html and css/screens.css wire the login trailer showcase beside login hero", () => {
  const html = fs.readFileSync(path.resolve("index.html"), "utf8");
  const css = fs.readFileSync(path.resolve("css/screens.css"), "utf8");
  const loginJs = fs.readFileSync(path.resolve("js/ui/login.js"), "utf8");

  for (const id of [
    "login-trailer-canvas",
    "login-showcase-tabs",
    "login-showcase-actions",
    "login-showcase-caption",
    "login-showcase-skin-label",
    "login-showcase-progress",
    "showcase-skin-btn",
    "showcase-turn-btn",
    "showcase-pause-btn"
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html missing #${id}`);
  }

  const keys = [...html.matchAll(/data-i18n="(login\.showcase\.[^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 16);
  for (const k of keys) {
    assert.ok(pt[k], `pt.js missing ${k}`);
    assert.ok(en[k], `en.js missing ${k}`);
  }

  assert.match(css, /\.login-stage\s*\{/);
  assert.match(css, /\.panel\.login-showcase\s*\{/);
  assert.match(css, /\.login-trailer-frame\s*\{/);
  assert.match(loginJs, /initLoginShowcase\s*\(/);
});

test("initLoginShowcase renders dungeon monster combat frames, switches scenes/skins/actions, and cleans up on destroy", () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const makeEl = (id) => {
    const classes = new Set();
    const attrs = {};
    return {
      id,
      textContent: "",
      dataset: {},
      style: {},
      children: [],
      classList: {
        toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k],
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      onclick: null
    };
  };

  const noop = () => {};
  const fakeGrad = { addColorStop: noop };
  const fakeCtx = {
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    rect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    fillText: noop,
    strokeText: noop,
    createLinearGradient: () => fakeGrad,
    createRadialGradient: () => fakeGrad,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic"
  };

  const canvas = Object.assign(makeEl("login-trailer-canvas"), {
    width: 560,
    height: 300,
    getContext: () => fakeCtx
  });
  const caption = makeEl("login-showcase-caption");
  const skinLabel = makeEl("login-showcase-skin-label");
  const progress = makeEl("login-showcase-progress");
  const skinBtn = makeEl("showcase-skin-btn");
  const turnBtn = makeEl("showcase-turn-btn");
  const pauseBtn = makeEl("showcase-pause-btn");

  const tabBtns = SHOWCASE_SCENES.map((s) => {
    const b = makeEl(`tab-${s.id}`);
    b.dataset.scene = s.id;
    const lbl = makeEl("lbl");
    b.querySelector = (sel) => (sel === ".sc-tab-lbl" ? lbl : null);
    return b;
  });
  const tabsWrap = makeEl("login-showcase-tabs");
  tabsWrap.querySelectorAll = () => tabBtns;

  const actBtns = SHOWCASE_ACTIONS.map((a) => {
    const b = makeEl(`act-${a.id}`);
    b.dataset.showcaseAct = a.id;
    return b;
  });
  const actionsWrap = makeEl("login-showcase-actions");
  actionsWrap.querySelectorAll = () => actBtns;

  const byId = {
    "login-trailer-canvas": canvas,
    "login-showcase-tabs": tabsWrap,
    "login-showcase-actions": actionsWrap,
    "login-showcase-caption": caption,
    "login-showcase-skin-label": skinLabel,
    "login-showcase-progress": progress,
    "showcase-skin-btn": skinBtn,
    "showcase-turn-btn": turnBtn,
    "showcase-pause-btn": pauseBtn
  };

  let nextRaf = 1;
  let queuedRaf = null;
  globalThis.document = {
    body: { dataset: { screen: "login" } },
    getElementById: (id) => byId[id] || null
  };
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false })
  };
  globalThis.requestAnimationFrame = (cb) => {
    queuedRaf = cb;
    return nextRaf++;
  };
  globalThis.cancelAnimationFrame = () => {
    queuedRaf = null;
  };

  try {
    const ctrl = initLoginShowcase();
    assert.ok(ctrl);
    assert.equal(tabBtns[0].getAttribute("aria-selected"), "true");
    assert.ok(caption.textContent.length > 0);
    assert.ok(skinLabel.textContent.includes(":"));
    assert.ok(typeof queuedRaf === "function");

    // Step one frame to verify Dungeon monster sprites + player HP bar render cleanly
    queuedRaf();

    // Switch scene via tab click (farm)
    tabsWrap.onclick({ target: { closest: () => tabBtns[1] } });
    assert.equal(tabBtns[1].getAttribute("aria-selected"), "true");
    assert.equal(tabBtns[0].getAttribute("aria-selected"), "false");

    // Trigger live action button ("attack" -> switches back to dungeon combat)
    actionsWrap.onclick({ target: { closest: () => actBtns[0] } });
    assert.equal(tabBtns[0].getAttribute("aria-selected"), "true");

    // Cycle skin & direction & pause
    const prevSkinTxt = skinLabel.textContent;
    skinBtn.onclick();
    assert.notEqual(skinLabel.textContent, prevSkinTxt);

    turnBtn.onclick();
    pauseBtn.onclick();
    assert.equal(pauseBtn.getAttribute("aria-pressed"), "true");

    ctrl.destroy();
    assert.equal(queuedRaf, null);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
});

test("Dungeon is no longer a town building and always sits as a walkable western passage on the left edge of every city", () => {
  assert.equal(BUILDINGS.some((b) => b.id === "dungeon"), false, "dungeon must not exist in town BUILDINGS");

  // Even legacy city configs with buildings.dungeon must strip it and keep the western passage open
  const legacyMap = createDefaultCityMap({ width: 52, height: 42, buildings: { dungeon: { x: 42, y: 12 } } });
  assert.equal(legacyMap.buildings.dungeon, undefined);

  try {
    applyMapConfig(legacyMap);
    assert.equal(BUILDINGS.some((b) => b.id === "dungeon"), false);

    const ry = getMainRoadY();
    const de = getDungeonExit();
    const fe = getForestExit();

    assert.equal(de.tx0, 0);
    assert.equal(de.tx1, 1);
    assert.equal(de.ty0, ry);
    assert.equal(de.ty1, ry + 1);
    assert.equal(fe.tx0, 50);
    assert.equal(isDungeonExitTile(0, ry), true);
    assert.equal(isDungeonExitTile(1, ry + 1), true);
    assert.equal(isDungeonExitTile(2, ry), false);

    assert.equal(GRID[ry][0], T.PATH);
    assert.equal(GRID[ry + 1][1], T.PATH);

    const dungeonRoomSrc = fs.readFileSync("js/world/dungeonRoom.js", "utf8");
    const interactionsSrc = fs.readFileSync("js/world/interactions.js", "utf8");
    const rendererSrc = fs.readFileSync("js/world/renderer.js", "utf8");
    const govRouteSrc = fs.readFileSync("server/routes/government.js", "utf8");

    assert.match(dungeonRoomSrc, /getDungeonExit/);
    assert.match(dungeonRoomSrc, /me\.x\s*=\s*de\.returnX/);
    assert.match(interactionsSrc, /kind:\s*"dungeonExit"/);
    assert.match(interactionsSrc, /isDungeonExitTile/);
    assert.match(rendererSrc, /drawDungeonExitArch/);
    assert.doesNotMatch(govRouteSrc, /\bdungeon:\s*\{\s*w:/);
  } finally {
    applyMapConfig();
  }
});

test("Login secondary real-town example tour defines 6 stops, wires DOM/CSS/i18n, and renders offline frames cleanly", () => {
  assert.equal(CITY_TOUR_STOPS.length, 6);
  for (const stop of CITY_TOUR_STOPS) {
    assert.ok(pt[stop.titleKey], `Missing pt key ${stop.titleKey}`);
    assert.ok(en[stop.titleKey], `Missing en key ${stop.titleKey}`);
    assert.ok(pt[stop.captionKey], `Missing pt key ${stop.captionKey}`);
    assert.ok(en[stop.captionKey], `Missing en key ${stop.captionKey}`);
  }

  const html = fs.readFileSync(path.resolve("index.html"), "utf8");
  const css = fs.readFileSync(path.resolve("css/screens.css"), "utf8");
  const loginJs = fs.readFileSync(path.resolve("js/ui/login.js"), "utf8");
  const tourJs = fs.readFileSync(path.resolve("js/ui/loginCityTour.js"), "utf8");
  const dungeonRoomSrc = fs.readFileSync(path.resolve("js/world/dungeonRoom.js"), "utf8");
  const minesRoomSrc = fs.readFileSync(path.resolve("js/world/minesRoom.js"), "utf8");
  const forestRoomSrc = fs.readFileSync(path.resolve("js/world/forestRoom.js"), "utf8");

  for (const id of [
    "login-city-tour-canvas",
    "login-city-stops",
    "login-city-caption",
    "login-city-landmark",
    "login-city-progress",
    "city-tour-next-btn",
    "city-tour-pause-btn"
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html missing #${id}`);
  }
  assert.match(css, /\.panel\.login-city-showcase\s*\{/);
  assert.match(css, /\.login-city-frame\s*\{/);
  assert.match(loginJs, /initLoginCityTour\s*\(/);
  assert.doesNotMatch(tourJs, /firebase\.js/, "City tour preview must stay completely offline/non-real-time");
  assert.match(dungeonRoomSrc, /holdTool:\s*(?:hasMySword\s*\?\s*)?"sword"/);
  assert.match(minesRoomSrc, /holdTool:\s*(?:myPickId\s*\?\s*)?"pickaxe"/);
  assert.match(forestRoomSrc, /holdTool:\s*(?:myAxeId\s*\?\s*)?"axe"/);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const makeEl = (id) => {
    const classes = new Set();
    const attrs = {};
    return {
      id,
      textContent: "",
      dataset: {},
      style: {},
      classList: {
        toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k],
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null,
      onclick: null
    };
  };

  const noop = () => {};
  const fakeGrad = { addColorStop: noop };
  const fakeCtx = {
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    ellipse: noop,
    roundRect: noop,
    rect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    fillText: noop,
    strokeText: noop,
    measureText: (txt) => ({ width: String(txt || "").length * 6 }),
    createLinearGradient: () => fakeGrad,
    createRadialGradient: () => fakeGrad,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    globalAlpha: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic"
  };

  const canvas = Object.assign(makeEl("login-city-tour-canvas"), {
    width: 960,
    height: 300,
    getContext: () => fakeCtx
  });
  const caption = makeEl("login-city-caption");
  const landmark = makeEl("login-city-landmark");
  const progress = makeEl("login-city-progress");
  const nextBtn = makeEl("city-tour-next-btn");
  const pauseBtn = makeEl("city-tour-pause-btn");
  const stopBtns = CITY_TOUR_STOPS.map((s) => {
    const b = makeEl(`stop-${s.id}`);
    b.dataset.cityStop = s.id;
    const lbl = makeEl("lbl");
    b.querySelector = (sel) => (sel === ".city-stop-lbl" ? lbl : null);
    return b;
  });
  const stopsWrap = makeEl("login-city-stops");
  stopsWrap.querySelectorAll = () => stopBtns;

  const byId = {
    "login-city-tour-canvas": canvas,
    "login-city-stops": stopsWrap,
    "login-city-caption": caption,
    "login-city-landmark": landmark,
    "login-city-progress": progress,
    "city-tour-next-btn": nextBtn,
    "city-tour-pause-btn": pauseBtn
  };

  let queuedRaf = null;
  let nextRaf = 1;
  globalThis.document = {
    body: { dataset: { screen: "login" } },
    getElementById: (id) => byId[id] || null
  };
  globalThis.window = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false })
  };
  globalThis.requestAnimationFrame = (cb) => {
    queuedRaf = cb;
    return nextRaf++;
  };
  globalThis.cancelAnimationFrame = () => {
    queuedRaf = null;
  };

  try {
    const ctrl = initLoginCityTour();
    assert.ok(ctrl);
    assert.equal(stopBtns[0].getAttribute("aria-selected"), "true");
    assert.ok(caption.textContent.length > 0);
    assert.ok(typeof queuedRaf === "function");

    queuedRaf();
    nextBtn.onclick();
    assert.equal(stopBtns[1].getAttribute("aria-selected"), "true");
    queuedRaf();

    pauseBtn.onclick();
    assert.equal(pauseBtn.getAttribute("aria-pressed"), "true");

    ctrl.destroy();
    assert.equal(queuedRaf, null);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
  }
});
