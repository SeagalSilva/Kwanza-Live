import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import {
  DAY_MS,
  BILLBOARD_PACKAGES,
  getBillboardPackage,
  getBillboardAdExpiresAt,
  isBillboardAdActive,
  buildWeightedBillboardPlaylist,
  formatRemainingAdDuration
} from "../js/data/billboard.js";
import { LAND_MODE_COST_SILVER } from "../js/data/lands.js";
import { AD_SIGNS, applyMapConfig, isBlockedStatic, adSignAtWorld } from "../js/world/map.js";
import { createLandsRouter } from "../server/routes/lands.js";
import { createMailRouter } from "../server/routes/mail.js";
import { dbState } from "../server/db.js";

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

test("Billboard 8 packages match exact days, priority, and bronze pricing", () => {
  const expected = [
    ["1d_normal", 1, false, 150],
    ["1d_priority", 1, true, 240],
    ["7d_normal", 7, false, 700],
    ["7d_priority", 7, true, 1300],
    ["15d_normal", 15, false, 1450],
    ["15d_priority", 15, true, 2800],
    ["30d_normal", 30, false, 2750],
    ["30d_priority", 30, true, 5500]
  ];
  assert.equal(BILLBOARD_PACKAGES.length, 8);
  for (const [id, days, priority, priceBronze] of expected) {
    const pkg = getBillboardPackage(id);
    assert.ok(pkg, `Missing package ${id}`);
    assert.equal(pkg.days, days);
    assert.equal(pkg.priority, priority);
    assert.equal(pkg.priceBronze, priceBronze);
  }
});

test("Billboard expiration uses exact paid duration and priority repeats 2x in playlist", () => {
  const now = 1_700_000_000_000;
  const active1d = {
    id: "a1",
    text: "Picareta Ouro",
    packageId: "1d_priority",
    priority: true,
    createdAt: now,
    expiresAt: now + DAY_MS
  };
  const active7d = {
    id: "a2",
    text: "Sementes Trigo",
    packageId: "7d_normal",
    priority: false,
    createdAt: now,
    expiresAt: now + 7 * DAY_MS
  };
  assert.equal(getBillboardAdExpiresAt(active1d), now + DAY_MS);
  assert.equal(isBillboardAdActive(active1d, now + DAY_MS - 1), true);
  assert.equal(isBillboardAdActive(active1d, now + DAY_MS + 1), false);

  const playlist = buildWeightedBillboardPlaylist({ a1: active1d, a2: active7d }, now + 1000);
  const priorityCount = playlist.filter((x) => x.id === "a1").length;
  const normalCount = playlist.filter((x) => x.id === "a2").length;
  assert.equal(priorityCount, 2);
  assert.equal(normalCount, 1);
  assert.match(formatRemainingAdDuration(now + DAY_MS * 2 + 3_600_000, now), /^2d 1h$/);
});

test("Central billboard sits 2 tiles left over road, can be walked under, and signs omit floating pills", () => {
  applyMapConfig();
  const center = AD_SIGNS.find((s) => s.id === "sign_center");
  assert.ok(center);
  assert.equal(center.x, 23, "Central billboard must be 2 tiles left (x = 23)");
  assert.equal(center.y, 19);
  assert.equal(isBlockedStatic(center.x, center.y), false, "Center billboard ground tile must stay walkable");
  assert.equal(isBlockedStatic(center.x - 1, center.y), false, "Adjacent walk-under tiles must stay walkable");
  assert.ok(adSignAtWorld(center.x + 0.5, center.y - 1.5), "Overhead central billboard gantry should be clickable");

  const rendererSrc = fs.readFileSync(path.resolve("js/world/renderer.js"), "utf8");
  assert.equal(/for\s*\(\s*const s of AD_SIGNS\s*\)\s*\{\s*pill\(/.test(rendererSrc), false);
});

test("Bazaar interior syncs camera view, allows walking to Mercador Silas, and ads/captcha use showint_adslab + inline iframe", () => {
  const marketSrc = fs.readFileSync(path.resolve("js/world/marketRoom.js"), "utf8");
  assert.match(marketSrc, /view\.camX\s*=\s*cx;\s*view\.camY\s*=\s*cy;/);
  assert.match(marketSrc, /Math\.abs\(tx\s*-\s*10\)\s*<=\s*1\s*&&\s*\(ty\s*===\s*3\s*\|\|\s*ty\s*===\s*4\)/);
  assert.match(marketSrc, /tx\s*===\s*9\s*\|\|\s*tx\s*===\s*10\s*\|\|\s*tx\s*===\s*11/);
  assert.match(marketSrc, /npc\.y\s*\+\s*1\.5/);

  const adsSrc = fs.readFileSync(path.resolve("js/systems/ads.js"), "utf8");
  assert.match(adsSrc, /window\.showint_adslab/);

  const captchaSrc = fs.readFileSync(path.resolve("js/ui/modals/captchaModal.js"), "utf8");
  assert.match(captchaSrc, /<iframe[\s\S]*id="captcha-bauval-frame"/);
  assert.match(captchaSrc, /https:\/\/bitcotasks\.com\/directlink\/83535/);
});

test("Land mode switch always costs 5 silver (even first choice) and UI requires confirmation", async () => {
  assert.equal(LAND_MODE_COST_SILVER, 5);

  const landUiSrc = fs.readFileSync(path.resolve("js/ui/modals/land.js"), "utf8");
  assert.match(landUiSrc, /land-confirm-mode/);
  assert.match(landUiSrc, /land-cancel-mode/);
  assert.match(landUiSrc, /LAND_MODE_COST_SILVER/);

  const wallet = { u_land: { silver: 6 } };
  const prevLand = dbState.landOperations.land_test_fee;
  dbState.landOperations.land_test_fee = {
    owner: "u_land",
    ownerName: "Tester",
    mode: "farm",
    modeChangedAt: null,
    animals: {},
    stock: {},
    luckPrice: 5,
    luckCurrency: "bronze",
    pendingEarnings: { bronze: 0, silver: 0, gold: 0 },
    updatedAt: 100
  };

  const srv = await startRouter(
    createLandsRouter({
      adjustWallet: async (uid, _token, cur, delta) => {
        const current = wallet[uid]?.[cur] || 0;
        const next = current + delta;
        if (next < 0) return { ok: false, errorCode: "INSUFFICIENT_FUNDS", current };
        wallet[uid][cur] = next;
        return { ok: true, current: next };
      },
      syncFromFirebase: async () => {},
      persistToFirebase: async () => true
    }),
    "/api/lands"
  );

  try {
    // 1. First choice still costs 5 silver (6 -> 1)
    const r1 = await fetch(`${srv.url}/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ landId: "land_test_fee", uid: "u_land", ownerName: "Tester", mode: "animals" })
    });
    const d1 = await r1.json();
    assert.equal(r1.status, 200);
    assert.equal(d1.allowed, true);
    assert.equal(d1.costSilver, 5);
    assert.equal(d1.remainingSilver, 1);
    assert.equal(wallet.u_land.silver, 1);

    // 2. Trying another plot with only 1 silver fails with INSUFFICIENT_SILVER
    dbState.landOperations.land_test_low = {
      owner: "u_land",
      ownerName: "Tester",
      mode: "farm",
      modeChangedAt: null,
      animals: {},
      stock: {},
      pendingEarnings: { bronze: 0, silver: 0, gold: 0 },
      updatedAt: 100
    };
    const r2 = await fetch(`${srv.url}/mode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ landId: "land_test_low", uid: "u_land", ownerName: "Tester", mode: "bulkShop" })
    });
    const d2 = await r2.json();
    assert.equal(r2.status, 400);
    assert.equal(d2.errorCode, "INSUFFICIENT_SILVER");
    assert.equal(wallet.u_land.silver, 1);
  } finally {
    delete dbState.landOperations.land_test_fee;
    delete dbState.landOperations.land_test_low;
    if (prevLand) dbState.landOperations.land_test_fee = prevLand;
    await srv.close();
  }
});

test("Post office send-gift charges sender bronze from wallet service and delivers gift mail", async () => {
  const wallet = { u_sender: { bronze: 100 } };
  const users = { amigo: { uid: "u_dest", username: "Amigo" } };
  const prevMailSender = dbState.userMail?.u_dest;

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
      readProfile: async () => ({ username: "Remetente" })
    }),
    "/api/mail"
  );

  try {
    // Valid gift: 50 bronze + 10 tax = 60 debited -> 40 remaining
    const okRes = await fetch(`${srv.url}/send-gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "u_sender",
        recipientQuery: "Amigo",
        bronzeAmount: 50,
        message: "Boa colheita!"
      })
    });
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(okJson.success, true);
    assert.equal(okJson.remainingBronze, 40);
    assert.equal(wallet.u_sender.bronze, 40);
    assert.equal(dbState.userMail.u_dest[0].type, "gift");
    assert.equal(dbState.userMail.u_dest[0].reward.bronze, 50);

    // Insufficient funds: sending 35 + 10 = 45 with only 40 remaining
    const lowRes = await fetch(`${srv.url}/send-gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "u_sender",
        recipientQuery: "Amigo",
        bronzeAmount: 35,
        message: "Outro presente"
      })
    });
    const lowJson = await lowRes.json();
    assert.equal(lowRes.status, 400);
    assert.equal(lowJson.errorCode, "INSUFFICIENT_BRONZE");
    assert.equal(lowJson.needed, 45);
    assert.equal(lowJson.currentBronze, 40);

    // Recipient not found returns 404 without debiting
    const missRes = await fetch(`${srv.url}/send-gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: "u_sender",
        recipientQuery: "Inexistente",
        bronzeAmount: 5
      })
    });
    assert.equal(missRes.status, 404);
    assert.equal(wallet.u_sender.bronze, 40);
  } finally {
    if (prevMailSender === undefined) delete dbState.userMail.u_dest;
    else dbState.userMail.u_dest = prevMailSender;
    await srv.close();
  }
});
