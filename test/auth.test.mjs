import { test } from "node:test";
import assert from "node:assert/strict";
import { createAuthMiddleware } from "../server/middleware/auth.js";

// Fake verifier: token "tok-<uid>-<email>" -> verified identity
const verify = async (token) => {
  if (!token.startsWith("tok-")) return null;
  const [head, email] = token.split("|");
  return { uid: head.slice(4), email };
};
let verifyCalls = 0;
const counting = async (t) => { verifyCalls++; return verify(t); };
const ADMIN = "seagalsilva@gmail.com";

// Resolves when the middleware calls next() or sends a response.
function run(mw, { body = {}, query = {}, params = {}, token = "" } = {}) {
  const req = { body, query, params, headers: token ? { authorization: `Bearer ${token}` } : {} };
  return new Promise((resolve) => {
    const state = { status: 200, json: null, nexted: false };
    const finish = () => resolve({ req, status: state.status, json: state.json, nexted: state.nexted });
    const res = {
      status(s) { state.status = s; return this; },
      json(b) { state.json = b; finish(); return this; }
    };
    mw(req, res, () => { state.nexted = true; finish(); });
  });
}

test("public request without uid passes without verifying", async () => {
  verifyCalls = 0;
  const mw = createAuthMiddleware({ verify: counting });
  const r = await run(mw, { query: {} });
  assert.equal(r.nexted, true);
  assert.equal(verifyCalls, 0);
});

test("request naming a uid without a token is rejected", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { uid: "alice" } });
  assert.equal(r.status, 401);
  assert.equal(r.nexted, false);
});

test("token for alice cannot act as bob", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { uid: "bob" }, token: "tok-alice|a@x.com" });
  assert.equal(r.status, 403);
  assert.equal(r.nexted, false);
});

test("matching uid passes and sets authUid", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { uid: "alice" }, token: "tok-alice|a@x.com" });
  assert.equal(r.nexted, true);
  assert.equal(r.req.authUid, "alice");
});

test("uid in params is checked too (mail inbox)", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { params: { uid: "bob" }, token: "tok-alice|a@x.com" });
  assert.equal(r.status, 403);
});

test("non-admin cannot claim adminEmail", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { adminEmail: ADMIN }, token: "tok-alice|a@x.com" });
  assert.equal(r.status, 403);
});

test("admin token with matching adminEmail passes", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { adminEmail: ADMIN, uid: "admin1" }, token: `tok-admin1|${ADMIN}` });
  assert.equal(r.nexted, true);
});

test("adminEmail spoofed in body with other user's token is rejected", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { adminEmail: ADMIN, uid: "u2" }, token: "tok-u2|other@x.com" });
  assert.equal(r.status, 403);
});

test("invalid token is rejected", async () => {
  const mw = createAuthMiddleware({ verify });
  const r = await run(mw, { body: { uid: "alice" }, token: "garbage" });
  assert.equal(r.status, 401);
});

test("verified tokens are cached for a minute", async () => {
  verifyCalls = 0;
  const mw = createAuthMiddleware({ verify: counting });
  await run(mw, { body: { uid: "carol" }, token: "tok-carol|c@x.com" });
  await run(mw, { body: { uid: "carol" }, token: "tok-carol|c@x.com" });
  assert.equal(verifyCalls, 1);
});
