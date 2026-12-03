// AdsLab Anti-Bot Captcha Modal — Direct In-Site Challenge Frame & Auto-Verification
import { S } from "../../state.js";
import { esc } from "../../utils.js";
import { toast } from "../toast.js";

const STORAGE_KEY = "kwanza_captcha_solved";
const CHANNEL_NAME = "kwanza_captcha";

let activeCaptchaPromise = null;

function safeExternalHttpUrl(raw) {
  try {
    const parsed = new URL(String(raw || "").trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch (_) {}
  return "";
}

export function requestCaptchaVerification() {
  if (activeCaptchaPromise) return activeCaptchaPromise;

  activeCaptchaPromise = new Promise(async (resolve) => {
    const uid = String(S.uid || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "guest";
    const subId = `user_${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const returnUrl = `${window.location.origin}/faucet`;

    let solveUrl = "";
    let captchaToken = subId;

    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}

    try {
      const res = await fetch("/api/captcha/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sub_id: subId,
          return_url: returnUrl
        })
      });
      const data = await res.json().catch(() => ({}));
      const rawUrl = data.solve_url || (data.token ? `https://adslab.me/captcha?token=${encodeURIComponent(data.token)}` : "");
      solveUrl = safeExternalHttpUrl(rawUrl);
      if (data.success && solveUrl) {
        captchaToken = String(data.token || subId).trim();
      } else {
        toast(data.error || "Erro ao iniciar Captcha AdsLab", "bad");
        activeCaptchaPromise = null;
        resolve(null);
        return;
      }
    } catch (_) {
      toast("Falha na rede ao conectar com AdsLab", "bad");
      activeCaptchaPromise = null;
      resolve(null);
      return;
    }

    // Modal overlay embedded directly inside the game viewport
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.style.zIndex = "100";

    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="width: min(520px, 96vw); max-height: 92vh; border-top-color: #f5c518; display: flex; flex-direction: column;">
        <header>
          <h2 style="display:flex; align-items:center; gap:8px;">
            <span>🛡️ Verificação de Segurança</span>
            <span id="captcha-status-badge" style="font-size: 11px; padding: 3px 8px; border-radius: 6px; background: rgba(245, 197, 24, 0.18); color: var(--gold); font-weight: 700;">A carregar...</span>
          </h2>
          <button class="x" id="captcha-close-btn" type="button">✕</button>
        </header>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 10px; padding-top: 10px;">
          <p style="font-size: 12.5px; color: var(--mut); line-height: 1.4; margin: 0;">
            Resolve o desafio diretamente abaixo para validar a tua operação — sem precisar sair do jogo. A confirmação é automática.
          </p>

          <div style="position: relative; width: 100%; height: 430px; border-radius: 12px; overflow: hidden; border: 1px solid rgba(245, 197, 24, 0.35); background: #13082e;">
            <div id="captcha-frame-loader" style="position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: #e2e8f0; font-size: 13px; background: radial-gradient(circle at center, #22104a, #13082e); z-index: 1;">
              <div class="loader" style="width: 28px; height: 28px; margin: 0;"></div>
              <span>A carregar desafio AdsLab no site...</span>
            </div>
            <iframe
              id="captcha-embed-frame"
              src="${esc(solveUrl)}"
              title="AdsLab Captcha"
              referrerpolicy="origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
              style="position: relative; z-index: 2; width: 100%; height: 100%; border: 0; background: transparent;"
            ></iframe>
          </div>

          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px;">
            <span style="font-size: 11px; color: var(--mut);">Não carregou dentro do quadro?</span>
            <div style="display: flex; gap: 6px; align-items: center;">
              <button id="captcha-reload-btn" class="btn alt small" type="button" style="font-size: 11px; padding: 5px 9px;">↻ Recarregar</button>
              <a href="${esc(solveUrl)}" target="_blank" rel="noopener noreferrer" id="captcha-solve-link" class="btn alt small" style="text-decoration: none; font-size: 11px; padding: 5px 9px;">↗ Abrir fora</a>
            </div>
          </div>

          <div style="display: flex; gap: 8px; justify-content: flex-end;">
            <button id="captcha-cancel-btn" class="btn alt" type="button" style="flex: 1; padding: 10px;">
              Cancelar
            </button>
            <button id="captcha-confirm-btn" class="btn gold" type="button" style="flex: 1; padding: 10px;">
              ✓ Verificar Agora
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const frame = backdrop.querySelector("#captcha-embed-frame");
    const frameLoader = backdrop.querySelector("#captcha-frame-loader");
    const confirmBtn = backdrop.querySelector("#captcha-confirm-btn");
    const reloadBtn = backdrop.querySelector("#captcha-reload-btn");
    const badge = backdrop.querySelector("#captcha-status-badge");

    let checkInterval = null;
    let closed = false;
    let checking = false;
    let channel = null;

    if (frame) {
      frame.addEventListener("load", () => {
        if (frameLoader) frameLoader.style.display = "none";
        if (badge && badge.textContent === "A carregar...") {
          badge.textContent = "Aguardando...";
        }
      });
    }

    const cleanup = (result) => {
      if (closed) return;
      closed = true;
      if (checkInterval) {
        clearInterval(checkInterval);
        checkInterval = null;
      }
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("focus", onReturnFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      try {
        if (channel) channel.close();
      } catch (_) {}
      try {
        if (result) localStorage.removeItem(STORAGE_KEY);
      } catch (_) {}
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      activeCaptchaPromise = null;
      resolve(result);
    };

    const checkVerification = async (silent = false) => {
      if (closed || checking) return false;

      const token = (captchaToken || "").trim();
      if (!token) {
        if (!silent) toast("Token do captcha indisponível.", "bad");
        return false;
      }

      checking = true;
      if (!silent && confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "A verificar...";
      }

      try {
        const res = await fetch("/api/captcha/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ captchaToken: token })
        });
        const data = await res.json().catch(() => ({}));
        if (closed) return false;

        if (res.ok && data.success) {
          if (badge) {
            badge.textContent = "Resolvido ✓";
            badge.style.background = "rgba(89, 209, 122, 0.22)";
            badge.style.color = "var(--ok)";
          }
          toast("Captcha verificado! A concluir operação...", "good");
          cleanup(data.token || token);
          return true;
        } else if (!silent) {
          toast(data.error || "Captcha ainda não resolvido. Conclua o desafio no quadro acima.", "bad");
        }
      } catch (_) {
        if (!silent) toast("Erro de conexão ao verificar captcha", "bad");
      } finally {
        checking = false;
        if (!closed && confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = "✓ Verificar Agora";
        }
      }
      return false;
    };

    const handleReturnedToken = (returnedToken) => {
      if (closed || !returnedToken || typeof returnedToken !== "string") return;
      const clean = returnedToken.trim();
      if (!clean) return;
      captchaToken = clean;
      if (badge) {
        badge.textContent = "A validar...";
      }
      checkVerification(true);
    };

    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const payload = JSON.parse(e.newValue);
        if (payload?.token) handleReturnedToken(payload.token);
      } catch (_) {}
    };

    const onMessage = (e) => {
      if (e.origin === window.location.origin && e.data?.type === "adslab_captcha_return" && e.data?.token) {
        handleReturnedToken(e.data.token);
        return;
      }
      if (e.origin === "https://adslab.me" && e.data?.type === "ALCAPTCHA_SOLVED") {
        if (badge) badge.textContent = "A validar...";
        checkVerification(true);
      }
    };

    const onReturnFocus = () => {
      if (closed) return;
      setTimeout(() => checkVerification(true), 250);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        onReturnFocus();
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("message", onMessage);
    window.addEventListener("focus", onReturnFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = (e) => {
          if (e.data?.type === "adslab_captcha_return" && e.data?.token) {
            handleReturnedToken(e.data.token);
          }
        };
      }
    } catch (_) {}

    // Auto-poll automatically while the embedded challenge is visible on screen
    checkInterval = setInterval(() => {
      checkVerification(true);
    }, 2000);

    backdrop.querySelector("#captcha-close-btn").onclick = () => cleanup(null);
    backdrop.querySelector("#captcha-cancel-btn").onclick = () => cleanup(null);
    if (confirmBtn) {
      confirmBtn.onclick = () => checkVerification(false);
    }
    if (reloadBtn && frame) {
      reloadBtn.onclick = () => {
        if (frameLoader) frameLoader.style.display = "flex";
        if (badge) badge.textContent = "A carregar...";
        frame.src = solveUrl;
      };
    }
    const solveLink = backdrop.querySelector("#captcha-solve-link");
    if (solveLink) {
      solveLink.onclick = () => {
        if (badge) badge.textContent = "A aguardar...";
      };
    }
  });

  return activeCaptchaPromise;
}
