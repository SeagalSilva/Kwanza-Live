import { Router } from "express";
import { dbState, saveDb } from "../db.js";
import { verifyAdsLabToken } from "./captcha.js";
import { getDishSpec, isPreparedDish, calcRestaurantSalePayout } from "../../js/data/dishes.js";
import ptStrings from "../../js/data/i18n/pt.js";
import {
  resolveOptionalFirebaseUid,
  rtdbRequest,
  signLedger,
  verifyLedgerSignature
} from "../services/firebasePoolSync.js";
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

const STOCK_HYDRATE_TTL_MS = 5_000;
let lastStockHydrateMs = 0;

function ensureRestaurantState() {
  if (!dbState.restaurant) {
    dbState.restaurant = {
      playerBreadClaims: {}, // uid -> count (max 10)
      playerStock: {}, // foodId -> [listings]
      appliedPurchases: {} // purchaseId -> at
    };
  }
  if (!dbState.restaurant.playerBreadClaims) dbState.restaurant.playerBreadClaims = {};
  if (!dbState.restaurant.playerStock) dbState.restaurant.playerStock = {};
  if (!dbState.restaurant.appliedPurchases) dbState.restaurant.appliedPurchases = {};
}

function buildSignedEnvelope(uid, payloadObj) {
  const signed = signLedger(uid, payloadObj);
  return { payload: payloadObj, ...signed };
}

function enqueueRestaurantSaleMail(sellerUid, { buyerUid, buyerName, foodId, listingId, grossPrice, kitchenFee, sellerEarnings, nowMs }) {
  if (!sellerUid || !sellerEarnings || sellerEarnings <= 0) return null;
  if (!dbState.userMail || typeof dbState.userMail !== "object") dbState.userMail = {};
  if (!Array.isArray(dbState.userMail[sellerUid])) dbState.userMail[sellerUid] = [];
  const saleGiftId = `rest_sale_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
  const dish = getDishSpec(foodId);
  const localizedDishName = (dish?.i18nKey && ptStrings[dish.i18nKey]) || foodId;
  const dishLabel = dish ? `${dish.emoji || "🍽️"} ${localizedDishName}` : localizedDishName;
  const senderLabel = String(buyerName || buyerUid || "Cliente").slice(0, 32);
  const resolvedGross = Math.max(sellerEarnings, Math.floor(Number(grossPrice) || sellerEarnings));
  const resolvedFee = Math.max(0, Math.floor(Number(kitchenFee) || 0));
  const subject = `🍽️ Venda no Restaurante · +${sellerEarnings} 🥉`;
  const body = resolvedFee > 0
    ? `${senderLabel} comprou 1× ${dishLabel} por ${resolvedGross} 🥉 no Restaurante. Desconto de 1% da taxa da cozinha: -${resolvedFee} 🥉. Recebeste +${sellerEarnings} Moedas de Bronze nos Correios!`
    : `${senderLabel} comprou 1× ${dishLabel} por ${resolvedGross} 🥉 no Restaurante! (+${sellerEarnings} Moedas de Bronze)`;

  if (!dbState.userMail[sellerUid].some((m) => m && m.id === saleGiftId)) {
    dbState.userMail[sellerUid].unshift({
      id: saleGiftId,
      type: "restaurant_sale",
      fromUid: String(buyerUid || ""),
      sender: senderLabel,
      senderIcon: "🍽️",
      subject,
      body,
      reward: { bronze: sellerEarnings },
      grossPrice: resolvedGross,
      kitchenFee: resolvedFee,
      netEarnings: sellerEarnings,
      claimed: false,
      read: false,
      listingId: listingId || null,
      createdAt: nowMs
    });
    if (dbState.userMail[sellerUid].length > 60) {
      dbState.userMail[sellerUid] = dbState.userMail[sellerUid].slice(0, 60);
    }
  }
  return {
    uid: String(buyerUid || ""),
    giftId: saleGiftId,
    toUid: String(sellerUid),
    fromUid: String(buyerUid || ""),
    senderName: senderLabel,
    mailType: "restaurant_sale",
    senderIcon: "🍽️",
    subject,
    grossPrice: resolvedGross,
    kitchenFee: resolvedFee,
    bronze: sellerEarnings,
    message: body,
    createdAt: nowMs,
    updatedAt: nowMs,
    cycleId: 0
  };
}

async function hydrateRestaurantStockFromRtdb(idToken, force = false) {
  if (!idToken && !process.env.FIREBASE_DB_SECRET && !process.env.FIREBASE_DATABASE_SECRET) {
    return false;
  }
  const nowMs = Date.now();
  if (!force && lastStockHydrateMs > 0 && nowMs - lastStockHydrateMs < STOCK_HYDRATE_TTL_MS) {
    return false;
  }
  ensureRestaurantState();
  lastStockHydrateMs = nowMs;

  try {
    const playersNode = await rtdbRequest("GET", "world/players", idToken);
    if (!playersNode || typeof playersNode !== "object") return false;

    const stockById = new Map();
    for (const [fId, arr] of Object.entries(dbState.restaurant.playerStock)) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (item && item.id) stockById.set(item.id, { ...item, foodId: item.foodId || fId });
      }
    }

    let dirty = false;
    const newPurchases = [];

    for (const [pUid, pObj] of Object.entries(playersNode)) {
      if (!pObj || typeof pObj !== "object") continue;

      if (pObj.restaurantStock && typeof pObj.restaurantStock === "object") {
        for (const [listingId, envelope] of Object.entries(pObj.restaurantStock)) {
          if (!envelope || typeof envelope !== "object" || !envelope.payload) continue;
          if (!verifyLedgerSignature(pUid, envelope)) continue;
          const lp = envelope.payload;
          if (String(lp.sellerUid || "") !== String(pUid) || !isPreparedDish(lp.foodId)) continue;
          if (!stockById.has(listingId) && (Number(lp.initialQty ?? lp.qty) || 0) > 0) {
            stockById.set(listingId, {
              id: listingId,
              foodId: lp.foodId,
              foodEmoji: lp.foodEmoji || getDishSpec(lp.foodId)?.emoji || "🍲",
              energyGain: Number(lp.energyGain) || getDishSpec(lp.foodId)?.energyGain || 35,
              qty: Math.max(1, Math.floor(Number(lp.initialQty ?? lp.qty) || 1)),
              initialQty: Math.max(1, Math.floor(Number(lp.initialQty ?? lp.qty) || 1)),
              price: Math.max(1, Math.min(10_000, Math.floor(Number(lp.price) || 15))),
              sellerUid: String(pUid),
              sellerName: String(lp.sellerName || "Jogador").slice(0, 32),
              createdAt: Number(lp.createdAt) || nowMs
            });
            dirty = true;
          }
        }
      }

      if (pObj.restaurantPurchases && typeof pObj.restaurantPurchases === "object") {
        for (const [purchaseId, envelope] of Object.entries(pObj.restaurantPurchases)) {
          if (!envelope || typeof envelope !== "object" || !envelope.payload) continue;
          if (dbState.restaurant.appliedPurchases[purchaseId]) continue;
          if (!verifyLedgerSignature(pUid, envelope)) continue;
          const pp = envelope.payload;
          if (String(pp.buyerUid || "") !== String(pUid)) continue;
          newPurchases.push({ purchaseId, pp });
        }
      }
    }

    for (const { purchaseId, pp } of newPurchases) {
      dbState.restaurant.appliedPurchases[purchaseId] = Number(pp.createdAt) || nowMs;
      const listing = stockById.get(pp.listingId);
      if (listing) {
        const deduct = Math.max(1, Math.floor(Number(pp.qty) || 1));
        listing.qty = Math.max(0, (Number(listing.qty) || 0) - deduct);
        if (listing.qty <= 0) {
          stockById.delete(pp.listingId);
        }
      }
      dirty = true;
    }

    // Prune appliedPurchases older than 30 days to keep server-db compact
    for (const [pId, ts] of Object.entries(dbState.restaurant.appliedPurchases)) {
      if (nowMs - (Number(ts) || 0) > 30 * 24 * 60 * 60 * 1000) {
        delete dbState.restaurant.appliedPurchases[pId];
      }
    }

    if (dirty) {
      const rebuilt = {};
      for (const item of stockById.values()) {
        if (!item || (Number(item.qty) || 0) <= 0) continue;
        if (!rebuilt[item.foodId]) rebuilt[item.foodId] = [];
        rebuilt[item.foodId].push(item);
      }
      dbState.restaurant.playerStock = rebuilt;
      saveDb();
    }
    return dirty;
  } catch (err) {
    console.warn("[restaurant] hydrate stock error:", err?.message || err);
    return false;
  }
}

export function createRestaurantRouter({
  verifyCaptcha = verifyAdsLabToken,
  resolveAuth = resolveOptionalFirebaseUid,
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

  router.get("/state/:uid", async (req, res) => {
    ensureRestaurantState();
    const uid = String(req.params.uid || "");
    const auth = await resolveAuth(req, uid).catch(() => ({ ok: false, idToken: "" }));
    await hydrateRestaurantStockFromRtdb(auth?.idToken || "");
    const claims = dbState.restaurant.playerBreadClaims[uid] || 0;
    const systemBreadRemaining = Math.max(0, 10 - claims);

    res.set("Cache-Control", "no-store");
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

    const auth = await resolveAuth(req, String(uid)).catch(() => ({ ok: false, idToken: "" }));
    await hydrateRestaurantStockFromRtdb(auth?.idToken || "");

    const nowMs = now();
    const listingId = `listing_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    if (!dbState.restaurant.playerStock[foodId]) {
      dbState.restaurant.playerStock[foodId] = [];
    }

    const listing = {
      id: listingId,
      foodId,
      foodEmoji: dish.emoji,
      energyGain: dish.energyGain,
      qty: qtyNum,
      initialQty: qtyNum,
      price: Math.max(1, Math.min(10_000, Math.floor(Number(price) || dish.suggestedPrice || 15))),
      sellerUid: String(uid),
      sellerName: String(name || "Jogador").slice(0, 32),
      createdAt: nowMs
    };

    dbState.restaurant.playerStock[foodId].push(listing);
    saveDb();

    const tokenToUse = auth?.idToken || process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";
    const env = buildSignedEnvelope(String(uid), {
      id: listingId,
      uid: String(uid),
      sellerUid: String(uid),
      sellerName: listing.sellerName,
      foodId,
      foodEmoji: listing.foodEmoji,
      energyGain: listing.energyGain,
      initialQty: qtyNum,
      qty: qtyNum,
      price: listing.price,
      createdAt: nowMs,
      updatedAt: nowMs,
      cycleId: 0
    });
    await rtdbRequest("PUT", `world/players/${encodeURIComponent(String(uid))}/restaurantStock/${encodeURIComponent(listingId)}`, tokenToUse, env).catch(() => null);

    res.json({ success: true, listingId, playerStock: dbState.restaurant.playerStock });
  });

  router.post("/buy", async (req, res) => {
    ensureRestaurantState();
    const { uid, name, cityId, captchaToken, type, listingId, foodId, foodEmoji, foodName } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "UID necessário" });

    const cleanUid = String(uid);
    const auth = await resolveAuth(req, cleanUid).catch(() => ({ ok: false, idToken: "" }));

    const nowMs = now();
    const cleanCity = normalizeCityId(cityId);
    const cityState = advanceRestaurantCity(cleanCity, nowMs);
    if (findActiveOrderForUid(cityState, cleanUid)) {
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
      const claims = dbState.restaurant.playerBreadClaims[cleanUid] || 0;
      if (claims >= 10) {
        return res.status(400).json({ success: false, error: "Esgotou o limite de 10 pães de reposição do sistema!" });
      }
      dbState.restaurant.playerBreadClaims[cleanUid] = claims + 1;
      saveDb();

      const reg = registerPaidOrder({
        cityId: cleanCity,
        uid: cleanUid,
        playerName: name || "Jogador",
        foodId: "bread",
        foodEmoji: foodEmoji || "🥖",
        foodName: foodName || "Pão do Sistema",
        energyGain: 25,
        nowMs
      });

      const orderToken = reg.order
        ? buildSignedEnvelope(cleanUid, {
            uid: cleanUid,
            orderId: reg.order.id,
            cityId: cleanCity,
            foodId: reg.order.foodId,
            foodEmoji: reg.order.foodEmoji,
            foodName: reg.order.foodName,
            energyGain: reg.order.energyGain,
            createdAt: nowMs,
            updatedAt: nowMs,
            cycleId: 0
          })
        : null;

      return res.json({
        success: true,
        energyGain: 25,
        cost: 15,
        remainingSystemBreads: 9 - claims,
        order: reg.order || null,
        orderToken,
        snapshot: reg.snapshot || null
      });
    } else if (type === "player_food") {
      await hydrateRestaurantStockFromRtdb(auth?.idToken || "", true);
      const listArr = dbState.restaurant.playerStock[foodId];
      if (!Array.isArray(listArr)) {
        return res.status(404).json({ success: false, error: "Estoque de alimento não encontrado" });
      }
      const idx = listArr.findIndex((item) => item.id === listingId);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: "Anúncio de alimento não encontrado" });
      }
      const listing = listArr[idx];
      if ((Number(listing.qty) || 0) <= 0) {
        listArr.splice(idx, 1);
        saveDb();
        return res.status(404).json({ success: false, error: "Este prato já esgotou!" });
      }
      listing.qty -= 1;
      const { grossPrice, kitchenFee, sellerEarnings } = calcRestaurantSalePayout(listing.price);
      const totalCost = grossPrice;
      const sellerUid = listing.sellerUid;
      const dish = getDishSpec(foodId);
      const energyGain = Number(listing.energyGain) || Number(dish?.energyGain) || 35;
      const resolvedEmoji = dish?.emoji || listing.foodEmoji || foodEmoji || "🍲";
      const purchaseId = `rp_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      dbState.restaurant.appliedPurchases[purchaseId] = nowMs;

      if (listing.qty <= 0) {
        listArr.splice(idx, 1);
        if (listArr.length === 0) {
          delete dbState.restaurant.playerStock[foodId];
        }
      }

      let saleGiftPayload = null;
      if (sellerUid && sellerUid !== cleanUid && sellerEarnings > 0) {
        saleGiftPayload = enqueueRestaurantSaleMail(sellerUid, {
          buyerUid: cleanUid,
          buyerName: name || "Cliente",
          foodId,
          listingId,
          grossPrice,
          kitchenFee,
          sellerEarnings,
          nowMs
        });
      }
      saveDb();

      const tokenToUse = auth?.idToken || process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";
      const purchaseEnv = buildSignedEnvelope(cleanUid, {
        purchaseId,
        listingId,
        foodId,
        qty: 1,
        uid: cleanUid,
        buyerUid: cleanUid,
        sellerUid: sellerUid || "",
        price: totalCost,
        kitchenFee,
        sellerEarnings,
        createdAt: nowMs,
        updatedAt: nowMs,
        cycleId: 0
      });
      await rtdbRequest("PUT", `world/players/${encodeURIComponent(cleanUid)}/restaurantPurchases/${encodeURIComponent(purchaseId)}`, tokenToUse, purchaseEnv).catch(() => null);
      if (saleGiftPayload) {
        const giftEnv = buildSignedEnvelope(cleanUid, saleGiftPayload);
        await rtdbRequest("PUT", `world/players/${encodeURIComponent(cleanUid)}/sentGifts/${encodeURIComponent(saleGiftPayload.giftId)}`, tokenToUse, giftEnv).catch(() => null);
      }

      const reg = registerPaidOrder({
        cityId: cleanCity,
        uid: cleanUid,
        playerName: name || "Jogador",
        foodId: foodId || "bread",
        foodEmoji: resolvedEmoji,
        foodName: foodName || foodId || "Prato",
        energyGain,
        nowMs
      });

      const orderToken = reg.order
        ? buildSignedEnvelope(cleanUid, {
            uid: cleanUid,
            orderId: reg.order.id,
            cityId: cleanCity,
            foodId: reg.order.foodId,
            foodEmoji: reg.order.foodEmoji,
            foodName: reg.order.foodName,
            energyGain: reg.order.energyGain,
            createdAt: nowMs,
            updatedAt: nowMs,
            cycleId: 0
          })
        : null;

      return res.json({
        success: true,
        energyGain,
        cost: totalCost,
        grossPrice,
        kitchenFee,
        sellerUid,
        sellerEarnings,
        order: reg.order || null,
        orderToken,
        snapshot: reg.snapshot || null
      });
    }

    return res.status(400).json({ success: false, error: "Tipo de compra desconhecido" });
  });

  router.post("/sit", (req, res) => {
    const { uid, name, cityId, tableId, seatIdx, orderId, orderToken } = req.body || {};
    if (!uid) return res.status(400).json({ success: false, error: "UID necessário" });
    let orderFallback = null;
    if (orderId && orderToken && typeof orderToken === "object" && orderToken.payload) {
      if (
        verifyLedgerSignature(String(uid), orderToken) &&
        String(orderToken.payload.orderId || "") === String(orderId) &&
        String(orderToken.payload.uid || "") === String(uid) &&
        now() - (Number(orderToken.payload.createdAt) || 0) <= 30 * 60 * 1000
      ) {
        orderFallback = {
          ...orderToken.payload,
          playerName: name || "Jogador"
        };
      }
    }
    const result = sitPlayerAtSeat({
      cityId,
      uid,
      playerName: name || "Jogador",
      tableId,
      seatIdx,
      orderId,
      orderFallback,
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

