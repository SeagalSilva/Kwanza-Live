import { Router } from "express";
import crypto from "crypto";
import { dbState, saveDb, normalizeMarketConfig, normalizeAnimalMarketConfig } from "../db.js";
import { ANIMALS, ANIMAL_FEED_DURATION_MS, ANIMAL_LIFESPAN_MS, getAnimalStatus } from "../../js/data/animals.js";
import { LAND_MODE_COST_SILVER } from "../../js/data/lands.js";
import { extractBearerToken, fetchMarketConfigFromRtdb } from "../services/firebaseGovSync.js";
import {
  syncLandOpsFromFirebase,
  persistLandOpToFirebase,
  recordBuyerLandEventToFirebase
} from "../services/firebaseLandSync.js";
import { atomicAdjustUserCurrency } from "../services/firebaseWallet.js";

const LAND_MODES = ["farm", "animals", "bulkShop", "luckShop"];
const COINS = ["bronze", "silver", "gold"];
const MAX_ANIMALS_PER_LAND = 6;
const MAX_LISTING_PRICE = 1_000_000;
const MODE_CHANGE_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours in UTC ms

let lastLandMarketSyncMs = 0;

async function getLiveAnimalConfig(type, req) {
  const base = ANIMALS[type];
  if (!base) return null;
  const now = Date.now();
  const curTs = Number(dbState.marketUpdatedAt) || 0;
  if (curTs === 0 || now - lastLandMarketSyncMs >= 5_000) {
    lastLandMarketSyncMs = now;
    try {
      const rtdbRes = await fetchMarketConfigFromRtdb({
        idToken: extractBearerToken(req),
        adminUid: req?.body?.uid || ""
      });
      if (rtdbRes && (rtdbRes.crops || rtdbRes.animals)) {
        const rtdbTs = Number(rtdbRes.updatedAt) || 0;
        if (rtdbTs > curTs || (curTs === 0 && rtdbTs > 0)) {
          if (rtdbRes.crops) dbState.marketConfig = normalizeMarketConfig(rtdbRes.crops);
          if (rtdbRes.animals) dbState.animalMarketConfig = normalizeAnimalMarketConfig(rtdbRes.animals);
          dbState.marketUpdatedAt = rtdbTs;
          saveDb();
        }
      }
    } catch (_) {}
  }
  const animalCfg = normalizeAnimalMarketConfig(dbState.animalMarketConfig);
  const live = animalCfg[type] || {};
  return {
    ...base,
    yieldQty: live.yieldQty ?? base.yieldQty,
    sellPp: live.sellPp ?? base.sellPp,
    feedCostBronze: live.feedCostBronze ?? base.feedCostBronze
  };
}

function touchLandOp(op, nowMs = Date.now()) {
  const prev = Number(op?.updatedAt) || 0;
  op.updatedAt = Math.max(nowMs, prev + 1);
  return op.updatedAt;
}

function getLandOp(landId, fallbackOwner = null, fallbackName = null) {
  let op = dbState.landOperations[landId];
  if (!op) {
    op = {
      owner: fallbackOwner,
      ownerName: fallbackName,
      mode: "farm",
      modeChangedAt: null,
      animals: {},
      stock: {},
      luckPrice: 5,
      luckCurrency: "bronze",
      pendingEarnings: { bronze: 0, silver: 0, gold: 0 },
      updatedAt: Date.now()
    };
    dbState.landOperations[landId] = op;
    saveDb();
  } else {
    let changed = false;
    if (op.modeChangedAt === undefined) { op.modeChangedAt = null; changed = true; }
    if (!op.updatedAt) { op.updatedAt = Date.now(); changed = true; }
    if (fallbackOwner && !op.owner) { op.owner = fallbackOwner; changed = true; }
    if (fallbackName && !op.ownerName) { op.ownerName = fallbackName; changed = true; }
    if (changed) saveDb();
  }
  return op;
}

export function createLandsRouter({
  adjustWallet = atomicAdjustUserCurrency,
  syncFromFirebase = syncLandOpsFromFirebase,
  persistToFirebase = persistLandOpToFirebase
} = {}) {
  const router = Router();
  const usingDefaultWallet = adjustWallet === atomicAdjustUserCurrency;

  router.get("/state", async (req, res) => {
    await syncFromFirebase(extractBearerToken(req));
    res.json({
      landOperations: dbState.landOperations,
      serverNow: Date.now(),
      modeCooldownMs: MODE_CHANGE_COOLDOWN_MS,
      modeCostSilver: LAND_MODE_COST_SILVER
    });
  });

  router.post("/sync-owner", async (req, res) => {
    const { landId, owner, ownerName } = req.body || {};
    if (!landId || !owner) return res.status(400).json({ error: "Missing landId or owner" });
    const token = extractBearerToken(req);
    await syncFromFirebase(token, { force: true });
    const existedBefore = Boolean(dbState.landOperations[String(landId)]);
    const op = getLandOp(String(landId), String(owner), String(ownerName || "Player"));
    if (!existedBefore && req.authUid && req.authUid === String(owner)) {
      persistToFirebase(String(landId), String(owner), token).catch(() => {});
    }
    res.json({
      success: true,
      land: op,
      serverNow: Date.now(),
      modeCooldownMs: MODE_CHANGE_COOLDOWN_MS,
      modeCostSilver: LAND_MODE_COST_SILVER
    });
  });

  router.post("/mode", async (req, res) => {
    const { landId, uid, ownerName, mode } = req.body || {};
    if (!landId || !uid || !LAND_MODES.includes(mode)) {
      return res.status(400).json({ allowed: false, error: "Invalid land mode" });
    }
    const token = extractBearerToken(req);
    await syncFromFirebase(token);
    const op = getLandOp(String(landId), String(uid), ownerName);
    if (op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });

    const nowMs = Date.now();
    if (op.mode === mode) {
      return res.json({
        allowed: true,
        unchanged: true,
        land: op,
        costSilver: LAND_MODE_COST_SILVER,
        serverNow: nowMs,
        modeCooldownMs: MODE_CHANGE_COOLDOWN_MS
      });
    }

    const lastChangedAt = Number(op.modeChangedAt) || 0;
    if (lastChangedAt > 0 && nowMs - lastChangedAt < MODE_CHANGE_COOLDOWN_MS) {
      const nextAllowedAt = lastChangedAt + MODE_CHANGE_COOLDOWN_MS;
      const remainingMs = nextAllowedAt - nowMs;
      return res.status(429).json({
        allowed: false,
        error: "Mode change cooldown",
        remainingMs,
        nextAllowedAt,
        serverNow: nowMs,
        modeCooldownMs: MODE_CHANGE_COOLDOWN_MS,
        land: op
      });
    }

    if (usingDefaultWallet && !token) {
      return res.status(401).json({
        allowed: false,
        error: "Authentication required",
        errorCode: "AUTH_REQUIRED"
      });
    }

    // Always charge LAND_MODE_COST_SILVER (5 silver), never free on first choice.
    const debit = await adjustWallet(String(uid), token || "", "silver", -LAND_MODE_COST_SILVER);
    if (!debit.ok) {
      if (debit.errorCode === "INSUFFICIENT_FUNDS") {
        return res.status(400).json({
          allowed: false,
          error: `Insufficient silver coins (${LAND_MODE_COST_SILVER} silver required)`,
          errorCode: "INSUFFICIENT_SILVER",
          costSilver: LAND_MODE_COST_SILVER,
          currentSilver: debit.current
        });
      }
      return res.status(502).json({
        allowed: false,
        error: debit.error || "Failed to charge silver coins",
        errorCode: debit.errorCode || "WALLET_ERROR"
      });
    }

    const prevMode = op.mode;
    const prevChangedAt = op.modeChangedAt;
    const prevUpdatedAt = op.updatedAt;
    try {
      op.mode = mode;
      op.modeChangedAt = nowMs;
      touchLandOp(op, nowMs);
      saveDb();
      await persistToFirebase(String(landId), String(uid), token);
    } catch (err) {
      op.mode = prevMode;
      op.modeChangedAt = prevChangedAt;
      op.updatedAt = prevUpdatedAt;
      saveDb();
      await adjustWallet(String(uid), token || "", "silver", LAND_MODE_COST_SILVER).catch(() => {});
      return res.status(500).json({
        allowed: false,
        error: err?.message || "Failed to persist land mode"
      });
    }

    res.json({
      allowed: true,
      land: op,
      costSilver: LAND_MODE_COST_SILVER,
      remainingSilver: debit.current,
      nextAllowedAt: nowMs + MODE_CHANGE_COOLDOWN_MS,
      serverNow: nowMs,
      modeCooldownMs: MODE_CHANGE_COOLDOWN_MS
    });
  });

router.post("/animal/validate-buy", async (req, res) => {
  const { landId, uid, ownerName, type, bronzeBalance } = req.body || {};
  const cfg = ANIMALS[type];
  if (!landId || !uid || !cfg) return res.status(400).json({ allowed: false, error: "Invalid animal" });
  await syncLandOpsFromFirebase(extractBearerToken(req));
  const op = getLandOp(String(landId), String(uid), ownerName);
  if (op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });
  if (Object.keys(op.animals || {}).length >= MAX_ANIMALS_PER_LAND) {
    return res.status(400).json({ allowed: false, error: "Max animals reached" });
  }
  if (Number(bronzeBalance) < cfg.costBronze) {
    return res.status(400).json({ allowed: false, error: "Insufficient bronze coins" });
  }
  res.json({ allowed: true, costBronze: cfg.costBronze, serverNow: Date.now() });
});

router.post("/animal/buy", async (req, res) => {
  const { landId, uid, ownerName, type } = req.body || {};
  const cfg = ANIMALS[type];
  if (!landId || !uid || !cfg) return res.status(400).json({ error: "Invalid animal" });
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = getLandOp(String(landId), String(uid), ownerName);
  if (op.owner !== uid) return res.status(403).json({ error: "Not land owner" });
  if (Object.keys(op.animals || {}).length >= MAX_ANIMALS_PER_LAND) {
    return res.status(400).json({ error: "Max animals reached" });
  }
  const key = crypto.randomUUID().slice(0, 8);
  const nowMs = Date.now();
  op.animals[key] = {
    type,
    boughtAt: nowMs,
    firstFedAt: 0,
    deadAt: 0,
    fedUntil: 0,
    lastAt: 0
  };
  touchLandOp(op, nowMs);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({ success: true, animalKey: key, land: op, serverNow: nowMs });
});

router.post("/animal/validate-feed", async (req, res) => {
  const { landId, uid, animalKey, bronzeBalance } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = landId && dbState.landOperations[String(landId)];
  if (!op || op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });
  const animal = op.animals?.[animalKey];
  const cfg = animal && await getLiveAnimalConfig(animal.type, req);
  if (!cfg) return res.status(404).json({ allowed: false, error: "Animal not found" });

  const nowMs = Date.now();
  const status = getAnimalStatus(animal, cfg, nowMs);
  if (status.isDead) {
    return res.status(400).json({ allowed: false, error: "Animal dead", land: op, serverNow: nowMs });
  }
  if (!status.canFeed) {
    return res.status(400).json({ allowed: false, error: "Already fed", land: op, serverNow: nowMs });
  }
  if (Number(bronzeBalance) < cfg.feedCostBronze) {
    return res.status(400).json({ allowed: false, error: "Insufficient bronze coins", serverNow: nowMs });
  }
  res.json({ allowed: true, feedCostBronze: cfg.feedCostBronze, serverNow: nowMs });
});

router.post("/animal/feed", async (req, res) => {
  const { landId, uid, animalKey } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = landId && dbState.landOperations[String(landId)];
  if (!op || op.owner !== uid) return res.status(403).json({ success: false, error: "Not land owner" });
  const animal = op.animals?.[animalKey];
  const cfg = animal && await getLiveAnimalConfig(animal.type, req);
  if (!cfg) return res.status(404).json({ success: false, error: "Animal not found" });

  const nowMs = Date.now();
  const status = getAnimalStatus(animal, cfg, nowMs);
  if (status.isDead) {
    return res.status(400).json({ success: false, error: "Animal dead", land: op, serverNow: nowMs });
  }
  if (!status.canFeed) {
    return res.status(400).json({ success: false, error: "Already fed", land: op, serverNow: nowMs });
  }

  const prevFedUntil = Number(animal.fedUntil) || 0;
  const firstFedAt = Number(animal.firstFedAt) || nowMs;
  animal.firstFedAt = firstFedAt;
  animal.deadAt = Number(animal.deadAt) || (firstFedAt + ANIMAL_LIFESPAN_MS);
  animal.fedUntil = Math.max(nowMs, prevFedUntil) + ANIMAL_FEED_DURATION_MS;
  if (!animal.lastAt || (!status.canCollect && prevFedUntil <= nowMs)) {
    animal.lastAt = nowMs;
  }

  touchLandOp(op, nowMs);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({
    success: true,
    land: op,
    feedDurationMs: ANIMAL_FEED_DURATION_MS,
    serverNow: nowMs
  });
});

router.post("/animal/collect", async (req, res) => {
  const { landId, uid, animalKey } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = landId && dbState.landOperations[String(landId)];
  if (!op || op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });
  const animal = op.animals?.[animalKey];
  const cfg = animal && await getLiveAnimalConfig(animal.type, req);
  if (!cfg) return res.status(404).json({ allowed: false, error: "Animal not found" });

  const nowMs = Date.now();
  const status = getAnimalStatus(animal, cfg, nowMs);
  if (status.isDead) {
    return res.status(400).json({ allowed: false, error: "Animal dead", land: op, serverNow: nowMs });
  }
  if (!status.canCollect) {
    const err = status.isFed ? "Not ready yet" : "Animal needs food";
    return res.status(400).json({
      allowed: false,
      error: err,
      leftMs: status.prodLeftMs,
      land: op,
      serverNow: nowMs
    });
  }

  animal.lastAt = nowMs;
  touchLandOp(op, nowMs);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({
    allowed: true,
    yieldItem: cfg.yieldItem,
    yieldQty: cfg.yieldQty,
    land: op,
    serverNow: nowMs
  });
});

router.post("/animal/remove", async (req, res) => {
  const { landId, uid, animalKey } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = landId && dbState.landOperations[String(landId)];
  if (!op || op.owner !== uid) return res.status(403).json({ success: false, error: "Not land owner" });
  const animal = op.animals?.[animalKey];
  const cfg = animal && ANIMALS[animal.type];
  if (!cfg) return res.status(404).json({ success: false, error: "Animal not found" });

  const nowMs = Date.now();
  const status = getAnimalStatus(animal, cfg, nowMs);
  if (!status.isDead) {
    return res.status(400).json({ success: false, error: "Animal is still alive", land: op, serverNow: nowMs });
  }

  delete op.animals[animalKey];
  touchLandOp(op, nowMs);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({ success: true, land: op, serverNow: nowMs });
});

router.post("/shop/stock", async (req, res) => {
  const { landId, uid, ownerName, item, qty, price, currency } = req.body || {};
  const q = Math.floor(Number(qty));
  const p = Math.floor(Number(price));
  if (!landId || !uid || !item || !COINS.includes(currency) || !(q >= 1) || !(p >= 1 && p <= MAX_LISTING_PRICE)) {
    return res.status(400).json({ allowed: false, error: "Invalid stock request" });
  }
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = getLandOp(String(landId), String(uid), ownerName);
  if (op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });

  const key = crypto.randomUUID().slice(0, 8);
  op.stock[key] = { item: String(item), qty: q, price: p, currency };
  touchLandOp(op);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({ allowed: true, stockKey: key, land: op });
});

router.post("/shop/unstock", async (req, res) => {
  const { landId, uid, stockKey } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = landId && dbState.landOperations[String(landId)];
  if (!op || op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });
  const entry = op.stock?.[stockKey];
  if (!entry) return res.status(404).json({ allowed: false, error: "Stock item not found" });
  delete op.stock[stockKey];
  touchLandOp(op);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({ allowed: true, item: entry.item, qty: entry.qty, land: op });
});

router.post("/shop/luck-config", async (req, res) => {
  const { landId, uid, price, currency } = req.body || {};
  const p = Math.floor(Number(price));
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token);
  const op = landId && dbState.landOperations[String(landId)];
  if (!op || op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });
  if (!COINS.includes(currency) || !(p >= 1 && p <= MAX_LISTING_PRICE)) {
    return res.status(400).json({ allowed: false, error: "Invalid price" });
  }
  op.luckPrice = p;
  op.luckCurrency = currency;
  touchLandOp(op);
  saveDb();
  await persistLandOpToFirebase(String(landId), String(uid), token);
  res.json({ allowed: true, land: op });
});

router.post("/shop/buy-bulk", async (req, res) => {
  const { landId, buyerUid, stockKey, buyerBalance } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token, { force: true });
  const op = landId && dbState.landOperations[String(landId)];
  if (!op) return res.status(404).json({ allowed: false, error: "Shop not found" });
  if (op.owner === buyerUid) return res.status(400).json({ allowed: false, error: "Cannot buy from own shop" });
  const entry = op.stock?.[stockKey];
  if (!entry || entry.qty < 1) return res.status(404).json({ allowed: false, error: "Out of stock" });
  if (Number(buyerBalance) < entry.price) {
    return res.status(400).json({ allowed: false, error: "Insufficient coins" });
  }

  delete op.stock[stockKey];
  op.pendingEarnings = op.pendingEarnings || { bronze: 0, silver: 0, gold: 0 };
  op.pendingEarnings[entry.currency] = (op.pendingEarnings[entry.currency] || 0) + entry.price;
  const ts = touchLandOp(op);
  const eventId = `ev_${ts}_${crypto.randomUUID().slice(0, 8)}`;
  if (!dbState.processedLandEvents || typeof dbState.processedLandEvents !== "object") {
    dbState.processedLandEvents = {};
  }
  dbState.processedLandEvents[eventId] = ts;
  saveDb();

  if (buyerUid) {
    await recordBuyerLandEventToFirebase(String(buyerUid), eventId, {
      action: "buyBulk",
      landId: String(landId),
      ownerUid: op.owner || "",
      stockKey: String(stockKey),
      price: entry.price,
      currency: entry.currency,
      ts
    }, token);
  }

  res.json({
    allowed: true,
    item: entry.item,
    qty: entry.qty,
    price: entry.price,
    currency: entry.currency,
    land: op
  });
});

router.post("/shop/spin-luck", async (req, res) => {
  const { landId, buyerUid, buyerBalance } = req.body || {};
  const token = extractBearerToken(req);
  await syncLandOpsFromFirebase(token, { force: true });
  const op = landId && dbState.landOperations[String(landId)];
  if (!op) return res.status(404).json({ allowed: false, error: "Shop not found" });
  if (op.owner === buyerUid) return res.status(400).json({ allowed: false, error: "Cannot spin own luck shop" });

  const price = Math.max(1, Number(op.luckPrice) || 5);
  const currency = COINS.includes(op.luckCurrency) ? op.luckCurrency : "bronze";
  if (Number(buyerBalance) < price) {
    return res.status(400).json({ allowed: false, error: "Insufficient coins" });
  }

  const entries = Object.entries(op.stock || {}).filter(([, s]) => s && s.qty > 0);
  if (entries.length === 0) return res.status(400).json({ allowed: false, error: "Out of stock" });

  const [winKey, winEntry] = entries[Math.floor(Math.random() * entries.length)];
  delete op.stock[winKey];
  op.pendingEarnings = op.pendingEarnings || { bronze: 0, silver: 0, gold: 0 };
  op.pendingEarnings[currency] = (op.pendingEarnings[currency] || 0) + price;
  const ts = touchLandOp(op);
  const eventId = `ev_${ts}_${crypto.randomUUID().slice(0, 8)}`;
  if (!dbState.processedLandEvents || typeof dbState.processedLandEvents !== "object") {
    dbState.processedLandEvents = {};
  }
  dbState.processedLandEvents[eventId] = ts;
  saveDb();

  if (buyerUid) {
    await recordBuyerLandEventToFirebase(String(buyerUid), eventId, {
      action: "spinLuck",
      landId: String(landId),
      ownerUid: op.owner || "",
      stockKey: String(winKey),
      price,
      currency,
      ts
    }, token);
  }

  res.json({
    allowed: true,
    item: winEntry.item,
    qty: winEntry.qty,
    price,
    currency,
    land: op
  });
});

  router.post("/shop/claim-earnings", async (req, res) => {
    const { landId, uid } = req.body || {};
    const token = extractBearerToken(req);
    await syncFromFirebase(token, { force: true });
    const op = landId && dbState.landOperations[String(landId)];
    if (!op || op.owner !== uid) return res.status(403).json({ allowed: false, error: "Not land owner" });
    const earned = {
      bronze: op.pendingEarnings?.bronze || 0,
      silver: op.pendingEarnings?.silver || 0,
      gold: op.pendingEarnings?.gold || 0
    };
    if (earned.bronze <= 0 && earned.silver <= 0 && earned.gold <= 0) {
      return res.json({ allowed: false, earned });
    }
    op.pendingEarnings = { bronze: 0, silver: 0, gold: 0 };
    touchLandOp(op);
    saveDb();
    await persistToFirebase(String(landId), String(uid), token);
    res.json({ allowed: true, earned, land: op });
  });

  return router;
}

export default createLandsRouter();
