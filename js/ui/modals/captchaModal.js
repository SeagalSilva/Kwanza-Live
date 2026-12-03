// Confirmation & Verification Modal — Explicit Action Confirmation, Risk Warnings, Direct Verification Links & 320x50 Banner
import { S } from "../../state.js";
import { t } from "../../i18n.js";
import { esc } from "../../utils.js";
import { toast } from "../toast.js";
import { setExternalOverlayOpen } from "../modal.js";

export const VERIFICATION_LINKS = [
  "https://bitcotasks.com/directlink/83535",
  "https://asiafilm.org/4/e05a39d8360ea9cb129d5b8799df08c9"
];

export const ZERADS_POP_URL = "https://zerads.com/ad/pop.php?ref=12580";

const CONFIRM_BANNER_SRCDOC = `<!doctype html>
<html>
<head><meta charset="utf-8"><base target="_blank"></head>
<body style="margin:0;padding:0;overflow:hidden;background:transparent;display:flex;justify-content:center;align-items:center;">
<script>
  atOptions = {
    'key' : '7d71851ca37050e528552a2e64f6620c',
    'format' : 'iframe',
    'height' : 50,
    'width' : 320,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bauval.org/22/7d71851ca37050e528552a2e64f6620c"></script>
</body>
</html>`;

let activeCaptchaPromise = null;

function openExternalVerificationTab(url) {
  try {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch (_) {
    return false;
  }
}

export function parseZerAdsPopResponse(resul) {
  if (typeof resul !== "string" || !resul.includes("script")) return null;
  let pageUrl = "";
  if (resul.includes('open("')) {
    pageUrl = (resul.split('open("')[1] || "").split('",')[0] || "";
  } else if (resul.includes("open('")) {
    pageUrl = (resul.split("open('")[1] || "").split("',")[0] || "";
  }
  pageUrl = String(pageUrl).trim();
  if (!/^https?:\/\//i.test(pageUrl)) return null;
  return {
    url: pageUrl,
    useBlank: resul.includes("_blank")
  };
}

export function openZerAdsPop(popConfig) {
  if (!popConfig || !popConfig.url) return false;
  try {
    let opened = null;
    if (typeof window !== "undefined" && typeof window.open === "function") {
      opened = popConfig.useBlank
        ? window.open(popConfig.url, "_blank")
        : window.open(popConfig.url, "Advertisment", "menubar, scrollbars, resizable, location");
    }
    if (opened) return true;
  } catch (_) {
    // Fallback below when popup windows are blocked
  }
  return openExternalVerificationTab(popConfig.url);
}

export function createZerAdsConfirmationPopSession() {
  let adClicked = 0;
  let resolvedConfig = null;
  let canceled = false;
  let pendingClickHandler = null;

  const prefetchPromise = typeof fetch === "function"
    ? fetch(ZERADS_POP_URL, { cache: "no-store" })
        .then((res) => res.text())
        .then((resul) => {
          resolvedConfig = parseZerAdsPopResponse(resul);
          return resolvedConfig;
        })
        .catch(() => null)
    : Promise.resolve(null);

  const detach = () => {
    if (pendingClickHandler && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("click", pendingClickHandler);
      pendingClickHandler = null;
    }
  };

  const triggerOnce = (cfg = resolvedConfig) => {
    if (canceled || adClicked !== 0 || !cfg) return false;
    adClicked = 1;
    detach();
    return openZerAdsPop(cfg);
  };

  return {
    triggerOnConfirm() {
      if (canceled || adClicked !== 0) return;
      if (resolvedConfig) {
        triggerOnce(resolvedConfig);
        return;
      }
      prefetchPromise.then((cfg) => {
        if (canceled || adClicked !== 0 || !cfg) return;
        if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
          pendingClickHandler = () => triggerOnce(cfg);
          document.addEventListener("click", pendingClickHandler, { once: true });
        }
      });
    },
    destroy() {
      canceled = true;
      detach();
    }
  };
}

/**
 * Prompts the player to explicitly confirm the action (plus optional risk notice),
 * shows the 320x50 confirmation banner, informs them that clicking verify opens
 * external ad screens they can close, and opens both links on click.
 *
 * @param {object} [options]
 * @param {string} [options.title]
 * @param {string} [options.confirmQuestion]
 * @param {string} [options.detailsText]
 * @param {string} [options.warningText]
 * @param {string} [options.confirmLabel]
 * @param {string} [options.confirmBtnLabel]
 * @returns {Promise<string|null>} Resolved verification token string, or null if canceled/failed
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

  activeCaptchaPromise = new Promise((resolve) => {
    const uid = String(S.uid || "guest").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "guest";
    const subId = `user_${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    let initError = "";
    const initPromise = fetch("/api/captcha/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sub_id: subId })
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success || !data?.token) {
          throw new Error(data?.error || "Erro ao preparar verificação");
        }
        return String(data.token).trim();
      })
      .catch((err) => {
        initError = err?.message || "Falha na rede ao preparar verificação";
        return null;
      });

    const zerAdsPopSession = createZerAdsConfirmationPopSession();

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
      <div class="modal" role="dialog" aria-modal="true" style="width: min(490px, 96vw); max-height: 94vh; border-top-color: #f5c518; display: flex; flex-direction: column;">
        <header>
          <h2 style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span>🛡️ ${esc(titleText)}</span>
            <span id="captcha-status-badge" style="font-size: 11px; padding: 3px 8px; border-radius: 6px; background: rgba(245, 197, 24, 0.18); color: var(--gold); font-weight: 700;">${esc(t("captcha.badgeWaiting"))}</span>
          </h2>
          <button class="x" id="captcha-close-btn" type="button">✕</button>
        </header>
        <div class="modal-body" style="display: flex; flex-direction: column; gap: 10px; padding-top: 10px; overflow-y: auto;">
          ${warningHtml}

          <div id="captcha-confirm-card" style="
            background: rgba(245, 197, 24, 0.08);
            border: 1.5px solid rgba(245, 197, 24, 0.42);
            border-radius: 10px;
            padding: 11px 12px;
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
              padding: 7px 9px;
              border-radius: 8px;
              background: rgba(0, 0, 0, 0.24);
              border: 1px solid rgba(255, 255, 255, 0.14);
            ">
              <input id="captcha-confirm-checkbox" type="checkbox" style="width: 16px; height: 16px; margin-top: 1px; accent-color: #f5c518; flex-shrink: 0; cursor: pointer;" />
              <span>${esc(confirmLabel)}</span>
            </label>
            <div id="captcha-confirm-hint" style="display: none; font-size: 11.5px; color: #ffd84d; font-weight: 700;"></div>
          </div>

          <div id="captcha-links-notice" style="
            background: rgba(26, 46, 34, 0.65);
            border: 1px solid rgba(45, 75, 58, 0.9);
            border-radius: 10px;
            padding: 9px 11px;
            font-size: 12px;
            color: var(--mut);
            line-height: 1.42;
          ">
            ${esc(t("captcha.frameDesc"))}
          </div>

          <div id="captcha-banner-wrap" style="
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
            gap: 6px;
            width: 100%;
            overflow: hidden;
            border-radius: 10px;
            background: rgba(0, 0, 0, 0.24);
            border: 1px solid rgba(255, 255, 255, 0.08);
            padding: 6px;
          ">
            <iframe
              id="captcha-bauval-frame"
              title="Publicidade"
              width="320"
              height="50"
              sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              referrerpolicy="origin-when-cross-origin"
              style="width: 320px; height: 50px; max-width: 100%; border: 0; display: block; background: transparent;"
            ></iframe>
            <div id="ZerAds468-captcha" class="login-zerads-slot" style="display: none; width: 100%; max-width: 468px;"></div>
          </div>

          <div style="display: flex; gap: 8px; justify-content: flex-end; margin-top: 2px;">
            <button id="captcha-cancel-btn" class="btn alt" type="button" style="flex: 1; padding: 10px;">
              ${esc(t("captcha.cancelBtn"))}
            </button>
            <button id="captcha-confirm-btn" class="btn gold" type="button" style="flex: 1.3; padding: 10px;">
              ${esc(confirmBtnLabel)}
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);

    fetch("https://zerads.com/ad/ad.php?ref=12580&width=468")
      .then((response) => response.text())
      .then((data) => {
        const element = backdrop.querySelector("#ZerAds468-captcha");
        if (element) {
          element.style.display = "inline-block";
          if (data.includes("*BLANK*") === false) {
            const clean = data.replace('<meta http-equiv="refresh" content="280">', "");
            element.innerHTML = "<iframe style='border:none;' width='468' height='60'></iframe>";
            const iframe = element.querySelector("iframe");
            if (iframe) iframe.srcdoc = clean;
          } else {
            element.innerHTML = "<a href='https://zerads.com/index.php?view=site&id=12580' target='_blank' rel='noopener noreferrer'><div style='width: 468px; height: 60px; background-color: rgba(200, 200, 200, 0.1); position: relative;'><div style='position: absolute; color: #999; font-size: 30px; top: 17%; left: 28%; font-family: Arial; '><i>Advertise Here</i></div></div></a>";
          }
        }
      })
      .catch(() => {});

    const bannerFrame = backdrop.querySelector("#captcha-bauval-frame");
    if (bannerFrame) {
      bannerFrame.srcdoc = CONFIRM_BANNER_SRCDOC;
    }

    const confirmBtn = backdrop.querySelector("#captcha-confirm-btn");
    const badge = backdrop.querySelector("#captcha-status-badge");
    const confirmCheckbox = backdrop.querySelector("#captcha-confirm-checkbox");
    const confirmCard = backdrop.querySelector("#captcha-confirm-card");
    const confirmHint = backdrop.querySelector("#captcha-confirm-hint");

    let closed = false;
    let verifying = false;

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

    const onKeyDown = (e) => {
      if (e.code === "Escape") {
        e.stopPropagation();
        cleanup(null);
      }
    };

    const cleanup = (result) => {
      if (closed) return;
      closed = true;
      if (!result) {
        zerAdsPopSession.destroy();
      }
      window.removeEventListener("keydown", onKeyDown, true);
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      setExternalOverlayOpen(false);
      activeCaptchaPromise = null;
      resolve(result);
    };

    const handleVerifyClick = async () => {
      if (closed || verifying) return false;

      if (!isConfirmed()) {
        highlightConfirmationNeeded(t("captcha.mustConfirm"));
        toast(t("captcha.mustConfirm"), "bad");
        return false;
      }

      // Open ZerAds confirmation pop + both external verification links inside the user click gesture
      zerAdsPopSession.triggerOnConfirm();
      for (const linkUrl of VERIFICATION_LINKS) {
        openExternalVerificationTab(linkUrl);
      }

      verifying = true;
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = t("captcha.verifyingBtn");
      }
      if (badge) {
        badge.textContent = t("captcha.badgeValidating");
      }

      try {
        const initToken = await initPromise;
        if (closed) return false;
        if (!initToken) {
          toast(initError || "Falha ao iniciar verificação.", "bad");
          return false;
        }

        const res = await fetch("/api/captcha/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            captchaToken: initToken,
            linksOpened: true
          })
        });
        const data = await res.json().catch(() => ({}));
        if (closed) return false;

        if (res.ok && data.success && data.token) {
          if (badge) {
            badge.textContent = t("captcha.badgeSolved");
            badge.style.background = "rgba(89, 209, 122, 0.22)";
            badge.style.color = "var(--ok)";
          }
          toast(t("captcha.verifiedToast"), "good");
          cleanup(String(data.token).trim());
          return true;
        }

        toast(data.error || t("captcha.requiredError"), "bad");
        return false;
      } catch (_) {
        if (!closed) {
          toast("Erro de conexão ao verificar confirmação.", "bad");
        }
        return false;
      } finally {
        verifying = false;
        if (!closed && confirmBtn) {
          confirmBtn.disabled = false;
          confirmBtn.textContent = confirmBtnLabel;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);

    if (confirmCheckbox) {
      confirmCheckbox.onchange = () => {
        if (confirmCheckbox.checked && confirmCard) {
          confirmCard.style.borderColor = "rgba(89, 209, 122, 0.55)";
          confirmCard.style.background = "rgba(89, 209, 122, 0.09)";
          if (confirmHint) confirmHint.style.display = "none";
        } else if (confirmCard) {
          confirmCard.style.borderColor = "rgba(245, 197, 24, 0.42)";
          confirmCard.style.background = "rgba(245, 197, 24, 0.08)";
        }
      };
    }

    backdrop.querySelector("#captcha-close-btn").onclick = () => cleanup(null);
    backdrop.querySelector("#captcha-cancel-btn").onclick = () => cleanup(null);
    if (confirmBtn) {
      confirmBtn.onclick = () => handleVerifyClick();
    }
  });

  return activeCaptchaPromise;
}

