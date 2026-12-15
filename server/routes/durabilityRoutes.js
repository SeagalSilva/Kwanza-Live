import { Router } from "express";
import { dbState, saveDb, normalizeBlacksmithConfig } from "../db.js";
import { resolveOptionalFirebaseUid } from "../services/firebasePoolSync.js";
import { extractBearerToken, fetchMarketConfigFromRtdb } from "../services/firebaseGovSync.js";
import { atomicAdjustUserCurrency } from "../services/firebaseWallet.js";
import { repairToolDurability, getMaxDurability, getToolDurability, consumeToolDurability } from "../services/durability.js";
import { calcToolRepairCost, getToolSpec } from "../../js/data/tools.js";

async function hydrateBlacksmithConfigIfCold(req) {
  const curTs = Number(dbState.marketUpdatedAt) || 0;
  if (curTs > 0 && dbState.blacksmithConfig) {
    dbState.blacksmithConfig = normalizeBlacksmithConfig(dbState.blacksmithConfig);
    return dbState.blacksmithConfig;
  }
  try {
    const idToken = extractBearerToken(req);
    const adminUid = req?.body?.uid || req?.query?.uid || "";
    const rtdbRes = await fetchMarketConfigFromRtdb({ idToken, adminUid });
    if (rtdbRes?.blacksmith) {
      dbState.blacksmithConfig = normalizeBlacksmithConfig(rtdbRes.blacksmith);
      const rtdbTs = Number(rtdbRes.updatedAt) || 0;
      if (rtdbTs > curTs || curTs === 0) {
        dbState.marketUpdatedAt = rtdbTs > 0 ? rtdbTs : 1;
      }
      saveDb();
    }
  } catch (_) {}
  dbState.blacksmithConfig = normalizeBlacksmithConfig(dbState.blacksmithConfig);
  return dbState.blacksmithConfig;
}

export function createDurabilityRouter({
  resolveAuth = resolveOptionalFirebaseUid,
  adjustCurrency = atomicAdjustUserCurrency,
  hydrateBlacksmith = hydrateBlacksmithConfigIfCold
} = {}) {
  const router = Router();

  router.get("/status", async (req, res) => {
    const rawUid = req.query.uid;
    if (!rawUid) return res.status(400).json({ error: "Missing uid" });

    const auth = await resolveAuth(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);

    const durMap = dbState.users?.[uid]?.toolDurability || {};
    const result = {};
    for (const [toolId, cur] of Object.entries(durMap)) {
      const max = getMaxDurability(toolId);
      const raw = Number(cur);
      const safeCur = Math.max(0, Math.min(max, Number.isFinite(raw) ? raw : max));
      result[toolId] = {
        current: safeCur,
        max,
        broken: safeCur <= 0
      };
    }

    const requested = String(req.query.tools || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const toolId of requested) {
      if (!result[toolId] && getToolSpec(toolId)) {
        const max = getMaxDurability(toolId);
        result[toolId] = { current: max, max, broken: false };
      }
    }

    res.json({ durability: result });
  });

  router.post("/consume", async (req, res) => {
    const { uid: rawUid, toolId, amount } = req.body || {};
    if (!rawUid || !toolId) {
      return res.status(400).json({ allowed: false, error: "Missing uid or toolId" });
    }
    const spec = getToolSpec(toolId);
    if (!spec) {
      return res.status(400).json({ allowed: false, error: "Invalid toolId" });
    }

    const auth = await resolveAuth(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);

    const currentDur = getToolDurability(uid, toolId);
    if (currentDur.broken) {
      return res.status(400).json({
        allowed: false,
        toolBroken: true,
        toolId,
        durability: currentDur,
        error: "Item quebrado! Repare-o no ferreiro."
      });
    }

    const dec = Math.max(1, Math.min(20, Math.floor(Number(amount) || 1)));
    const nextDur = consumeToolDurability(uid, toolId, dec);
    return res.json({
      allowed: true,
      toolId,
      durability: {
        current: nextDur.current,
        max: nextDur.max,
        broken: nextDur.broken
      }
    });
  });

  router.post("/repair", async (req, res) => {
    const { uid: rawUid, toolId, location } = req.body || {};
    if (!rawUid || !toolId) return res.status(400).json({ allowed: false, error: "Missing uid or toolId" });

    if (location !== "blacksmith") {
      return res.status(403).json({
        allowed: false,
        errorCode: "BLACKSMITH_ONLY",
        error: "Para reparar um item tens de ir ao Ferreiro."
      });
    }

    const bsCfg = await hydrateBlacksmith(req);
    const breakdown = calcToolRepairCost(toolId, bsCfg);
    if (!breakdown) {
      return res.status(400).json({ allowed: false, error: "Item inválido para reparação." });
    }

    const auth = await resolveAuth(req, rawUid);
    const uid = auth.verified ? auth.uid : String(rawUid);

    if (!dbState.users || typeof dbState.users !== "object") dbState.users = {};
    if (!dbState.users[uid]) {
      dbState.users[uid] = { inventory: {}, wallet: { bronze: 100, silver: 0, gold: 0 }, toolDurability: {} };
    }

    const user = dbState.users[uid];
    if (!user.wallet) user.wallet = { bronze: 100, silver: 0, gold: 0 };

    const repairCost = breakdown.cost;

    if (auth.verified && auth.idToken) {
      const debit = await adjustCurrency(uid, auth.idToken, "bronze", -repairCost);
      if (!debit.ok) {
        if (debit.errorCode === "INSUFFICIENT_FUNDS") {
          return res.status(400).json({
            allowed: false,
            errorCode: "INSUFFICIENT_BRONZE",
            error: "Bronze insuficiente para reparar o item.",
            repairCost,
            currentBronze: debit.current
          });
        }
        return res.status(502).json({
          allowed: false,
          error: debit.error || "Falha ao debitar bronze para reparação."
        });
      }
      user.wallet.bronze = debit.current;
    } else {
      if ((Number(user.wallet.bronze) || 0) < repairCost) {
        return res.status(400).json({
          allowed: false,
          errorCode: "INSUFFICIENT_BRONZE",
          error: "Bronze insuficiente para reparar o item.",
          repairCost
        });
      }
      user.wallet.bronze -= repairCost;
    }

    const rep = repairToolDurability(uid, toolId);
    saveDb();

    res.json({
      allowed: true,
      toolId,
      repairCost,
      breakdown,
      newBronze: user.wallet.bronze,
      wallet: user.wallet,
      durability: {
        current: rep.current,
        max: rep.max,
        broken: false
      }
    });
  });

  return router;
}

export default createDurabilityRouter();
