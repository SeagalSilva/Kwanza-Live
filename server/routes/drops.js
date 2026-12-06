import { Router } from "express";
import { resolveOptionalFirebaseUid } from "../services/firebasePoolSync.js";
import {
  listActiveDrops,
  dropItemForUser,
  pickupDropForUser
} from "../services/groundDrops.js";

export function createDropsRouter({
  resolveAuth = resolveOptionalFirebaseUid,
  dropItem = dropItemForUser,
  pickupDrop = pickupDropForUser,
  listDrops = listActiveDrops,
  now = () => Date.now()
} = {}) {
  const router = Router();

  router.get("/list", (req, res) => {
    const nowMs = now();
    const room = typeof req.query?.room === "string" && req.query.room ? req.query.room : null;
    const cityId = typeof req.query?.cityId === "string" && req.query.cityId ? req.query.cityId : null;
    const drops = listDrops({ room, cityId, nowMs });
    res.json({ success: true, drops, serverNow: nowMs });
  });

  router.post("/drop", async (req, res) => {
    const { uid: rawUid, ownerName, itemId, qty, room, cityId, x, y } = req.body || {};
    if (!rawUid) {
      return res.status(400).json({ success: false, allowed: false, error: "UID required" });
    }
    const auth = await resolveAuth(req, rawUid);
    if (!auth.verified || !auth.idToken) {
      return res.status(401).json({ success: false, allowed: false, error: "Sessão inválida." });
    }

    const result = await dropItem({
      uid: auth.uid,
      idToken: auth.idToken,
      ownerName,
      itemId,
      qty,
      room,
      cityId,
      x,
      y,
      nowMs: now()
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        success: false,
        allowed: false,
        errorCode: result.errorCode,
        error: result.error
      });
    }

    return res.json({
      success: true,
      allowed: true,
      drop: result.drop,
      newQty: result.newQty,
      clearedSlots: result.clearedSlots || [],
      serverNow: now()
    });
  });

  router.post("/pickup", async (req, res) => {
    const { uid: rawUid, dropId } = req.body || {};
    if (!rawUid) {
      return res.status(400).json({ success: false, allowed: false, error: "UID required" });
    }
    const auth = await resolveAuth(req, rawUid);
    if (!auth.verified || !auth.idToken) {
      return res.status(401).json({ success: false, allowed: false, error: "Sessão inválida." });
    }

    const result = await pickupDrop({
      uid: auth.uid,
      idToken: auth.idToken,
      dropId,
      nowMs: now()
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        success: false,
        allowed: false,
        errorCode: result.errorCode,
        remainingSec: result.remainingSec,
        protectedUntil: result.protectedUntil,
        error: result.error
      });
    }

    return res.json({
      success: true,
      allowed: true,
      drop: result.drop,
      itemId: result.itemId,
      qty: result.qty,
      newQty: result.newQty,
      serverNow: now()
    });
  });

  return router;
}

export default createDropsRouter();
