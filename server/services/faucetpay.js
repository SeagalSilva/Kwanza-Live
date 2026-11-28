// FaucetPay API v1 USDC payout service & atomic Firebase RTDB Gold wallet adjustment.
// 1 Gold = 1 USDC (100,000,000 satoshis per FaucetPay API v1 standard).

const FAUCETPAY_SEND_URL = "https://faucetpay.io/api/v1/send";
const FIREBASE_DB_URL = (
  process.env.FIREBASE_DATABASE_URL ||
  "https://kwanzaclick-default-rtdb.europe-west1.firebasedatabase.app"
).replace(/\/+$/, "");

export const GOLD_PER_USDC = 1;
export const MIN_WITHDRAW_GOLD = 1;
export const MAX_WITHDRAW_GOLD = 100;

export function getFaucetPayApiKey() {
  return (process.env.FAUCETPAY_API_KEY || "").trim();
}

export function isFaucetPayConfigured() {
  return Boolean(getFaucetPayApiKey());
}

export function getFaucetPayUsdcScale() {
  const n = Math.round(Number(process.env.FAUCETPAY_USDC_SCALE));
  return Number.isFinite(n) && n >= 1 ? n : 100_000_000;
}

export function validateFaucetPayDestination(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 160) return "";
  if (/[\s\r\n\0<>'"]/.test(trimmed)) return "";
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  const isWalletOrUser = /^[A-Za-z0-9_.:-]{3,120}$/.test(trimmed);
  return isEmail || isWalletOrUser ? trimmed : "";
}

export function maskDestination(dest) {
  const s = String(dest || "").trim();
  if (!s) return "***";
  const atIdx = s.indexOf("@");
  if (atIdx > 1) {
    const local = s.slice(0, atIdx);
    const domain = s.slice(atIdx);
    return `${local.slice(0, 2)}***${domain}`;
  }
  if (s.length <= 8) return `${s.slice(0, 2)}***`;
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

export async function atomicAdjustUserGold(uid, idToken, delta) {
  if (!uid || !idToken || !Number.isInteger(delta) || delta === 0) {
    return { ok: false, errorCode: "INVALID_WALLET_OP", error: "Invalid wallet operation" };
  }

  const goldUrl = `${FIREBASE_DB_URL}/users/${encodeURIComponent(uid)}/save/wallet/gold.json?auth=${encodeURIComponent(idToken)}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const getRes = await fetch(goldUrl, {
        method: "GET",
        headers: { "X-Firebase-ETag": "true" },
        signal: AbortSignal.timeout(6000)
      });
      if (!getRes.ok) {
        return { ok: false, errorCode: "WALLET_READ_FAILED", error: "Failed to read wallet balance" };
      }
      const etag = getRes.headers.get("etag") || getRes.headers.get("ETag") || "";
      const rawVal = await getRes.json();
      const currentGold = Number.isFinite(Number(rawVal)) ? Math.floor(Number(rawVal)) : 0;
      const nextGold = currentGold + delta;

      if (nextGold < 0) {
        return {
          ok: false,
          errorCode: "INSUFFICIENT_GOLD",
          currentGold,
          error: "Ouro insuficiente na carteira."
        };
      }

      const headers = { "Content-Type": "application/json" };
      if (etag) headers["If-Match"] = etag;

      const putRes = await fetch(goldUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify(nextGold),
        signal: AbortSignal.timeout(6000)
      });

      if (putRes.status === 412) {
        continue;
      }
      if (!putRes.ok) {
        return { ok: false, errorCode: "WALLET_WRITE_FAILED", error: "Failed to update wallet balance" };
      }

      return { ok: true, previousGold: currentGold, newGold: nextGold };
    } catch (err) {
      if (attempt === 2) {
        return { ok: false, errorCode: "WALLET_NETWORK_ERROR", error: "Wallet service unreachable" };
      }
    }
  }

  return { ok: false, errorCode: "WALLET_CONFLICT", error: "Concurrent wallet update, try again" };
}

export async function sendFaucetPayUsdc({ to, goldAmount, ipAddress = "" }) {
  const apiKey = getFaucetPayApiKey();
  if (!apiKey) {
    return {
      ok: false,
      definitiveFailure: true,
      status: 503,
      errorCode: "FAUCETPAY_NOT_CONFIGURED",
      error: "FAUCETPAY_API_KEY is not configured on the server"
    };
  }

  const amountInt = Math.floor(Number(goldAmount));
  if (!Number.isFinite(amountInt) || amountInt < MIN_WITHDRAW_GOLD || amountInt > MAX_WITHDRAW_GOLD) {
    return {
      ok: false,
      definitiveFailure: true,
      status: 400,
      errorCode: "INVALID_AMOUNT",
      error: "Invalid withdrawal amount"
    };
  }

  const satoshis = Math.round(amountInt * getFaucetPayUsdcScale());
  const form = new URLSearchParams({
    api_key: apiKey,
    amount: String(satoshis),
    to: String(to).trim(),
    currency: "USDC",
    referral: "false"
  });
  if (ipAddress && /^[a-fA-F0-9:.]+$/.test(ipAddress)) {
    form.set("ip_address", ipAddress);
  }

  try {
    const res = await fetch(FAUCETPAY_SEND_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json"
      },
      body: form.toString(),
      signal: AbortSignal.timeout(12000)
    });

    const data = await res.json().catch(() => null);
    if (res.ok && Number(data?.status) === 200) {
      return {
        ok: true,
        payoutId: String(data.payout_id || data.payout_user_hash || ""),
        payoutUserHash: String(data.payout_user_hash || ""),
        message: String(data.message || "OK"),
        rateLimitRemaining: data.rate_limit_remaining ?? null
      };
    }

    return {
      ok: false,
      definitiveFailure: true,
      fpStatus: data?.status || res.status,
      errorCode: "FAUCETPAY_REJECTED",
      error: String(data?.message || data?.error || `FaucetPay error (${res.status})`).slice(0, 180)
    };
  } catch (err) {
    return {
      ok: false,
      definitiveFailure: false,
      networkUncertain: true,
      errorCode: "FAUCETPAY_TIMEOUT",
      error: "FaucetPay connection timed out; withdrawal queued for verification"
    };
  }
}
