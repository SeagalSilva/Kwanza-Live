import { Router } from "express";
import crypto from "crypto";
import { saveDb } from "../db.js";
import {
  recordDailyPoints,
  getDailyPoolView,
  beginDailyPoolClaim,
  confirmDailyPoolClaim,
  rollbackDailyPoolClaim,
  isValidPlayerName
} from "../services/dailyPool.js";
import {
  RATE_PERCENT,
  calcShiftBronze,
  getOrUpdateWorkstationUser,
  addShiftPoolPoints,
  getShiftPoolView,
  beginShiftClaim,
  confirmShiftClaim,
  rollbackShiftClaim
} from "../services/workstationShift.js";
import { recordMissionProgress } from "../services/missionsService.js";
import {
  resolveOptionalFirebaseUid,
  hydrateUserPoolFromFirebase,
  syncAllPlayersPoolFromFirebase,
  persistUserPoolToFirebase
} from "../services/firebasePoolSync.js";
import { verifyAdsLabToken } from "./captcha.js";

export { calcShiftBronze, getOrUpdateWorkstationUser, getShiftPoolView };

export function createWorkstationRouter({
  verifyCaptcha = null
} = {}) {
  const router = Router();
  const effectiveVerifyCaptcha = typeof verifyCaptcha === "function"
    ? verifyCaptcha
    : verifyAdsLabToken;

  router.get("/status", async (req, res) => {
    const rawUid = String(req.query.uid || "");
    if (!rawUid) return res.status(400).json({ error: "UID is required" });

    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : rawUid;
    const name = req.query.name ? String(req.query.name) : null;
    const knownDailyDates = req.query.claimedDates ? String(req.query.claimedDates) : null;
    const knownShiftCycles = req.query.claimedShifts ? String(req.query.claimedShifts) : null;

    if (auth.idToken) {
      await Promise.all([
        hydrateUserPoolFromFirebase(uid, auth.idToken, { deferSettle: true }),
        syncAllPlayersPoolFromFirebase(auth.idToken, { deferSettle: true })
      ]);
    } else {
      await syncAllPlayersPoolFromFirebase("", { deferSettle: true });
    }

    const { state, currentCycleId, cycleRemainingMs } = getOrUpdateWorkstationUser(uid, name, knownShiftCycles);
    const now = Date.now();
    const shiftPool = getShiftPoolView(uid, now);
    const dailyPool = getDailyPoolView(uid, now, knownDailyDates);

    if (auth.idToken) {
      // Persist settled snapshot so newly settled offline/boundary rewards and public board stay synced for delayed collection
      await persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
    }

    res.json({
      cycleId: currentCycleId,
      cycleDurationMs: shiftPool.cycleDurationMs,
      cycleRemainingMs,
      depositedPP: state.depositedPP,
      estimatedBronze: calcShiftBronze(state.depositedPP),
      readyToClaimBronze: state.readyToClaimBronze,
      ratePercent: RATE_PERCENT,
      history: state.history,
      shiftPool,
      dailyPool,
      serverTimeUtc: Date.now()
    });
  });

  // Step 1: Ask the server whether the deposit action is allowed before deducting client wallet
  router.post("/validate-deposit", async (req, res) => {
    const { uid, name, amount, clientBalancePP, captchaToken } = req.body || {};
    const depositAmt = Math.floor(Number(amount));
    const balPP = Math.floor(Number(clientBalancePP));

    if (!uid || isNaN(depositAmt) || depositAmt <= 0) {
      return res.status(400).json({ allowed: false, error: "Valid positive amount is required" });
    }
    if (isNaN(balPP) || balPP < depositAmt) {
      return res.status(400).json({ allowed: false, error: "Insufficient Pool Points" });
    }

    if (effectiveVerifyCaptcha) {
      if (!captchaToken) {
        return res.status(403).json({
          allowed: false,
          error: "Verificação de segurança (captcha) obrigatória para colocar pontos na Pool.",
          errorCode: "CAPTCHA_REQUIRED"
        });
      }
      const capCheck = await effectiveVerifyCaptcha(captchaToken);
      if (!capCheck?.valid) {
        return res.status(403).json({
          allowed: false,
          error: capCheck?.error || "Captcha inválido ou ainda não resolvido.",
          errorCode: capCheck?.errorCode || "CAPTCHA_FAILED"
        });
      }
    }

    const { state, currentCycleId, cycleRemainingMs } = getOrUpdateWorkstationUser(String(uid), name);
    const resolvedName = name || state.name || "";
    if (!isValidPlayerName(resolvedName)) {
      return res.status(400).json({ allowed: false, error: "Nome de jogador válido necessário para participar da pool." });
    }
    const txId = crypto.randomUUID();
    state.pendingTx[txId] = {
      amount: depositAmt,
      cycleId: currentCycleId,
      createdAt: Date.now()
    };

    // Prune expired pending transactions (>5 min)
    const cutoff = Date.now() - 5 * 60 * 1000;
    for (const [id, tx] of Object.entries(state.pendingTx)) {
      if (tx.createdAt < cutoff) delete state.pendingTx[id];
    }
    saveDb();

    res.json({
      allowed: true,
      txId,
      cycleId: currentCycleId,
      cycleRemainingMs
    });
  });

  // Step 2: Confirm deposit after wallet deduction & persist to server DB + Firebase RTDB
  router.post("/deposit", async (req, res) => {
    const { uid: rawUid, name, amount, txId } = req.body || {};
    const depositAmt = Math.floor(Number(amount));
    if (!rawUid || isNaN(depositAmt) || depositAmt <= 0) {
      return res.status(400).json({ error: "Valid amount is required" });
    }

    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);

    if (auth.idToken) {
      await hydrateUserPoolFromFirebase(uid, auth.idToken);
    }

    const { state, currentCycleId, cycleRemainingMs } = getOrUpdateWorkstationUser(uid, name);
    const resolvedName = name || state.name || "";
    if (!isValidPlayerName(resolvedName)) {
      return res.status(400).json({ error: "Nome de jogador válido necessário para participar da pool." });
    }

    if (txId) {
      const tx = state.pendingTx[txId];
      if (!tx || tx.amount !== depositAmt) {
        return res.status(400).json({ error: "Invalid or expired deposit authorization" });
      }
      delete state.pendingTx[txId];
    }

    const now = Date.now();
    const shiftAdded = addShiftPoolPoints(uid, name || state.name, depositAmt, now, { source: "deposit" });

    recordDailyPoints(uid, name || state.name, depositAmt, now, "deposit");
    recordMissionProgress(uid, "pool_deposit", depositAmt, now);

    if (auth.idToken) {
      await persistUserPoolToFirebase(uid, auth.idToken);
      if (shiftAdded?.referralBonus?.referrerUid) {
        await persistUserPoolToFirebase(shiftAdded.referralBonus.referrerUid, "").catch(() => {});
      }
      await syncAllPlayersPoolFromFirebase(auth.idToken, { force: true });
    } else {
      await syncAllPlayersPoolFromFirebase("", { force: true });
    }

    const shiftPool = getShiftPoolView(uid, now);
    const dailyPool = getDailyPoolView(uid, now);
    res.json({
      success: true,
      cycleId: currentCycleId,
      cycleRemainingMs,
      depositedPP: state.depositedPP,
      estimatedBronze: calcShiftBronze(state.depositedPP),
      readyToClaimBronze: state.readyToClaimBronze,
      ratePercent: RATE_PERCENT,
      history: state.history,
      shiftPool,
      dailyPool,
      serverTimeUtc: now
    });
  });

  // Claim completed 30m shift bronze reward (idempotent confirm / rollback)
  router.post("/claim", async (req, res) => {
    const { uid: rawUid, claimedShiftCycles, captchaToken } = req.body || {};
    if (!rawUid) return res.status(400).json({ error: "UID is required" });

    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);
    if (auth.idToken) {
      await hydrateUserPoolFromFirebase(uid, auth.idToken);
    }

    if (effectiveVerifyCaptcha) {
      if (!captchaToken) {
        return res.status(403).json({
          allowed: false,
          error: "Verificação de segurança (captcha) obrigatória para levantar o prémio da Pool.",
          errorCode: "CAPTCHA_REQUIRED"
        });
      }
      const capCheck = await effectiveVerifyCaptcha(captchaToken);
      if (!capCheck?.valid) {
        return res.status(403).json({
          allowed: false,
          error: capCheck?.error || "Captcha inválido ou ainda não resolvido.",
          errorCode: capCheck?.errorCode || "CAPTCHA_FAILED"
        });
      }
    }

    const result = beginShiftClaim(uid, claimedShiftCycles);
    res.json({
      success: result.allowed,
      ...result
    });
  });

  router.post("/claim-confirm", async (req, res) => {
    const { uid: rawUid, claimId } = req.body || {};
    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid || "");
    confirmShiftClaim(uid, claimId);
    if (uid && auth.idToken) {
      await persistUserPoolToFirebase(uid, auth.idToken);
    }
    res.json({ success: true });
  });

  router.post("/claim-rollback", async (req, res) => {
    const { uid: rawUid, claimId } = req.body || {};
    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid || "");
    rollbackShiftClaim(uid, claimId);
    if (uid && auth.idToken) {
      await persistUserPoolToFirebase(uid, auth.idToken);
    }
    res.json({ success: true });
  });

  // Claim completed Daily Pool bronze reward (single-use per UTC date, idempotent confirm / rollback)
  router.post("/daily-claim", async (req, res) => {
    const { uid: rawUid, claimedDailyDates, captchaToken } = req.body || {};
    if (!rawUid) return res.status(400).json({ error: "UID is required" });

    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);
    if (auth.idToken) {
      await hydrateUserPoolFromFirebase(uid, auth.idToken);
    }

    if (effectiveVerifyCaptcha) {
      if (!captchaToken) {
        return res.status(403).json({
          allowed: false,
          error: "Verificação de segurança (captcha) obrigatória para levantar o prémio da Pool Diária.",
          errorCode: "CAPTCHA_REQUIRED"
        });
      }
      const capCheck = await effectiveVerifyCaptcha(captchaToken);
      if (!capCheck?.valid) {
        return res.status(403).json({
          allowed: false,
          error: capCheck?.error || "Captcha inválido ou ainda não resolvido.",
          errorCode: capCheck?.errorCode || "CAPTCHA_FAILED"
        });
      }
    }

    const result = beginDailyPoolClaim(uid, claimedDailyDates);
    res.json({
      success: result.allowed,
      ...result
    });
  });

  router.post("/daily-claim-confirm", async (req, res) => {
    const { uid: rawUid, claimId } = req.body || {};
    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid || "");
    confirmDailyPoolClaim(uid, claimId);
    if (uid && auth.idToken) {
      await persistUserPoolToFirebase(uid, auth.idToken);
    }
    res.json({ success: true });
  });

  router.post("/daily-claim-rollback", async (req, res) => {
    const { uid: rawUid, claimId } = req.body || {};
    const auth = await resolveOptionalFirebaseUid(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid || "");
    rollbackDailyPoolClaim(uid, claimId);
    if (uid && auth.idToken) {
      await persistUserPoolToFirebase(uid, auth.idToken);
    }
    res.json({ success: true });
  });

  return router;
}

export default createWorkstationRouter();
