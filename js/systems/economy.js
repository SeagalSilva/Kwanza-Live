// Game Market (NPC) and coin exchange.
// All actions validate with the server first; free seed visits are timed server-side.
import { S, inv, storedInv, bal, equippedTool } from "../state.js";
import { emit } from "../bus.js";
import { db, ref, get, set, update, increment } from "../firebase.js";
import { FREE_SEED_STAY_MS } from "../config.js";
import { CROPS, MIN_SEED_PACK, applyMarketConfig } from "../data/crops.js";
import { applyAnimalMarketConfig } from "../data/animals.js";
import { applyBlacksmithConfig } from "../data/tools.js";
import { getBackpackSpec } from "../data/weight.js";
import { EXCHANGES, curName } from "../data/currencies.js";
import { RESOURCES } from "../data/resources.js";
import { seedId, cropItemId, itemName, parseItem } from "../data/items.js";
import { t, fmtNum } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "./db.js";
import { playHarvest, playCoin } from "./audio.js";
import { equipTool } from "./blacksmith.js";
import { requestCaptchaVerification } from "../ui/modals/captchaModal.js";

let pendingSeedVisit = null;
let lastFreeSeedStatus = null;
let listenersBound = false;
let lastMarketUpdatedAt = 0;
const localSellCountCache = new Map();

function sellCountStorageKey(uid) {
  return `kwanza_gm_sells_${String(uid || "guest")}`;
}

export function getGameMarketSellCount(uid = S.uid) {
  if (!uid) return 0;
  const key = String(uid);
  if (localSellCountCache.has(key)) return localSellCountCache.get(key);
  try {
    if (typeof localStorage !== "undefined") {
      const raw = Number(localStorage.getItem(sellCountStorageKey(key)));
      if (Number.isFinite(raw) && raw >= 0) {
        const clean = Math.floor(raw);
        localSellCountCache.set(key, clean);
        return clean;
      }
    }
  } catch (_) {}
  return 0;
}

export function setGameMarketSellCount(uid, count) {
  if (!uid) return;
  const key = String(uid);
  const clean = Math.max(0, Math.floor(Number(count) || 0));
  localSellCountCache.set(key, clean);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(sellCountStorageKey(key), String(clean));
    }
  } catch (_) {}
}

export const getFreeSeedStatus = () => lastFreeSeedStatus;

export function applyServerMarketIfChanged(crops, updatedAt = 0, animals = null, blacksmith = null) {
  const hasCrops = crops && typeof crops === "object";
  const hasAnimals = animals && typeof animals === "object";
  const hasBlacksmith = blacksmith && typeof blacksmith === "object";
  if (!hasCrops && !hasAnimals && !hasBlacksmith) return false;
  const incomingTs = Number(updatedAt) || 0;
  if (incomingTs > 0 && lastMarketUpdatedAt > 0 && incomingTs < lastMarketUpdatedAt) {
    return false;
  }
  if (incomingTs > lastMarketUpdatedAt) {
    lastMarketUpdatedAt = incomingTs;
  }
  const cropsChanged = hasCrops ? applyMarketConfig(crops) : false;
  const animalsChanged = hasAnimals ? applyAnimalMarketConfig(animals) : false;
  const blacksmithChanged = hasBlacksmith ? applyBlacksmithConfig(blacksmith) : false;
  if (cropsChanged || animalsChanged || blacksmithChanged) {
    emit("marketConfig");
    return true;
  }
  return false;
}

async function readBestRtdbMarketConfig() {
  if (!S.uid) return null;
  try {
    const [cropsSnap, animalsSnap, smithSnap, tsSnap] = await Promise.all([
      get(ref(db, "world/govState/marketConfig")),
      get(ref(db, "world/govState/animalMarketConfig")),
      get(ref(db, "world/govState/blacksmithConfig")),
      get(ref(db, "world/govState/marketUpdatedAt"))
    ]);
    if (cropsSnap.exists() || animalsSnap.exists() || smithSnap.exists()) {
      return {
        crops: cropsSnap.exists() ? cropsSnap.val() : null,
        animals: animalsSnap.exists() ? animalsSnap.val() : null,
        blacksmith: smithSnap.exists() ? smithSnap.val() : null,
        updatedAt: tsSnap.exists() ? Number(tsSnap.val()) || 0 : 0
      };
    }
  } catch (_) {}
  return null;
}

async function mirrorMarketConfigToRtdb(crops, updatedAt, animals = null, blacksmith = null) {
  if (
    !S.uid ||
    (
      (!crops || typeof crops !== "object") &&
      (!animals || typeof animals !== "object") &&
      (!blacksmith || typeof blacksmith !== "object")
    )
  ) return false;
  const cleanCrops = crops ? JSON.parse(JSON.stringify(crops)) : null;
  const cleanAnimals = animals ? JSON.parse(JSON.stringify(animals)) : null;
  const cleanSmith = blacksmith ? JSON.parse(JSON.stringify(blacksmith)) : null;
  const ts = Number(updatedAt) || Date.now();
  let ok = false;
  try {
    const worldPatch = { marketUpdatedAt: ts };
    if (cleanCrops) worldPatch.marketConfig = cleanCrops;
    if (cleanAnimals) worldPatch.animalMarketConfig = cleanAnimals;
    if (cleanSmith) worldPatch.blacksmithConfig = cleanSmith;
    await update(ref(db, "world/govState"), worldPatch);
    ok = true;
  } catch (_) {}
  try {
    const adminPayload = { updatedAt: ts };
    if (cleanCrops) adminPayload.crops = cleanCrops;
    if (cleanAnimals) adminPayload.animals = cleanAnimals;
    if (cleanSmith) adminPayload.blacksmith = cleanSmith;
    await update(ref(db, `users/${S.uid}/save/adminMarketConfig`), adminPayload);
    ok = true;
  } catch (_) {}
  return ok;
}

export async function syncMarketConfigFromServer() {
  try {
    const headers = await getAuthHeaders(false);
    const res = await fetch("/api/economy/market-config", { headers });
    const data = res.ok ? await res.json().catch(() => null) : null;
    const serverTs = Number(data?.updatedAt) || 0;

    const rtdb = await readBestRtdbMarketConfig();
    if ((rtdb?.crops || rtdb?.animals || rtdb?.blacksmith) && rtdb.updatedAt > serverTs) {
      applyServerMarketIfChanged(rtdb.crops, rtdb.updatedAt, rtdb.animals, rtdb.blacksmith);
      return true;
    }
    if (data?.crops || data?.animals || data?.blacksmith) {
      applyServerMarketIfChanged(data.crops, serverTs, data.animals, data.blacksmith);
      return true;
    }
    return !!data?.success;
  } catch (_) {
    const rtdb = await readBestRtdbMarketConfig();
    if (rtdb?.crops || rtdb?.animals || rtdb?.blacksmith) {
      applyServerMarketIfChanged(rtdb.crops, rtdb.updatedAt, rtdb.animals, rtdb.blacksmith);
      return true;
    }
    return false;
  }
}

export async function updateMarketConfigAdmin(cropsPayload, animalsPayload = null) {
  if (!S.user?.email || (!cropsPayload && !animalsPayload)) return false;
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/economy/admin/update-market", {
      method: "POST",
      headers,
      body: JSON.stringify({
        adminEmail: S.user.email,
        uid: S.uid,
        crops: cropsPayload,
        animals: animalsPayload
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      toast(data.error || t("msg.error"), "bad");
      return false;
    }
    const ts = Number(data.updatedAt) || Date.now();
    if (data.crops || data.animals || data.blacksmith) {
      applyServerMarketIfChanged(data.crops, ts, data.animals, data.blacksmith);
      await mirrorMarketConfigToRtdb(data.crops, ts, data.animals, data.blacksmith);
    }
    emit("marketConfig");
    emit("save");
    toast(t("gm.adminSaved"), "good");
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}

export async function updateBlacksmithConfigAdmin(blacksmithPayload) {
  if (!S.user?.email || !blacksmithPayload || typeof blacksmithPayload !== "object") return false;
  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/economy/admin/update-market", {
      method: "POST",
      headers,
      body: JSON.stringify({
        adminEmail: S.user.email,
        uid: S.uid,
        blacksmith: blacksmithPayload
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      toast(data.error || t("msg.error"), "bad");
      return false;
    }
    const ts = Number(data.updatedAt) || Date.now();
    if (data.blacksmith) {
      applyServerMarketIfChanged(null, ts, null, data.blacksmith);
      await mirrorMarketConfigToRtdb(null, ts, null, data.blacksmith);
    }
    emit("marketConfig");
    emit("save");
    toast(t("smith.adminSaved"), "good");
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}

async function handleReturnFromLink() {
  if (!pendingSeedVisit || !S.uid) return;
  const elapsedLocal = Date.now() - pendingSeedVisit.startedAt;
  if (elapsedLocal < 300 && !pendingSeedVisit.leftPage) return;

  pendingSeedVisit = null;

  try {
    const res = await fetch("/api/economy/free-seed/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid })
    });
    const data = await res.json();

    if (data.allowed) {
      const qty = data.qty || 3;
      const cropId = data.cropId || "corn";
      const ok = await commit({
        [savePath(S.uid, `inv/${seedId(cropId)}`)]: increment(qty)
      });
      if (ok) {
        playHarvest();
        lastFreeSeedStatus = { kind: "rewarded", n: qty, crop: cropId };
        toast(t("gm.linkRewardSuccess", { n: qty, crop: t(`crop.${cropId}`) }), "good", 5000);
      } else {
        lastFreeSeedStatus = { kind: "error" };
      }
    } else {
      const sec = (Math.max(0, data.elapsedMs ?? elapsedLocal) / 1000).toFixed(1);
      lastFreeSeedStatus = { kind: "tooEarly", sec };
      toast(t("gm.linkTooEarly", { s: sec }), "bad", 5000);
    }
  } catch (err) {
    const sec = (elapsedLocal / 1000).toFixed(1);
    if (elapsedLocal < FREE_SEED_STAY_MS) {
      lastFreeSeedStatus = { kind: "tooEarly", sec };
      toast(t("gm.linkTooEarly", { s: sec }), "bad", 5000);
    } else {
      lastFreeSeedStatus = { kind: "error" };
      toast(t("msg.error"), "bad");
    }
  }
  emit("freeSeedStatus", lastFreeSeedStatus);
}

function ensureVisitListeners() {
  if (listenersBound) return;
  listenersBound = true;

  document.addEventListener("visibilitychange", () => {
    if (!pendingSeedVisit) return;
    if (document.visibilityState === "hidden") {
      pendingSeedVisit.leftPage = true;
    } else if (document.visibilityState === "visible") {
      setTimeout(() => handleReturnFromLink(), 120);
    }
  });

  window.addEventListener("blur", () => {
    if (pendingSeedVisit) pendingSeedVisit.leftPage = true;
  });

  window.addEventListener("focus", () => {
    if (!pendingSeedVisit) return;
    setTimeout(() => handleReturnFromLink(), 120);
  });
}

export async function startFreeSeedVisit() {
  ensureVisitListeners();
  pendingSeedVisit = { startedAt: Date.now(), leftPage: false };
  lastFreeSeedStatus = { kind: "waiting" };
  emit("freeSeedStatus", lastFreeSeedStatus);
  if (S.uid) {
    await fetch("/api/economy/free-seed/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid })
    }).catch(() => {});
  }
}

export async function buySeeds(cropId, packs = 1) {
  const c = CROPS[cropId];
  const packCount = Math.max(1, Math.floor(Number(packs) || 1));
  if (!c || !S.uid) return false;

  const localPackSize = Math.max(MIN_SEED_PACK, Math.floor(Number(c.packSize) || MIN_SEED_PACK));
  const localCost = c.packPrice * packCount;
  const localQty = localPackSize * packCount;
  if (bal("bronze") < localCost) { toast(t("msg.notEnough"), "bad"); return false; }

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.gmBuyTitle"),
    confirmQuestion: t("captcha.gmBuyQuestion", {
      qty: fmtNum(localQty),
      item: t(`crop.${cropId}`),
      cost: fmtNum(localCost)
    }),
    detailsText: t("captcha.gmBuyDetails", { packs: packCount })
  });
  if (!captchaToken) return false;

  let finalCost = localCost;
  let finalQty = localQty;

  try {
    const valRes = await fetch("/api/economy/validate-buy-seeds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid: S.uid,
        cropId,
        packs: packCount,
        qty: finalQty,
        bronzeBalance: bal("bronze"),
        captchaToken
      })
    });
    const valData = await valRes.json().catch(() => ({}));
    if (!valRes.ok || !valData.allowed) {
      toast(valData.error || t("msg.notEnough"), "bad");
      return false;
    }
    finalCost = Number(valData.cost) || localCost;
    finalQty = Math.max(MIN_SEED_PACK, Number(valData.qty) || finalQty);
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, "wallet/bronze")]: increment(-finalCost),
    [savePath(S.uid, `inv/${seedId(cropId)}`)]: increment(finalQty)
  });
  if (ok) {
    toast(t("msg.boughtSeeds", { n: finalQty, crop: t(`crop.${cropId}`) }), "good");
    emit("tutorial:buySeeds", { cropId, qty: finalQty });
  }
  return ok;
}

async function promptMarketSellCaptcha(itemLabel, qty, expectedGain) {
  return requestCaptchaVerification({
    title: t("captcha.gmSellTitle"),
    confirmQuestion: t("captcha.gmSellQuestion", {
      qty: fmtNum(qty),
      item: itemLabel,
      gain: fmtNum(expectedGain)
    }),
    detailsText: t("captcha.gmSellDetails")
  });
}

async function requestMarketSellValidation({ uid, cropId = null, itemId = null, qty, ownedQty, itemLabel, unitPp }) {
  const expectedGain = Math.max(1, Math.floor((Number(unitPp) || 1) * qty));
  let captchaToken = null;
  let prompted = false;

  if ((getGameMarketSellCount(uid) + 1) % 3 === 0) {
    prompted = true;
    captchaToken = await promptMarketSellCaptcha(itemLabel, qty, expectedGain);
    if (!captchaToken) return null;
  }

  const submitValidation = async (tok) => {
    const res = await fetch("/api/economy/validate-sell-crops", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        uid,
        ...(cropId ? { cropId } : {}),
        ...(itemId ? { itemId } : {}),
        qty,
        ownedQty,
        ...(tok ? { captchaToken: tok } : {})
      })
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res: valRes, data: valData } = await submitValidation(captchaToken);
  if (valRes.status === 403 && valData?.captchaRequired && !prompted) {
    if (Number.isFinite(Number(valData.sellCount))) {
      setGameMarketSellCount(uid, Number(valData.sellCount));
    }
    prompted = true;
    captchaToken = await promptMarketSellCaptcha(itemLabel, qty, expectedGain);
    if (!captchaToken) return null;
    ({ res: valRes, data: valData } = await submitValidation(captchaToken));
  }

  if (!valRes.ok || !valData.allowed || !valData.txId) {
    toast(valData?.error || t("msg.notEnough"), "bad");
    return null;
  }
  return valData;
}

async function confirmMarketSell(uid, sellTxId) {
  const confirmPayload = JSON.stringify({
    uid,
    name: S.profile?.username || "Jogador",
    txId: sellTxId
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch("/api/economy/confirm-sell-crops", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: confirmPayload
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (Number.isFinite(Number(data?.sellCount))) {
          setGameMarketSellCount(uid, Number(data.sellCount));
        } else {
          setGameMarketSellCount(uid, getGameMarketSellCount(uid) + 1);
        }
        return;
      }
    } catch (_) {}
  }
  setGameMarketSellCount(uid, getGameMarketSellCount(uid) + 1);
}

export async function sellCrops(cropId, qty) {
  if (!S.uid) return false;
  const owned = inv(cropItemId(cropId));
  qty = Math.min(qty, owned);
  if (qty < 1) return false;

  let sellTxId = null;
  let gain = CROPS[cropId].sell * qty;
  try {
    const valData = await requestMarketSellValidation({
      uid: S.uid,
      cropId,
      qty,
      ownedQty: owned,
      itemLabel: t(`crop.${cropId}`),
      unitPp: CROPS[cropId].sell
    });
    if (!valData) return false;
    sellTxId = valData.txId;
    if (Number.isFinite(Number(valData.gain))) {
      gain = Math.max(1, Math.floor(Number(valData.gain)));
    }
  } catch (err) {
    console.error("[economy validate-sell]", err);
    toast(t("msg.error"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, `inv/${cropItemId(cropId)}`)]: increment(-qty),
    [savePath(S.uid, "wallet/pp")]: increment(gain)
  });
  if (ok) {
    await confirmMarketSell(S.uid, sellTxId);
    toast(t("msg.soldCrops", { n: qty, crop: t(`crop.${cropId}`), gain }), "good");
    emit("tutorial:sellPP", { kind: "crop", cropId, qty, gain });
  }
  return ok;
}

export async function sellResource(itemId, qty) {
  const resCfg = RESOURCES[itemId];
  if (!S.uid || !resCfg) return false;
  const owned = inv(itemId);
  qty = Math.min(qty, owned);
  if (qty < 1) return false;

  let sellTxId = null;
  let gain = resCfg.sellPp * qty;
  try {
    const valData = await requestMarketSellValidation({
      uid: S.uid,
      itemId,
      qty,
      ownedQty: owned,
      itemLabel: itemName(itemId),
      unitPp: resCfg.sellPp
    });
    if (!valData) return false;
    sellTxId = valData.txId;
    if (Number.isFinite(Number(valData.gain))) {
      gain = Math.max(1, Math.floor(Number(valData.gain)));
    }
  } catch (err) {
    console.error("[economy validate-sell-resource]", err);
    toast(t("msg.error"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, `inv/${itemId}`)]: increment(-qty),
    [savePath(S.uid, "wallet/pp")]: increment(gain)
  });
  if (ok) {
    await confirmMarketSell(S.uid, sellTxId);
    toast(t("msg.soldCrops", { n: qty, crop: itemName(itemId), gain }), "good");
    emit("tutorial:sellPP", { kind: "resource", itemId, qty, gain });
  }
  return ok;
}

export async function exchange(from, to) {
  const rule = EXCHANGES.find((x) => x.from === from && x.to === to);
  if (!S.uid || !rule || bal(from) < rule.cost) { toast(t("msg.notEnough"), "bad"); return false; }

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.exchangeTitle"),
    confirmQuestion: t("captcha.exchangeQuestion", {
      cost: fmtNum(rule.cost),
      fromCur: curName(from),
      gain: fmtNum(rule.gain),
      toCur: curName(to)
    })
  });
  if (!captchaToken) return false;

  try {
    const valRes = await fetch("/api/economy/validate-exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uid: S.uid, from, to, balance: bal(from), captchaToken })
    });
    const valData = await valRes.json();
    if (!valRes.ok || !valData.allowed) {
      toast(valData.error || t("msg.notEnough"), "bad");
      return false;
    }
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, `wallet/${from}`)]: increment(-rule.cost),
    [savePath(S.uid, `wallet/${to}`)]: increment(rule.gain)
  });
  if (ok) toast(t("msg.exchanged"), "good");
  return ok;
}

export async function buyBackpack(backpackId) {
  const bp = getBackpackSpec(backpackId);
  if (!S.uid || !bp) return false;
  if (bal("silver") < bp.priceSilver) {
    toast(t("gm.backpackNeedSilver", { price: bp.priceSilver }), "bad");
    return false;
  }

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/economy/buy-backpack", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        backpackId: bp.id,
        currency: "silver"
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.allowed) {
      toast(data.error || t("msg.notEnough"), "bad");
      return false;
    }

    if (!S.save.wallet) S.save.wallet = {};
    if (!S.save.inv) S.save.inv = {};
    S.save.wallet.silver = Number.isFinite(Number(data.newSilver))
      ? Number(data.newSilver)
      : Math.max(0, bal("silver") - bp.priceSilver);
    S.save.inv[bp.id] = Number.isFinite(Number(data.newQty))
      ? Number(data.newQty)
      : inv(bp.id) + 1;

    playCoin();
    emit("save");
    toast(t("gm.backpackBought", { name: t(bp.i18nKey), bonus: bp.bonusKg }), "good", 4000);

    // Auto-equip if player has no backpack equipped or bought a larger tier
    const currentBp = getBackpackSpec(equippedTool("backpack"));
    if (!currentBp || bp.bonusKg > currentBp.bonusKg) {
      await equipTool(bp.id);
    }
    return true;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}

export async function depositMarketStorageItem(itemId, qty = 1) {
  if (!S.uid) return false;
  const parsed = parseItem(itemId);
  if (!parsed) return false;
  const have = inv(itemId);
  const take = Math.min(Math.floor(Number(qty) || 0), have);
  if (take < 1) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const updates = {
    [savePath(S.uid, `inv/${itemId}`)]: increment(-take),
    [savePath(S.uid, `marketStorage/${itemId}`)]: increment(take)
  };
  let unequipCategory = null;
  if ((have - take) < 1 && parsed.category && S.save?.tools?.[parsed.category] === itemId) {
    unequipCategory = parsed.category;
    updates[savePath(S.uid, `tools/${unequipCategory}`)] = null;
  }

  const ok = await commit(updates);
  if (!ok) return false;

  if (!S.save.inv) S.save.inv = {};
  if (!S.save.marketStorage) S.save.marketStorage = {};
  const leftInv = Math.max(0, have - take);
  if (leftInv > 0) S.save.inv[itemId] = leftInv;
  else delete S.save.inv[itemId];

  S.save.marketStorage[itemId] = storedInv(itemId) + take;
  if (unequipCategory && S.save.tools) {
    S.save.tools[unequipCategory] = null;
  }
  emit("save");
  playHarvest();
  toast(t("gm.storageDepositedToast", { n: take, item: itemName(itemId) }), "good");
  return true;
}

export async function withdrawMarketStorageItem(itemId, qty = 1) {
  if (!S.uid) return false;
  const parsed = parseItem(itemId);
  if (!parsed) return false;
  const stored = storedInv(itemId);
  const take = Math.min(Math.floor(Number(qty) || 0), stored);
  if (take < 1) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const ok = await commit({
    [savePath(S.uid, `marketStorage/${itemId}`)]: increment(-take),
    [savePath(S.uid, `inv/${itemId}`)]: increment(take)
  });
  if (!ok) return false;

  if (!S.save.inv) S.save.inv = {};
  if (!S.save.marketStorage) S.save.marketStorage = {};
  const leftStored = Math.max(0, stored - take);
  if (leftStored > 0) S.save.marketStorage[itemId] = leftStored;
  else delete S.save.marketStorage[itemId];

  S.save.inv[itemId] = inv(itemId) + take;
  emit("save");
  playHarvest();
  toast(t("gm.storageWithdrawnToast", { n: take, item: itemName(itemId) }), "good");
  return true;
}

async function getAuthHeaders(includeJson = true) {
  const headers = includeJson ? { "Content-Type": "application/json" } : {};
  try {
    const token = await S.user?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export async function fetchFaucetPayWithdrawState() {
  if (!S.uid) return null;
  try {
    const headers = await getAuthHeaders(false);
    const res = await fetch("/api/economy/withdraw/history", { headers });
    if (!res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

export async function withdrawUsdcFaucetPay(to, amountGold) {
  const cleanTo = String(to || "").trim();
  if (!S.uid) return false;
  if (cleanTo.length < 3 || cleanTo.length > 160 || /[\s\r\n\0<>'"]/.test(cleanTo)) {
    toast(t("wal.fpInvalidTo"), "bad");
    return false;
  }

  const goldInt = Math.floor(Number(amountGold));
  if (!Number.isFinite(goldInt) || goldInt < 1 || goldInt > 100 || goldInt !== Number(amountGold)) {
    toast(t("wal.fpInvalidAmount"), "bad");
    return false;
  }

  if (bal("gold") < goldInt) {
    toast(t("msg.notEnough"), "bad");
    return false;
  }

  const captchaToken = await requestCaptchaVerification({
    title: t("captcha.withdrawTitle"),
    confirmQuestion: t("captcha.withdrawQuestion", {
      gold: fmtNum(goldInt),
      usdc: fmtNum(goldInt),
      to: cleanTo
    })
  });
  if (!captchaToken) return false;

  try {
    const headers = await getAuthHeaders(true);
    const res = await fetch("/api/economy/withdraw/faucetpay", {
      method: "POST",
      headers,
      body: JSON.stringify({
        uid: S.uid,
        to: cleanTo,
        amountGold: goldInt,
        captchaToken
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.allowed) {
      toast(data.error || t("msg.error"), "bad", 5000);
      return false;
    }

    if (!S.save.wallet) S.save.wallet = {};
    S.save.wallet.gold = Number.isFinite(Number(data.newGold))
      ? Number(data.newGold)
      : Math.max(0, bal("gold") - goldInt);
    emit("save");

    toast(t("wal.fpSuccess", { gold: goldInt, usdc: data.usdcAmount || goldInt }), "good", 5000);
    return data;
  } catch (_) {
    toast(t("msg.error"), "bad");
    return false;
  }
}
