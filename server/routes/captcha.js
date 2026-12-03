import crypto from "crypto";
import { Router } from "express";
import { dbState, saveDb } from "../db.js";

const router = Router();
const TOKEN_TTL_MS = 30 * 60 * 1000;
const USED_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getVerificationSecret() {
  return (
    process.env.CAPTCHA_TOKEN_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.FIREBASE_SERVICE_ACCOUNT ||
    "kwanza-live-verification-hmac-secret"
  ).trim();
}

function normalizeToken(raw) {
  const clean = String(raw || "").trim();
  if (!clean || clean.length > 320 || /[\s\r\n\0<>'"]/.test(clean)) {
    return "";
  }
  return clean;
}

function pruneUsedCaptchaTokens(now = Date.now()) {
  if (!dbState.usedCaptchaTokens || typeof dbState.usedCaptchaTokens !== "object") {
    dbState.usedCaptchaTokens = {};
    return;
  }
  for (const [tok, ts] of Object.entries(dbState.usedCaptchaTokens)) {
    if (!ts || now - Number(ts) > USED_TOKEN_TTL_MS) {
      delete dbState.usedCaptchaTokens[tok];
    }
  }
}

function signPayload(payloadObj) {
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getVerificationSecret())
    .update(payloadB64)
    .digest("base64url");
  return `klv1.${payloadB64}.${sig}`;
}

function parseSignedToken(raw) {
  const clean = normalizeToken(raw);
  if (!clean.startsWith("klv1.")) return null;
  const parts = clean.split(".");
  if (parts.length !== 3) return null;
  const [, payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getVerificationSecret())
    .update(payloadB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.id !== "string" || !parsed.id) return null;
    if (!parsed.exp || Number(parsed.exp) <= Date.now()) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

/**
 * Checks whether a verification token is validly signed, verified, and unused.
 * When consume=true, atomically marks the token ID as used so it cannot be replayed.
 */
export async function checkAdsLabToken(rawToken, { consume = false } = {}) {
  const clean = normalizeToken(rawToken);
  if (!clean) return { valid: false, error: "Token de verificação inválido ou ausente." };

  const now = Date.now();
  pruneUsedCaptchaTokens(now);

  const parsed = parseSignedToken(clean);
  if (!parsed || parsed.stage !== "verified") {
    return { valid: false, error: "Verificação inválida ou expirada. Tente novamente." };
  }

  if (dbState.usedCaptchaTokens[parsed.id]) {
    return { valid: false, errorCode: "TOKEN_USED", error: "Esta verificação já foi utilizada. Faça uma nova." };
  }

  if (consume) {
    dbState.usedCaptchaTokens[parsed.id] = now;
    saveDb();
  }

  return { valid: true, token: clean, status: "verified" };
}

export async function verifyAdsLabToken(subId) {
  return checkAdsLabToken(subId, { consume: true });
}

router.post("/init", async (req, res) => {
  const cleanSubId =
    normalizeToken(req.body?.sub_id) ||
    `verif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const initToken = signPayload({
    id: cleanSubId,
    stage: "init",
    exp: Date.now() + TOKEN_TTL_MS
  });

  res.json({
    success: true,
    token: initToken,
    sub_id: cleanSubId
  });
});

// Marks an initialized verification token as verified after the player confirms and opens the verification links.
// Consumption happens only when the actual action endpoint validates or calls /consume.
router.post("/verify", async (req, res) => {
  const { captchaToken, linksOpened } = req.body || {};
  if (linksOpened !== true) {
    return res.status(400).json({
      success: false,
      error: "Clique em Verificar para concluir a confirmação."
    });
  }

  const parsed = parseSignedToken(captchaToken);
  if (!parsed || (parsed.stage !== "init" && parsed.stage !== "verified")) {
    return res.status(403).json({
      success: false,
      error: "Sessão de verificação expirada. Feche e tente novamente."
    });
  }

  pruneUsedCaptchaTokens(Date.now());
  if (dbState.usedCaptchaTokens[parsed.id]) {
    return res.status(403).json({
      success: false,
      errorCode: "TOKEN_USED",
      error: "Esta verificação já foi utilizada. Faça uma nova."
    });
  }

  const verifiedToken = signPayload({
    id: parsed.id,
    stage: "verified",
    exp: Date.now() + TOKEN_TTL_MS
  });

  res.json({ success: true, token: verifiedToken, status: "verified" });
});

// Verifies and consumes a verification token for actions committed via Firebase RTDB or room transitions (Bazaar, Casino entry).
router.post("/consume", async (req, res) => {
  const { captchaToken } = req.body || {};
  const result = await verifyAdsLabToken(captchaToken);
  if (result.valid) {
    res.json({ success: true, token: result.token, status: result.status });
  } else {
    res.status(403).json({ success: false, errorCode: result.errorCode, error: result.error });
  }
});

// Lightweight callback page for AdsLab return_url (/faucet?captcha_sub_id=...)
// Prevents reloading the full game and relays the token back to the open game tab.
export function handleFaucetReturn(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(`<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AdsLab Captcha · Kwanza Live</title>
  <style>
    :root { color-scheme: dark; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0b120e;
      color: #eef5ef;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      padding: 20px;
    }
    .card {
      width: min(440px, 100%);
      background: #132018;
      border: 1px solid rgba(245, 197, 24, 0.35);
      border-top: 4px solid #f5c518;
      border-radius: 14px;
      padding: 24px;
      text-align: center;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
    }
    .ico { font-size: 40px; margin-bottom: 10px; }
    h1 { margin: 0 0 8px; font-size: 20px; color: #f5c518; }
    p { margin: 0 0 18px; font-size: 14px; line-height: 1.5; color: #b7c8bc; }
    .token-box {
      display: none;
      margin: 0 0 16px;
      padding: 8px 10px;
      background: #0a100c;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 8px;
      font-family: monospace;
      font-size: 12px;
      color: #8ee6a8;
      word-break: break-all;
    }
    .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
    .btn {
      appearance: none;
      border: 0;
      border-radius: 10px;
      padding: 11px 18px;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-gold { background: #f5c518; color: #1a1403; }
    .btn-alt { background: rgba(255,255,255,0.1); color: #eef5ef; }
    .hint { margin-top: 12px; font-size: 12px; color: #8da194; }
  </style>
</head>
<body>
  <main class="card">
    <div class="ico" id="ico">🛡️</div>
    <h1 id="title">Verificação AdsLab</h1>
    <p id="desc">A processar retorno do captcha...</p>
    <div class="token-box" id="token-box"></div>
    <div class="actions">
      <button class="btn btn-gold" id="close-btn" type="button">Fechar esta aba</button>
      <a class="btn btn-alt" href="/">Voltar ao Jogo</a>
    </div>
    <div class="hint" id="hint"></div>
  </main>
  <script>
    (function () {
      var params = new URLSearchParams(window.location.search);
      var token = (params.get("captcha_sub_id") || params.get("token") || params.get("sub_id") || "").trim();
      var ico = document.getElementById("ico");
      var title = document.getElementById("title");
      var desc = document.getElementById("desc");
      var tokenBox = document.getElementById("token-box");
      var hint = document.getElementById("hint");
      var closeBtn = document.getElementById("close-btn");

      if (token) {
        ico.textContent = "✅";
        title.textContent = "Captcha Concluído!";
        desc.textContent = "A tua verificação foi enviada para a aba do jogo. Podes fechar esta aba para concluir a operação.";
        tokenBox.textContent = token;
        tokenBox.style.display = "block";

        try {
          localStorage.setItem("kwanza_captcha_solved", JSON.stringify({ token: token, at: Date.now() }));
        } catch (_) {}

        try {
          if (typeof BroadcastChannel !== "undefined") {
            var ch = new BroadcastChannel("kwanza_captcha");
            ch.postMessage({ type: "adslab_captcha_return", token: token });
            ch.close();
          }
        } catch (_) {}

        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage({ type: "adslab_captcha_return", token: token }, window.location.origin);
          }
        } catch (_) {}

        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage({ type: "adslab_captcha_return", token: token }, window.location.origin);
          }
        } catch (_) {}
      } else {
        ico.textContent = "⚠️";
        title.textContent = "Retorno sem Token";
        desc.textContent = "Não foi detetado um código de confirmação nesta página. Se já resolveste o captcha, volta para a aba do jogo e clica em Verificar e Confirmar.";
      }

      closeBtn.addEventListener("click", function () {
        window.close();
        hint.textContent = "Se o navegador impedir o fecho automático, fecha esta aba manualmente e regressa à aba do jogo.";
      });
    })();
  </script>
</body>
</html>`);
}

export default router;
