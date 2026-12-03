import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { S } from "../js/state.js";
import { setLang } from "../js/i18n.js";
import { AD_SIGNS, adSignAtTile, adSignAtWorld } from "../js/world/map.js";
import {
  GAME_SIGN_MIN_INTERVAL_MS,
  GAME_SIGN_MAX_INTERVAL_MS,
  getRandomSignInterval,
  scheduleNextGameSign,
  formatChronometerTime,
  handleServerBannerBroadcast,
  resetHandledBannerBroadcast,
  initGameAdSign,
  stopGameAdSign,
  showAdCountdownAndTrigger,
  syncGameAdSignProximity,
  hideGameAdSign,
  TIMER_RING_CIRCUMFERENCE
} from "../js/systems/adSign.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

function createMockElement(id) {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  return {
    id,
    textContent: "",
    title: "",
    style: {},
    childElementCount: 1,
    offsetWidth: 320,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, force) => {
        const next = force === undefined ? !classes.has(c) : !!force;
        if (next) classes.add(c);
        else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => attrs[k],
    addEventListener: (ev, fn) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    },
    click: () => {
      for (const fn of listeners.click || []) fn();
    }
  };
}

function createMockDom() {
  const elements = {
    "game-ad-sign": createMockElement("game-ad-sign"),
    "game-ad-sign-title": createMockElement("game-ad-sign-title"),
    "game-ad-sign-close": createMockElement("game-ad-sign-close"),
    "game-ad-timer": createMockElement("game-ad-timer"),
    "game-ad-timer-label": createMockElement("game-ad-timer-label"),
    "game-ad-timer-clock": createMockElement("game-ad-timer-clock"),
    "game-ad-timer-ring": createMockElement("game-ad-timer-ring"),
    "game-ad-timer-close": createMockElement("game-ad-timer-close"),
    "adslab-banner-unit-n271qherh": createMockElement("adslab-banner-unit-n271qherh")
  };
  return {
    elements,
    doc: {
      documentElement: { lang: "en", setAttribute: () => {}, classList: { add: () => {} } },
      title: "",
      querySelectorAll: () => [],
      getElementById: (id) => elements[id] || null,
      head: { appendChild: () => {} },
      createElement: () => createMockElement("script")
    }
  };
}

test("formatChronometerTime formats seconds as MM:SS stopwatch strings", () => {
  assert.equal(formatChronometerTime(10), "00:10");
  assert.equal(formatChronometerTime(9), "00:09");
  assert.equal(formatChronometerTime(0), "00:00");
  assert.equal(formatChronometerTime(-3), "00:00");
  assert.equal(formatChronometerTime(75), "01:15");
});

test("walking near billboards or initializing ads never auto-opens billboard ads", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const { elements, doc } = createMockDom();
  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "user_1";
  S.profile = { username: "farmer1" };
  S.room = "world";

  try {
    initGameAdSign();
    const sign = AD_SIGNS[0];
    syncGameAdSignProximity({ x: sign.x + 0.5, y: sign.y + 0.6 });
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), false);
  } finally {
    stopGameAdSign();
    S.uid = prevUid;
    S.profile = prevProfile;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test("clicking a billboard starts chronometer countdown then slowly reveals the ad sign", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const { elements, doc } = createMockDom();
  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "user_2";
  S.profile = { username: "farmer2" };
  setLang("pt");

  try {
    initGameAdSign();
    const sign = AD_SIGNS[0];
    assert.ok(adSignAtTile(sign.x, sign.y));
    assert.ok(adSignAtWorld(sign.x + 0.5, sign.y + 0.2));

    const started = showAdCountdownAndTrigger(null, {
      manual: true,
      labelKey: sign.labelKey,
      countdownMs: 220
    });
    assert.equal(started, true);
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), true);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-timer-clock"].textContent, "00:01");
    assert.match(elements["game-ad-timer-label"].textContent, /Placa Central/);
    assert.equal(elements["game-ad-timer-ring"].style.strokeDashoffset, "0.00");

    // Default 10s chronometer starts at 00:10
    showAdCountdownAndTrigger(null, { manual: true, labelKey: sign.labelKey });
    assert.equal(elements["game-ad-timer-clock"].textContent, "00:10");

    // Cancel via chronometer button stops countdown cleanly
    elements["game-ad-timer-close"].click();
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), false);

    // Run fast countdown to completion and confirm slow reveal activates
    showAdCountdownAndTrigger(null, {
      manual: true,
      labelKey: sign.labelKey,
      countdownMs: 140
    });
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), true);
    assert.equal(elements["game-ad-sign-title"].textContent, "Placa Central");
    assert.ok(TIMER_RING_CIRCUMFERENCE > 90);
  } finally {
    hideGameAdSign();
    stopGameAdSign();
    setLang("en");
    S.uid = prevUid;
    S.profile = prevProfile;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test("HUD HTML, CSS, and game loop wire chronometer, slow transition, and click-only billboards", () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(ROOT_DIR, "css/hud.css"), "utf8");
  const gameJs = fs.readFileSync(path.join(ROOT_DIR, "js/game.js"), "utf8");
  const interactionsJs = fs.readFileSync(path.join(ROOT_DIR, "js/world/interactions.js"), "utf8");

  assert.match(html, /id="game-ad-timer"/);
  assert.match(html, /id="game-ad-timer-clock"[^>]*>00:10</);
  assert.match(html, /id="game-ad-timer-ring"/);

  assert.match(css, /\.game-ad-sign\s*\{[\s\S]*opacity\s+3\.2s/);
  assert.match(css, /\.game-ad-timer\s*\{[\s\S]*border-radius:\s*999px/);

  assert.doesNotMatch(gameJs, /syncGameAdSignProximity\s*\(/);
  assert.match(interactionsJs, /showAdCountdownAndTrigger\s*\(/);
});

test("periodic billboards schedule every 5-6 minutes with chronometer countdown and respect VIP exemption", async () => {
  assert.equal(GAME_SIGN_MIN_INTERVAL_MS, 5 * 60 * 1000);
  assert.equal(GAME_SIGN_MAX_INTERVAL_MS, 6 * 60 * 1000);
  for (let i = 0; i < 20; i++) {
    const val = getRandomSignInterval();
    assert.ok(val >= GAME_SIGN_MIN_INTERVAL_MS && val <= GAME_SIGN_MAX_INTERVAL_MS);
  }

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const prevExempt = S.save?.adExemptUntil;
  const { elements, doc } = createMockDom();
  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "user_3";
  S.profile = { username: "farmer3" };
  S.save.adExemptUntil = 0;

  try {
    initGameAdSign({ initialDelayMs: 60, repeatDelayMs: 60000, countdownMs: 120 });
    await new Promise((r) => setTimeout(r, 90));

    // After scheduled delay fires, chronometer appears first (not immediate ad)
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), true);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), false);

    // After chronometer completes, billboard ad slowly reveals
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), true);

    // VIP exempt players do not receive periodic automatic billboard ads
    hideGameAdSign();
    stopGameAdSign();
    S.save.adExemptUntil = Date.now() + 86400000;
    initGameAdSign({ initialDelayMs: 50, repeatDelayMs: 60000, countdownMs: 120 });
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), false);
  } finally {
    stopGameAdSign();
    hideGameAdSign();
    S.uid = prevUid;
    S.profile = prevProfile;
    S.save.adExemptUntil = prevExempt || 0;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test("admin can schedule 5-min test banner or trigger immediately via L key and admin panel", async () => {
  const inputJs = fs.readFileSync(path.join(ROOT_DIR, "js/world/input.js"), "utf8");
  const govJs = fs.readFileSync(path.join(ROOT_DIR, "js/ui/modals/government.js"), "utf8");
  const adsJs = fs.readFileSync(path.join(ROOT_DIR, "js/systems/ads.js"), "utf8");

  assert.match(inputJs, /e\.code === "KeyL"[\s\S]*isAdmin\(\)[\s\S]*triggerAdminSignBanner\(\)/);
  assert.match(govJs, /admin-test-banner-5m/);
  assert.match(govJs, /admin-test-banner-now/);
  assert.match(adsJs, /export function triggerAdminSignBanner/);
  assert.match(adsJs, /export function triggerAdminSignBanner5Min/);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const prevExempt = S.save?.adExemptUntil;
  const { elements, doc } = createMockDom();
  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "admin_1";
  S.profile = { username: "admin" };
  S.save.adExemptUntil = Date.now() + 86400000;

  try {
    initGameAdSign({ initialDelayMs: 600000 });
    // Admin forced 5-min test runs even if account has VIP exemption
    scheduleNextGameSign(50, { manual: true, forceSchedule: true, countdownMs: 120, repeatDelayMs: 600000 });
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), true);
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), true);
  } finally {
    stopGameAdSign();
    hideGameAdSign();
    S.uid = prevUid;
    S.profile = prevProfile;
    S.save.adExemptUntil = prevExempt || 0;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test("global admin banner broadcast triggers all online users once and ignores stale replays", async () => {
  const { buildRtdbGovSnapshot } = await import("../server/services/firebaseGovSync.js");
  const { normalizeGovState } = await import("../server/db.js");
  const govRoute = fs.readFileSync(path.join(ROOT_DIR, "server/routes/government.js"), "utf8");
  const syncJs = fs.readFileSync(path.join(ROOT_DIR, "js/systems/sync.js"), "utf8");

  assert.match(govRoute, /\/admin\/trigger-banner/);
  assert.match(govRoute, /authorizeAdminRequest\(req\)/);
  assert.match(syncJs, /handleServerBannerBroadcast\(/);

  const sampleBroadcast = {
    id: "bc_123",
    triggeredAt: Date.now(),
    countdownMs: 10000,
    labelKey: "ad.signTitle",
    byUid: "admin_1"
  };
  const norm = normalizeGovState({ signBannerBroadcast: sampleBroadcast });
  assert.deepEqual(norm.signBannerBroadcast, sampleBroadcast);
  const snap = buildRtdbGovSnapshot(norm);
  assert.deepEqual(snap.signBannerBroadcast, sampleBroadcast);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const prevExempt = S.save?.adExemptUntil;
  const { elements, doc } = createMockDom();
  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "online_player_9";
  S.profile = { username: "player9" };
  S.save.adExemptUntil = Date.now() + 86400000;
  resetHandledBannerBroadcast();

  try {
    // Stale broadcast (> 25s old) is ignored
    const staleOk = handleServerBannerBroadcast({
      id: "stale_bc",
      triggeredAt: Date.now() - 40000,
      countdownMs: 10000,
      labelKey: "ad.signTitle"
    });
    assert.equal(staleOk, false);
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);

    // Fresh broadcast triggers chronometer for online player, then slowly reveals banner
    const freshOk = handleServerBannerBroadcast(
      { id: "fresh_bc", triggeredAt: Date.now(), countdownMs: 120, labelKey: "ad.signTitle" },
      { countdownMs: 120 }
    );
    assert.equal(freshOk, true);
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), true);

    // Duplicate delivery from poll/RTDB with same id does not restart countdown
    const dupOk = handleServerBannerBroadcast(
      { id: "fresh_bc", triggeredAt: Date.now(), countdownMs: 120, labelKey: "ad.signTitle" },
      { countdownMs: 120 }
    );
    assert.equal(dupOk, false);

    await new Promise((r) => setTimeout(r, 260));
    assert.equal(elements["game-ad-timer"].classList.contains("visible"), false);
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), true);
  } finally {
    resetHandledBannerBroadcast();
    stopGameAdSign();
    hideGameAdSign();
    S.uid = prevUid;
    S.profile = prevProfile;
    S.save.adExemptUntil = prevExempt || 0;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test("login ad area stays compact and responsive across mobile, landscape, and desktop", async () => {
  const { computeResponsiveBannerFit, getLoginBannerMaxHeight } = await import("../js/utils.js");
  const screensCss = fs.readFileSync(path.join(ROOT_DIR, "css/screens.css"), "utf8");
  const loginJs = fs.readFileSync(path.join(ROOT_DIR, "js/ui/login.js"), "utf8");

  // CSS enforces width alignment, height caps, and responsive breakpoints
  assert.match(screensCss, /\.login-banner-wrap\s*\{[\s\S]*width:\s*min\(440px,\s*100%\)/);
  assert.match(screensCss, /\.login-banner-wrap\s*\{[\s\S]*max-height:\s*clamp\(/);
  assert.match(screensCss, /#adslab-banner-unit-o92dih8jw\s*\{[\s\S]*max-height:\s*clamp\(/);
  assert.match(screensCss, /@media\s*\(max-height:\s*740px\),\s*\(max-width:\s*480px\)/);
  assert.match(screensCss, /@media\s*\(max-height:\s*540px\)/);

  // Login controller wires MutationObserver, ResizeObserver, and proportional scaling
  assert.match(loginJs, /initResponsiveLoginBanner/);
  assert.match(loginJs, /MutationObserver/);
  assert.match(loginJs, /ResizeObserver/);
  assert.match(loginJs, /computeResponsiveBannerFit/);

  // Tall/square ad (300x250) scales down proportionally so it never dominates mobile or desktop
  assert.equal(getLoginBannerMaxHeight(375, 667), 62);
  assert.equal(getLoginBannerMaxHeight(667, 375), 50);
  assert.equal(getLoginBannerMaxHeight(1280, 800), 90);

  const mobileFit = computeResponsiveBannerFit(300, 250, 340, 375, 667);
  assert.ok(mobileFit.height <= 62);
  assert.ok(mobileFit.width <= 340);
  assert.ok(mobileFit.scale < 0.3);

  const wideBannerOnMobile = computeResponsiveBannerFit(728, 90, 340, 375, 667);
  assert.ok(wideBannerOnMobile.width <= 340);
  assert.ok(wideBannerOnMobile.height <= 62);
  assert.ok(wideBannerOnMobile.scale < 0.5);

  const desktopFit = computeResponsiveBannerFit(728, 90, 548, 1280, 800);
  assert.ok(desktopFit.width <= 548);
  assert.ok(desktopFit.height <= 90);
});

