// Player-to-player Bazaar: sell listings, buy orders ("pedidos de compra"), and 5% transaction fees.
// Limits: max MAX_PLAYER_LISTINGS (5) active listings per player and LISTING_TTL_MS (24h) duration.
import { S, now, inv, bal } from "../state.js";
import { db, ref, push, serverTimestamp, increment } from "../firebase.js";
import { COINS } from "../data/currencies.js";
import { parseItem, itemName } from "../data/items.js";
import { MAX_LISTING_PRICE, MAX_PLAYER_LISTINGS, LISTING_TTL_MS } from "../config.js";
import { t } from "../i18n.js";
import { toast } from "../ui/toast.js";
import { commit, savePath } from "./db.js";

export const BAZAAR_TAX_RATE = 0.05;

export function calcBazaarFee(price) {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  return p >= 2 ? Math.max(1, Math.floor(p * BAZAAR_TAX_RATE)) : 0;
}

export function isListingExpired(l) {
  if (!l || l.soldTo || l.fulfilledBy) return false;
  if (typeof l.expiresAt === "number") return now() > l.expiresAt;
  if (typeof l.createdAt === "number") return now() - l.createdAt > LISTING_TTL_MS;
  return false;
}

export function myActiveListingsCount() {
  return Object.values(S.listings || {}).filter(
    (l) => l && l.seller === S.uid && !l.soldTo && !isListingExpired(l)
  ).length;
}

export async function createListing({ item, qty, price, currency }) {
  qty = Math.floor(qty); price = Math.floor(price);
  if (!parseItem(item) || !COINS.includes(currency)) return false;
  if (myActiveListingsCount() >= MAX_PLAYER_LISTINGS) {
    toast(t("pm.limitReached", { n: MAX_PLAYER_LISTINGS }), "bad");
    return false;
  }
  if (!(qty >= 1) || qty > inv(item)) { toast(t("msg.notEnough"), "bad"); return false; }
  if (!(price >= 1) || price > MAX_LISTING_PRICE) { toast(t("msg.badPrice"), "bad"); return false; }

  const id = push(ref(db, "market/listings")).key;
  const expiresAt = now() + LISTING_TTL_MS;
  const ok = await commit({
    [`market/listings/${id}`]: {
      seller: S.uid, sellerName: S.profile.username, item, qty, price, currency,
      createdAt: serverTimestamp(),
      expiresAt
    },
    [savePath(S.uid, `inv/${item}`)]: increment(-qty)
  });
  if (ok) toast(t("msg.listed"), "good");
  return ok;
}

export async function cancelListing(id) {
  const l = S.listings[id];
  if (!l || l.seller !== S.uid || l.soldTo) return false;
  const ok = await commit({
    [`market/listings/${id}`]: null,
    [savePath(S.uid, `inv/${l.item}`)]: increment(l.qty)
  });
  if (ok) toast(t("msg.canceled"));
  return ok;
}

export async function buyListing(id) {
  const l = S.listings[id];
  if (!l || l.soldTo || isListingExpired(l)) { toast(t("msg.listingGone"), "bad"); return false; }
  if (l.seller === S.uid) return false;
  if (bal(l.currency) < l.price) { toast(t("msg.notEnough"), "bad"); return false; }

  const fee = calcBazaarFee(l.price);
  const net = Math.max(1, l.price - fee);
  const inboxKey = push(ref(db, `users/${l.seller}/inbox`)).key;
  const ok = await commit({
    [`market/listings/${id}/soldTo`]: S.uid,
    [savePath(S.uid, `wallet/${l.currency}`)]: increment(-l.price),
    [savePath(S.uid, `inv/${l.item}`)]: increment(l.qty),
    [`users/${l.seller}/inbox/${inboxKey}`]: {
      currency: l.currency, amount: net, fee, item: l.item, qty: l.qty,
      buyerName: S.profile.username, listingId: id, at: serverTimestamp()
    }
  }, "msg.listingGone");
  if (ok) toast(t("msg.bought"), "good");
  return ok;
}

export async function createBuyOrder({ item, qty, price, currency }) {
  qty = Math.floor(qty); price = Math.floor(price);
  if (!parseItem(item) || !COINS.includes(currency)) return false;
  if (!(qty >= 1) || qty > 500) { toast(t("msg.badPrice"), "bad"); return false; }
  if (!(price >= 1) || price > MAX_LISTING_PRICE) { toast(t("msg.badPrice"), "bad"); return false; }
  if (bal(currency) < price) { toast(t("msg.notEnough"), "bad"); return false; }

  const id = push(ref(db, "market/buyOrders")).key;
  const expiresAt = now() + LISTING_TTL_MS;
  const ok = await commit({
    [`market/buyOrders/${id}`]: {
      buyer: S.uid, buyerName: S.profile.username, item, qty, price, currency,
      createdAt: serverTimestamp(),
      expiresAt
    },
    [savePath(S.uid, `wallet/${currency}`)]: increment(-price)
  });
  if (ok) toast(t("pm.reqListed"), "good");
  return ok;
}

export async function cancelBuyOrder(id) {
  const o = S.buyOrders?.[id];
  if (!o || o.buyer !== S.uid || o.fulfilledBy) return false;
  const ok = await commit({
    [`market/buyOrders/${id}`]: null,
    [savePath(S.uid, `wallet/${o.currency}`)]: increment(o.price)
  });
  if (ok) toast(t("msg.canceled"));
  return ok;
}

export async function fulfillBuyOrder(id) {
  const o = S.buyOrders?.[id];
  if (!o || o.fulfilledBy || isListingExpired(o)) { toast(t("msg.listingGone"), "bad"); return false; }
  if (o.buyer === S.uid) return false;
  if (inv(o.item) < o.qty) { toast(t("msg.notEnough"), "bad"); return false; }

  const fee = calcBazaarFee(o.price);
  const net = Math.max(1, o.price - fee);
  const inboxKey = push(ref(db, `users/${o.buyer}/inbox`)).key;
  const ok = await commit({
    [`market/buyOrders/${id}/fulfilledBy`]: S.uid,
    [savePath(S.uid, `inv/${o.item}`)]: increment(-o.qty),
    [savePath(S.uid, `wallet/${o.currency}`)]: increment(net),
    [`users/${o.buyer}/inbox/${inboxKey}`]: {
      giveItem: true, item: o.item, qty: o.qty,
      fulfillerName: S.profile.username, orderId: id, at: serverTimestamp()
    }
  }, "msg.listingGone");
  if (ok) toast(t("pm.reqFulfilled"), "good");
  return ok;
}

/** Called for every note in my inbox (runs on login too, so offline sales and fulfilled orders settle). */
export async function collectSale(key, sale) {
  if (!S.uid || !sale) return;
  const updates = { [`users/${S.uid}/inbox/${key}`]: null };
  if (COINS.includes(sale.currency) && sale.amount > 0) {
    updates[savePath(S.uid, `wallet/${sale.currency}`)] = increment(sale.amount);
  }
  if (sale.giveItem && sale.item && sale.qty > 0) {
    updates[savePath(S.uid, `inv/${sale.item}`)] = increment(sale.qty);
  }
  if (sale.listingId) updates[`market/listings/${sale.listingId}`] = null;
  if (sale.orderId) updates[`market/buyOrders/${sale.orderId}`] = null;
  const ok = await commit(updates);
  if (ok && sale.amount > 0) {
    toast(t("msg.saleReceived", { amount: sale.amount, cur: t(`cur.${sale.currency}`), name: sale.buyerName || "?" }), "good", 4000);
  } else if (ok && sale.giveItem && sale.item && sale.qty > 0) {
    toast(t("pm.itemDeliveredToast", { qty: sale.qty, item: itemName(sale.item), name: sale.fulfillerName || "?" }), "good", 4200);
  }
}
