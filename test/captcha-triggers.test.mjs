import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createEconomyRouter } from "../server/routes/economy.js";
import { createMailRouter } from "../server/routes/mail.js";
import { createWorkstationRouter } from "../server/routes/workstation.js";
import captchaRouter from "../server/routes/captcha.js";
import { dbState } from "../server/db.js";
import pt from "../js/data/i18n/pt.js";
import en from "../js/data/i18n/en.js";

async function startRouter(router, mountPath) {
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}${mountPath}`,
    close: () => new Promise((r) => server.close(r))
  };
}

test("Economy validate-buy-seeds requires valid captcha and validate-sell-crops requires captcha every 3rd sale", async () => {
  const uid = `u_gm_cap_${Date.now()}`;
  const seenTokens = [];
  const usedTokens = new Set();

  const mockVerify = async (token) => {
    seenTokens.push(token);
    if (!token || token === "bad_token" || usedTokens.has(token)) {
      return { valid: false, error: "Invalid captcha" };
    }
    usedTokens.add(token);
    return { valid: true, token };
  };

  const srv = await startRouter(createEconomyRouter({ verifyCaptcha: mockVerify }), "/api/economy");
  const prevCount = dbState.dailyPool?.gameMarketSellCounts?.[uid];

  try {
    // 1. Seed purchase without captcha -> 403
    const buyNoCap = await fetch(`${srv.url}/validate-buy-seeds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, cropId: "corn", packs: 1, bronzeBalance: 500 })
    });
    const buyNoCapJson = await buyNoCap.json();
    assert.equal(buyNoCap.status, 403);
    assert.equal(buyNoCapJson.allowed, false);
    assert.equal(buyNoCapJson.captchaRequired, true);

    // Seed purchase with invalid captcha -> 403
    const buyBadCap = await fetch(`${srv.url}/validate-buy-seeds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, cropId: "corn", packs: 1, bronzeBalance: 500, captchaToken: "bad_token" })
    });
    assert.equal(buyBadCap.status, 403);

    // Seed purchase with valid captcha -> 200
    const buyOk = await fetch(`${srv.url}/validate-buy-seeds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, cropId: "corn", packs: 1, bronzeBalance: 500, captchaToken: "cap_buy_1" })
    });
    const buyOkJson = await buyOk.json();
    assert.equal(buyOk.status, 200);
    assert.equal(buyOkJson.allowed, true);
    assert.equal(buyOkJson.qty, 5);

    // 2. Game Market sales cadence: 1st & 2nd free, 3rd requires captcha, 4th & 5th free, 6th requires captcha
    const doSell = async ({ token = null, expectStatus = 200, itemId = null, cropId = "corn" }) => {
      const valRes = await fetch(`${srv.url}/validate-sell-crops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uid,
          ...(itemId ? { itemId } : { cropId }),
          qty: 2,
          ownedQty: 10,
          ...(token ? { captchaToken: token } : {})
        })
      });
      const valJson = await valRes.json();
      assert.equal(valRes.status, expectStatus);
      if (expectStatus !== 200) return valJson;
      assert.equal(valJson.allowed, true);

      const confRes = await fetch(`${srv.url}/confirm-sell-crops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, name: "Farmer", txId: valJson.txId })
      });
      assert.equal(confRes.status, 200);
      return confRes.json();
    };

    const s1 = await doSell({});
    assert.equal(s1.sellCount, 1);
    assert.equal(s1.nextRequiresCaptcha, false);

    const s2 = await doSell({ cropId: null, itemId: "ore_coal" });
    assert.equal(s2.sellCount, 2);
    assert.equal(s2.nextRequiresCaptcha, true);

    // 3rd sale without token must fail with 403
    const s3Blocked = await doSell({ expectStatus: 403 });
    assert.equal(s3Blocked.captchaRequired, true);
    assert.equal(s3Blocked.sellCount, 2);

    // 3rd sale with valid token succeeds
    const s3Ok = await doSell({ token: "cap_sell_3" });
    assert.equal(s3Ok.sellCount, 3);
    assert.equal(s3Ok.nextRequiresCaptcha, false);

    const s4 = await doSell({});
    assert.equal(s4.sellCount, 4);
    assert.equal(s4.nextRequiresCaptcha, false);

    const s5 = await doSell({});
    assert.equal(s5.sellCount, 5);
    assert.equal(s5.nextRequiresCaptcha, true);

    // 6th sale without token blocked again
    const s6Blocked = await doSell({ cropId: null, itemId: "fish_sardine", expectStatus: 403 });
    assert.equal(s6Blocked.captchaRequired, true);

    // 6th sale with valid token succeeds
    const s6Ok = await doSell({ cropId: null, itemId: "fish_sardine", token: "cap_sell_6" });
    assert.equal(s6Ok.sellCount, 6);
    assert.equal(s6Ok.nextRequiresCaptcha, false);

    assert.ok(seenTokens.includes("cap_buy_1"));
    assert.ok(seenTokens.includes("cap_sell_3"));
    assert.ok(seenTokens.includes("cap_sell_6"));
  } finally {
    if (dbState.dailyPool?.gameMarketSellCounts) {
      if (prevCount === undefined) delete dbState.dailyPool.gameMarketSellCounts[uid];
      else dbState.dailyPool.gameMarketSellCounts[uid] = prevCount;
    }
    await srv.close();
  }
});

test("Mail send-gift rejects missing or invalid captcha when verifier is enabled", async () => {
  const wallet = { u_gift_sender: { bronze: 200 } };
  const users = { amigo: { uid: "u_gift_dest", username: "Amigo" } };
  const prevMail = dbState.userMail?.u_gift_dest;

  const srv = await startRouter(
    createMailRouter({
      adjustWallet: async (uid, _token, cur, delta) => {
        const current = wallet[uid]?.[cur] || 0;
        const next = current + delta;
        if (next < 0) return { ok: false, errorCode: "INSUFFICIENT_FUNDS", current };
        wallet[uid][cur] = next;
        return { ok: true, current: next };
      },
      resolveRecipient: async (q) => users[q.toLowerCase()] || null,
      readProfile: async () => ({ username: "Remetente" }),
      verifyCaptcha: async (tok) => (tok === "valid_gift_tok" ? { valid: true, token: tok } : { valid: false, error: "Invalid gift captcha" })
    }),
    "/api/mail"
  );

  try {
    const missingRes = await fetch(`${srv.url}/send-gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u_gift_sender", recipientQuery: "Amigo", bronzeAmount: 25 })
    });
    const missingJson = await missingRes.json();
    assert.equal(missingRes.status, 403);
    assert.equal(missingJson.errorCode, "CAPTCHA_REQUIRED");
    assert.equal(wallet.u_gift_sender.bronze, 200, "Must not debit bronze before captcha");

    const invalidRes = await fetch(`${srv.url}/send-gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u_gift_sender", recipientQuery: "Amigo", bronzeAmount: 25, captchaToken: "wrong" })
    });
    assert.equal(invalidRes.status, 403);
    assert.equal(wallet.u_gift_sender.bronze, 200);

    const okRes = await fetch(`${srv.url}/send-gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: "u_gift_sender", recipientQuery: "Amigo", bronzeAmount: 25, captchaToken: "valid_gift_tok" })
    });
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okJson.success, true);
    assert.equal(wallet.u_gift_sender.bronze, 165); // 200 - (25 + 10)
  } finally {
    if (prevMail === undefined) delete dbState.userMail.u_gift_dest;
    else dbState.userMail.u_gift_dest = prevMail;
    await srv.close();
  }
});

test("Captcha /init -> /verify -> /consume verifies token once and blocks replay", async () => {
  const srv = await startRouter(captchaRouter, "/api/captcha");
  const subId = `test_consume_${Date.now()}`;
  let verifiedToken = "";

  try {
    // 1. Forged or raw token without /init + /verify is rejected
    const forged = await fetch(`${srv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: "forged_raw_token" })
    });
    assert.equal(forged.status, 403);

    // 2. /init issues a signed init token (not yet verified)
    const initRes = await fetch(`${srv.url}/init`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sub_id: subId })
    });
    const initJson = await initRes.json();
    assert.equal(initRes.status, 200);
    assert.equal(initJson.success, true);
    assert.ok(initJson.token);

    // Consuming an unverified init token must fail
    const unverifiedConsume = await fetch(`${srv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: initJson.token })
    });
    assert.equal(unverifiedConsume.status, 403);

    // /verify without linksOpened: true must fail
    const verifyNoLinks = await fetch(`${srv.url}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: initJson.token, linksOpened: false })
    });
    assert.equal(verifyNoLinks.status, 400);

    // 3. /verify with linksOpened: true transitions to a verified token
    const verifyRes = await fetch(`${srv.url}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: initJson.token, linksOpened: true })
    });
    const verifyJson = await verifyRes.json();
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyJson.success, true);
    assert.ok(verifyJson.token);
    verifiedToken = verifyJson.token;

    // 4. First /consume succeeds
    const first = await fetch(`${srv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: verifiedToken })
    });
    const firstJson = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstJson.success, true);

    // 5. Replay must fail with 403 TOKEN_USED
    const second = await fetch(`${srv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: verifiedToken })
    });
    const secondJson = await second.json();
    assert.equal(second.status, 403);
    assert.equal(secondJson.errorCode, "TOKEN_USED");
  } finally {
    if (dbState.usedCaptchaTokens) delete dbState.usedCaptchaTokens[subId];
    await srv.close();
  }
});

test("All 6 gameplay flows ask action confirmation, show Casino risk warning, open verification links, and display 320x50 banner", () => {
  const modalSrc = fs.readFileSync(path.resolve("js/ui/modals/captchaModal.js"), "utf8");
  assert.match(modalSrc, /id="captcha-confirm-checkbox"/);
  assert.match(modalSrc, /id="captcha-warning-box"/);
  assert.match(modalSrc, /id="captcha-links-notice"/);
  assert.doesNotMatch(modalSrc, /bitcotasks/i);
  assert.match(modalSrc, /https:\/\/asiafilm\.org\/4\/e05a39d8360ea9cb129d5b8799df08c9/);
  assert.match(modalSrc, /7d71851ca37050e528552a2e64f6620c/);
  assert.match(modalSrc, /https:\/\/bauval\.org\/22\/7d71851ca37050e528552a2e64f6620c/);
  assert.match(modalSrc, /if \(!isConfirmed\(\)\)/);

  const mailSrc = fs.readFileSync(path.resolve("js/systems/mail.js"), "utf8");
  assert.match(mailSrc, /requestCaptchaVerification\([\s\S]*captcha\.giftQuestion/);

  const econSrc = fs.readFileSync(path.resolve("js/systems/economy.js"), "utf8");
  assert.match(econSrc, /requestCaptchaVerification\([\s\S]*captcha\.gmBuyQuestion/);
  assert.match(econSrc, /\(getGameMarketSellCount\(uid\)\s*\+\s*1\)\s*%\s*3\s*===\s*0/);
  assert.match(econSrc, /captcha\.gmSellQuestion/);

  const interSrc = fs.readFileSync(path.resolve("js/world/interactions.js"), "utf8");
  assert.match(interSrc, /if \(f\.id === "casino"\) return enterCasinoWithConfirmation\(\);/);
  assert.match(interSrc, /if \(f\.id === "mines"\) return enterMinesWithConfirmation\(me, exitMapEditMode\);/);
  assert.match(interSrc, /enterMinesWithConfirmation/);
  assert.match(interSrc, /t\("captcha\.minesTitle"\)/);
  assert.match(interSrc, /warningText:\s*t\("captcha\.casinoRiskWarning"\)/);
  assert.match(interSrc, /\/api\/captcha\/consume/);

  const wsSrc = fs.readFileSync(path.resolve("js/systems/workstation.js"), "utf8");
  assert.match(wsSrc, /t\("captcha\.poolDepositTitle"\)/);
  assert.match(wsSrc, /t\("captcha\.poolClaimShiftTitle"\)/);
  assert.match(wsSrc, /t\("captcha\.poolClaimDailyTitle"\)/);

  assert.match(mailSrc, /t\("captcha\.mailClaimPoolTitle"\)/);

  const marketSrc = fs.readFileSync(path.resolve("js/systems/market.js"), "utf8");
  assert.match(marketSrc, /captcha\.bazaarListQuestion/);
  assert.match(marketSrc, /captcha\.bazaarBuyQuestion/);
  assert.match(marketSrc, /consumeCaptchaTokenForBazaar/);

  assert.match(pt["captcha.casinoRiskWarning"], /conta e risco do jogador/i);
  assert.match(en["captcha.casinoRiskWarning"], /own risk/i);
  assert.match(pt["captcha.frameDesc"], /publicidades|pubs/i);
  assert.match(en["captcha.frameDesc"], /ads|advertisements/i);
  assert.ok(pt["captcha.minesTitle"]);
  assert.ok(en["captcha.minesTitle"]);
  assert.ok(pt["captcha.poolDepositTitle"]);
  assert.ok(en["captcha.poolDepositTitle"]);
  assert.ok(pt["captcha.poolClaimShiftTitle"]);
  assert.ok(en["captcha.poolClaimShiftTitle"]);
  assert.ok(pt["captcha.poolClaimDailyTitle"]);
  assert.ok(en["captcha.poolClaimDailyTitle"]);
  assert.ok(pt["captcha.mailClaimPoolTitle"]);
  assert.ok(en["captcha.mailClaimPoolTitle"]);
});

test("Task Wall removes BitcoTasks offerwall and defaults to AdsLab PTC tasks tab", () => {
  const ptcModalSrc = fs.readFileSync(path.resolve("js/ui/modals/ptcTasks.js"), "utf8");
  assert.doesNotMatch(ptcModalSrc, /bitcotask/i);
  assert.doesNotMatch(ptcModalSrc, /offerwall/i);
  assert.match(ptcModalSrc, /let activeTab = "tasks";/);

  const cssSrc = fs.readFileSync(path.resolve("css/modal.css"), "utf8");
  assert.doesNotMatch(cssSrc, /\.ptc-offerwall-/);
});

test("Verification oscillates 3-to-4 cadence silently, shows both ad providers, and alternates their order each verification", async () => {
  const modalSrc = fs.readFileSync(path.resolve("js/ui/modals/captchaModal.js"), "utf8");
  assert.match(modalSrc, /id="captcha-ad-click-card"/);
  assert.match(modalSrc, /\$\{requireAdClick \? "disabled" : ""\}/);
  assert.match(modalSrc, /if \(!adClickedForVerify\)/);
  assert.match(modalSrc, /incrementVerificationCount\(uid\)/);
  assert.match(modalSrc, /orderedAdsHtml/);
  assert.match(modalSrc, /data-ad-order="\$\{esc\(adOrder\.join\(","\)\)\}"/);
  assert.match(modalSrc, /renderZerAdsFallbackLink\(\);\s*\n\s*fetch\(/);

  // Ad-click prompt must NOT reveal any N-verification frequency to the user
  assert.ok(pt["captcha.adClickRequiredPrompt"]);
  assert.ok(en["captcha.adClickRequiredPrompt"]);
  assert.doesNotMatch(pt["captcha.adClickRequiredPrompt"], /\d|a cada|every/i);
  assert.doesNotMatch(en["captcha.adClickRequiredPrompt"], /\d|a cada|every/i);
  assert.ok(pt["captcha.verifyLockedBtn"]);
  assert.ok(en["captcha.verifyLockedBtn"]);
  assert.ok(pt["captcha.adClickCompleted"]);
  assert.ok(en["captcha.adClickCompleted"]);

  const {
    getVerificationCount,
    incrementVerificationCount,
    shouldRequireAdClickForVerification,
    getVerificationAdOrder
  } = await import("../js/ui/modals/captchaModal.js");

  const testUid = `verif_cadence_${Date.now()}`;
  assert.equal(getVerificationCount(testUid), 0);

  // Expected oscillation across 14 verifications: 3rd, 7th (+4), 10th (+3), 14th (+4)
  const expectedRequireAdClick = [
    false, false, true,            // 1, 2, 3 (gap = 3)
    false, false, false, true,     // 4, 5, 6, 7 (gap = 4)
    false, false, true,            // 8, 9, 10 (gap = 3)
    false, false, false, true      // 11, 12, 13, 14 (gap = 4)
  ];

  for (let i = 0; i < expectedRequireAdClick.length; i++) {
    assert.equal(
      shouldRequireAdClickForVerification(testUid),
      expectedRequireAdClick[i],
      `verification #${i + 1}`
    );
    const expectedOrder = i % 2 === 0 ? ["bauval", "zerads"] : ["zerads", "bauval"];
    assert.deepEqual(
      getVerificationAdOrder(testUid),
      expectedOrder,
      `ad order on verification #${i + 1}`
    );
    incrementVerificationCount(testUid);
  }
});

test("Ads are separated into interactive Publicidade boxes and menus use MacBook-style Genie animations", async () => {
  const modalSrc = fs.readFileSync(path.resolve("js/ui/modals/captchaModal.js"), "utf8");
  const modalUiSrc = fs.readFileSync(path.resolve("js/ui/modal.js"), "utf8");
  const loginSrc = fs.readFileSync(path.resolve("js/ui/login.js"), "utf8");
  const baseCss = fs.readFileSync(path.resolve("css/base.css"), "utf8");
  const modalCss = fs.readFileSync(path.resolve("css/modal.css"), "utf8");
  const html = fs.readFileSync(path.resolve("index.html"), "utf8");

  assert.equal(pt["captcha.adBoxLabel"], "Publicidade");
  assert.ok(en["captcha.adBoxLabel"]);
  assert.match(modalSrc, /class="ad-spot-box[\s\S]*t\("captcha\.adBoxLabel"\)/);
  assert.match(modalSrc, /openSurroundAd\(boxProvider,\s*e\.target\)/);
  assert.match(modalSrc, /openExternalVerificationTab\(resolveBoxAdUrl\(boxProvider\)\)/);
  assert.match(loginSrc, /wireLoginAdBoxes/);
  assert.match(html, /class="ad-spot-box" data-ad-provider="bauval" tabindex="0"/);
  assert.match(html, /class="ad-spot-box ad-spot-box--second" data-ad-provider="zerads" tabindex="0"/);
  assert.match(baseCss, /@keyframes adBoxSpotlightIn/);
  assert.match(baseCss, /@keyframes adBoxSweep/);
  assert.match(baseCss, /@keyframes adBoxPulse/);

  assert.match(modalCss, /@keyframes macGenieIn/);
  assert.match(modalCss, /@keyframes macGenieOut/);
  assert.match(modalUiSrc, /applyMacModalOrigin/);
  assert.match(modalUiSrc, /closeModalWithMacAnimation/);
  assert.match(modalSrc, /applyMacModalOrigin/);
  assert.match(modalSrc, /closeModalWithMacAnimation/);

  const { extractFirstHttpLinkFromHtml } = await import("../js/ui/modals/captchaModal.js");
  assert.equal(
    extractFirstHttpLinkFromHtml('<div><a href="https://zerads.com/ad/click.php?id=99">Go</a></div>'),
    "https://zerads.com/ad/click.php?id=99"
  );
  assert.equal(extractFirstHttpLinkFromHtml('<a href="javascript:alert(1)">bad</a>'), "");
});

test("Confirmation screens prefetch and trigger ZerAds pop script once on confirmation", async () => {
  const modalSrc = fs.readFileSync(path.resolve("js/ui/modals/captchaModal.js"), "utf8");
  const landSrc = fs.readFileSync(path.resolve("js/ui/modals/land.js"), "utf8");
  assert.match(modalSrc, /https:\/\/zerads\.com\/ad\/pop\.php\?ref=12580/);
  assert.match(modalSrc, /id="ZerAds468-captcha"/);
  assert.match(modalSrc, /https:\/\/zerads\.com\/ad\/ad\.php\?ref=12580&width=468/);
  assert.match(modalSrc, /zerAdsPopSession\.triggerOnConfirm\(\)/);
  assert.match(modalSrc, /Advertisment/);
  assert.match(landSrc, /createZerAdsConfirmationPopSession/);
  assert.match(landSrc, /modePopSession\.triggerOnConfirm\(\)/);

  const { parseZerAdsPopResponse, createZerAdsConfirmationPopSession } = await import("../js/ui/modals/captchaModal.js");

  assert.equal(parseZerAdsPopResponse("no ad available"), null);
  assert.deepEqual(
    parseZerAdsPopResponse('<script>window.open("https://example.org/promo?a=1", "_blank");</script>'),
    { url: "https://example.org/promo?a=1", useBlank: true }
  );
  assert.deepEqual(
    parseZerAdsPopResponse('<script>window.open("https://example.org/popup", "Advertisment", "menubar");</script>'),
    { url: "https://example.org/popup", useBlank: false }
  );
  assert.equal(
    parseZerAdsPopResponse('<script>window.open("javascript:alert(1)", "_blank");</script>'),
    null
  );

  const prevFetch = globalThis.fetch;
  const prevWin = globalThis.window;
  const openedCalls = [];
  globalThis.fetch = async (url) => {
    assert.equal(url, "https://zerads.com/ad/pop.php?ref=12580");
    return {
      text: async () => '<script>window.open("https://zerads.com/go/123", "Advertisment", "menubar");</script>'
    };
  };
  globalThis.window = {
    open: (...args) => {
      openedCalls.push(args);
      return {};
    }
  };

  try {
    const session = createZerAdsConfirmationPopSession();
    await new Promise((r) => setTimeout(r, 20));
    session.triggerOnConfirm();
    session.triggerOnConfirm(); // Second trigger ignored (AdClicked == 1)
    assert.equal(openedCalls.length, 1);
    assert.deepEqual(openedCalls[0], [
      "https://zerads.com/go/123",
      "Advertisment",
      "menubar, scrollbars, resizable, location"
    ]);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.window = prevWin;
  }
});

test("Workstation pool deposit, shift claim, and daily claim require valid captcha", async () => {
  const uid = `u_ws_cap_${Date.now()}`;
  const seenTokens = [];
  const mockVerify = async (tok) => {
    seenTokens.push(tok);
    if (tok === "valid_ws_tok") return { valid: true, token: tok };
    return { valid: false, error: "Invalid captcha" };
  };

  const srv = await startRouter(
    createWorkstationRouter({ verifyCaptcha: mockVerify }),
    "/api/workstation"
  );

  try {
    // 1. /validate-deposit without token -> 403
    const depNoToken = await fetch(`${srv.url}/validate-deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, name: "Worker", amount: 50, clientBalancePP: 100 })
    });
    assert.equal(depNoToken.status, 403);
    const depNoTokenJson = await depNoToken.json();
    assert.equal(depNoTokenJson.errorCode, "CAPTCHA_REQUIRED");

    // /validate-deposit with bad token -> 403
    const depBadToken = await fetch(`${srv.url}/validate-deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, name: "Worker", amount: 50, clientBalancePP: 100, captchaToken: "wrong" })
    });
    assert.equal(depBadToken.status, 403);

    // /validate-deposit with valid token -> 200
    const depOk = await fetch(`${srv.url}/validate-deposit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, name: "Worker", amount: 50, clientBalancePP: 100, captchaToken: "valid_ws_tok" })
    });
    assert.equal(depOk.status, 200);
    const depOkJson = await depOk.json();
    assert.equal(depOkJson.allowed, true);
    assert.ok(depOkJson.txId);

    // 2. /claim shift reward without token -> 403
    const claimNoToken = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid })
    });
    assert.equal(claimNoToken.status, 403);

    // /claim shift reward with valid token -> 200 (allowed: false or true based on whether shift ready)
    const claimOk = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, captchaToken: "valid_ws_tok" })
    });
    assert.equal(claimOk.status, 200);

    // 3. /daily-claim without token -> 403
    const dailyNoToken = await fetch(`${srv.url}/daily-claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid })
    });
    assert.equal(dailyNoToken.status, 403);

    // /daily-claim with valid token -> 200
    const dailyOk = await fetch(`${srv.url}/daily-claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, captchaToken: "valid_ws_tok" })
    });
    assert.equal(dailyOk.status, 200);
  } finally {
    await srv.close();
  }
});

test("Post Office claim requires captcha only when claiming Pool rewards", async () => {
  const uid = `u_mail_pool_cap_${Date.now()}`;
  const seenTokens = [];
  const mockVerify = async (tok) => {
    seenTokens.push(tok);
    if (tok === "valid_mail_tok") return { valid: true, token: tok };
    return { valid: false, error: "Invalid captcha" };
  };

  const srv = await startRouter(
    createMailRouter({
      verifyCaptcha: mockVerify
    }),
    "/api/mail"
  );

  try {
    // 1. Claiming welcome letter (non-pool) does NOT require captcha
    const welcomeRes = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, mailId: `welcome_${uid}` })
    });
    assert.equal(welcomeRes.status, 200);

    // 2. Claiming shift reward without captcha -> 403
    const shiftNoToken = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, mailId: `shift_reward_${uid}` })
    });
    assert.equal(shiftNoToken.status, 403);
    const shiftNoTokenJson = await shiftNoToken.json();
    assert.equal(shiftNoTokenJson.errorCode, "CAPTCHA_REQUIRED");

    // Claiming shift reward with valid captcha -> 200
    const shiftOk = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, mailId: `shift_reward_${uid}`, captchaToken: "valid_mail_tok" })
    });
    assert.equal(shiftOk.status, 200);

    // 3. Claiming daily pool reward without captcha -> 403
    const dailyNoToken = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, mailId: `daily_pool_${uid}` })
    });
    assert.equal(dailyNoToken.status, 403);

    // Claiming daily pool reward with valid captcha -> 200
    const dailyOk = await fetch(`${srv.url}/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid, mailId: `daily_pool_${uid}`, captchaToken: "valid_mail_tok" })
    });
    assert.equal(dailyOk.status, 200);
  } finally {
    if (dbState.userMail) delete dbState.userMail[uid];
    await srv.close();
  }
});


