// API routes for Missions System
import { Router } from "express";
import { extractBearerToken } from "../services/firebaseGovSync.js";
import { atomicAdjustUserCurrency } from "../services/firebaseWallet.js";
import {
  getMissionsState,
  recordMissionProgress,
  claimMissionReward
} from "../services/missionsService.js";

const ALLOWED_CLIENT_METRICS = new Set(["farm_harvest", "gather_hits"]);

export function createMissionsRouter({ adjustWallet = atomicAdjustUserCurrency } = {}) {
  const router = Router();
  const resolveUid = (req, raw) => String(req.authUid || raw || "").trim();

  router.get("/state", (req, res) => {
    const uid = resolveUid(req, req.query?.uid);
    if (!uid) return res.status(400).json({ ok: false, error: "uid is required" });
    return res.json({ ok: true, missions: getMissionsState(uid) });
  });

  router.post("/event", (req, res) => {
    const { uid: rawUid, metric, delta } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !ALLOWED_CLIENT_METRICS.has(String(metric || ""))) {
      return res.status(400).json({ ok: false, error: "Invalid mission event" });
    }
    const amt = Math.max(1, Math.min(25, Math.floor(Number(delta) || 1)));
    recordMissionProgress(uid, String(metric), amt);
    return res.json({ ok: true, missions: getMissionsState(uid) });
  });

  router.post("/claim", async (req, res) => {
    const { uid: rawUid, missionId } = req.body || {};
    const uid = resolveUid(req, rawUid);
    if (!uid || !missionId) return res.status(400).json({ ok: false, error: "Missing fields" });

    const resClaim = claimMissionReward(uid, String(missionId));
    if (!resClaim.ok) return res.status(400).json(resClaim);

    const reward = { pp: Math.max(0, Math.floor(Number(resClaim.reward?.pp) || 0)) };
    const idToken = extractBearerToken(req);
    let firebaseSynced = false;
    if (idToken && reward.pp > 0) {
      const rPp = await adjustWallet(uid, idToken, "pp", reward.pp);
      firebaseSynced = Boolean(rPp?.ok);
    }

    return res.json({
      ok: true,
      missionId: resClaim.missionId,
      reward,
      firebaseSynced,
      missions: resClaim.state
    });
  });

  return router;
}

export default createMissionsRouter();
