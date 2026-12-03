// AdsLab Anti-Bot Captcha Modal — Explicit Action Confirmation, Risk Warnings & In-Site Challenge Frame
import { S } from "../../state.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { toast } from "../toast.js";
import { setExternalOverlayOpen } from "../modal.js";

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

/**
 * Prompts the player to explicitly confirm the action (plus optional risk notice)
 * and solve the embedded AdsLab captcha inside the site before proceeding.
 *
 * @param {object} [options]
 * @param {string} [options.title]
 * @param {string} [options.confirmQuestion]
 * @param {string} [options.detailsText]
 * @param {string} [options.warningText]
 * @param {string} [options.confirmLabel]
 * @param {string} [options.confirmBtnLabel]
 * @returns {Promise<string|null>} Resolved AdsLab token string, or null if canceled/failed
 */
export function requestCaptchaVerification(options = {}) {
  if (activeCaptchaPromise) return activeCaptchaPromise;

  const opts = options && typeof options === "object" ? options : {};
  const titleText = String(opts.title || t("captcha.title"));
  const confirmQuestion = String(opts.confirmQuestion || t("captcha.defaultQuestion"));
  const detailsText = opts.detailsText ? String(opts.detailsText) : "";
  const warningText = opts.warningText ? String(opts.warningText) : "";
  const confirmLabel = String(opts.confirmLabel || t("captcha.confirmCheckbox"));
  const confirmBtnLabel = String(opts.confirmBtnLabel || t("captcha.verifyBtn"));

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

    setExternalOverlayOpen(true);

    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.style.zIndex = "110";

    const warningHtml = warningText
      ? `
        <div id="captcha-warning-box" style="
          background: rgba(235, 87, 87, 0.14);
          border: 1.5px solid rgba(235, 87, 87, 0.65);
          border-radius: 10px;
          padding: 9px 11px;
          color: #ffd4d4;
          font-size: 12.2px;
          line-height: 1.42;
          font-weight: 600;
        ">${esc(warningText)}</div>`
      : "";

    const detailsHtml = detailsText
      ? `<div style="font-size: 11.5px; color: var(--mut); margin-top: 3px;">${esc(detailsText)}</div>`
      : "";

    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" style="width: min(530px, 96vw); max-height: 94vh; border-top-color: #f5c518; display: flex; flex-direction: column;">
        <header>
          <h2 style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span>🛡️ ${esc(titleText)}</span>
            <span id="captcha-status-badge" style="font-size: 11px; padding: 3px 8px; border-radius: 6px; background: rgba(245, 197, 24, 0.18); color: var(--gold); font-weight: 700;">${esc(t("captcha.badgeLoading"))}</span>
          </h2>
          <button class="x" id="captcha-close-btn" type="button">✕</button>
        </header>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 9px; padding-top: 10px; overflow-y: auto;">
          ${warningHtml}

          <div id="captcha-confirm-card" style="
            background: rgba(245, 197, 24, 0.08);
            border: 1.5px solid rgba(245, 197, 24, 0.42);
            border-radius: 10px;
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            gap: 8px;
          ">
            <div>
              <div style="font-size: 13.5px; font-weight: 700; color: #fff; line-height: 1.35;">${esc(confirmQuestion)}</div>
              ${detailsHtml}
            </div>
            <label for="captcha-confirm-checkbox" style="
              display: flex;
              align-items: flex-start;
              gap: 8px;
              cursor: pointer;
              font-size: 12.2px;
              color: #f4f7f4;
              font-weight: 600;
              line-height: 1.35;
              margin: 0;
              padding: 6px 8px;
              border-radius: 8px;
              background: rgba(0, 0, 0, 0.24);
              border: 1px solid rgba(255, 255, 255, 0.14);
            ">
              <input id="captcha-confirm-checkbox" type="checkbox" style="width: 16px; height: 16px; margin-top: 1px; accent-color: #f5c518; flex-shrink: 0; cursor: pointer;" />
              <span>${esc(confirmLabel)}</span>
            </label>
            <div id="captcha-confirm-hint" style="display: none; font-size: 11.5px; color: #ffd84d; font-weight: 700;"></div>
          </div>

          <p style="font-size: 12px; color: var(--mut); line-height: 1.35; margin: 0;">
            ${esc(t("captcha.frameDesc"))}
          </p>

          <div style="position: relative; width: 100%; height: 350px; border-radius: 12px; overflow: hidden; border: 1px solid rgba(245, 197, 24, 0.35); background: #13082e;">
            <div id="captcha-frame-loader" style="position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: #e2e8f0; font-size: 13px; background: radial-gradient(circle at center, #22104a, #13082e); z-index: 1;">
              <div class="loader" style="width: 28px; height: 28px; margin: 0;"></div>
              <span>${esc(t("captcha.loadingChallenge"))}</span>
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

          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 7px 10px;">
            <span style="font-size: 11px; color: var(--mut);">${esc(t("captcha.notLoadedHint"))}</span>
            <div style="display: flex; gap: 6px; align-items: center;">
              <button id="captcha-reload-btn" class="btn alt small" type="button" style="font-size: 11px; padding: 5px 9px;">${esc(t("captcha.reloadBtn"))}</button>
              <a href="${esc(solveUrl)}" target="_blank" rel="noopener noreferrer" id="captcha-solve-link" class="btn alt small" style="text-decoration: none; font-size: 11px; padding: 5px 9px;">${esc(t("captcha.openOutsideBtn"))}</a>
            </div>
          </div>

          <div style="display: flex; gap: 8px; justify-content: flex-end;">
            <button id="captcha-cancel-btn" class="btn alt" type="button" style="flex: 1; padding: 10px;">
              ${esc(t("captcha.cancelBtn"))}
            </button>
            <button id="captcha-confirm-btn" class="btn gold" type="button" style="flex: 1; padding: 10px;">
              ${esc(confirmBtnLabel)}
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
    const confirmCheckbox = backdrop.querySelector("#captcha-confirm-checkbox");
    const confirmCard = backdrop.querySelector("#captcha-confirm-card");
    const confirmHint = backdrop.querySelector("#captcha-confirm-hint");

    let checkInterval = null;
    let closed = false;
    let checking = false;
    let captchaSolved = false;
    let solvedToken = null;
    let channel = null;

    const isConfirmed = () => Boolean(confirmCheckbox && confirmCheckbox.checked);

    const highlightConfirmationNeeded = (msg) => {
      if (confirmCard) {
        confirmCard.style.borderColor = "#f5c518";
        confirmCard.style.background = "rgba(245, 197, 24, 0.16)";
      }
      if (confirmHint) {
        confirmHint.textContent = msg;
        confirmHint.style.display = "block";
      }
    };

    const syncConfirmVisuals = () => {
      if (captchaSolved && isConfirmed()) {
        if (badge) {
          badge.textContent = t("captcha.badgeSolved");
          badge.style.background = "rgba(89, 209, 122, 0.22)";
          badge.style.color = "var(--ok)";
        }
        if (confirmBtn) confirmBtn.textContent = t("captcha.confirmReadyBtn");
        if (confirmHint) confirmHint.style.display = "none";
      } else if (captchaSolved) {
        if (badge) {
          badge.textContent = t("captcha.badgeSolvedNeedConfirm");
          badge.style.background = "rgba(245, 197, 24, 0.24)";
          badge.style.color = "var(--gold)";
        }
        if (confirmBtn) confirmBtn.textContent = t("captcha.confirmReadyBtn");
        highlightConfirmationNeeded(t("captcha.solvedNeedsCheckboxHint"));
      }
    };

    if (frame) {
      frame.addEventListener("load", () => {
        if (frameLoader) frameLoader.style.display = "none";
        if (badge && badge.textContent === t("captcha.badgeLoading")) {
          badge.textContent = t("captcha.badgeWaiting");
        }
      });
    }

    const onKeyDown = (e) => {
      if (e.code === "Escape") {
        e.stopPropagation();
        cleanup(null);
      }
    };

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
      window.removeEventListener("keydown", onKeyDown, true);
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
      setExternalOverlayOpen(false);
      activeCaptchaPromise = null;
      resolve(result);
    };

    const finishIfReady = () => {
      if (!captchaSolved || !solvedToken) return false;
      if (!isConfirmed()) {
        syncConfirmVisuals();
        return false;
      }
      syncConfirmVisuals();
      toast(t("captcha.verifiedToast"), "good");
      cleanup(solvedToken);
      return true;
    };

    const checkVerification = async (silent = false) => {
      if (closed || checking) return false;

      if (captchaSolved && solvedToken) {
        if (!isConfirmed()) {
          if (!silent) {
            highlightConfirmationNeeded(t("captcha.mustConfirm"));
            toast(t("captcha.mustConfirm"), "bad");
          }
          return false;
        }
        return finishIfReady();
      }

      if (!silent && !isConfirmed()) {
        highlightConfirmationNeeded(t("captcha.mustConfirm"));
        toast(t("captcha.mustConfirm"), "bad");
        return false;
      }

      const token = (captchaToken || "").trim();
      if (!token) {
        if (!silent) toast("Token do captcha indisponível.", "bad");
        return false;
      }

      checking = true;
      if (!silent && confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = t("captcha.verifyingBtn");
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
          captchaSolved = true;
          solvedToken = String(data.token || token).trim();
          if (checkInterval) {
            clearInterval(checkInterval);
            checkInterval = null;
          }
          if (!finishIfReady() && !silent) {
            toast(t("captcha.mustConfirm"), "bad");
          }
          return true;
        } else if (!silent) {
          toast(data.error || t("captcha.notSolvedYet"), "bad");
        }
      } catch (_) {
        if (!silent) toast("Erro de conexão ao verificar captcha", "bad");
      } finally {
        checking = false;
        if (!closed && confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = captchaSolved ? t("captcha.confirmReadyBtn") : confirmBtnLabel;
        }
      }
      return false;
    };

    const handleReturnedToken = (returnedToken) => {
      if (closed || !returnedToken || typeof returnedToken !== "string") return;
      const clean = returnedToken.trim();
      if (!clean) return;
      captchaToken = clean;
      if (badge && !captchaSolved) {
        badge.textContent = t("captcha.badgeValidating");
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
        if (badge && !captchaSolved) badge.textContent = t("captcha.badgeValidating");
        checkVerification(true);
      }
    };

    const onReturnFocus = () => {
      if (closed || captchaSolved) return;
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
    window.addEventListener("keydown", onKeyDown, true);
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

    checkInterval = setInterval(() => {
      if (!captchaSolved) checkVerification(true);
    }, 2000);

    if (confirmCheckbox) {
      confirmCheckbox.onchange = () => {
        if (confirmCheckbox.checked && confirmCard) {
          confirmCard.style.borderColor = "rgba(89, 209, 122, 0.55)";
          confirmCard.style.background = "rgba(89, 209, 122, 0.09)";
          if (confirmHint) confirmHint.style.display = "none";
          if (captchaSolved) syncConfirmVisuals();
        } else if (confirmCard) {
          confirmCard.style.borderColor = "rgba(245, 197, 24, 0.42)";
          confirmCard.style.background = "rgba(245, 197, 24, 0.08)";
        }
      };
    }

    backdrop.querySelector("#captcha-close-btn").onclick = () => cleanup(null);
    backdrop.querySelector("#captcha-cancel-btn").onclick = () => cleanup(null);
    if (confirmBtn) {
      confirmBtn.onclick = () => checkVerification(false);
    }
    if (reloadBtn && frame) {
      reloadBtn.onclick = () => {
        if (frameLoader) frameLoader.style.display = "flex";
        if (badge && !captchaSolved) badge.textContent = t("captcha.badgeLoading");
        frame.src = solveUrl;
      };
    }
    const solveLink = backdrop.querySelector("#captcha-solve-link");
    if (solveLink) {
      solveLink.onclick = () => {
        if (badge && !captchaSolved) badge.textContent = t("captcha.badgeWaiting");
      };
    }
  });

  return activeCaptchaPromise;
}
