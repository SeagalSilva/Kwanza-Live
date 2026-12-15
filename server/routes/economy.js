import { Router } from "express";
import crypto from "crypto";
import { dbState, saveDb, MIN_SEED_PACK, normalizeMarketConfig, normalizeAnimalMarketConfig, normalizeBlacksmithConfig } from "../db.js";
import { ANIMAL_BY_PRODUCT } from "../../js/data/animals.js";
import { recordDailyPoints } from "../services/dailyPool.js";
import { verifyAdsLabToken } from "./captcha.js";
import {
  authorizeAdminRequest,
  extractBearerToken,
  verifyFirebaseIdToken,
  pushMarketConfigToRtdb,
  fetchMarketConfigFromRtdb
} from "../services/firebaseGovSync.js";
import {
  resolveOptionalFirebaseUid,
  persistUserPoolToFirebase
} from "../services/firebasePoolSync.js";
import {
  GOLD_PER_USDC,
  MIN_WITHDRAW_GOLD,
  MAX_WITHDRAW_GOLD,
  isFaucetPayConfigured,
  validateFaucetPayDestination,
  maskDestination,
  atomicAdjustUserGold,
  sendFaucetPayUsdc
} from "../services/faucetpay.js";
import {
  DAY_MS,
  BILLBOARD_PACKAGES,
  getBillboardPackage,
  isBillboardAdActive,
  getBillboardTheme,
  getBillboardIcon,
  BILLBOARD_DESIGNS,
  getBillboardDesign,
  formatBillboardReference
} from "../../js/data/billboard.js";
import {
  atomicAdjustUserCurrency,
  atomicAdjustUserInventory,
  readUserProfileFromRtdb
} from "../services/firebaseWallet.js";
import { getBackpackSpec } from "../../js/data/weight.js";
import { TOOLS, isBlacksmithBuyableTool, makeToolVariantId } from "../../js/data/tools.js";

const inFlightWithdraws = new Set();

let lastMarketRtdbSyncMs = 0;

function ensureMarketConfig() {
  dbState.marketConfig = normalizeMarketConfig(dbState.marketConfig);
  return dbState.marketConfig;
}

function ensureAnimalMarketConfig() {
  dbState.animalMarketConfig = normalizeAnimalMarketConfig(dbState.animalMarketConfig);
  return dbState.animalMarketConfig;
}

function ensureBlacksmithConfig() {
  dbState.blacksmithConfig = normalizeBlacksmithConfig(dbState.blacksmithConfig);
  return dbState.blacksmithConfig;
}

async function maybeHydrateMarketFromRtdb(req) {
  const now = Date.now();
  const curTs = Number(dbState.marketUpdatedAt) || 0;
  if (curTs > 0 && now - lastMarketRtdbSyncMs < 5_000) return ensureMarketConfig();
  lastMarketRtdbSyncMs = now;

  const idToken = extractBearerToken(req);
  const adminUid = req?.query?.uid || req?.body?.uid || "";
  const rtdbRes = await fetchMarketConfigFromRtdb({ idToken, adminUid });
  if (rtdbRes && (rtdbRes.crops || rtdbRes.animals || rtdbRes.blacksmith)) {
    const rtdbTs = Number(rtdbRes.updatedAt) || 0;
    if (rtdbTs > curTs || curTs === 0) {
      if (rtdbRes.crops) dbState.marketConfig = normalizeMarketConfig(rtdbRes.crops);
      if (rtdbRes.animals) dbState.animalMarketConfig = normalizeAnimalMarketConfig(rtdbRes.animals);
      if (rtdbRes.blacksmith) dbState.blacksmithConfig = normalizeBlacksmithConfig(rtdbRes.blacksmith);
      dbState.marketUpdatedAt = rtdbTs > 0 ? rtdbTs : 1;
      saveDb();
    }
  }
  ensureAnimalMarketConfig();
  ensureBlacksmithConfig();
  return ensureMarketConfig();
}

const EXCHANGES = [
  { from: "bronze", to: "silver", cost: 1150, gain: 1 },
  { from: "silver", to: "bronze", cost: 1,    gain: 1000 },
  { from: "silver", to: "gold",   cost: 150,  gain: 1 },
  { from: "gold",   to: "silver", cost: 1,    gain: 120 }
];

const FREE_SEED_STAY_MS = 5000;

function ensureGameMarketSellCounts() {
  if (!dbState.dailyPool || typeof dbState.dailyPool !== "object") {
    dbState.dailyPool = { days: {}, pendingSellTx: {} };
  }
  if (!dbState.dailyPool.gameMarketSellCounts || typeof dbState.dailyPool.gameMarketSellCounts !== "object") {
    dbState.dailyPool.gameMarketSellCounts = {};
  }
  return dbState.dailyPool.gameMarketSellCounts;
}

export function createEconomyRouter({
  verifyCaptcha = verifyAdsLabToken,
  resolveAuth = resolveOptionalFirebaseUid,
  adjustCurrency = atomicAdjustUserCurrency,
  adjustInventory = atomicAdjustUserInventory
} = {}) {
  const router = Router();

  router.get("/market-config", async (req, res) => {
  const crops = await maybeHydrateMarketFromRtdb(req);
  const animals = ensureAnimalMarketConfig();
  const blacksmith = ensureBlacksmithConfig();
  res.json({
    success: true,
    minPackSize: MIN_SEED_PACK,
    updatedAt: Number(dbState.marketUpdatedAt) || 0,
    crops,
    animals,
    blacksmith
  });
});

router.post("/admin/update-market", async (req, res) => {
  const auth = await authorizeAdminRequest(req);
  if (!auth.ok) {
    return res.status(403).json({ success: false, error: auth.error || "Unauthorized admin" });
  }
  const { crops, animals, blacksmith } = req.body || {};
  if (
    (!crops || typeof crops !== "object") &&
    (!animals || typeof animals !== "object") &&
    (!blacksmith || typeof blacksmith !== "object")
  ) {
    return res.status(400).json({ success: false, error: "Invalid market payload" });
  }

  const current = ensureMarketConfig();
  if (crops && typeof crops === "object") {
    for (const [id, cur] of Object.entries(current)) {
      const incoming = crops[id];
      if (!incoming || typeof incoming !== "object") continue;

      if (incoming.packPrice !== undefined) {
        const p = Math.floor(Number(incoming.packPrice));
        if (!Number.isFinite(p) || p < 1 || p > 10_000_000) {
          return res.status(400).json({ success: false, error: `Invalid packPrice for ${id}` });
        }
        cur.packPrice = p;
      }
      if (incoming.packSize !== undefined) {
        const ps = Math.floor(Number(incoming.packSize));
        if (!Number.isFinite(ps) || ps < MIN_SEED_PACK || ps > 1000) {
          return res.status(400).json({ success: false, error: `packSize must be at least ${MIN_SEED_PACK}` });
        }
        cur.packSize = ps;
      }
      if (incoming.yield !== undefined) {
        const y = Math.floor(Number(incoming.yield));
        if (!Number.isFinite(y) || y < 1 || y > 1000) {
          return res.status(400).json({ success: false, error: `Invalid yield for ${id}` });
        }
        cur.yield = y;
      }
      if (incoming.sell !== undefined) {
        const s = Math.floor(Number(incoming.sell));
        if (!Number.isFinite(s) || s < 1 || s > 1_000_000) {
          return res.status(400).json({ success: false, error: `Invalid sell PP for ${id}` });
        }
        cur.sell = s;
      }
    }
  }

  const currentAnimals = ensureAnimalMarketConfig();
  if (animals && typeof animals === "object") {
    for (const [id, cur] of Object.entries(currentAnimals)) {
      const incoming = animals[id];
      if (!incoming || typeof incoming !== "object") continue;

      if (incoming.yieldQty !== undefined) {
        const yq = Math.floor(Number(incoming.yieldQty));
        if (!Number.isFinite(yq) || yq < 1 || yq > 1000) {
          return res.status(400).json({ success: false, error: `Invalid yieldQty for ${id}` });
        }
        cur.yieldQty = yq;
      }
      if (incoming.sellPp !== undefined) {
        const sp = Math.floor(Number(incoming.sellPp));
        if (!Number.isFinite(sp) || sp < 1 || sp > 1_000_000) {
          return res.status(400).json({ success: false, error: `Invalid sellPp for ${id}` });
        }
        cur.sellPp = sp;
      }
      if (incoming.feedCostBronze !== undefined) {
        const fc = Math.floor(Number(incoming.feedCostBronze));
        if (!Number.isFinite(fc) || fc < 1 || fc > 1_000_000) {
          return res.status(400).json({ success: false, error: `Invalid feedCostBronze for ${id}` });
        }
        cur.feedCostBronze = fc;
      }
    }
  }

  const currentBlacksmith = ensureBlacksmithConfig();
  if (blacksmith && typeof blacksmith === "object") {
    if (blacksmith.parts && typeof blacksmith.parts === "object") {
      for (const [id, cur] of Object.entries(currentBlacksmith.parts)) {
        const incoming = blacksmith.parts[id];
        if (!incoming || typeof incoming !== "object") continue;
        if (incoming.craftFeeBronze !== undefined) {
          const cf = Math.floor(Number(incoming.craftFeeBronze));
          if (!Number.isFinite(cf) || cf < 0 || cf > 10_000_000) {
            return res.status(400).json({ success: false, error: `Invalid craftFeeBronze for ${id}` });
          }
          cur.craftFeeBronze = cf;
        }
      }
    }
    if (blacksmith.tools && typeof blacksmith.tools === "object") {
      for (const [id, cur] of Object.entries(currentBlacksmith.tools)) {
        const incoming = blacksmith.tools[id];
        if (!incoming || typeof incoming !== "object") continue;
        if (incoming.buyBronze !== undefined) {
          const bb = Math.floor(Number(incoming.buyBronze));
          if (!Number.isFinite(bb) || bb < 1 || bb > 10_000_000) {
            return res.status(400).json({ success: false, error: `Invalid buyBronze for ${id}` });
          }
          cur.buyBronze = bb;
        }
        if (incoming.craftFeeBronze !== undefined) {
          const cf = Math.floor(Number(incoming.craftFeeBronze));
          if (!Number.isFinite(cf) || cf < 0 || cf > 10_000_000) {
            return res.status(400).json({ success: false, error: `Invalid craftFeeBronze for ${id}` });
          }
          cur.craftFeeBronze = cf;
        }
        if (incoming.repairFeeBronze !== undefined) {
          const rf = Math.floor(Number(incoming.repairFeeBronze));
          if (!Number.isFinite(rf) || rf < 1 || rf > 10_000_000) {
            return res.status(400).json({ success: false, error: `Invalid repairFeeBronze for ${id}` });
          }
          cur.repairFeeBronze = rf;
        }
      }
    }
  }

  const ts = Math.max(Date.now(), (Number(dbState.marketUpdatedAt) || 0) + 1);
  dbState.marketConfig = normalizeMarketConfig(current);
  dbState.animalMarketConfig = normalizeAnimalMarketConfig(currentAnimals);
  dbState.blacksmithConfig = normalizeBlacksmithConfig(currentBlacksmith);
  dbState.marketUpdatedAt = ts;
  lastMarketRtdbSyncMs = Date.now();
  saveDb();
  await pushMarketConfigToRtdb(dbState.marketConfig, ts, {
    idToken: auth.idToken,
    adminUid: auth.uid || req.body?.uid,
    animals: dbState.animalMarketConfig,
    blacksmith: dbState.blacksmithConfig
  });
  res.json({
    success: true,
    minPackSize: MIN_SEED_PACK,
    updatedAt: ts,
    crops: dbState.marketConfig,
    animals: dbState.animalMarketConfig,
    blacksmith: dbState.blacksmithConfig
  });
});

// Validate whether buying seed packs is permitted (minimum 5 seeds per pack; Captcha required)
router.post("/validate-buy-seeds", async (req, res) => {
  const { uid, cropId, packs, qty, bronzeBalance, captchaToken } = req.body || {};
  const cfg = await maybeHydrateMarketFromRtdb(req);
  const c = cfg[cropId];
  const bal = Math.floor(Number(bronzeBalance));
  if (!uid || !c || isNaN(bal)) {
    return res.status(400).json({ allowed: false, error: "Invalid seed purchase parameters" });
  }

  const packSize = Math.max(MIN_SEED_PACK, Math.floor(Number(c.packSize) || MIN_SEED_PACK));
  let packCount = 0;

  if (packs !== undefined) {
    packCount = Math.floor(Number(packs));
  } else if (qty !== undefined) {
    const n = Math.floor(Number(qty));
    if (!Number.isFinite(n) || n < packSize || n % packSize !== 0) {
      return res.status(400).json({
        allowed: false,
        error: `Minimum seed pack is ${packSize} seeds`
      });
    }
    packCount = n / packSize;
  }

  if (!Number.isFinite(packCount) || packCount < 1 || packCount > 200) {
    return res.status(400).json({ allowed: false, error: "Invalid pack quantity" });
  }

  const totalSeeds = packCount * packSize;
  const cost = packCount * c.packPrice;
  if (totalSeeds < MIN_SEED_PACK) {
    return res.status(400).json({ allowed: false, error: `Minimum ${MIN_SEED_PACK} seeds required` });
  }
  if (bal < cost) {
    return res.status(400).json({ allowed: false, error: "Insufficient bronze coins" });
  }

  if (!captchaToken) {
    return res.status(403).json({ allowed: false, captchaRequired: true, error: "Verificação Captcha obrigatória" });
  }
  const captchaCheck = await verifyCaptcha(captchaToken);
  if (!captchaCheck?.valid) {
    return res.status(403).json({
      allowed: false,
      captchaRequired: true,
      error: captchaCheck?.error || "Captcha não resolvido"
    });
  }

  res.json({
    allowed: true,
    cost,
    qty: totalSeeds,
    packs: packCount,
    packSize,
    packPrice: c.packPrice,
    cropId
  });
});

const RESOURCE_SELL_PP = {
  ore_coal: 3,
  ore_copper: 5,
  ore_iron: 9,
  ore_silver: 16,
  ore_gold: 28,
  ore_diamond: 55,
  wood_pine: 3,
  wood_oak: 6,
  wood_mahogany: 14,
  wood_elder: 30,
  animal_egg: 6,
  animal_goat_milk: 12,
  animal_cow_milk: 22,
  fish_sardine: 4,
  fish_salmon: 10,
  fish_tuna: 20,
  fish_golden: 60
};

// Validate whether selling crops or gathered resources (ores/wood/animal products) for Pool Points is permitted and issue a confirmation token.
// Every 3rd Game Market sale requires Captcha + explicit confirmation.
router.post("/validate-sell-crops", async (req, res) => {
  const { uid, cropId, itemId, qty, ownedQty, captchaToken } = req.body || {};
  const cfg = await maybeHydrateMarketFromRtdb(req);
  const animalCfg = ensureAnimalMarketConfig();
  const c = cropId ? cfg[cropId] : null;
  const animalKey = itemId ? ANIMAL_BY_PRODUCT[itemId] : null;
  const resSell = itemId
    ? (animalKey && animalCfg[animalKey] ? animalCfg[animalKey].sellPp : RESOURCE_SELL_PP[itemId])
    : null;
  const unitSell = c ? c.sell : resSell;

  const n = Math.floor(Number(qty));
  const owned = Math.floor(Number(ownedQty));
  if (!uid || !unitSell || isNaN(n) || n < 1 || isNaN(owned) || owned < n) {
    return res.status(400).json({ allowed: false, error: "Invalid item sale" });
  }

  const uidKey = String(uid);
  const counts = ensureGameMarketSellCounts();
  const currentCount = Math.max(0, Math.floor(Number(counts[uidKey]) || 0));
  const captchaRequired = (currentCount + 1) % 3 === 0;

  if (captchaRequired) {
    if (!captchaToken) {
      return res.status(403).json({
        allowed: false,
        captchaRequired: true,
        sellCount: currentCount,
        error: "Verificação Captcha obrigatória a cada 3 vendas no Mercado do Jogo."
      });
    }
    const captchaCheck = await verifyCaptcha(captchaToken);
    if (!captchaCheck?.valid) {
      return res.status(403).json({
        allowed: false,
        captchaRequired: true,
        sellCount: currentCount,
        error: captchaCheck?.error || "Captcha não resolvido"
      });
    }
  }

  const gain = unitSell * n;
  if (!dbState.dailyPool) dbState.dailyPool = { days: {}, pendingSellTx: {} };
  if (!dbState.dailyPool.pendingSellTx) dbState.dailyPool.pendingSellTx = {};

  const txId = crypto.randomUUID();
  dbState.dailyPool.pendingSellTx[txId] = {
    uid: uidKey,
    cropId: cropId || null,
    itemId: itemId || (cropId ? `crop_${cropId}` : null),
    qty: n,
    gain,
    createdAt: Date.now()
  };

  // Prune expired sell tokens (>5 min)
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [id, tx] of Object.entries(dbState.dailyPool.pendingSellTx)) {
    if (tx.createdAt < cutoff) delete dbState.dailyPool.pendingSellTx[id];
  }
  saveDb();

  res.json({
    allowed: true,
    txId,
    gain,
    qty: n,
    cropId: cropId || null,
    itemId: itemId || null,
    sellCount: currentCount,
    captchaRequired
  });
});

// Record daily accumulated PP after crop sale commits in Firebase
router.post("/confirm-sell-crops", async (req, res) => {
  const { uid: rawUid, name, txId } = req.body || {};
  if (!rawUid || !txId) {
    return res.status(400).json({ success: false, error: "UID and txId required" });
  }
  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  const uid = auth.verified ? auth.uid : String(rawUid);
  const pending = dbState.dailyPool?.pendingSellTx || {};
  const tx = pending[txId];
  if (!tx || tx.uid !== uid) {
    return res.status(400).json({ success: false, error: "Invalid or expired sell token" });
  }
  delete pending[txId];
  const counts = ensureGameMarketSellCounts();
  const nextCount = Math.max(0, Math.floor(Number(counts[uid]) || 0)) + 1;
  counts[uid] = nextCount;
  const updated = recordDailyPoints(uid, name, tx.gain);
  if (auth.idToken) {
    persistUserPoolToFirebase(uid, auth.idToken).catch(() => {});
  }
  res.json({
    success: true,
    gain: tx.gain,
    dailyPoints: updated?.points || tx.gain,
    sellCount: nextCount,
    nextRequiresCaptcha: (nextCount + 1) % 3 === 0
  });
});

// Validate coin exchange (Captcha required)
router.post("/validate-exchange", async (req, res) => {
  const { uid, from, to, balance, captchaToken } = req.body || {};
  const rule = EXCHANGES.find((x) => x.from === from && x.to === to);
  const bal = Math.floor(Number(balance));
  if (!uid || !rule || isNaN(bal) || bal < rule.cost) {
    return res.status(400).json({ allowed: false, error: "Exchange not possible" });
  }
  if (!captchaToken) {
    return res.status(403).json({ allowed: false, error: "Verificação Captcha obrigatória" });
  }
  const captchaCheck = await verifyCaptcha(captchaToken);
  if (!captchaCheck?.valid) {
    return res.status(403).json({ allowed: false, error: captchaCheck?.error || "Captcha não resolvido" });
  }
  res.json({ allowed: true, cost: rule.cost, gain: rule.gain });
});

// Buy a backpack strictly with Silver coins (50+ Silver)
router.post("/buy-backpack", async (req, res) => {
  const { uid: rawUid, backpackId, currency } = req.body || {};
  if (!rawUid) {
    return res.status(400).json({ success: false, allowed: false, error: "UID required" });
  }
  if (currency !== undefined && currency !== "silver") {
    return res.status(400).json({
      success: false,
      allowed: false,
      errorCode: "SILVER_ONLY",
      error: "As mochilas só podem ser compradas com moedas de prata."
    });
  }
  const bp = getBackpackSpec(backpackId);
  if (!bp) {
    return res.status(400).json({ success: false, allowed: false, error: "Mochila inválida." });
  }

  const auth = await resolveAuth(req, rawUid);
  if (!auth.verified || !auth.idToken) {
    return res.status(401).json({ success: false, allowed: false, error: "Autenticação obrigatória." });
  }
  const uid = auth.uid;

  const debit = await adjustCurrency(uid, auth.idToken, "silver", -bp.priceSilver);
  if (!debit.ok) {
    if (debit.errorCode === "INSUFFICIENT_FUNDS") {
      return res.status(400).json({
        success: false,
        allowed: false,
        errorCode: "INSUFFICIENT_SILVER",
        needed: bp.priceSilver,
        currentSilver: debit.current,
        error: "Moedas de prata insuficientes."
      });
    }
    return res.status(502).json({
      success: false,
      allowed: false,
      error: debit.error || "Falha ao debitar moedas de prata."
    });
  }

  const invCredit = await adjustInventory(uid, auth.idToken, bp.id, 1);
  if (!invCredit.ok) {
    await adjustCurrency(uid, auth.idToken, "silver", bp.priceSilver).catch(() => {});
    return res.status(502).json({
      success: false,
      allowed: false,
      error: invCredit.error || "Falha ao entregar mochila no inventário."
    });
  }

  return res.json({
    success: true,
    allowed: true,
    backpack: bp,
    currency: "silver",
    priceSilver: bp.priceSilver,
    newSilver: debit.current,
    newQty: invCredit.current
  });
});

// Buy one of the 5 allowed Blacksmith shop items at the Admin-configured Bronze price
router.post("/buy-tool", async (req, res) => {
  const { uid: rawUid, toolId } = req.body || {};
  if (!rawUid || !toolId) {
    return res.status(400).json({ success: false, allowed: false, error: "UID e toolId obrigatórios." });
  }
  const baseId = String(toolId).split("--")[0];
  const baseSpec = TOOLS[baseId];
  if (!baseSpec || !isBlacksmithBuyableTool(baseId)) {
    return res.status(400).json({
      success: false,
      allowed: false,
      errorCode: "TOOL_NOT_BUYABLE",
      error: "Este item não está disponível para compra direta no Ferreiro. Monta-o na bigorna."
    });
  }

  const auth = await resolveAuth(req, rawUid);
  if (!auth.verified || !auth.idToken) {
    return res.status(401).json({ success: false, allowed: false, error: "Autenticação obrigatória." });
  }
  const uid = auth.uid;

  await maybeHydrateMarketFromRtdb(req);
  const bsCfg = ensureBlacksmithConfig();
  const cfgRow = bsCfg.tools?.[baseId];
  const priceBronze = Math.max(1, Math.round(Number(cfgRow?.buyBronze ?? baseSpec.buyBronze) || 1));

  const debit = await adjustCurrency(uid, auth.idToken, "bronze", -priceBronze);
  if (!debit.ok) {
    if (debit.errorCode === "INSUFFICIENT_FUNDS") {
      return res.status(400).json({
        success: false,
        allowed: false,
        errorCode: "INSUFFICIENT_BRONZE",
        needed: priceBronze,
        currentBronze: debit.current,
        error: "Moedas de bronze insuficientes."
      });
    }
    return res.status(502).json({
      success: false,
      allowed: false,
      error: debit.error || "Falha ao debitar moedas de bronze."
    });
  }

  const grantedToolId = makeToolVariantId(baseId, "common", "F");
  const invCredit = await adjustInventory(uid, auth.idToken, grantedToolId, 1);
  if (!invCredit.ok) {
    await adjustCurrency(uid, auth.idToken, "bronze", priceBronze).catch(() => {});
    return res.status(502).json({
      success: false,
      allowed: false,
      error: invCredit.error || "Falha ao entregar o item no inventário."
    });
  }

  return res.json({
    success: true,
    allowed: true,
    toolId: grantedToolId,
    baseId,
    rarity: "common",
    itemClass: "F",
    priceBronze,
    newBronze: debit.current,
    newQty: invCredit.current
  });
});

function extractWithdrawIp(req) {
  const raw =
    req.headers["cf-connecting-ip"] ||
    req.headers["x-real-ip"] ||
    req.headers["x-vercel-forwarded-for"] ||
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "";
  const first = String(raw).split(",")[0].trim().replace(/^::ffff:/, "");
  return /^[a-fA-F0-9:.]+$/.test(first) ? first : "";
}

router.get("/withdraw/history", async (req, res) => {
  const idToken = extractBearerToken(req);
  const verified = idToken ? await verifyFirebaseIdToken(idToken) : null;
  const uid = verified?.uid || "";
  const all = Array.isArray(dbState.withdrawals) ? dbState.withdrawals : [];
  const history = uid
    ? all.filter((w) => w && w.uid === uid).slice(0, 20)
    : [];

  res.json({
    success: true,
    faucetPayConfigured: isFaucetPayConfigured(),
    rateGoldToUsdc: GOLD_PER_USDC,
    minGold: MIN_WITHDRAW_GOLD,
    maxGold: MAX_WITHDRAW_GOLD,
    history
  });
});

router.post("/withdraw/faucetpay", async (req, res) => {
  // Kill switch. Withdrawals stay OFF unless the operator sets FAUCETPAY_WITHDRAWALS_ENABLED=true.
  // The gold balance is still written by the client, so paying real USDC must wait until
  // the server holds the authoritative balance (see SECURITY.md).
  if (process.env.FAUCETPAY_WITHDRAWALS_ENABLED !== "true") {
    return res.status(503).json({
      allowed: false,
      errorCode: "WITHDRAWALS_DISABLED",
      error: "Os levantamentos estão temporariamente suspensos."
    });
  }

  const idToken = extractBearerToken(req);
  const verified = await verifyFirebaseIdToken(idToken);
  if (!verified || !verified.uid) {
    return res.status(401).json({ allowed: false, error: "Sessão inválida. Inicia sessão novamente." });
  }

  const uid = verified.uid;
  const { uid: bodyUid, to, amountGold, captchaToken } = req.body || {};
  if (bodyUid && String(bodyUid) !== uid) {
    return res.status(403).json({ allowed: false, error: "UID mismatch" });
  }

  if (inFlightWithdraws.has(uid)) {
    return res.status(429).json({ allowed: false, error: "Outro saque já está em processamento." });
  }

  const cleanTo = validateFaucetPayDestination(to);
  if (!cleanTo) {
    return res.status(400).json({ allowed: false, error: "Indica um e-mail ou endereço FaucetPay válido." });
  }

  const goldInt = Math.floor(Number(amountGold));
  if (!Number.isFinite(goldInt) || goldInt < MIN_WITHDRAW_GOLD || goldInt > MAX_WITHDRAW_GOLD || goldInt !== Number(amountGold)) {
    return res.status(400).json({
      allowed: false,
      error: `Quantidade inválida (mín. ${MIN_WITHDRAW_GOLD} e máx. ${MAX_WITHDRAW_GOLD} Ouro).`
    });
  }

  if (!captchaToken) {
    return res.status(403).json({ allowed: false, error: "Verificação Captcha obrigatória." });
  }
  const captchaCheck = await verifyCaptcha(String(captchaToken));
  if (!captchaCheck?.valid) {
    return res.status(403).json({ allowed: false, error: captchaCheck?.error || "Captcha não resolvido." });
  }

  if (!isFaucetPayConfigured()) {
    return res.status(503).json({
      allowed: false,
      errorCode: "FAUCETPAY_NOT_CONFIGURED",
      error: "A chave da API FaucetPay (FAUCETPAY_API_KEY) ainda não está configurada no servidor."
    });
  }

  inFlightWithdraws.add(uid);
  try {
    const deductRes = await atomicAdjustUserGold(uid, idToken, -goldInt);
    if (!deductRes.ok) {
      return res.status(deductRes.errorCode === "INSUFFICIENT_GOLD" ? 400 : 502).json({
        allowed: false,
        errorCode: deductRes.errorCode,
        error: deductRes.error || "Saldo de ouro insuficiente."
      });
    }

    const usdcAmount = goldInt * GOLD_PER_USDC;
    const fpRes = await sendFaucetPayUsdc({
      to: cleanTo,
      goldAmount: goldInt,
      ipAddress: extractWithdrawIp(req)
    });

    if (!Array.isArray(dbState.withdrawals)) dbState.withdrawals = [];
    const entry = {
      id: crypto.randomUUID(),
      uid,
      to: maskDestination(cleanTo),
      goldAmount: goldInt,
      usdcAmount,
      currency: "USDC",
      provider: "faucetpay",
      payoutId: fpRes.payoutId || "",
      status: fpRes.ok ? "paid" : "pending_review",
      error: fpRes.ok ? "" : (fpRes.error || ""),
      createdAt: Date.now()
    };

    if (fpRes.ok) {
      dbState.withdrawals.unshift(entry);
      if (dbState.withdrawals.length > 500) dbState.withdrawals.length = 500;
      saveDb();
      return res.json({
        allowed: true,
        success: true,
        goldAmount: goldInt,
        usdcAmount,
        newGold: deductRes.newGold,
        payoutId: fpRes.payoutId,
        withdrawal: entry
      });
    }

    if (fpRes.definitiveFailure) {
      const refundRes = await atomicAdjustUserGold(uid, idToken, goldInt);
      entry.status = refundRes.ok ? "refunded" : "refund_pending";
      dbState.withdrawals.unshift(entry);
      if (dbState.withdrawals.length > 500) dbState.withdrawals.length = 500;
      saveDb();
      return res.status(400).json({
        allowed: false,
        errorCode: fpRes.errorCode || "FAUCETPAY_REJECTED",
        error: fpRes.error || "FaucetPay recusou o envio.",
        refunded: refundRes.ok
      });
    }

    dbState.withdrawals.unshift(entry);
    if (dbState.withdrawals.length > 500) dbState.withdrawals.length = 500;
    saveDb();
    return res.status(502).json({
      allowed: false,
      errorCode: fpRes.errorCode || "FAUCETPAY_TIMEOUT",
      error: fpRes.error || "Tempo limite ao contactar o FaucetPay."
    });
  } finally {
    inFlightWithdraws.delete(uid);
  }
});

// Server-verified 5-second link stay for free seeds
router.post("/free-seed/start", (req, res) => {
  const { uid } = req.body || {};
  if (!uid) return res.status(400).json({ error: "UID required" });
  const key = String(uid);
  const prev = dbState.freeSeedVisits[key] || {};
  dbState.freeSeedVisits[key] = {
    startedAt: Date.now(),
    claimedCount: prev.claimedCount || 0
  };
  saveDb();
  res.json({ success: true, startedAt: dbState.freeSeedVisits[key].startedAt });
});

router.post("/free-seed/claim", (req, res) => {
  const { uid } = req.body || {};
  if (!uid) return res.status(400).json({ allowed: false, error: "UID required" });
  const key = String(uid);
  const visit = dbState.freeSeedVisits[key];
  if (!visit || !visit.startedAt) {
    return res.status(400).json({ allowed: false, error: "No active visit", elapsedMs: 0 });
  }
  const elapsedMs = Date.now() - visit.startedAt;
  visit.startedAt = 0;

  if (elapsedMs < FREE_SEED_STAY_MS) {
    saveDb();
    return res.json({
      allowed: false,
      elapsedMs,
      requiredMs: FREE_SEED_STAY_MS
    });
  }

  visit.claimedCount = (visit.claimedCount || 0) + 1;
  visit.lastClaimedAt = Date.now();
  saveDb();
  res.json({
    allowed: true,
    elapsedMs,
    cropId: "corn",
    qty: 3
  });
});

const AD_EXEMPTION_COST_GOLD = 30;
const AD_EXEMPTION_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days (1 month)

// Validate and process ad exemption purchase (30 gold coins for 1 month)
router.post("/ad-exemption/buy", (req, res) => {
  const { uid, goldBalance } = req.body || {};
  if (!uid) return res.status(400).json({ allowed: false, error: "UID required" });
  const bal = Math.floor(Number(goldBalance));
  if (isNaN(bal) || bal < AD_EXEMPTION_COST_GOLD) {
    return res.status(400).json({ allowed: false, error: "Insufficient gold coins", cost: AD_EXEMPTION_COST_GOLD });
  }

  if (!dbState.adExemptions) dbState.adExemptions = {};
  const current = dbState.adExemptions[uid] || {};
  const prevExemptUntil = Number(current.exemptUntil) || 0;
  const now = Date.now();
  const baseTime = (prevExemptUntil > now) ? prevExemptUntil : now;
  const newExemptUntil = baseTime + AD_EXEMPTION_DURATION_MS;

  dbState.adExemptions[uid] = {
    uid: String(uid),
    exemptUntil: newExemptUntil,
    updatedAt: now
  };
  saveDb();

  res.json({
    allowed: true,
    costGold: AD_EXEMPTION_COST_GOLD,
    prevExemptUntil,
    exemptUntil: newExemptUntil,
    durationMs: AD_EXEMPTION_DURATION_MS
  });
});

router.post("/ad-exemption/rollback", (req, res) => {
  const { uid, prevExemptUntil } = req.body || {};
  if (!uid) return res.status(400).json({ error: "UID required" });
  if (!dbState.adExemptions) dbState.adExemptions = {};
  const prev = Number(prevExemptUntil) || 0;
  if (prev > 0) {
    dbState.adExemptions[uid] = {
      uid: String(uid),
      exemptUntil: prev,
      updatedAt: Date.now()
    };
  } else {
    delete dbState.adExemptions[uid];
  }
  saveDb();
  res.json({ success: true, exemptUntil: prev });
});

router.get("/ad-exemption/status/:uid", (req, res) => {
  const uid = String(req.params.uid || "");
  const entry = dbState.adExemptions?.[uid];
  const now = Date.now();
  const exemptUntil = entry?.exemptUntil || 0;
  res.json({
    isExempt: exemptUntil > now,
    exemptUntil,
    remainingMs: Math.max(0, exemptUntil - now)
  });
});

router.post("/ad-exemption/sync", (req, res) => {
  const { uid, exemptUntil } = req.body || {};
  if (!uid) return res.status(400).json({ error: "UID required" });
  const clientUntil = Number(exemptUntil) || 0;
  if (!dbState.adExemptions) dbState.adExemptions = {};
  const current = dbState.adExemptions[uid]?.exemptUntil || 0;

  const bestUntil = Math.max(current, clientUntil);
  if (bestUntil > current) {
    dbState.adExemptions[uid] = {
      uid: String(uid),
      exemptUntil: bestUntil,
      updatedAt: Date.now()
    };
    saveDb();
  }
  const now = Date.now();
  res.json({
    isExempt: bestUntil > now,
    exemptUntil: bestUntil,
    remainingMs: Math.max(0, bestUntil - now)
  });
});

// ==================== CITY BILLBOARD & BAZAAR MARQUEE ADS ====================
const BILLBOARD_FIREBASE_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");
const BILLBOARD_FIREBASE_SECRET = process.env.FIREBASE_DB_SECRET || process.env.FIREBASE_DATABASE_SECRET || "";
let lastBillboardSyncMs = 0;

function pruneExpiredBillboardAds(nowMs = Date.now()) {
  if (!dbState.billboardAds || typeof dbState.billboardAds !== "object") {
    dbState.billboardAds = {};
  }
  let changed = false;
  for (const [id, ad] of Object.entries(dbState.billboardAds)) {
    if (!isBillboardAdActive(ad, nowMs)) {
      delete dbState.billboardAds[id];
      changed = true;
    }
  }
  return changed;
}

async function hydrateBillboardAdsFromRtdb(idToken = "", force = false) {
  const nowMs = Date.now();
  const pruned = pruneExpiredBillboardAds(nowMs);
  if (pruned) saveDb();
  if (!force && nowMs - lastBillboardSyncMs < 5_000) return dbState.billboardAds;

  const auth = idToken || BILLBOARD_FIREBASE_SECRET;
  if (!auth) return dbState.billboardAds;
  lastBillboardSyncMs = nowMs;

  let merged = false;
  try {
    const govRes = await fetch(
      `${BILLBOARD_FIREBASE_URL}/world/govState/billboardAds.json?auth=${encodeURIComponent(auth)}`,
      { method: "GET", signal: AbortSignal.timeout(4500) }
    );
    if (govRes.ok) {
      const govAds = await govRes.json();
      if (govAds && typeof govAds === "object") {
        for (const [id, ad] of Object.entries(govAds)) {
          if (isBillboardAdActive(ad, nowMs)) {
            dbState.billboardAds[id] = { id, ...ad };
            merged = true;
          }
        }
      }
    }
  } catch (_) {}

  try {
    const playersRes = await fetch(
      `${BILLBOARD_FIREBASE_URL}/world/players.json?auth=${encodeURIComponent(auth)}`,
      { method: "GET", signal: AbortSignal.timeout(5000) }
    );
    if (playersRes.ok) {
      const players = await playersRes.json();
      if (players && typeof players === "object") {
        for (const p of Object.values(players)) {
          if (!p || typeof p.billboardAds !== "object") continue;
          for (const [id, ad] of Object.entries(p.billboardAds)) {
            if (isBillboardAdActive(ad, nowMs)) {
              dbState.billboardAds[id] = { id, ...ad };
              merged = true;
            }
          }
        }
      }
    }
  } catch (_) {}

  if (merged) saveDb();
  return dbState.billboardAds;
}

router.get("/billboard-ads", async (req, res) => {
  const token = extractBearerToken(req);
  await hydrateBillboardAdsFromRtdb(token, false);
  const nowMs = Date.now();
  const active = {};
  for (const [id, ad] of Object.entries(dbState.billboardAds || {})) {
    if (isBillboardAdActive(ad, nowMs)) {
      active[id] = ad;
    }
  }
  res.json({
    success: true,
    ads: active,
    packages: BILLBOARD_PACKAGES,
    designs: BILLBOARD_DESIGNS,
    serverNow: nowMs
  });
});

router.post("/billboard-ads/publish", async (req, res) => {
  const { uid: rawUid, packageId, text, sellerName, theme, icon, designId, reference } = req.body || {};
  const pkg = getBillboardPackage(packageId);
  const cleanText = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";

  if (!rawUid) {
    return res.status(400).json({ success: false, error: "UID required" });
  }
  if (!pkg) {
    return res.status(400).json({ success: false, error: "Invalid billboard package", errorCode: "INVALID_PACKAGE" });
  }
  if (cleanText.length < 3 || cleanText.length > 140) {
    return res.status(400).json({
      success: false,
      error: "Ad text must be between 3 and 140 characters",
      errorCode: "INVALID_AD_TEXT"
    });
  }

  const selectedDesign = getBillboardDesign(designId);
  const designCost = Number(selectedDesign?.extraBronze) || 10;
  const totalBronzeCost = pkg.priceBronze + designCost;

  const auth = await resolveOptionalFirebaseUid(req, rawUid);
  if (!auth.verified || !auth.idToken) {
    return res.status(401).json({ success: false, error: "Authentication required", errorCode: "AUTH_REQUIRED" });
  }
  const uid = auth.uid;

  const debit = await atomicAdjustUserCurrency(uid, auth.idToken, "bronze", -totalBronzeCost);
  if (!debit.ok) {
    if (debit.errorCode === "INSUFFICIENT_FUNDS") {
      return res.status(400).json({
        success: false,
        error: "Insufficient bronze coins",
        errorCode: "INSUFFICIENT_BRONZE",
        needed: totalBronzeCost,
        currentBronze: debit.current
      });
    }
    return res.status(502).json({
      success: false,
      error: debit.error || "Failed to charge bronze coins",
      errorCode: debit.errorCode || "WALLET_ERROR"
    });
  }

  let resolvedSeller = typeof sellerName === "string" ? sellerName.trim() : "";
  try {
    const profile = await readUserProfileFromRtdb(uid, auth.idToken);
    if (profile?.username) resolvedSeller = profile.username;
  } catch (_) {}
  if (!resolvedSeller) resolvedSeller = "Player";

  const nowMs = Date.now();
  const expiresAt = nowMs + pkg.days * DAY_MS;
  const adId = `ad_${nowMs}_${crypto.randomUUID().slice(0, 8)}`;
  const selectedTheme = getBillboardTheme(theme);
  const selectedIcon = getBillboardIcon(icon || selectedTheme?.defaultIcon);
  const cleanRef = formatBillboardReference(reference);

  const ad = {
    id: adId,
    seller: uid,
    sellerName: resolvedSeller,
    text: cleanText,
    packageId: pkg.id,
    days: pkg.days,
    priority: Boolean(pkg.priority),
    priceBronze: totalBronzeCost,
    basePriceBronze: pkg.priceBronze,
    extraBronze: designCost,
    design: selectedDesign.id,
    theme: selectedTheme.id,
    icon: selectedIcon.id,
    createdAt: nowMs,
    expiresAt
  };

  if (cleanRef) {
    ad.reference = cleanRef;
  }

  try {
    pruneExpiredBillboardAds(nowMs);
    dbState.billboardAds[adId] = ad;
    saveDb();
  } catch (err) {
    await atomicAdjustUserCurrency(uid, auth.idToken, "bronze", totalBronzeCost).catch(() => {});
    return res.status(500).json({ success: false, error: err?.message || "Failed to save ad" });
  }

  // Mirror to Firebase RTDB so all connected clients get real-time updates:
  // 1) Publisher's own world/players/${uid}/billboardAds (always permitted by DB rules)
  fetch(`${BILLBOARD_FIREBASE_URL}/world/players/${encodeURIComponent(uid)}/billboardAds/${encodeURIComponent(adId)}.json?auth=${encodeURIComponent(auth.idToken)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ad),
    signal: AbortSignal.timeout(4500)
  }).catch(() => {});

  // 2) Optionally mirror to world/govState/billboardAds if secret or admin token allows it
  const govAuth = BILLBOARD_FIREBASE_SECRET || auth.idToken;
  if (govAuth) {
    fetch(`${BILLBOARD_FIREBASE_URL}/world/govState/billboardAds/${encodeURIComponent(adId)}.json?auth=${encodeURIComponent(govAuth)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ad),
      signal: AbortSignal.timeout(4500)
    }).catch(() => {});
  }

  const active = {};
  for (const [id, entry] of Object.entries(dbState.billboardAds || {})) {
    if (isBillboardAdActive(entry, nowMs)) {
      active[id] = entry;
    }
  }

  res.json({
    success: true,
    ad,
    ads: active,
    remainingBronze: debit.current,
    serverNow: nowMs
  });
});

  return router;
}

export default createEconomyRouter();
