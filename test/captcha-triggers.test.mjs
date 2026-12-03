import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { createEconomyRouter } from "../server/routes/economy.js";
import { createMailRouter } from "../server/routes/mail.js";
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

test("Captcha /consume verifies solved token once and blocks replay", async () => {
  const srv = await startRouter(captchaRouter, "/api/captcha");
  const realFetch = globalThis.fetch;
  const tok = `test_consume_${Date.now()}`;

  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://adslab.me/api/v1/captcha/session-info")) {
      return new Response(JSON.stringify({ success: true, status: "solved" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return realFetch(url, init);
  };

  try {
    const first = await realFetch(`${srv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: tok })
    });
    const firstJson = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstJson.success, true);

    // Replay must fail with 403 TOKEN_USED
    const second = await realFetch(`${srv.url}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ captchaToken: tok })
    });
    const secondJson = await second.json();
    assert.equal(second.status, 403);
    assert.equal(secondJson.errorCode, "TOKEN_USED");
  } finally {
    globalThis.fetch = realFetch;
    if (dbState.usedCaptchaTokens) delete dbState.usedCaptchaTokens[tok];
    await srv.close();
  }
});

test("All 6 gameplay flows ask action confirmation, show Casino risk warning, and invoke captcha", () => {
  const modalSrc = fs.readFileSync(path.resolve("js/ui/modals/captchaModal.js"), "utf8");
  assert.match(modalSrc, /id="captcha-confirm-checkbox"/);
  assert.match(modalSrc, /id="captcha-warning-box"/);
  assert.match(modalSrc, /if \(!captchaSolved \|\| !solvedToken\) return false;\s*if \(!isConfirmed\(\)\)/);

  const mailSrc = fs.readFileSync(path.resolve("js/systems/mail.js"), "utf8");
  assert.match(mailSrc, /requestCaptchaVerification\([\s\S]*captcha\.giftQuestion/);

  const econSrc = fs.readFileSync(path.resolve("js/systems/economy.js"), "utf8");
  assert.match(econSrc, /requestCaptchaVerification\([\s\S]*captcha\.gmBuyQuestion/);
  assert.match(econSrc, /\(getGameMarketSellCount\(uid\)\s*\+\s*1\)\s*%\s*3\s*===\s*0/);
  assert.match(econSrc, /captcha\.gmSellQuestion/);

  const interSrc = fs.readFileSync(path.resolve("js/world/interactions.js"), "utf8");
  assert.match(interSrc, /if \(f\.id === "casino"\) return enterCasinoWithConfirmation\(\);/);
  assert.match(interSrc, /warningText:\s*t\("captcha\.casinoRiskWarning"\)/);
  assert.match(interSrc, /\/api\/captcha\/consume/);

  const marketSrc = fs.readFileSync(path.resolve("js/systems/market.js"), "utf8");
  assert.match(marketSrc, /captcha\.bazaarListQuestion/);
  assert.match(marketSrc, /captcha\.bazaarBuyQuestion/);
  assert.match(marketSrc, /consumeCaptchaTokenForBazaar/);

  assert.match(pt["captcha.casinoRiskWarning"], /conta e risco do jogador/i);
  assert.match(en["captcha.casinoRiskWarning"], /own risk/i);
});
