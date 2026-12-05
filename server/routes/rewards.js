// Rewards API routes: GET /state, POST /event, POST /claim.
import { Router } from "express";
import { extractBearerToken } from "../services/firebaseGovSync.js";
import { atomicAdjustUserCurrency } from "../services/firebaseWallet.js";
import {
  buildRewardsSnapshot,
  recordRewardEvent,
  claimReward
} from "../services/rewards.js";

export function createRewardsRouter({
  adjustWallet = atomicAdjustUserCurrency,
  now = () => Date.now()
} = {}) {
  const router = Router();

  router.get("/state", (req, res) => {
    const uid = String(req.authUid || req.query?.uid || "").trim();
    if (!uid) {
      return res.status(400).json({ ok: false, error: "uid is required" });
    }
    const snapshot = buildRewardsSnapshot(uid, now());
    return res.json({ ok: true, snapshot });
  });

  router.post("/event", (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const uid = String(req.authUid || body.uid || "").trim();
    const type = String(body.type || "").trim();
    if (!uid || !type) {
      return res.status(400).json({ ok: false, error: "uid and type are required" });
    }
    const result = recordRewardEvent(uid, type, body.meta || {}, now());
    return res.json({ ok: true, ...result });
  });

  router.post("/claim", async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const uid = String(req.authUid || body.uid || "").trim();
    const kind = String(body.kind || "").trim();
    const id = String(body.id || "").trim();
    const idToken = extractBearerToken(req);
    if (!uid || !kind) {
      return res.status(400).json({ ok: false, error: "uid and kind are required" });
    }
    const result = await claimReward(uid, { kind, id, idToken, adjustWallet }, now());
    if (!result.ok) {
      return res.status(result.status || 400).json({ ok: false, error: result.error });
    }
    return res.json({ ok: true, granted: result.granted, snapshot: result.snapshot });
  });

  return router;
}

export default createRewardsRouter();
