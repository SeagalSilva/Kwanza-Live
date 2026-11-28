// AdsLab Anti-Bot Captcha Modal & Verification flow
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

    // Modal overlay matching the game's modal system
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.style.zIndex = "100";

    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="width: min(480px, 95vw); border-top-color: #f5c518;">
        <header>
          <h2>🛡️ AdsLab Captcha</h2>
          <button class="x" id="captcha-close-btn" type="button">✕</button>
        </header>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 14px;">
          <p style="font-size: 13px; color: var(--mut); line-height: 1.4;">
            Para validar transações, compras e trocas no jogo, complete a verificação anti-bot oficial do AdsLab.
          </p>

          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px;">
            <div style="font-size: 12px; font-weight: 700; color: var(--gold); display: flex; align-items: center; justify-content: space-between;">
              <span>Passo 1: Resolver Desafio</span>
              <span id="captcha-status-badge" style="font-size: 11px; padding: 2px 6px; border-radius: 6px; background: rgba(245, 197, 24, 0.2); color: var(--gold);">Pendente</span>
            </div>
            <a href="${esc(solveUrl)}" target="_blank" rel="noopener" id="captcha-solve-link" class="btn gold big" style="text-decoration: none; font-weight: 700; font-size: 14px; padding: 11px; border-radius: 10px; text-align: center;">
              🔗 Abrir Captcha no AdsLab
            </a>
          </div>

          <div style="background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px;">
            <label style="font-size: 12px; font-weight: 700; color: var(--txt); margin: 0;">
              Passo 2: Confirmar Token (?captcha_sub_id)
            </label>
            <input type="text" id="captcha-token-input" value="${esc(captchaToken)}" style="width: 100%; font-size: 12px; padding: 8px 10px; background: #0c1510; border: 1px solid var(--line); border-radius: 8px; color: var(--txt);" />
            <p style="font-size: 11px; color: var(--mut); margin: 0;">
              Após concluir na nova aba, o retorno será detetado automaticamente. Também podes clicar abaixo para confirmar manualmente.
            </p>
          </div>

          <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 4px;">
            <button id="captcha-cancel-btn" class="btn alt" type="button" style="flex: 1; padding: 10px;">
              Cancelar
            </button>
            <button id="captcha-confirm-btn" class="btn gold" type="button" style="flex: 1; padding: 10px;">
              ✓ Verificar e Confirmar
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    const tokenInput = backdrop.querySelector("#captcha-token-input");
    const confirmBtn = backdrop.querySelector("#captcha-confirm-btn");
    const badge = backdrop.querySelector("#captcha-status-badge");

    let checkInterval = null;
    let closed = false;
    let checking = false;
    let hasOpenedLink = false;
    let channel = null;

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
      if (closed) return false;
      if (checking) return false;

      const token = (tokenInput?.value || captchaToken || "").trim();
      if (!token) {
        if (!silent) toast("Insira o token do AdsLab", "bad");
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
            badge.textContent = "Resolvido!";
            badge.style.background = "rgba(89, 209, 122, 0.2)";
            badge.style.color = "var(--ok)";
          }
          toast("Captcha verificado! A concluir operação...", "good");
          cleanup(data.token || token);
          return true;
        } else if (!silent) {
          toast(data.error || "Captcha ainda não resolvido no AdsLab.", "bad");
        }
      } catch (_) {
        if (!silent) toast("Erro de conexão ao verificar captcha", "bad");
      } finally {
        checking = false;
        if (!closed && confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = "✓ Verificar e Confirmar";
        }
      }
      return false;
    };

    const handleReturnedToken = (returnedToken) => {
      if (closed || !returnedToken || typeof returnedToken !== "string") return;
      const clean = returnedToken.trim();
      if (!clean) return;
      if (tokenInput) tokenInput.value = clean;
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
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === "adslab_captcha_return" && e.data?.token) {
        handleReturnedToken(e.data.token);
      }
    };

    const onReturnFocus = () => {
      if (!hasOpenedLink || closed) return;
      setTimeout(() => checkVerification(true), 200);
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

    backdrop.querySelector("#captcha-close-btn").onclick = () => cleanup(null);
    backdrop.querySelector("#captcha-cancel-btn").onclick = () => cleanup(null);
    if (confirmBtn) {
      confirmBtn.onclick = () => checkVerification(false);
    }

    backdrop.querySelector("#captcha-solve-link").onclick = () => {
      hasOpenedLink = true;
      if (badge) {
        badge.textContent = "A aguardar...";
      }
      toast("Resolva o captcha na nova aba. A verificação detectará automaticamente!", "good", 5000);
      if (!checkInterval) {
        checkInterval = setInterval(() => {
          checkVerification(true);
        }, 2500);
      }
    };
  });

  return activeCaptchaPromise;
}
