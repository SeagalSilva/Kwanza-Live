# Security notes

## Done
- **Server identity check** (`server/middleware/auth.js`, mounted on `/api`): any request that names a
  `uid` (body, query or route param) or claims `adminEmail` must carry a valid Firebase ID token.
  The token's uid must match the uid named, and an admin claim must match the token's email.
  Verified tokens are cached for 60 seconds.
- **Client sends the token** (`js/systems/authFetch.js`): wraps `fetch` for same-origin `/api/` calls
  and adds `Authorization: Bearer <ID token>`. Existing explicit headers are kept.
- **Admin routes no longer trust a body email.** `authorizeAdminRequest` used to accept
  `adminEmail` with no token; it now refuses that.
- **FaucetPay withdrawals are off by default.** `/api/economy/withdraw/faucetpay` returns 503
  unless `FAUCETPAY_WITHDRAWALS_ENABLED=true` is set on the server.
- **Casino bets and payouts are now server-authoritative**
  (`server/services/firebaseWallet.js#adjustWalletServerAuthoritative`, used from
  `server/routes/casino.js`). The bet is charged, and any win credited, by the server itself using
  `FIREBASE_DB_SECRET` — a privileged credential a modified client can never hold. Previously the
  client wrote its own wallet balance directly (`increment(result.payout)`), so opening the browser
  console and calling that write with any number, independent of what the server computed, was
  enough to mint coins. A bet charged but never spun (dropped connection) is auto-refunded, either
  immediately (invalid/occupied machine) or within a few minutes (abandoned transaction, swept by
  `pruneStale`). Covered by `test/server-wallet-casino.test.mjs`.
  **Requires `FIREBASE_DB_SECRET` to be set** (see `.env.example`) — without it, every paid casino
  spin now returns 503 `WALLET_NOT_PRIVILEGED` instead of silently falling back to the old,
  unsafe path. Confirm this variable is set on the production deployment before shipping this
  change, or the casino will stop accepting bets.
- **Bazaar `buyListing` (the player-to-player market) is now server-authoritative**
  (`server/routes/market.js`, `POST /api/market/buy-listing`). Previously the buyer's client sent
  one Firebase multi-path update that marked the listing sold, debited its own wallet, credited its
  inventory and paid the seller's inbox — all client-controlled in the same write. The Realtime
  Database rule only checks that the listing half of that update is internally consistent; it never
  ties the wallet debit to the listing's actual price, so a modified client could buy any listing
  while writing itself a smaller debit (or a credit) in the very same update. The server now reads
  the authoritative listing, claims it with an optimistic-concurrency check (so two buyers can't
  both win it), then charges the buyer, pays the seller (minus the 5% fee) and delivers the item,
  all with its own `FIREBASE_DB_SECRET` credential. Refunds the buyer automatically if the listing
  is lost to another buyer in the meantime. Covered by `test/server-wallet-market.test.mjs`.

## Still open (needs a design decision)
1. **Gold balance is still client-written for most of the game.** `users/{uid}/save/wallet/*`
   can be set by its owner to any non-negative number (`database.rules.json`). Only the casino and
   the Bazaar's `buyListing` go through the server now. `js/systems/market.js`'s buy orders
   (`createBuyOrder`, `cancelBuyOrder`, `fulfillBuyOrder`, `collectSale`), `js/systems/lands.js`
   (land purchases, animal shop, luck shop, bulk store), `js/systems/economy.js` (currency
   exchanges) and `js/systems/workstation.js` all still write the wallet directly from the
   browser. Each needs the same treatment: a server route that computes the amount and calls
   `adjustWalletServerAuthoritative`. Real-money withdrawals must not be re-enabled until this is
   done everywhere and `database.rules.json` denies the client write outright (see next item).
2. **`database.rules.json` has not been tightened yet, and this matters more than it may look:**
   until the rule itself denies a normal player's own token from writing `wallet`, *every* system
   migrated so far only closes the exploit for money that actually flows through it — a player can
   still open the browser console and call
   `set(ref(db,'users/<uid>/save/wallet/gold'), 999999)` directly, bypassing the casino and the
   Bazaar fix entirely, because the rule still allows it on its own. The per-system migrations are
   necessary groundwork (the rule can't be flipped until every legitimate way to gain currency
   survives it), not a fix in themselves. Flip `wallet`'s rule to `.write: false` only once every
   remaining system in item 1 is migrated — flipping it sooner breaks whichever ones still write
   it directly.
3. **Client inventory writes** (crops, tools, animal products, market stock) still go straight to
   Realtime Database, unaudited so far. `buyListing`'s item delivery is the one exception, done
   server-side as a side effect of fixing the wallet side of that same operation.
4. **Persistence on Vercel** writes to `/tmp` when `data/` is not writable. That storage is wiped on
   cold starts, so chat, government, casino and mail data can be lost.
5. The identity middleware checks the `uid` field only. Lands shop routes (`/api/lands/shop/buy-bulk`,
   `/shop/spin-luck`) take the buyer as `buyerUid` and the client-reported `buyerBalance`, so both still
   need a token check and server-side balance.

## Operator checklist
- **Set `FIREBASE_DB_SECRET`** on the production deployment before this change ships, or casino bets
  will fail with 503.
- Keep `FAUCETPAY_WITHDRAWALS_ENABLED` unset until item 1 is fully solved.
- Review FaucetPay payouts and `/api/economy/withdraw/history` for unexpected entries.

## Tests
`npm test` runs `test/*.test.mjs` with the Node test runner. Most files need `npm install` first
(they import `express`); `test/auth.test.mjs`, `test/client-pricing.test.mjs`,
`test/server-wallet-casino.test.mjs` and `test/server-wallet-market.test.mjs` have no
dependencies and always run.
