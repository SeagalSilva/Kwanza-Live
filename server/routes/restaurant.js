import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { verifyAdsLabToken } from "./captcha.js";
import { getDishSpec, isPreparedDish } from "../../js/data/dishes.js";
import {
  normalizeCityId,
  getRestaurantSnapshot,
  subscribeCityRestaurant,
  registerPaidOrder,
  sitPlayerAtSeat,
  releasePlayerSeatOrLeave,
  ackCompletedOrder,
  advanceRestaurantCity,
  findActiveOrderForUid
} from "../services/restaurantRealtime.js";

function ensureRestaurantState() {
  if (!dbState.restaurant) {
    dbState.restaurant = {
      playerBreadClaims: {}, // uid -> count (max 10)
      playerStock: {} // foodId -> [listings]
    };
  }
  if (!dbState.restaurant.playerBreadClaims) dbState.restaurant.playerBreadClaims = {};
  if (!dbState.restaurant.playerStock) dbState.restaurant.playerStock = {};
}

export function createRestaurantRouter({
  verifyCaptcha = verifyAdsLabToken,
  now = () => Date.now()
} = {}) {
  const router = Router();

  router.get("/live", (req, res) => {
    const cityId = normalizeCityId(req.query?.cityId);
    const snapshot = getRestaurantSnapshot(cityId, now());
    res.set("Cache-Control", "no-cache, no-store, no-transform");
    res.json({ success: true, snapshot });
  });

  router.get("/stream", (req, res) => {
    const cityId = normalizeCityId(req.query?.cityId);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    });
    if (typeof res.flushHeaders === "function") res.flushHeaders();
    try {
      res.write("retry: 1200\n\n");
      if (typeof res.flush === "function") res.flush();
    } catch (_) {}

    const writeSnap = (snap) => {
      try {
        res.write(`event: restaurant\ndata: ${JSON.stringify(snap)}\n\n`);
        if (typeof res.flush === "function") res.flush();
      } catch (_) {}
    };

    writeSnap(getRestaurantSnapshot(cityId, now()));

    const unsubscribe = subscribeCityRestaurant(cityId, writeSnap);
    const pingTimer = setInterval(() => {
      try {
        res.write(": ping\n\n");
        if (typeof res.flush === "function") res.flush();
      } catch (_) {}
    }, 10_000);
    if (typeof pingTimer.unref === "function") pingTimer.unref();

    req.on("close", () => {
      clearInterval(pingTimer);
      unsubscribe();
    });
  });

  router.get("/state/:uid", (req, res) => {
    ensureRestaurantState();
    const uid = String(req.params.uid || "");
    const claims = dbState.restaurant.playerBreadClaims[uid] || 0;
    const systemBreadRemaining = Math.max(0, 10 - claims);

    res.json({
      success: true,
      systemBreadRemaining,
      systemBreadCost: 15,
      systemBreadEnergy: 25,
      playerStock: dbState.restaurant.playerStock
    });
  });

  router.post("/deposit", async (req, res) => {
    ensureRestaurantState();
    const { uid, name, captchaToken, foodId, qty, price } = req.body || {};
    const qtyNum = Math.floor(Number(qty) || 0);
    if (!uid || !foodId || qtyNum <= 0 || qtyNum > 200) {
      return res.status(400).json({ success: false, error: "Parâmetros de depósito inválidos" });
    }
    if (!isPreparedDish(foodId)) {
      return res.status(400).json({
        success: false,
        errorCode: "ONLY_PREPARED_DISHES",
        error: "Apenas pratos prontos cozinhados na Cozinha podem abastecer o restaurante!"
      });
    }
    const dish = getDishSpec(foodId);

    const captchaCheck = await verifyCaptcha(captchaToken);
    if (!captchaCheck.valid) {
      return res.status(403).json({ success: false, error: captchaCheck.error || "Captcha não resolvido" });
    }

    const listingId = `listing_${now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (!dbState.restaurant.playerStock[foodId]) {
      dbState.restaurant.playerStock[foodId] = [];
    }

    dbState.restaurant.playerStock[foodId].push({
      id: listingId,
      foodId,
      foodEmoji: dish.emoji,
      energyGain: dish.energyGain,
      qty: qtyNum,
      price: Math.max(1, Math.min(10_000, Math.floor(Number(price) || dish.suggestedPrice || 15))),
      sellerUid: String(uid),
      sellerName: name || "Jogador",
      createdAt: now()
    });

    saveDb();
    res.json({ success: true, listingId, playerStock: dbState.restaurant.playerStock });
  });

  router.post("/buy", async (req, res) => {
    ensureRestaurantState();
    const { uid, name, cityId, captchaToken, type, listingId, foodId, foodEmoji, foodName } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "UID necessário" });

    const nowMs = now();
    const cleanCity = normalizeCityId(cityId);
    const cityState = advanceRestaurantCity(cleanCity, nowMs);
    if (findActiveOrderForUid(cityState, uid)) {
      return res.status(409).json({
        success: false,
        errorCode: "ACTIVE_ORDER_EXISTS",
        error: "Já tens um pedido ativo no restaurante!"
      });
    }

    const captchaCheck = await verifyCaptcha(captchaToken);
    if (!captchaCheck.valid) {
      return res.status(403).json({ success: false, error: captchaCheck.error || "Captcha não resolvido" });
    }

    if (type === "system_bread") {
      const claims = dbState.restaurant.playerBreadClaims[uid] || 0;
      if (claims >= 10) {
        return res.status(400).json({ success: false, error: "Esgotou o limite de 10 pães de reposição do sistema!" });
      }
      dbState.restaurant.playerBreadClaims[uid] = claims + 1;
      saveDb();

      const reg = registerPaidOrder({
        cityId: cleanCity,
        uid,
        playerName: name || "Jogador",
        foodId: "bread",
        foodEmoji: foodEmoji || "🥖",
        foodName: foodName || "Pão do Sistema",
        energyGain: 25,
        nowMs
      });

      return res.json({
        success: true,
        energyGain: 25,
        cost: 15,
        remainingSystemBreads: 9 - claims,
        order: reg.order || null,
        snapshot: reg.snapshot || null
      });
    } else if (type === "player_food") {
      const listArr = dbState.restaurant.playerStock[foodId];
      if (!Array.isArray(listArr)) {
        return res.status(404).json({ success: false, error: "Estoque de alimento não encontrado" });
      }
      const idx = listArr.findIndex((item) => item.id === listingId);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: "Anúncio de alimento não encontrado" });
      }
      const listing = listArr[idx];
      listing.qty -= 1;
      const totalCost = listing.price;
      const sellerUid = listing.sellerUid;
      const dish = getDishSpec(foodId);
      const energyGain = Number(listing.energyGain) || Number(dish?.energyGain) || 35;
      const resolvedEmoji = dish?.emoji || listing.foodEmoji || foodEmoji || "🍲";

      if (listing.qty <= 0) {
        listArr.splice(idx, 1);
      }
      saveDb();

      const reg = registerPaidOrder({
        cityId: cleanCity,
        uid,
        playerName: name || "Jogador",
        foodId: foodId || "bread",
        foodEmoji: resolvedEmoji,
        foodName: foodName || foodId || "Prato",
        energyGain,
        nowMs
      });

      return res.json({
        success: true,
        energyGain,
        cost: totalCost,
        sellerUid,
        sellerEarnings: totalCost,
        order: reg.order || null,
        snapshot: reg.snapshot || null
      });
    }

    return res.status(400).json({ success: false, error: "Tipo de compra desconhecido" });
  });

  router.post("/sit", (req, res) => {
    const { uid, name, cityId, tableId, seatIdx, orderId } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "UID necessário" });
    const result = sitPlayerAtSeat({
      cityId,
      uid,
      playerName: name || "Jogador",
      tableId,
      seatIdx,
      orderId,
      nowMs: now()
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        success: false,
        errorCode: result.errorCode,
        error: result.error,
        ...(result.snapshot ? { snapshot: result.snapshot } : {})
      });
    }
    return res.json({
      success: true,
      seat: result.seat,
      order: result.order,
      queuePos: result.queuePos,
      waiterBusy: result.waiterBusy,
      snapshot: result.snapshot
    });
  });

  router.post("/stand", (req, res) => {
    const { uid, cityId } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "UID necessário" });
    const result = releasePlayerSeatOrLeave({
      cityId,
      uid,
      force: false,
      nowMs: now()
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        success: false,
        errorCode: result.errorCode,
        error: result.error
      });
    }
    return res.json({ success: true, snapshot: result.snapshot });
  });

  router.post("/leave", (req, res) => {
    const { uid, cityId } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "UID necessário" });
    const result = releasePlayerSeatOrLeave({
      cityId,
      uid,
      force: true,
      nowMs: now()
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        success: false,
        error: result.error
      });
    }
    return res.json({ success: true, snapshot: result.snapshot });
  });

  router.post("/ack-complete", (req, res) => {
    const { uid, cityId, orderId } = req.body || {};
    if (!uid || !orderId) return res.status(400).json({ success: false, error: "Dados inválidos" });
    const result = ackCompletedOrder({
      cityId,
      uid,
      orderId,
      nowMs: now()
    });
    if (!result.ok) {
      return res.status(result.status || 404).json({ success: false, error: result.error });
    }
    return res.json({ success: true, energyGain: result.energyGain });
  });

  return router;
}

export default createRestaurantRouter();
