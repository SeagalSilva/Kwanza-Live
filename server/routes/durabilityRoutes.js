import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { resolveOptionalFirebaseUid } from "../services/firebasePoolSync.js";
import { getToolDurability, repairToolDurability, getMaxDurability } from "../services/durability.js";
import { TOOLS, getToolSpec } from "../../js/data/tools.js";

const router = Router();

router.get("/status", async (req, res) => {
  const rawUid = req.query.uid;
  if (!rawUid) return res.status(400).json({ error: "Missing uid" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  if (!dbState.users || !dbState.users[uid]) {
    return res.json({ durability: {} });
  }

  const durMap = dbState.users[uid].toolDurability || {};
  const result = {};
  for (const [toolId, cur] of Object.entries(durMap)) {
    const max = getMaxDurability(toolId);
    result[toolId] = {
      current: Math.max(0, Math.min(max, Number(cur) || 0)),
      max,
      broken: (Number(cur) || 0) <= 0
    };
  }

  res.json({ durability: result });
});

router.post("/repair", async (req, res) => {
  const { uid: rawUid, toolId } = req.body || {};
  if (!rawUid || !toolId) return res.status(400).json({ error: "Missing uid or toolId" });

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);

  if (!dbState.users || !dbState.users[uid]) {
    dbState.users[uid] = { inventory: {}, wallet: { bronze: 100, silver: 0, gold: 0 }, toolDurability: {} };
  }

  const user = dbState.users[uid];
  if (!user.wallet) user.wallet = { bronze: 100, silver: 0, gold: 0 };

  const parsed = getToolSpec(toolId);
  const baseSpec = TOOLS[parsed?.baseId || toolId];
  const repairCost = Math.max(10, Math.round((Number(baseSpec?.craftFeeBronze) || 20) * 0.35));

  if ((Number(user.wallet.bronze) || 0) < repairCost) {
    return res.status(400).json({ allowed: false, error: "Bronze insuficiente para reparar a ferramenta.", repairCost });
  }

  user.wallet.bronze -= repairCost;
  const rep = repairToolDurability(uid, toolId);
  saveDb();

  res.json({
    allowed: true,
    toolId,
    repairCost,
    wallet: user.wallet,
    durability: {
      current: rep.current,
      max: rep.max,
      broken: false
    }
  });
});

export default router;
