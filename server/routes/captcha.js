import { Router } from "express";
import { dbState, saveDb } from "../db.js";

const router = Router();
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function getAdsLabApiKey() {
  return (process.env.ADSLAB_CAPTCHA_API_KEY || "s0wA9HcJqHQwvoMq5Ho4kKTm8ll7ceJLEm7eEWgx").trim();
}

function normalizeToken(raw) {
  const clean = String(raw || "").trim();
  if (!clean || clean.length > 180 || /[\s\r\n\0<>'"]/.test(clean)) {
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
    if (!ts || now - Number(ts) > TOKEN_TTL_MS) {
      delete dbState.usedCaptchaTokens[tok];
    }
  }
}

function resolveReturnUrl(rawReturnUrl, req) {
  if (typeof rawReturnUrl === "string" && rawReturnUrl.trim()) {
    try {
      const parsed = new URL(rawReturnUrl.trim());
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch (_) {}
  }
  const protoHeader = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
  const hostHeader = String(req.headers["x-forwarded-host"] || req.get("host") || "kwanza-live.vercel.app").split(",")[0].trim();
  const proto = protoHeader === "http" ? "http" : "https";
  return `${proto}://${hostHeader}/faucet`;
}

/**
 * Checks whether an AdsLab captcha token is solved and unused.
 * When consume=true, atomically marks the token as used so it cannot be replayed.
 */
export async function checkAdsLabToken(subId, { consume = false } = {}) {
  const cleanId = normalizeToken(subId);
  if (!cleanId) return { valid: false, error: "Token de captcha inválido ou ausente." };

  const now = Date.now();
  pruneUsedCaptchaTokens(now);

  if (dbState.usedCaptchaTokens[cleanId]) {
    return { valid: false, errorCode: "TOKEN_USED", error: "Este captcha já foi utilizado. Resolva um novo." };
  }

  try {
    const response = await fetch(
      `https://adslab.me/api/v1/captcha/session-info?token=${encodeURIComponent(cleanId)}`,
      {
        headers: {
          "x-api-key": getAdsLabApiKey(),
          "Accept": "application/json"
        },
        signal: AbortSignal.timeout(8000)
      }
    );
    const data = await response.json().catch(() => null);
    const status = String(data?.status || "").trim().toLowerCase();
    const isSolved = Boolean(
      data &&
      data.success &&
      (status === "solved" || status === "completed" || status === "verified" || data.solved === true)
    );

    if (!isSolved) {
      return {
        valid: false,
        status: status || "pending",
        error: data?.error || data?.message || "Captcha ainda não resolvido no AdsLab."
      };
    }

    // Re-check after async call to guard against concurrent double consumption
    if (dbState.usedCaptchaTokens[cleanId]) {
      return { valid: false, errorCode: "TOKEN_USED", error: "Este captcha já foi utilizado." };
    }

    if (consume) {
      dbState.usedCaptchaTokens[cleanId] = Date.now();
      saveDb();
    }

    return { valid: true, token: cleanId, status };
  } catch (err) {
    console.error("[AdsLab] Verification error:", err?.message || err);
    return { valid: false, error: "Serviço de verificação AdsLab temporariamente indisponível." };
  }
}

export async function verifyAdsLabToken(subId) {
  return checkAdsLabToken(subId, { consume: true });
}

async function callAdsLabCaptchaInit(subId, returnUrl) {
  const response = await fetch("https://adslab.me/api/v1/captcha/init", {
    method: "POST",
    headers: {
      "x-api-key": getAdsLabApiKey(),
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify({
      sub_id: subId,
      return_url: returnUrl
    }),
    signal: AbortSignal.timeout(8000)
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}

router.post("/init", async (req, res) => {
  const cleanSubId = normalizeToken(req.body?.sub_id);
  if (!cleanSubId) {
    return res.status(400).json({ success: false, error: "sub_id required" });
  }

  const primaryReturnUrl = resolveReturnUrl(req.body?.return_url, req);
  const fallbackReturnUrl = (process.env.ADSLAB_RETURN_URL || "https://kwanza-live.vercel.app/faucet").trim();

  try {
    let { response, data } = await callAdsLabCaptchaInit(cleanSubId, primaryReturnUrl);

    if (
      (!response.ok || !data || !data.success) &&
      primaryReturnUrl !== fallbackReturnUrl &&
      /domain\s*mismatch/i.test(String(data?.message || data?.error || ""))
    ) {
      ({ response, data } = await callAdsLabCaptchaInit(cleanSubId, fallbackReturnUrl));
    }

    if (!response.ok || !data || !data.success) {
      return res.status(response.ok ? 400 : 502).json({
        success: false,
        error: data?.error || data?.message || "Falha ao iniciar sessão de captcha no AdsLab."
      });
    }

    let safeSolveUrl = "";
    if (typeof data.solve_url === "string" && data.solve_url.trim()) {
      try {
        const parsed = new URL(data.solve_url.trim());
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          safeSolveUrl = parsed.toString();
        }
      } catch (_) {}
    }

    res.json({
      ...data,
      solve_url: safeSolveUrl || data.solve_url,
      token: normalizeToken(data.token) || cleanSubId
    });
  } catch (err) {
    console.error("[AdsLab] Init error:", err?.message || err);
    res.status(502).json({ success: false, error: "Erro ao contactar o AdsLab." });
  }
});

// Checks if captcha has been solved WITHOUT consuming the token.
// Consumption happens only when the actual transaction endpoint validates it.
router.post("/verify", async (req, res) => {
  const { captchaToken } = req.body || {};
  const result = await checkAdsLabToken(captchaToken, { consume: false });
  if (result.valid) {
    res.json({ success: true, token: result.token, status: result.status });
  } else {
    res.status(403).json({ success: false, errorCode: result.errorCode, error: result.error });
  }
});

// Verifies and consumes a captcha token for actions committed via Firebase RTDB or room transitions (Bazaar, Casino entry).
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
