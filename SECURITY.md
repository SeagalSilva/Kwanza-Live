# Security notes

## Done in this change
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

## Still open (needs a design decision)
1. **Gold balance is client-written.** `users/{uid}/save/wallet/*` can be set by its owner to any
   non-negative number (`database.rules.json`). Real-money withdrawals must not be re-enabled until the
   server holds the authoritative balance (ledger in the server or Admin SDK with tightened rules).
2. **Client economy writes** (wallet, inventory, casino payouts, market) still go straight to Realtime
   Database. They must move to server routes that validate every change.
3. **Persistence on Vercel** writes to `/tmp` when `data/` is not writable. That storage is wiped on
   cold starts, so chat, government, casino and mail data can be lost.
4. The middleware checks the `uid` field only. Lands shop routes (`/api/lands/shop/buy-bulk`,
   `/shop/spin-luck`) take the buyer as `buyerUid` and the client-reported `buyerBalance`, so both still
   need a token check and server-side balance.

## Operator checklist
- Keep `FAUCETPAY_WITHDRAWALS_ENABLED` unset until item 1 is solved.
- Review FaucetPay payouts and `/api/economy/withdraw/history` for unexpected entries.

## Tests
`npm test` runs `test/*.test.mjs` with the Node test runner (no dependencies).
