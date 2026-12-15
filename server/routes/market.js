// Player-to-player Bazaar: the money side of a purchase, made server-authoritative.
//
// Previously the buying client sent one Firebase multi-path update that (a) marked the
// listing sold, (b) debited its own wallet, (c) credited its inventory and (d) wrote the
// seller's payout to their inbox — all in a single write the client fully controlled. The
// Realtime Database rule for `market/listings` only checks that the *listing* half of that
// update is consistent (soldTo, matching inbox entry); it never ties the wallet debit to the
// listing's actual price, because the per-currency wallet rule is just "a non-negative
// number". A modified client could therefore buy any listing while writing itself a smaller
// debit (or even a credit) in the very same update.
//
// This route moves the purchase itself here: the server reads the authoritative listing,
// claims it with an optimistic-concurrency check (so two buyers can't win the same listing),
// then moves the money and the item using its own privileged credential.
import { Router } from "express";
import {
  adjustWalletServerAuthoritative,
  adjustInventoryServerAuthoritative,
  privilegedGet,
  privilegedConditionalPatch,
  isPrivilegedWalletConfigured
} from "../services/firebaseWallet.js";

const COINS = new Set(["bronze", "silver", "gold"]);
const BAZAAR_TAX_RATE = 0.05;
const LISTING_TTL_MS = 24 * 60 * 60 * 1000;

function calcBazaarFee(price) {
  const p = Math.max(0, Math.floor(Number(price) || 0));
  return p >= 2 ? Math.max(1, Math.floor(p * BAZAAR_TAX_RATE)) : 0;
}

function isListingExpired(l, nowMs) {
  if (!l || l.soldTo) return false;
  if (typeof l.expiresAt === "number") return nowMs > l.expiresAt;
  if (typeof l.createdAt === "number") return nowMs - l.createdAt > LISTING_TTL_MS;
  return false;
}

export function createMarketRouter({
  adjustWallet = adjustWalletServerAuthoritative,
  adjustInventory = adjustInventoryServerAuthoritative,
  get = privilegedGet,
  conditionalPatch = privilegedConditionalPatch,
  now = () => Date.now()
} = {}) {
  const router = Router();

  router.post("/buy-listing", async (req, res) => {
    if (!isPrivilegedWalletConfigured()) {
      return res.status(503).json({ success: false, error: "WALLET_NOT_PRIVILEGED" });
    }
    const uid = String(req.authUid || "").trim();
    const { id } = req.body || {};
    if (!uid || !id || typeof id !== "string") {
      return res.status(400).json({ success: false, error: "Invalid request" });
    }

    const read = await get(`market/listings/${encodeURIComponent(id)}`);
    if (!read.ok) return res.status(503).json({ success: false, error: read.error });
    const listing = read.value;
    if (!listing || listing.soldTo || isListingExpired(listing, now())) {
      return res.status(410).json({ success: false, error: "listingGone" });
    }
    if (listing.seller === uid) {
      return res.status(400).json({ success: false, error: "ownListing" });
    }
    if (!COINS.has(listing.currency)) {
      return res.status(400).json({ success: false, error: "Invalid listing currency" });
    }
    const price = Math.floor(Number(listing.price));
    const qty = Math.floor(Number(listing.qty));
    if (!Number.isFinite(price) || price < 1 || !Number.isFinite(qty) || qty < 1) {
      return res.status(400).json({ success: false, error: "Invalid listing" });
    }

    // Charge the buyer first: if they can't afford it, nothing else happens.
    const charge = await adjustWallet(uid, listing.currency, -price);
    if (!charge.ok) {
      return res.status(charge.errorCode === "INSUFFICIENT_FUNDS" ? 400 : 503).json({
        success: false,
        error: charge.errorCode === "INSUFFICIENT_FUNDS" ? "notEnough" : charge.error
      });
    }

    // Claim the listing. If someone else bought it (or the seller edited it) between the read
    // and here, this fails with CONFLICT and the buyer's money goes straight back.
    const claim = await conditionalPatch(`market/listings/${encodeURIComponent(id)}`, read.etag, {
      soldTo: uid,
      soldAt: now()
    });
    if (!claim.ok) {
      await adjustWallet(uid, listing.currency, price); // refund
      const gone = claim.errorCode === "CONFLICT";
      return res.status(gone ? 409 : 503).json({ success: false, error: gone ? "listingGone" : claim.error });
    }

    // Pay the seller and deliver the item. These use the server's own credential too, so a
    // partial failure here (network blip) can be retried safely — the listing is already
    // claimed and the buyer already charged, so there is nothing left for a client to spoof.
    const fee = calcBazaarFee(price);
    const net = Math.max(1, price - fee);
    const [sellerCredit, buyerItem] = await Promise.all([
      adjustWallet(listing.seller, listing.currency, net),
      adjustInventory(uid, listing.item, qty)
    ]);

    res.json({
      success: true,
      item: listing.item,
      qty,
      price,
      currency: listing.currency,
      fee,
      net,
      sellerCredited: sellerCredit.ok,
      itemDelivered: buyerItem.ok
    });
  });

  // Expose underlying route handlers for unit testing without spinning up HTTP
  router._routes = {
    "POST /buy-listing": router.stack.find((l) => l.route?.path === "/buy-listing")?.route?.stack?.[0]?.handle
  };

  return router;
}

export default createMarketRouter();
