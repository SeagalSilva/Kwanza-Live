// Verifies that casino bets and payouts are executed server-authoritatively
// using FIREBASE_DB_SECRET, so a modified client cannot fabricate payouts or skip bet deductions.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FIREBASE_DB_SECRET = "test-secret";

const wallets = {
  alice: { bronze: 100 },
  bob: { bronze: 50 },
  poor: { bronze: 2 }
};
let rev = 0;
const tag = () => "etag-" + (rev++);

globalThis.fetch = async (url, opts = {}) => {
  const method = opts.method || "GET";
  let m;
  if ((m = url.match(/users\/([^/]+)\/save\/wallet\/([^.]+)\.json/))) {
    const [, uid, cur] = m;
    wallets[uid] = wallets[uid] || {};
    if (method === "GET") {
      const v = wallets[uid][cur] ?? 0;
      return { ok: true, headers: { get: () => tag() }, json: async () => v };
    }
    if (method === "PUT") {
      wallets[uid][cur] = JSON.parse(opts.body);
      return { ok: true, status: 200 };
    }
  }
  return { ok: false, status: 404 };
};

const { default: router, pruneStale } = await import("../server/routes/casino.js");
const h = router._routes;

function call(route, body) {
  return new Promise((resolve) => {
    const res = {
      status(s) { this._s = s; return this; },
      json(b) { resolve({ status: this._s || 200, body: b }); }
    };
    h[route]({ body, authUid: body?.uid }, res);
  });
}

test("slot validate-spin authoritatively debits bet from player wallet", async () => {
  wallets.alice.bronze = 100;
  const res = await call("POST /slot/validate-spin", {
    uid: "alice",
    machineId: "slot_1",
    bet: 10,
    bronzeBalance: 100
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.allowed, true);
  assert.equal(res.body.cost, 10);
  assert.equal(wallets.alice.bronze, 90, "authoritative wallet was charged 10 bronze");
});

test("slot validate-spin rejects when wallet has insufficient funds", async () => {
  wallets.poor.bronze = 2;
  const res = await call("POST /slot/validate-spin", {
    uid: "poor",
    machineId: "slot_2",
    bet: 10,
    bronzeBalance: 100 // client claims 100, but authoritative wallet only has 2
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.allowed, false);
  assert.equal(wallets.poor.bronze, 2, "wallet balance unchanged on rejection");
});

test("slot spin credits win server-side without trusting client payout reports", async () => {
  wallets.alice.bronze = 100;
  const val = await call("POST /slot/validate-spin", {
    uid: "alice",
    machineId: "slot_1",
    bet: 5,
    bronzeBalance: 100
  });
  assert.equal(val.status, 200);
  assert.equal(wallets.alice.bronze, 95);

  const spin = await call("POST /slot/spin", {
    uid: "alice",
    name: "Alice",
    txId: val.body.txId
  });
  assert.equal(spin.status, 200);
  assert.equal(spin.body.success, true);
  const expectedEnd = 95 + (spin.body.payout || 0);
  assert.equal(wallets.alice.bronze, expectedEnd, "wallet reflects server payout");
});

test("roulette validate-spin debits bet authoritatively", async () => {
  wallets.bob.bronze = 50;
  const res = await call("POST /roulette/validate-spin", {
    uid: "bob",
    bet: 15,
    bronzeBalance: 50
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.allowed, true);
  assert.equal(wallets.bob.bronze, 35, "roulette bet charged 15 bronze");
});

const { dbState } = await import("../server/db.js");

test("pruneStale auto-refunds abandoned spin whose bet was charged", async () => {
  if (dbState.casino) dbState.casino.pendingSpins = {};
  wallets.bob.bronze = 50;
  const val = await call("POST /roulette/validate-spin", {
    uid: "bob",
    bet: 10,
    bronzeBalance: 50
  });
  assert.equal(val.status, 200);
  assert.equal(wallets.bob.bronze, 40);

  // Advance time beyond 5-minute spin cutoff
  const future = Date.now() + 6 * 60 * 1000;
  await pruneStale(future);

  assert.equal(wallets.bob.bronze, 50, "abandoned charged bet was auto-refunded");
});
