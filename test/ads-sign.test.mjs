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
  showGameAdSign,
  syncGameAdSignProximity,
  hideGameAdSign,
  getActiveSignProvider,
  resetSignOscillation,
  renderZerAds300Data,
  TIMER_RING_CIRCUMFERENCE,
  BITCOTASKS_SIGN_CONTAINER,
  BITCOTASKS_SIGN_URL,
  SIGN_PROVIDERS,
  GAME_SIGN_MIN_WAIT_MS,
  isSignLocked,
  getSignLockSecondsRemaining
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
    "adslab-banner-unit-n271qherh": createMockElement("adslab-banner-unit-n271qherh"),
    "BitcoTasks300": createMockElement("BitcoTasks300")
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

test("login screen replaces AdsLab banner with 468x60 bauval banner and explains updated gameplay features including withdrawals", async () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
  const screensCss = fs.readFileSync(path.join(ROOT_DIR, "css/screens.css"), "utf8");
  const { default: pt } = await import("../js/data/i18n/pt.js");
  const { default: en } = await import("../js/data/i18n/en.js");

  // Login screen no longer embeds the login AdsLab banner unit
  assert.doesNotMatch(html, /adslab-banner-unit-o92dih8jw/);
  assert.doesNotMatch(html, /unit-o92dih8jw/);

  // Login screen uses the requested 468x60 bauval banner cleanly
  assert.match(html, /id="login-bauval-banner"/);
  assert.match(html, /b707e3bbc764fa7c8bd10ea91a3623ba/);
  assert.match(html, /https:\/\/bauval\.org\/22\/b707e3bbc764fa7c8bd10ea91a3623ba/);
  assert.match(screensCss, /\.login-banner-wrap\s*\{/);

  // In-game billboard AdsLab banner unit stays intact
  assert.match(html, /adslab-banner-unit-n271qherh/);

  // Login screen displays the 4 updated feature blocks and withdrawal highlight
  assert.match(html, /data-i18n="login\.guideTitle"/);
  assert.match(html, /data-i18n="login\.how4Title"/);
  assert.match(html, /data-i18n="login\.how4"/);
  assert.match(screensCss, /\.login-features\s*\{/);
  assert.match(screensCss, /\.login-feat\.withdraw\s*\{/);

  assert.match(pt["login.how4Title"], /Saque/i);
  assert.match(pt["login.how4"], /FaucetPay/i);
  assert.match(pt["login.how4"], /USDC/i);
  assert.match(en["login.how4Title"], /Withdraw/i);
  assert.match(en["login.how4"], /FaucetPay/i);

  // Login screen also includes the ZerAds 468x60 banner cleanly
  assert.match(html, /id="ZerAds468"/);
  assert.match(html, /https:\/\/zerads\.com\/ad\/ad\.php\?ref=12580&width=468/);
  assert.match(screensCss, /#ZerAds468 iframe/);
  const loginJs = fs.readFileSync(path.join(ROOT_DIR, "js/ui/login.js"), "utf8");
  assert.match(loginJs, /ZerAds468/);
});

test("game ad signboard oscillates between AdsLab unit-n271qherh and ZerAds 300x250", async () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
  const hudCss = fs.readFileSync(path.join(ROOT_DIR, "css/hud.css"), "utf8");
  assert.match(html, /id="ZerAds300"/);
  assert.match(hudCss, /#ZerAds300/);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const { elements, doc } = createMockDom();
  const zerEl = createMockElement("ZerAds300");
  zerEl.innerHTML = "";
  zerEl.style.display = "none";
  zerEl.querySelector = () => ({ srcdoc: "" });
  elements["ZerAds300"] = zerEl;
  doc.querySelectorAll = (sel) => (sel.includes("ZerAds300") ? [zerEl] : []);

  let fetchCalls = 0;
  globalThis.fetch = async (url) => {
    fetchCalls += 1;
    assert.equal(url, "https://zerads.com/ad/ad.php?ref=12580&width=300");
    return {
      text: async () => '<meta http-equiv="refresh" content="280"><div>ZerAds Mock</div>'
    };
  };
  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "user_osc";
  S.profile = { username: "oscillator" };
  resetSignOscillation();

  try {
    // Opening 1 starts on adslab, then oscillates to zerads after oscillateMs
    assert.equal(showGameAdSign("Placa", { manual: true, oscillateMs: 60 }), true);
    assert.equal(getActiveSignProvider(), "adslab");
    assert.equal(elements["adslab-banner-unit-n271qherh"].style.display, "flex");
    assert.equal(zerEl.style.display, "none");

    await new Promise((r) => setTimeout(r, 95));
    assert.equal(getActiveSignProvider(), "zerads");
    assert.equal(elements["adslab-banner-unit-n271qherh"].style.display, "none");
    assert.equal(zerEl.style.display, "inline-block");
    assert.equal(fetchCalls, 1);
    assert.equal(zerEl.__zerAdsIframeSrcdoc, "<div>ZerAds Mock</div>");

    hideGameAdSign();

    // Opening 2 alternates starting provider to zerads
    assert.equal(showGameAdSign("Placa", { manual: true, oscillateMs: 200 }), true);
    assert.equal(getActiveSignProvider(), "zerads");

    // Render *BLANK* fallback renders Advertise Here link
    const blankEl = createMockElement("ZerAds300Blank");
    renderZerAds300Data(blankEl, "*BLANK*");
    assert.match(blankEl.innerHTML, /https:\/\/zerads\.com\/index\.php\?view=site&id=12580/);
    assert.match(blankEl.innerHTML, /Advertise Here/);
  } finally {
    hideGameAdSign();
    resetSignOscillation();
    S.uid = prevUid;
    S.profile = prevProfile;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});

test("game ad sign rotates with BitcoTasks 300x250 banner and enforces 15-second minimum wait", async () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
  const hudCss = fs.readFileSync(path.join(ROOT_DIR, "css/hud.css"), "utf8");
  const { default: pt } = await import("../js/data/i18n/pt.js");
  const { default: en } = await import("../js/data/i18n/en.js");

  // HTML has the requested BitcoTasks iframe
  assert.match(html, /id="BitcoTasks300"/);
  assert.match(html, /https:\/\/bitcotasks\.com\/banner\.php\?key=e5b14e02066f2235fad184dc&size=300x250/);
  assert.match(html, /300px/);
  assert.match(html, /250px/);

  // CSS supports BitcoTasks banner and locked close button
  assert.match(hudCss, /#BitcoTasks300/);
  assert.match(hudCss, /\.game-ad-sign-close\.locked/);

  // i18n keys for wait notice exist
  assert.ok(pt["ad.mustWaitNotice"]);
  assert.ok(en["ad.mustWaitNotice"]);

  assert.equal(GAME_SIGN_MIN_WAIT_MS, 15000);
  assert.deepEqual(SIGN_PROVIDERS, ["adslab", "zerads", "bitcotasks"]);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevUid = S.uid;
  const prevProfile = S.profile;
  const { elements, doc } = createMockDom();
  const zerEl = createMockElement("ZerAds300");
  zerEl.style.display = "none";
  elements["ZerAds300"] = zerEl;
  const bitcoEl = elements["BitcoTasks300"];
  bitcoEl.style.display = "none";

  globalThis.document = doc;
  globalThis.window = { adslab_banners: [] };
  S.uid = "user_bitco";
  S.profile = { username: "bitcoPlayer" };
  resetSignOscillation();

  try {
    initGameAdSign();

    // 1st opening starts on adslab
    assert.equal(showGameAdSign("Placa Central", { manual: true, oscillateMs: 50 }), true);
    assert.equal(getActiveSignProvider(), "adslab");
    assert.equal(isSignLocked(), true);
    assert.ok(getSignLockSecondsRemaining() > 0 && getSignLockSecondsRemaining() <= 15);
    assert.equal(elements["game-ad-sign-close"].classList.contains("locked"), true);

    // Clicking close while locked does NOT close the sign
    elements["game-ad-sign-close"].click();
    assert.equal(elements["game-ad-sign"].classList.contains("visible"), true);

    // After 60ms, oscillates to zerads
    await new Promise((r) => setTimeout(r, 65));
    assert.equal(getActiveSignProvider(), "zerads");

    // After another 60ms, oscillates to bitcotasks
    await new Promise((r) => setTimeout(r, 65));
    assert.equal(getActiveSignProvider(), "bitcotasks");
    assert.equal(elements["adslab-banner-unit-n271qherh"].style.display, "none");
    assert.equal(zerEl.style.display, "none");
    assert.equal(bitcoEl.style.display, "inline-block");

    hideGameAdSign();

    // 2nd opening starts on zerads
    assert.equal(showGameAdSign("Placa", { manual: true, oscillateMs: 200 }), true);
    assert.equal(getActiveSignProvider(), "zerads");

    hideGameAdSign();

    // 3rd opening starts on bitcotasks
    assert.equal(showGameAdSign("Placa", { manual: true, oscillateMs: 200 }), true);
    assert.equal(getActiveSignProvider(), "bitcotasks");
  } finally {
    hideGameAdSign();
    resetSignOscillation();
    stopGameAdSign();
    S.uid = prevUid;
    S.profile = prevProfile;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});



