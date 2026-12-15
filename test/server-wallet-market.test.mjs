// Verifies that buying a Bazaar listing is charged, claimed and paid out server-side, so a
// modified client can no longer buy a listing while reporting a smaller (or no) debit in the
// same request, and so two buyers can't both win the same listing.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.FIREBASE_DB_SECRET = "test-secret";

// In-memory fake Realtime Database: wallets, inventories and listings, each with an ETag that
// changes on every write so If-Match correctly rejects a stale conditional patch.
const wallets = { alice: { bronze: 100 }, bob: { bronze: 100 } };
const invs = { alice: {} };
const listings = {
  L1: { seller: "bob", sellerName: "Bob", item: "crop_corn", qty: 3, price: 20, currency: "bronze", createdAt: Date.now() }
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
      const v = wallets[uid][cur] || 0;
      return { ok: true, headers: { get: () => tag() }, json: async () => v };
    }
    wallets[uid][cur] = JSON.parse(opts.body);
    return { ok: true, status: 200 };
  }
  if ((m = url.match(/users\/([^/]+)\/save\/inv\/([^.]+)\.json/))) {
    const [, uid, item] = m;
    invs[uid] = invs[uid] || {};
    if (method === "GET") {
      const v = invs[uid][item] || 0;
      return { ok: true, headers: { get: () => tag() }, json: async () => v };
    }
    invs[uid][item] = JSON.parse(opts.body);
    return { ok: true, status: 200 };
  }
  if ((m = url.match(/market\/listings\/([^./]+)\.json/))) {
    const [, id] = m;
    if (method === "GET") {
      const v = listings[id] || null;
      return { ok: true, headers: { get: () => (v ? tag() + "-" + id : "") }, json: async () => v };
    }
    if (method === "PATCH") {
      const current = listings[id];
      if (current?.__conflict) return { status: 412 };
      Object.assign(listings[id], JSON.parse(opts.body));
      return { ok: true, status: 200 };
    }
  }
  return { ok: false, status: 404 };
};

const { default: router } = await import("../server/routes/market.js");
const h = router._routes;

function call(body) {
  return new Promise((resolve) => {
    const res = { status(s) { this._s = s; return this; }, json(b) { resolve({ status: this._s || 200, body: b }); } };
    h["POST /buy-listing"]({ body, authUid: body.uid }, res);
  });
}

test("buying a listing charges the buyer, pays the seller (minus fee) and delivers the item", async () => {
  const r = await call({ uid: "alice", id: "L1" });
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.equal(wallets.alice.bronze, 80); // 100 - 20
  assert.equal(wallets.bob.bronze, 119);  // 100 + net(20 -> fee 1 -> net 19)
  assert.equal(invs.alice.crop_corn, 3);
  assert.equal(listings.L1.soldTo, "alice");
});

test("buying an already-sold listing is rejected and nothing is charged", async () => {
  const before = wallets.alice.bronze;
  const r = await call({ uid: "alice", id: "L1" });
  assert.equal(r.status, 410);
  assert.equal(wallets.alice.bronze, before);
});

test("cannot buy your own listing", async () => {
  listings.L2 = { seller: "alice", sellerName: "Alice", item: "crop_corn", qty: 1, price: 5, currency: "bronze", createdAt: Date.now() };
  const r = await call({ uid: "alice", id: "L2" });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "ownListing");
});

test("insufficient funds: nothing is charged and the listing stays open", async () => {
  listings.L3 = { seller: "bob", sellerName: "Bob", item: "crop_corn", qty: 1, price: 99999, currency: "bronze", createdAt: Date.now() };
  const r = await call({ uid: "alice", id: "L3" });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, "notEnough");
  assert.equal(listings.L3.soldTo, undefined);
});

test("a listing claimed by someone else between read and claim refunds the buyer", async () => {
  listings.L4 = { seller: "bob", sellerName: "Bob", item: "crop_corn", qty: 1, price: 10, currency: "bronze", createdAt: Date.now(), __conflict: true };
  const before = wallets.alice.bronze;
  const r = await call({ uid: "alice", id: "L4" });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, "listingGone");
  assert.equal(wallets.alice.bronze, before, "charge was refunded after losing the race");
});
